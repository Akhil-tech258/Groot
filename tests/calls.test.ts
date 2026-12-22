import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { CallRepository } from '../server/data/callRepository.ts';
import { openDatabase } from '../server/data/database.ts';
import { FollowUpRepository } from '../server/data/followUpRepository.ts';
import { LeadRepository } from '../server/data/leadRepository.ts';
import { runMigrations } from '../server/data/migrate.ts';
import { PipelineRepository } from '../server/data/pipelineRepository.ts';
import { buildCallTalkingOutline } from '../server/logic/callOutline.ts';
import {
  buildProposedFollowUpForCallOutcome,
  buildTelHref,
  formatDuration,
  resolveStageForCallOutcome,
} from '../server/logic/callRules.ts';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(testDir, '..', 'server', 'data', 'migrations');

test('call outline adapts section order and wording to stage, reply, and website status', () => {
  const priceReply = buildCallTalkingOutline({
    name: 'Banyan Kitchen',
    ownerName: 'Rohan',
    category: 'Restaurant',
    area: 'Mysuru',
    websiteStatus: 'no_website',
    website: null,
    stage: 'replied',
    latestReply: 'asking_for_price',
    hasSentMessage: true,
  });
  assert.equal(priceReply[0].id, 'price');
  assert.ok(priceReply[0].body.includes('restaurant'));
  assert.ok(priceReply.find((s) => s.id === 'opening')?.body.includes('Rohan'));
  assert.ok(priceReply.find((s) => s.id === 'situation')?.body.includes('does not have a website'));

  const callLater = buildCallTalkingOutline({
    name: 'Cedar Hotel',
    ownerName: null,
    category: 'Hotel',
    area: 'Mysuru',
    websiteStatus: 'has_website',
    website: 'https://cedarhotel.example',
    stage: 'replied',
    latestReply: 'call_me_later',
    hasSentMessage: true,
  });
  assert.equal(callLater[0].id, 'opening');
  assert.ok(callLater.find((s) => s.id === 'why_calling')?.body.includes('asked me to call back'));
  assert.ok(callLater.find((s) => s.id === 'situation')?.body.includes('cedarhotel.example'));

  const protoStage = buildCallTalkingOutline({
    name: 'Oak Bakery',
    category: 'Bakery',
    area: 'Mysuru',
    websiteStatus: 'not_verified',
    stage: 'prototype_sent',
    latestReply: 'interested',
    hasSentMessage: true,
  });
  assert.ok(protoStage.find((s) => s.id === 'why_calling')?.body.includes('sample layout'));

  const proposalStage = buildCallTalkingOutline({
    name: 'Oak Bakery',
    category: 'Bakery',
    area: 'Mysuru',
    websiteStatus: 'no_website',
    stage: 'proposal_sent',
    latestReply: null,
    hasSentMessage: true,
  });
  assert.equal(proposalStage[2].id, 'price');
  assert.ok(proposalStage.find((s) => s.id === 'why_calling')?.body.includes('proposal'));
});

test('call outcome stage rules, follow-up suggestions, and tel link formatting', () => {
  assert.equal(resolveStageForCallOutcome('interested'), 'interested');
  assert.equal(resolveStageForCallOutcome('not_interested'), 'lost');
  assert.equal(resolveStageForCallOutcome('no_answer'), null);
  assert.equal(resolveStageForCallOutcome('needs_time'), null);
  assert.equal(resolveStageForCallOutcome('discussed_price'), null);

  const today = '2026-12-21';
  const noAnswer = buildProposedFollowUpForCallOutcome('no_answer', today);
  assert.equal(noAnswer?.dueDate, '2026-12-22');
  assert.equal(noAnswer?.channel, 'call');
  assert.equal(noAnswer?.reason, 'Try calling again');

  const interested = buildProposedFollowUpForCallOutcome('interested', today);
  assert.equal(interested?.dueDate, '2026-12-22');
  assert.equal(interested?.reason, 'Start prototype');

  const notInterested = buildProposedFollowUpForCallOutcome('not_interested', today);
  assert.equal(notInterested, null);

  assert.equal(buildTelHref('+91 98765-43210'), 'tel:+919876543210');
  assert.equal(buildTelHref('0821 2345678'), 'tel:08212345678');
  assert.equal(buildTelHref('1234'), null);
  assert.equal(formatDuration(125), '02:05');
});

test('CallRepository persists drafts, logs calls, updates stage, and links follow-ups', () => {
  const db = openDatabase(':memory:');
  try {
    runMigrations(db, migrationsDir);
    const leads = new LeadRepository(db);
    const calls = new CallRepository(db);
    const followUps = new FollowUpRepository(db);
    const pipeline = new PipelineRepository(db);

    const lead = leads.create({
      name: 'Banyan Kitchen',
      category: 'Restaurant',
      area: 'Mysuru',
      phone: '+91 98765 00001',
      websiteStatus: 'no_website',
    });

    const scheduledCall = followUps.create({
      leadId: lead.id,
      dueDate: '2026-12-21',
      channel: 'call',
      reason: 'Call me later',
    });
    assert.equal(followUps.listBoard('2026-12-21').calls.length, 1);

    // Auto-save draft & custom outline.
    calls.saveDraft(lead.id, {
      prepNotes: 'Ask about lunch rush menu updates.',
      liveNotes: 'Owner wants photos from Instagram.',
      customOutline: [{ id: 'opening', title: 'Opening', body: 'Custom intro' }],
    });
    assert.equal(calls.getDraft(lead.id).prepNotes, 'Ask about lunch rush menu updates.');
    calls.resetOutline(lead.id);
    assert.equal(calls.getDraft(lead.id).customOutline, null);

    // No answer keeps stage ('new') and creates tomorrow call follow-up.
    const noAns = calls.recordCall({
      leadId: lead.id,
      followUpId: scheduledCall.id,
      completeLinkedFollowUp: true,
      outcome: 'no_answer',
      durationSeconds: 18,
      notes: 'Rang out, will try tomorrow.',
      nextFollowUp: {
        dueDate: '2026-12-22',
        channel: 'call',
        reason: 'Try calling again',
      },
    });
    assert.equal(noAns.stageChanged, false);
    assert.equal(noAns.newStage, 'new');
    assert.ok(noAns.createdFollowUpId);
    assert.equal(followUps.getById(scheduledCall.id)?.status, 'done');

    // Interested moves stage to interested with reason 'call_outcome'.
    const interestedRes = calls.recordCall({
      leadId: lead.id,
      outcome: 'interested',
      durationSeconds: 185,
      notes: 'Wants a simple menu site.',
      nextFollowUp: {
        dueDate: '2026-12-22',
        channel: 'whatsapp',
        reason: 'Start prototype',
      },
    });
    assert.equal(interestedRes.stageChanged, true);
    assert.equal(interestedRes.newStage, 'interested');

    const logs = pipeline.listStageLogForLead(lead.id);
    assert.equal(logs[0].reason, 'call_outcome');
    assert.equal(logs[0].toStage, 'interested');

    // Manual override after Not interested logs reason 'manual'.
    calls.recordCall({
      leadId: lead.id,
      outcome: 'not_interested',
      stageOverride: 'replied',
      notes: 'Not now, maybe next quarter.',
    });
    assert.equal(leads.getById(lead.id)?.stage, 'replied');
    assert.equal(pipeline.listStageLogForLead(lead.id)[0].reason, 'manual');

    assert.equal(calls.listCallsForLead(lead.id).length, 3);
    assert.equal(followUps.listBoard('2026-12-21').calls.length, 1);
  } finally {
    db.close();
  }
});

test('migration 005 preserves existing stage log rows and accepts call_outcome reason', () => {
  const db = openDatabase(':memory:');
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        checksum TEXT NOT NULL,
        applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );
    `);
    const hash = (s: string) => crypto.createHash('sha256').update(s.replace(/\r\n/g, '\n')).digest('hex');
    const ins = db.prepare('INSERT INTO schema_migrations (version, name, checksum) VALUES (?, ?, ?)');
    for (const [ver, file, name] of [
      [1, '001_initial_schema.sql', 'initial_schema'],
      [2, '002_lead_finder.sql', 'lead_finder'],
      [3, '003_outreach.sql', 'outreach'],
      [4, '004_pipeline_and_followups.sql', 'pipeline_and_followups'],
    ] as const) {
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      db.exec(sql);
      ins.run(ver, name, hash(sql));
    }

    db.prepare(`
      INSERT INTO leads (id, business_name, category, stage, dedupe_key)
      VALUES ('lead-v4', 'Old Cafe', 'Cafe', 'contacted', 'old cafe|')
    `).run();
    db.prepare(`
      INSERT INTO lead_stage_log (id, lead_id, from_stage, to_stage, reason)
      VALUES ('log-v4', 'lead-v4', 'new', 'contacted', 'sent_message')
    `).run();

    const summary = runMigrations(db, migrationsDir);
    assert.ok(summary.newlyAppliedVersions.includes(5));

    const preserved = db.prepare('SELECT reason FROM lead_stage_log WHERE id = ?').get('log-v4') as {
      reason: string;
    };
    assert.equal(preserved.reason, 'sent_message');
  } finally {
    db.close();
  }
});
