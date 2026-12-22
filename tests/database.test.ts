import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { listUserTables, openDatabase } from '../server/data/database.ts';
import { runMigrations } from '../server/data/migrate.ts';
import {
  assertCanSendOutboundMessage,
  computeMessageDigest,
} from '../server/logic/approvalPolicy.ts';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(testDir, '..', 'server', 'data', 'migrations');

test('migrations create all required tables and stay idempotent', () => {
  const db = openDatabase(':memory:');
  try {
    const first = runMigrations(db, migrationsDir);
    assert.deepEqual(first.newlyAppliedVersions, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
    assert.equal(first.currentVersion, 9);

    const second = runMigrations(db, migrationsDir);
    assert.deepEqual(second.newlyAppliedVersions, []);
    assert.equal(second.currentVersion, 9);

    const tables = listUserTables(db);
    for (const required of [
      'leads',
      'messages',
      'follow_ups',
      'proposals',
      'templates',
      'osm_search_cache',
      'outreach_settings',
      'lead_replies',
      'lead_stage_log',
      'calls',
      'call_prep_drafts',
      'phone_access_settings',
      'pairing_codes',
      'paired_devices',
      'prototypes',
      'preview_links',
      'owner_profile',
      'proposal_deliverables',
      'proposal_versions',
      'proposal_status_log',
      'lead_finder_settings',
      'schema_migrations',
    ]) {
      assert.ok(tables.includes(required), `Missing table: ${required}`);
    }

    const columns = db
      .prepare('PRAGMA table_info(leads)')
      .all() as Array<{ name: string }>;
    const columnNames = columns.map((col) => col.name);
    for (const col of [
      'owner_name',
      'area',
      'found_at',
      'website_status',
      'social_links_json',
      'excluded',
      'dedupe_key',
    ]) {
      assert.ok(columnNames.includes(col), `Missing leads column: ${col}`);
    }

    const seededTemplates = db
      .prepare('SELECT COUNT(*) AS count FROM templates WHERE is_active = 1')
      .get() as { count: number };
    assert.equal(seededTemplates.count, 7);
  } finally {
    db.close();
  }
});

test('SQLite rejects sending unapproved or tampered outbound messages', () => {
  const db = openDatabase(':memory:');
  try {
    runMigrations(db, migrationsDir);
    db.prepare(
      `INSERT INTO leads (id, business_name, category, whatsapp)
       VALUES ('lead-1', 'Banyan Kitchen', 'restaurant', '+919999999999')`,
    ).run();

    const originalBody = 'Hello Banyan Kitchen, we drafted a quick homepage idea for you.';
    const originalDigest = computeMessageDigest({
      channel: 'whatsapp',
      recipient: '+919999999999',
      subject: null,
      body: originalBody,
    });

    // Unapproved outbound message cannot be marked sent.
    assert.throws(() => {
      db.prepare(
        `INSERT INTO messages (
          id, lead_id, channel, direction, recipient, body, body_sha256,
          approval_status, delivery_status, sent_at
        ) VALUES (
          'msg-unapproved', 'lead-1', 'whatsapp', 'outbound', '+919999999999',
          ?, ?, 'pending', 'sent', '2026-12-20T12:00:00.000Z'
        )`,
      ).run(originalBody, originalDigest);
    });

    // Draft message inserted in pending state succeeds.
    db.prepare(
      `INSERT INTO messages (
        id, lead_id, channel, direction, recipient, body, body_sha256,
        approval_status, delivery_status
      ) VALUES (
        'msg-1', 'lead-1', 'whatsapp', 'outbound', '+919999999999',
        ?, ?, 'pending', 'draft'
      )`,
    ).run(originalBody, originalDigest);

    // Owner approves the exact message hash.
    db.prepare(
      `UPDATE messages
       SET approval_status = 'approved',
           approved_at = '2026-12-20T12:01:00.000Z',
           approved_body_sha256 = ?
       WHERE id = 'msg-1'`,
    ).run(originalDigest);

    // Editing the body while keeping approval_status='approved' must fail.
    const editedBody = 'Changed text that the owner did not approve.';
    const editedDigest = computeMessageDigest({
      channel: 'whatsapp',
      recipient: '+919999999999',
      subject: null,
      body: editedBody,
    });
    assert.throws(() => {
      db.prepare(
        `UPDATE messages
         SET body = ?, body_sha256 = ?, approved_body_sha256 = ?
         WHERE id = 'msg-1'`,
      ).run(editedBody, editedDigest, editedDigest);
    });

    // Marking the unaltered approved message as sent succeeds.
    db.prepare(
      `UPDATE messages
       SET delivery_status = 'sent', sent_at = '2026-12-20T12:02:00.000Z'
       WHERE id = 'msg-1'`,
    ).run();
  } finally {
    db.close();
  }
});

test('approval policy blocks unapproved and altered outbound messages', () => {
  const digest = computeMessageDigest({
    channel: 'email',
    recipient: 'owner@hotel.example',
    subject: 'Quick website idea',
    body: 'We noticed your hotel does not have a direct booking page.',
  });

  assert.throws(() =>
    assertCanSendOutboundMessage({
      channel: 'email',
      recipient: 'owner@hotel.example',
      subject: 'Quick website idea',
      body: 'We noticed your hotel does not have a direct booking page.',
      direction: 'outbound',
      approvalStatus: 'pending',
      approvedAt: null,
      approvedBodySha256: null,
    }),
  );

  assert.throws(() =>
    assertCanSendOutboundMessage({
      channel: 'email',
      recipient: 'owner@hotel.example',
      subject: 'Quick website idea',
      body: 'Altered copy after approval.',
      direction: 'outbound',
      approvalStatus: 'approved',
      approvedAt: '2026-12-20T12:00:00.000Z',
      approvedBodySha256: digest,
    }),
  );

  assert.doesNotThrow(() =>
    assertCanSendOutboundMessage({
      channel: 'email',
      recipient: 'owner@hotel.example',
      subject: 'Quick website idea',
      body: 'We noticed your hotel does not have a direct booking page.',
      direction: 'outbound',
      approvalStatus: 'approved',
      approvedAt: '2026-12-20T12:00:00.000Z',
      approvedBodySha256: digest,
    }),
  );
});
