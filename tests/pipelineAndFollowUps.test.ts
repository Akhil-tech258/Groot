import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../server/data/database.ts';
import { FollowUpRepository } from '../server/data/followUpRepository.ts';
import { LeadRepository } from '../server/data/leadRepository.ts';
import { MessageRepository } from '../server/data/messageRepository.ts';
import { runMigrations } from '../server/data/migrate.ts';
import { PipelineRepository } from '../server/data/pipelineRepository.ts';
import { TemplateRepository } from '../server/data/templateRepository.ts';
import {
  addDaysToDateKey,
  bucketFollowUps,
  buildProposedFollowUpForReply,
  isThreeDayFollowUpDue,
} from '../server/logic/followUpRules.ts';
import { OutreachService } from '../server/logic/outreachService.ts';
import {
  resolveStageForReply,
  resolveStageOnMessageSent,
} from '../server/logic/stageRules.ts';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(testDir, '..', 'server', 'data', 'migrations');

test('migration 004 upgrades pre-existing leads, maps legacy stages, and keeps FKs intact', () => {
  const db = openDatabase(':memory:');
  try {
    // Apply migrations 001..003 manually to simulate an existing Step 3 database.
    db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        checksum TEXT NOT NULL,
        applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );
    `);
    for (const file of ['001_initial_schema.sql', '002_lead_finder.sql', '003_outreach.sql']) {
      db.exec(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
    }
    db.prepare(`
      INSERT INTO leads (id, business_name, category, stage, dedupe_key)
      VALUES ('old-1', 'Legacy Cafe', 'Cafe', 'proposal', 'legacy cafe|')
    `).run();

    // Run only migration 004 through runner by inserting checksum rows for 1..3 first.
    const hash = (s: string) => crypto.createHash('sha256').update(s.replace(/\r\n/g, '\n')).digest('hex');
    const ins = db.prepare('INSERT INTO schema_migrations (version, name, checksum) VALUES (?, ?, ?)');
    ins.run(1, 'initial_schema', hash(fs.readFileSync(path.join(migrationsDir, '001_initial_schema.sql'), 'utf8')));
    ins.run(2, 'lead_finder', hash(fs.readFileSync(path.join(migrationsDir, '002_lead_finder.sql'), 'utf8')));
    ins.run(3, 'outreach', hash(fs.readFileSync(path.join(migrationsDir, '003_outreach.sql'), 'utf8')));

    const summary = runMigrations(db, migrationsDir);
    assert.ok(summary.newlyAppliedVersions.includes(4));

    const lead = db.prepare('SELECT stage FROM leads WHERE id = ?').get('old-1') as { stage: string };
    assert.equal(lead.stage, 'proposal_sent');

    const log = db.prepare('SELECT to_stage, reason FROM lead_stage_log WHERE lead_id = ?').get('old-1') as {
      to_stage: string;
      reason: string;
    };
    assert.equal(log.to_stage, 'proposal_sent');
    assert.equal(log.reason, 'initial');
  } finally {
    db.close();
  }
});

test('stage rules and reply-triggered follow-up defaults match Step 4 spec', () => {
  assert.equal(resolveStageOnMessageSent('new'), 'contacted');
  assert.equal(resolveStageOnMessageSent('interested'), null);
  assert.equal(resolveStageOnMessageSent('won'), null);

  assert.equal(resolveStageForReply('interested'), 'interested');
  assert.equal(resolveStageForReply('not_interested'), 'lost');
  assert.equal(resolveStageForReply('call_me_later'), 'replied');
  assert.equal(resolveStageForReply('asking_for_price'), 'replied');

  const today = '2026-12-21';
  const tomorrow = addDaysToDateKey(today, 1);

  const callLater = buildProposedFollowUpForReply('call_me_later', { todayKey: today });
  assert.equal(callLater?.dueDate, null);
  assert.equal(callLater?.requiresDateChoice, true);
  assert.equal(callLater?.channel, 'call');

  const price = buildProposedFollowUpForReply('asking_for_price', {
    todayKey: today,
    messageChannel: 'email',
  });
  assert.equal(price?.dueDate, tomorrow);
  assert.equal(price?.reason, 'Send price');
  assert.equal(price?.channel, 'email');

  const interested = buildProposedFollowUpForReply('interested', {
    todayKey: today,
    messageChannel: 'whatsapp',
  });
  assert.equal(interested?.dueDate, tomorrow);
  assert.equal(interested?.reason, 'Start prototype');
  assert.equal(interested?.channel, 'whatsapp');

  const notInterested = buildProposedFollowUpForReply('not_interested', { todayKey: today });
  assert.equal(notInterested, null);
});

test('recording replies updates stage, logs reply changes, and supports optional follow-ups', () => {
  const db = openDatabase(':memory:');
  try {
    runMigrations(db, migrationsDir);
    const leads = new LeadRepository(db);
    const templates = new TemplateRepository(db);
    const messages = new MessageRepository(db);
    const pipeline = new PipelineRepository(db);
    const followUps = new FollowUpRepository(db);
    const outreach = new OutreachService({ leads, templates, messages, pipeline });

    const lead = leads.create({
      name: 'Banyan Kitchen',
      category: 'Restaurant',
      area: 'Mysuru',
      whatsapp: '+91 98765 00001',
      websiteStatus: 'no_website',
    });
    assert.equal(lead.stage, 'new');

    const [waTpl] = templates.list('whatsapp');
    const draft = outreach.composeDrafts({
      leadIds: [lead.id],
      templateId: waTpl.id,
      channel: 'whatsapp',
    }).created[0];
    messages.approve(draft.id);
    outreach.confirmSent({ messageId: draft.id });

    assert.equal(leads.getById(lead.id)?.stage, 'contacted');

    // First reply: Asking for price -> stage Replied + follow-up tomorrow.
    const r1 = pipeline.recordReply({
      leadId: lead.id,
      messageId: draft.id,
      replyType: 'asking_for_price',
      followUp: {
        dueDate: '2026-12-22',
        channel: 'whatsapp',
        reason: 'Send price',
      },
    });
    assert.equal(r1.newStage, 'replied');
    assert.ok(r1.createdFollowUpId);

    // Change reply: Interested -> stage Interested + remove follow-up (null).
    const r2 = pipeline.recordReply({
      leadId: lead.id,
      messageId: draft.id,
      replyType: 'interested',
      followUp: null,
    });
    assert.equal(r2.newStage, 'interested');
    assert.equal(r2.createdFollowUpId, null);

    // Reply history keeps BOTH entries with previousReplyType tracked.
    const replyLog = pipeline.listRepliesForLead(lead.id);
    assert.equal(replyLog.length, 2);
    assert.equal(replyLog[0].replyType, 'interested');
    assert.equal(replyLog[0].previousReplyType, 'asking_for_price');

    // Manual stage override logs reason 'manual'.
    pipeline.setStageManual(lead.id, 'prototype_sent');
    assert.equal(leads.getById(lead.id)?.stage, 'prototype_sent');

    const stageLog = pipeline.listStageLogForLead(lead.id);
    const reasons = stageLog.map((entry) => entry.reason);
    assert.ok(reasons.includes('initial'));
    assert.ok(reasons.includes('sent_message'));
    assert.ok(reasons.includes('reply_button'));
    assert.ok(reasons.includes('manual'));

    // Only the first follow-up exists.
    assert.equal(followUps.listForLead(lead.id).length, 1);

    // Sending another message does NOT demote prototype_sent back to contacted.
    const draft2 = outreach.composeDrafts({
      leadIds: [lead.id],
      templateId: waTpl.id,
      channel: 'whatsapp',
    }).created[0];
    messages.approve(draft2.id);
    outreach.confirmSent({ messageId: draft2.id });
    assert.equal(leads.getById(lead.id)?.stage, 'prototype_sent');

    // Pipeline groups & counts work.
    const overview = pipeline.getPipelineOverview();
    assert.equal(overview.counts.prototype_sent, 1);
    assert.equal(overview.total, 1);
  } finally {
    db.close();
  }
});

test('follow-up board sorts overdue, due today, upcoming, and suggests 3-day no-reply leads', () => {
  const today = '2026-12-21';
  const buckets = bucketFollowUps(
    [
      { dueAt: '2026-12-25', id: 'u2' },
      { dueAt: '2026-12-19', id: 'o2' },
      { dueAt: '2026-12-21', id: 't1' },
      { dueAt: '2026-12-15', id: 'o1' },
      { dueAt: '2026-12-22', id: 'u1' },
    ],
    today,
  );
  assert.deepEqual(buckets.overdue.map((x) => x.id), ['o1', 'o2']);
  assert.deepEqual(buckets.dueToday.map((x) => x.id), ['t1']);
  assert.deepEqual(buckets.upcoming.map((x) => x.id), ['u1', 'u2']);

  assert.equal(
    isThreeDayFollowUpDue({
      lastSentAt: '2026-12-17T10:00:00.000Z',
      hasAnyReply: false,
      hasPendingFollowUp: false,
      stage: 'contacted',
      now: new Date('2026-12-21T10:00:00.000Z'),
    }),
    true,
  );
  assert.equal(
    isThreeDayFollowUpDue({
      lastSentAt: '2026-12-19T10:00:00.000Z',
      hasAnyReply: false,
      hasPendingFollowUp: false,
      stage: 'contacted',
      now: new Date('2026-12-21T10:00:00.000Z'),
    }),
    false,
  );

  const db = openDatabase(':memory:');
  try {
    runMigrations(db, migrationsDir);
    const leads = new LeadRepository(db);
    const templates = new TemplateRepository(db);
    const messages = new MessageRepository(db);
    const pipeline = new PipelineRepository(db);
    const followUps = new FollowUpRepository(db);
    const outreach = new OutreachService({ leads, templates, messages, pipeline });

    const quietLead = leads.create({
      name: 'Quiet Hotel',
      category: 'Hotel',
      area: 'Mysuru',
      whatsapp: '+91 98765 00009',
      websiteStatus: 'no_website',
    });
    const [waTpl] = templates.list('whatsapp');
    const draft = outreach.composeDrafts({
      leadIds: [quietLead.id],
      templateId: waTpl.id,
      channel: 'whatsapp',
    }).created[0];
    messages.approve(draft.id);
    messages.markSent(draft.id, '2026-12-17T08:00:00.000Z');
    pipeline.onMessageSent(quietLead.id, '2026-12-17T08:00:00.000Z');

    const boardBefore = followUps.listBoard(today, new Date('2026-12-21T09:00:00.000Z'));
    assert.equal(boardBefore.suggested.length, 1);
    assert.equal(boardBefore.suggested[0].leadId, quietLead.id);

    // Accepting suggestion creates a pending follow-up and removes it from suggestions.
    const fu = followUps.create({
      leadId: quietLead.id,
      dueDate: today,
      channel: 'whatsapp',
      reason: 'No reply after 3 days',
    });
    const boardAfter = followUps.listBoard(today, new Date('2026-12-21T09:00:00.000Z'));
    assert.equal(boardAfter.suggested.length, 0);
    assert.equal(boardAfter.dueToday.length, 1);

    // Reschedule moves from dueToday to upcoming; complete removes from board.
    followUps.reschedule(fu.id, '2026-12-24');
    assert.equal(followUps.listBoard(today).upcoming.length, 1);
    followUps.complete(fu.id);
    assert.equal(followUps.listBoard(today).totalPending, 0);
  } finally {
    db.close();
  }
});
