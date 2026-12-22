import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../server/data/database.ts';
import { FollowUpRepository } from '../server/data/followUpRepository.ts';
import { LeadRepository } from '../server/data/leadRepository.ts';
import { MessageRepository, MessageStateError } from '../server/data/messageRepository.ts';
import { runMigrations } from '../server/data/migrate.ts';
import { OwnerProfileRepository } from '../server/data/ownerProfileRepository.ts';
import { PipelineRepository } from '../server/data/pipelineRepository.ts';
import {
  ProposalRepository,
  ProposalStateError,
} from '../server/data/proposalRepository.ts';
import { TemplateRepository } from '../server/data/templateRepository.ts';
import { addDaysToDateKey, getLocalDateKey } from '../server/logic/followUpRules.ts';
import { OutreachService } from '../server/logic/outreachService.ts';
import { buildProposalPdf } from '../server/logic/pdfBuilder.ts';
import {
  calculateProposalTotals,
  formatMinorCurrency,
  formatMinorPdfCurrency,
  parseMajorToMinor,
} from '../server/logic/proposalMoney.ts';
import {
  canTransitionProposalStatus,
  DAY_MS,
  getAllowedNextStatuses,
} from '../server/logic/proposalRules.ts';
import { ProposalService } from '../server/logic/proposalService.ts';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(testDir, '..', 'server', 'data', 'migrations');

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'groot-proposals-'));
}

test('money math parses strictly as integers and computes exact totals without float drift', () => {
  // Classic floating-point traps: 19.99 * 100 === 1998.9999999999998, 0.1 + 0.2 === 0.30000000000000004.
  assert.equal(parseMajorToMinor('19.99'), 1999);
  assert.equal(parseMajorToMinor('0.1'), 10);
  assert.equal(parseMajorToMinor('0.20'), 20);
  assert.equal(parseMajorToMinor('1,50,000.50'), 15000050);
  assert.throws(() => parseMajorToMinor('-5'));
  assert.throws(() => parseMajorToMinor('10.123'));
  assert.throws(() => parseMajorToMinor('abc'));

  const trapTotals = calculateProposalTotals(
    [{ unitPriceMinor: 10 }, { unitPriceMinor: 20 }],
    33,
  );
  assert.equal(trapTotals.totalMinor, 30);
  assert.equal(trapTotals.advanceMinor + trapTotals.balanceMinor, trapTotals.totalMinor);

  // Odd paisa split: 50% of 101 paise = 51 paise advance, 50 paise balance.
  const odd = calculateProposalTotals([{ unitPriceMinor: 101 }], 50);
  assert.equal(odd.advanceMinor, 51);
  assert.equal(odd.balanceMinor, 50);
  assert.equal(odd.advanceMinor + odd.balanceMinor, 101);

  assert.equal(formatMinorCurrency(15000050, 'INR'), '\u20B91,50,000.50');
  assert.equal(formatMinorCurrency(2500000, 'INR'), '\u20B925,000');
  assert.equal(formatMinorPdfCurrency(2500000, 'INR'), 'Rs. 25,000');
  assert.equal(formatMinorCurrency(123456, 'USD'), '$1,234.56');
});

test('proposal status transition matrix allows and blocks exact transitions', () => {
  assert.equal(canTransitionProposalStatus('draft', 'sent', null), true);
  assert.equal(canTransitionProposalStatus('draft', 'archived', null), true);
  assert.equal(canTransitionProposalStatus('draft', 'in_discussion', null), false);
  assert.equal(canTransitionProposalStatus('draft', 'accepted', null), false);
  assert.equal(canTransitionProposalStatus('draft', 'declined', null), false);

  assert.equal(canTransitionProposalStatus('sent', 'in_discussion', null), true);
  assert.equal(canTransitionProposalStatus('sent', 'accepted', null), true);
  assert.equal(canTransitionProposalStatus('sent', 'declined', null), true);
  assert.equal(canTransitionProposalStatus('sent', 'archived', null), true);
  assert.equal(canTransitionProposalStatus('sent', 'draft', null), false);

  assert.equal(canTransitionProposalStatus('in_discussion', 'accepted', null), true);
  assert.equal(canTransitionProposalStatus('in_discussion', 'declined', null), true);
  assert.equal(canTransitionProposalStatus('in_discussion', 'archived', null), true);
  assert.equal(canTransitionProposalStatus('in_discussion', 'sent', null), false);

  assert.equal(canTransitionProposalStatus('accepted', 'archived', null), true);
  assert.equal(canTransitionProposalStatus('accepted', 'declined', null), false);
  assert.equal(canTransitionProposalStatus('declined', 'archived', null), true);
  assert.equal(canTransitionProposalStatus('declined', 'accepted', null), false);

  assert.deepEqual(getAllowedNextStatuses('archived', 'in_discussion'), ['in_discussion']);
  assert.equal(canTransitionProposalStatus('archived', 'in_discussion', 'in_discussion'), true);
  assert.equal(canTransitionProposalStatus('archived', 'sent', 'in_discussion'), false);
});

test('lead stage effects handle Sent, Accepted, and Declined with another open proposal', () => {
  const tempDir = makeTempDir();
  const db = openDatabase(':memory:');
  try {
    runMigrations(db, migrationsDir);
    const leads = new LeadRepository(db);
    const pipeline = new PipelineRepository(db);
    const ownerProfile = new OwnerProfileRepository(db);
    const proposals = new ProposalRepository(db);
    const service = new ProposalService({
      proposalsRoot: tempDir,
      proposals,
      pipeline,
      ownerProfile,
    });

    const lead = leads.create({
      name: 'Cedar Cafe',
      category: 'Cafe',
      area: 'Mysuru',
      websiteStatus: 'no_website',
    });

    const p1 = proposals.create({
      leadId: lead.id,
      title: 'Option A',
      deliverables: [{ name: 'One page', unitPriceMinor: 1500000 }],
      currency: 'INR',
      advancePercent: 50,
    });
    const p2 = proposals.create({
      leadId: lead.id,
      title: 'Option B',
      deliverables: [{ name: 'Multi page', unitPriceMinor: 3500000 }],
      currency: 'INR',
      advancePercent: 50,
    });

    // Blocked jump draft -> accepted.
    assert.throws(() => service.changeStatus(p1.id, 'accepted'), ProposalStateError);

    // Sent moves lead to proposal_sent.
    service.changeStatus(p1.id, 'sent');
    assert.equal(leads.getById(lead.id)?.stage, 'proposal_sent');
    service.changeStatus(p2.id, 'sent');
    service.changeStatus(p2.id, 'in_discussion');

    // Declining p1 while p2 is still in_discussion must NOT move lead to lost.
    service.changeStatus(p1.id, 'declined');
    assert.equal(leads.getById(lead.id)?.stage, 'proposal_sent');

    // Declining p2 (the last open proposal) moves lead to lost.
    service.changeStatus(p2.id, 'declined');
    assert.equal(leads.getById(lead.id)?.stage, 'lost');

    // Archive and restore back to previous status (declined).
    const archived = service.changeStatus(p2.id, 'archived').proposal;
    assert.equal(archived.status, 'archived');
    assert.equal(archived.previousStatus, 'declined');
    const restored = service.changeStatus(p2.id, 'declined').proposal;
    assert.equal(restored.status, 'declined');

    // Accepted moves lead to won.
    const p3 = proposals.create({
      leadId: lead.id,
      title: 'Revised quote',
      deliverables: [{ name: 'Revised build', unitPriceMinor: 2000000 }],
      currency: 'INR',
      advancePercent: 50,
    });
    service.changeStatus(p3.id, 'sent');
    service.changeStatus(p3.id, 'accepted');
    assert.equal(leads.getById(lead.id)?.stage, 'won');

    const logs = pipeline.listStageLogForLead(lead.id);
    assert.ok(logs.some((entry) => entry.reason === 'proposal_status' && entry.toStage === 'won'));
  } finally {
    db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('reminder at 12 days, auto-archive at 14 days, versioning after sending, and no-deletion guarantee', () => {
  const tempDir = makeTempDir();
  const db = openDatabase(':memory:');
  try {
    runMigrations(db, migrationsDir);
    const leads = new LeadRepository(db);
    const pipeline = new PipelineRepository(db);
    const ownerProfile = new OwnerProfileRepository(db);
    const proposals = new ProposalRepository(db);
    const service = new ProposalService({
      proposalsRoot: tempDir,
      proposals,
      pipeline,
      ownerProfile,
    });

    const lead = leads.create({
      name: 'Oak Bakery',
      category: 'Bakery',
      websiteStatus: 'no_website',
    });

    const t0 = new Date('2026-12-01T10:00:00.000Z');
    const created = proposals.create(
      {
        leadId: lead.id,
        title: 'Bakery website',
        deliverables: [{ name: 'Homepage', unitPriceMinor: 1200000 }],
        currency: 'INR',
        advancePercent: 50,
        privateNotes: 'Secret floor price 9000',
      },
      t0,
    );

    // Editing a draft keeps v1.
    const draftEdit = proposals.update(created.id, { title: 'Bakery site draft' }, t0);
    assert.equal(draftEdit.createdNewVersion, false);
    assert.equal(draftEdit.proposal.currentVersion, 1);

    // Send v1.
    service.changeStatus(created.id, 'sent', 'Sent manually', t0);

    // Editing only private notes after sending does NOT create a new client-facing version.
    const privEdit = proposals.update(created.id, { privateNotes: 'Updated internal note' }, t0);
    assert.equal(privEdit.createdNewVersion, false);
    assert.equal(privEdit.proposal.currentVersion, 1);

    // Editing client-facing fields after sending creates v2 and preserves v1 marked wasSent.
    const postSendEdit = proposals.update(
      created.id,
      {
        title: 'Bakery site v2',
        deliverables: [{ name: 'Homepage + menu', unitPriceMinor: 1800000 }],
      },
      t0,
    );
    assert.equal(postSendEdit.createdNewVersion, true);
    assert.equal(postSendEdit.proposal.currentVersion, 2);
    assert.equal(postSendEdit.proposal.sentVersion, 1);

    const versions = proposals.listVersions(created.id);
    assert.equal(versions.length, 2);
    assert.equal(versions.find((v) => v.version === 1)?.wasSent, true);
    assert.equal(versions.find((v) => v.version === 1)?.totalMinor, 1200000);
    assert.equal(versions.find((v) => v.version === 2)?.wasSent, false);
    assert.equal(versions.find((v) => v.version === 2)?.totalMinor, 1800000);

    // Day 11: no reminder, no archive.
    assert.equal(service.checkNoResponseAndAutoArchive(new Date(t0.getTime() + 11 * DAY_MS)).reminderCount, 0);
    assert.equal(proposals.getById(created.id)?.status, 'sent');

    // Day 12.5: reminder shown, NOT archived yet.
    const day12 = service.checkNoResponseAndAutoArchive(new Date(t0.getTime() + 12.5 * DAY_MS));
    assert.equal(day12.reminderCount, 1);
    assert.equal(day12.archivedCount, 0);
    assert.equal(proposals.listNoResponseReminders(new Date(t0.getTime() + 12.5 * DAY_MS))[0].daysLeftBeforeArchive, 2);

    // Day 14: auto-archived, never deleted, can restore back to sent.
    const day14 = new Date(t0.getTime() + 14 * DAY_MS);
    const archivedCheck = service.checkNoResponseAndAutoArchive(day14);
    assert.equal(archivedCheck.archivedCount, 1);
    const autoArchived = proposals.getById(created.id);
    assert.equal(autoArchived?.status, 'archived');
    assert.equal(autoArchived?.previousStatus, 'sent');

    const restored = service.changeStatus(created.id, 'sent', 'Undo archive', new Date(day14.getTime() + 1000)).proposal;
    assert.equal(restored.status, 'sent');
  } finally {
    db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('HTML escaping, PDF export, private note isolation, and send-proposal approval flow', () => {
  const tempDir = makeTempDir();
  const db = openDatabase(':memory:');
  try {
    runMigrations(db, migrationsDir);
    const leads = new LeadRepository(db);
    const templates = new TemplateRepository(db);
    const messages = new MessageRepository(db);
    const pipeline = new PipelineRepository(db);
    const followUps = new FollowUpRepository(db);
    const ownerProfile = new OwnerProfileRepository(db);
    const proposals = new ProposalRepository(db);
    const service = new ProposalService({
      proposalsRoot: tempDir,
      proposals,
      pipeline,
      ownerProfile,
      followUps,
    });
    const outreach = new OutreachService({
      leads,
      templates,
      messages,
      pipeline,
      followUps,
      onProposalMessageSent: (id, ver, sentAt, meta) =>
        service.onProposalMessageSent(id, ver, sentAt, meta),
    });

    ownerProfile.update({
      ownerName: 'Asha Rao',
      businessName: 'Studio Rao',
      phone: '+91 90000 11111',
      email: 'asha@studiorao.example',
      defaultCurrency: 'INR',
    });

    const lead = leads.create({
      name: '<script>alert(1)</script> Hotel',
      category: 'Hotel"><img src=x onerror=alert(2)>',
      area: 'Mysuru',
      whatsapp: '+91 98765 44556',
      websiteStatus: 'no_website',
    });

    const secretPrivateNote = 'INTERNAL_MARGIN_FLOOR_774411';
    const proposal = proposals.create({
      leadId: lead.id,
      title: 'Hotel site <b>XSS</b>',
      summary: 'Simple booking & rooms overview.',
      deliverables: [
        { name: 'Rooms page', description: 'Clean room cards', unitPriceMinor: 2500000 },
      ],
      currency: 'INR',
      timelineDays: 10,
      milestones: ['Day 5: Preview', 'Day 10: Launch'],
      advancePercent: 50,
      clientNotes: 'Includes domain hookup.',
      privateNotes: secretPrivateNote,
    });

    // HTML document escapes hostile input and omits privateNotes.
    const html = service.renderDocumentHtml(proposal.id, { includeToolbar: true });
    assert.ok(!html.includes('<script>alert(1)</script>'));
    assert.ok(!html.includes('<img src=x'));
    assert.ok(!html.includes('<b>XSS</b>'));
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt; Hotel'));
    assert.ok(html.includes('Studio Rao'));
    assert.ok(html.includes('\u20B925,000'));
    assert.ok(!html.includes(secretPrivateNote));
    assert.ok(!/[\u2013\u2014]/.test(html));

    // Direct PDF writer builds valid PDF 1.4 without privateNotes.
    const pdf = buildProposalPdf({
      title: proposal.title,
      version: 1,
      summary: proposal.summary,
      currency: 'INR',
      deliverables: [{ name: 'Rooms page', description: 'Clean room cards', unitPriceMinor: 2500000 }],
      totalMinor: 2500000,
      advancePercent: 50,
      advanceMinor: 1250000,
      balanceMinor: 1250000,
      timelineDays: 10,
      milestones: ['Day 5: Preview'],
      paymentTermsNote: null,
      validUntil: proposal.validUntil,
      clientNotes: proposal.clientNotes,
      createdAt: proposal.createdAt,
      client: {
        name: lead.name,
        category: lead.category,
        area: lead.area,
        address: null,
        phone: lead.phone,
        email: lead.email,
      },
      owner: {
        ownerName: 'Asha Rao',
        businessName: 'Studio Rao',
        phone: '+91 90000 11111',
        email: 'asha@studiorao.example',
      },
    });
    const pdfText = pdf.toString('latin1');
    assert.ok(pdfText.startsWith('%PDF-1.4'));
    assert.ok(pdfText.includes('xref'));
    assert.ok(pdfText.trimEnd().endsWith('%%EOF'));
    assert.ok(pdfText.includes('Rs. 25,000'));
    assert.ok(!pdfText.includes(secretPrivateNote));

    const savedPdf = service.exportPdfToDisk(proposal.id);
    assert.ok(fs.existsSync(savedPdf.absPath));

    // Version snapshots never contain privateNotes.
    const versionDump = JSON.stringify(proposals.listVersions(proposal.id));
    assert.ok(!versionDump.includes(secretPrivateNote));

    // Send proposal through Step 3 approval gate -> moves Draft -> Sent, Lead -> proposal_sent, Follow-up +3 days.
    const propTemplate = templates.list('whatsapp').find((t) => t.category === 'proposal');
    assert.ok(propTemplate);
    const composed = outreach.composeDrafts({
      leadIds: [lead.id],
      templateId: propTemplate.id,
      channel: 'whatsapp',
      proposalId: proposal.id,
      proposalVersion: proposal.currentVersion,
      proposalContext: {
        title: proposal.title,
        summary: proposal.summary,
        totalText: formatMinorCurrency(proposal.totalMinor, proposal.currency),
        advanceText: formatMinorCurrency(proposal.advanceMinor, proposal.currency),
        validUntilText: proposal.validUntil,
      },
    });
    const draft = composed.created[0];
    assert.ok(draft.body.includes('\u20B925,000'));
    assert.ok(!draft.body.includes(secretPrivateNote));

    assert.throws(() => outreach.prepareSend({ messageId: draft.id }), MessageStateError);
    assert.throws(() => outreach.confirmSent({ messageId: draft.id }), MessageStateError);

    messages.approve(draft.id);
    const sent = outreach.confirmSent({ messageId: draft.id });
    assert.equal(proposals.getById(proposal.id)?.status, 'sent');
    assert.equal(leads.getById(lead.id)?.stage, 'proposal_sent');

    const fus = followUps.listForLead(lead.id);
    assert.equal(fus.length, 1);
    assert.equal(fus[0].reason, 'Check the proposal reply');
    assert.equal(
      fus[0].dueAt,
      addDaysToDateKey(getLocalDateKey(new Date(sent.message.sentAt ?? Date.now())), 3),
    );
  } finally {
    db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('migration 008 preserves legacy proposals and maps ready to draft', () => {
  const tempDir = makeTempDir();
  const migDir = path.join(tempDir, 'migrations');
  fs.mkdirSync(migDir, { recursive: true });
  try {
    // Copy migrations 001..007, apply them, insert a legacy 'ready' proposal, then apply 008.
    const allFiles = fs.readdirSync(migrationsDir).sort();
    for (const file of allFiles.filter((f) => !f.startsWith('008_'))) {
      fs.copyFileSync(path.join(migrationsDir, file), path.join(migDir, file));
    }
    const db = openDatabase(':memory:');
    try {
      runMigrations(db, migDir);
      db.prepare(
        `INSERT INTO leads (id, business_name, category) VALUES ('l-legacy', 'Old Cafe', 'cafe')`,
      ).run();
      db.prepare(
        `INSERT INTO proposals (id, lead_id, title, price_amount, currency, status, created_at, updated_at)
         VALUES ('p-legacy', 'l-legacy', 'Legacy Quote', 1500000, 'INR', 'ready', '2026-12-01T10:00:00.000Z', '2026-12-01T10:00:00.000Z')`,
      ).run();

      const mig008 = allFiles.find((f) => f.startsWith('008_'));
      assert.ok(mig008);
      fs.copyFileSync(path.join(migrationsDir, mig008), path.join(migDir, mig008));

      const summary = runMigrations(db, migDir);
      assert.ok(summary.newlyAppliedVersions.includes(8));
      const row = db
        .prepare('SELECT status, valid_until, price_amount FROM proposals WHERE id = ?')
        .get('p-legacy') as { status: string; valid_until: string; price_amount: number };
      assert.equal(row.status, 'draft');
      assert.equal(row.valid_until, '2026-12-15');
      assert.equal(row.price_amount, 1500000);
    } finally {
      db.close();
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
