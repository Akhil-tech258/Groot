import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../server/data/database.ts';
import { LeadRepository } from '../server/data/leadRepository.ts';
import { MessageRepository, MessageStateError } from '../server/data/messageRepository.ts';
import { runMigrations } from '../server/data/migrate.ts';
import { PipelineRepository } from '../server/data/pipelineRepository.ts';
import { TemplateRepository } from '../server/data/templateRepository.ts';
import {
  buildMailtoUrl,
  buildWhatsAppClickToChatUrl,
  resolveLeadContactForChannel,
} from '../server/logic/outreachLinks.ts';
import { DailyLimitReachedError, OutreachService } from '../server/logic/outreachService.ts';
import { fillTemplatePlaceholders } from '../server/logic/outreachTemplates.ts';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(testDir, '..', 'server', 'data', 'migrations');

test('fillTemplatePlaceholders substitutes lead fields and reports fallbacks', () => {
  const full = fillTemplatePlaceholders(
    'Hi {owner_name}, I saw {business_name} ({category}) in {area}: {website_status}. {unknown_token}',
    {
      name: 'Banyan Kitchen',
      category: 'Restaurant',
      area: 'Mysuru',
      ownerName: 'Rohan',
      websiteStatus: 'no_website',
    },
  );
  assert.equal(
    full.text,
    'Hi Rohan, I saw Banyan Kitchen (restaurant) in Mysuru: no website. {unknown_token}',
  );
  assert.deepEqual(full.usedFallbacks, []);

  const missingOptional = fillTemplatePlaceholders(
    'Hi {owner_name}, visiting {area} soon.',
    {
      name: 'Banyan Kitchen',
      category: 'Restaurant',
      area: null,
      ownerName: null,
      websiteStatus: 'not_verified',
    },
  );
  assert.equal(missingOptional.text, 'Hi there, visiting your area soon.');
  assert.deepEqual(missingOptional.usedFallbacks.sort(), ['area', 'owner_name']);
});

test('outreach link building handles WhatsApp wa.me, mailto, and refuses guessing', () => {
  const waUrl = buildWhatsAppClickToChatUrl('+91 98765-43210', 'Hi there!\nQuick question & idea.');
  assert.equal(
    waUrl,
    'https://wa.me/919876543210?text=Hi%20there!%0AQuick%20question%20%26%20idea.',
  );

  const waLeadingZeroes = buildWhatsAppClickToChatUrl('0091 98765 43210', 'Hello');
  assert.equal(waLeadingZeroes, 'https://wa.me/919876543210?text=Hello');
  assert.throws(() => buildWhatsAppClickToChatUrl('12345', 'Hello'));

  const mailUrl = buildMailtoUrl(
    'owner@banyan.example',
    'Website idea for Banyan Kitchen',
    'Hello Rohan,\nQuick note.',
  );
  assert.equal(
    mailUrl,
    'mailto:owner@banyan.example?subject=Website%20idea%20for%20Banyan%20Kitchen&body=Hello%20Rohan%2C%0AQuick%20note.',
  );
  assert.ok(!mailUrl.includes('+'));
  assert.throws(() => buildMailtoUrl('invalid-email', 'Hi', 'Body'));

  // Must NOT guess WhatsApp from a phone field.
  const phoneOnly = resolveLeadContactForChannel(
    { whatsapp: null, phone: '+91 98765 43210', email: null },
    'whatsapp',
  );
  assert.equal(phoneOnly.ok, false);
  if (!phoneOnly.ok) {
    assert.ok(phoneOnly.reason.includes('Missing WhatsApp number'));
  }

  const emailOk = resolveLeadContactForChannel(
    { whatsapp: null, phone: null, email: 'owner@banyan.example' },
    'email',
  );
  assert.deepEqual(emailOk, { ok: true, recipient: 'owner@banyan.example' });
});

test('approval gate blocks unapproved sends and clears approval when edited', () => {
  const db = openDatabase(':memory:');
  try {
    runMigrations(db, migrationsDir);
    const leads = new LeadRepository(db);
    const templates = new TemplateRepository(db);
    const messages = new MessageRepository(db);
    const pipeline = new PipelineRepository(db);
    const outreach = new OutreachService({ leads, templates, messages, pipeline });

    const lead = leads.create({
      name: 'Banyan Kitchen',
      ownerName: 'Rohan',
      category: 'Restaurant',
      area: 'Mysuru',
      whatsapp: '+91 98765 00001',
      email: 'hello@banyan.example',
      websiteStatus: 'no_website',
    });

    const [waTemplate] = templates.list('whatsapp');
    const composed = outreach.composeDrafts({
      leadIds: [lead.id],
      templateId: waTemplate.id,
      channel: 'whatsapp',
    });
    assert.equal(composed.created.length, 1);
    const draft = composed.created[0];
    assert.equal(draft.approvalStatus, 'pending');

    // Unapproved draft cannot be prepared or marked sent.
    assert.throws(() => outreach.prepareSend({ messageId: draft.id }), MessageStateError);
    assert.throws(() => outreach.confirmSent({ messageId: draft.id }), MessageStateError);

    // Approve draft.
    const approved = messages.approve(draft.id);
    assert.equal(approved.approvalStatus, 'approved');
    assert.ok(approved.approvedAt);
    assert.equal(approved.approvedBodySha256, approved.bodySha256);

    // Editing text after approval clears approval automatically.
    const edited = messages.updateDraft(draft.id, {
      body: 'Updated message text that needs fresh approval.',
    });
    assert.equal(edited.approvalCleared, true);
    assert.equal(edited.message.approvalStatus, 'pending');
    assert.equal(edited.message.approvedAt, null);
    assert.equal(edited.message.approvedBodySha256, null);

    // Send stays blocked until re-approved.
    assert.throws(() => outreach.prepareSend({ messageId: draft.id }), MessageStateError);
    messages.approve(draft.id);

    const prepared = outreach.prepareSend({ messageId: draft.id });
    assert.ok(prepared.url.startsWith('https://wa.me/919876500001?text='));

    const confirmed = outreach.confirmSent({ messageId: draft.id });
    assert.equal(confirmed.message.deliveryStatus, 'sent');
    assert.ok(confirmed.message.sentAt);

    // Sent messages cannot be edited or deleted.
    assert.throws(() => messages.updateDraft(draft.id, { body: 'Nope' }), MessageStateError);
    assert.throws(() => messages.deleteDraft(draft.id), MessageStateError);
  } finally {
    db.close();
  }
});

test('compose skips missing contacts, warns on repeat contact, and enforces daily limit', () => {
  const db = openDatabase(':memory:');
  try {
    runMigrations(db, migrationsDir);
    const leads = new LeadRepository(db);
    const templates = new TemplateRepository(db);
    const messages = new MessageRepository(db);
    const pipeline = new PipelineRepository(db);
    const outreach = new OutreachService({ leads, templates, messages, pipeline });

    const leadOne = leads.create({
      name: 'Banyan Kitchen',
      category: 'Restaurant',
      area: 'Mysuru',
      whatsapp: '+91 98765 00001',
      websiteStatus: 'no_website',
    });
    const leadTwo = leads.create({
      name: 'Cedar Hotel',
      category: 'Hotel',
      area: 'Mysuru',
      whatsapp: '+91 98765 00002',
      websiteStatus: 'no_website',
    });
    const phoneOnlyLead = leads.create({
      name: 'Oak Bakery',
      category: 'Bakery',
      area: 'Mysuru',
      phone: '+91 821 00003',
      websiteStatus: 'no_website',
    });

    // Starter templates exist (3 outreach + 2 preview + 2 proposal) and duplicate/delete preserve soft-delete semantics.
    const starters = templates.list();
    assert.equal(starters.length, 7);
    const copy = templates.duplicate(starters[0].id);
    assert.ok(copy.name.endsWith('(copy)'));
    templates.delete(copy.id);
    assert.equal(templates.list().length, 7);

    // Default daily send limit is 10.
    assert.equal(messages.getSettings().dailySendLimit, 10);
    messages.updateDailySendLimit(1);

    const [waTemplate] = templates.list('whatsapp');
    const firstCompose = outreach.composeDrafts({
      leadIds: [leadOne.id, leadTwo.id, phoneOnlyLead.id],
      templateId: waTemplate.id,
      channel: 'whatsapp',
    });
    assert.equal(firstCompose.created.length, 2);
    assert.equal(firstCompose.skipped.length, 1);
    assert.equal(firstCompose.skipped[0].leadName, 'Oak Bakery');

    const [msgOne, msgTwo] = firstCompose.created;
    messages.approve(msgOne.id);
    messages.approve(msgTwo.id);

    // Sending first message hits the daily limit of 1 and sets delay suggestion.
    const sentOne = outreach.confirmSent({ messageId: msgOne.id });
    assert.equal(sentOne.dailyStatus.sentToday, 1);
    assert.equal(sentOne.dailyStatus.limitReached, true);
    assert.ok(sentOne.dailyStatus.recommendedDelaySeconds > 0);

    // Second send is blocked without explicit override.
    assert.throws(() => outreach.prepareSend({ messageId: msgTwo.id }), DailyLimitReachedError);
    assert.throws(() => outreach.confirmSent({ messageId: msgTwo.id }), DailyLimitReachedError);

    // Explicit override allows going past the limit.
    const preparedOverride = outreach.prepareSend({
      messageId: msgTwo.id,
      overrideDailyLimit: true,
    });
    assert.ok(preparedOverride.url.startsWith('https://wa.me/'));
    const sentTwo = outreach.confirmSent({ messageId: msgTwo.id, overrideDailyLimit: true });
    assert.equal(sentTwo.dailyStatus.sentToday, 2);

    // Composing again for leadOne flags already contacted warning.
    const repeatCompose = outreach.composeDrafts({
      leadIds: [leadOne.id],
      templateId: waTemplate.id,
      channel: 'whatsapp',
    });
    assert.equal(repeatCompose.alreadyContactedWarnings.length, 1);
    assert.equal(repeatCompose.alreadyContactedWarnings[0].leadId, leadOne.id);
    assert.ok(repeatCompose.created[0].leadPreviouslySentAt);
  } finally {
    db.close();
  }
});
