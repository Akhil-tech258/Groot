import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../server/data/database.ts';
import { FollowUpRepository } from '../server/data/followUpRepository.ts';
import { NetlifyHostingProvider } from '../server/data/hosting/netlifyProvider.ts';
import type { HostingProvider } from '../server/data/hosting/types.ts';
import { HostingConfigStore, redactSecret } from '../server/data/hostingConfigStore.ts';
import { LeadRepository } from '../server/data/leadRepository.ts';
import { MessageRepository, MessageStateError } from '../server/data/messageRepository.ts';
import { runMigrations } from '../server/data/migrate.ts';
import { PipelineRepository } from '../server/data/pipelineRepository.ts';
import { PrototypeRepository } from '../server/data/prototypeRepository.ts';
import { TemplateRepository } from '../server/data/templateRepository.ts';
import { addDaysToDateKey, getLocalDateKey } from '../server/logic/followUpRules.ts';
import { OutreachService } from '../server/logic/outreachService.ts';
import {
  escapeHtml,
  renderPrototypeBundle,
  safeMailtoHref,
  safeTelHref,
} from '../server/logic/prototypeRenderer.ts';
import { PrototypeService } from '../server/logic/prototypeService.ts';
import {
  COLOR_PRESET_IDS,
  getTemplateMeta,
  PROTOTYPE_TEMPLATE_IDS,
} from '../server/logic/prototypeTemplates.ts';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(testDir, '..', 'server', 'data', 'migrations');

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function listZipEntryNames(buffer: Buffer): string[] {
  // Verify PKZIP local file header signature (PK\x03\x04) and parse central directory entries.
  assert.ok(buffer.length > 22);
  assert.equal(buffer.readUInt32LE(0), 0x04034b50);

  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  assert.ok(eocdOffset >= 0, 'Missing zip end-of-central-directory record');
  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  let cursor = buffer.readUInt32LE(eocdOffset + 16);
  const names: string[] = [];
  for (let idx = 0; idx < totalEntries; idx += 1) {
    assert.equal(buffer.readUInt32LE(cursor), 0x02014b50);
    const nameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    names.push(buffer.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8'));
    cursor += 46 + nameLen + extraLen + commentLen;
  }
  return names;
}

test('HTML escaping neutralizes hostile lead input and never leaks private fields', () => {
  const bundle = renderPrototypeBundle(
    {
      name: '<script>alert("xss")</script> & Sons',
      category: 'Restaurant"><img src=x onerror=alert(1)>',
      area: "St. Mark's & Co.",
      address: '<b>12 Main Rd</b>',
      phone: 'javascript:alert(9)',
      email: '" onfocus="alert(2)"@evil.test',
    },
    {
      templateId: 'restaurant',
      colorPreset: 'forest',
      tagline: 'Fresh <svg onload=alert(3)> meals',
      aboutText: 'Cooked daily "with care" & local produce.',
      items: [
        {
          title: '<iframe src="evil"></iframe> Dal',
          detail: 'Slow cooked <script>bad()</script>',
          note: "Chef's pick",
        },
      ],
      openingHours: 'Mon-Sun <br> 12:00 to 22:00',
    },
  );

  assert.ok(!bundle.indexHtml.includes('<script>alert'));
  assert.ok(!bundle.indexHtml.includes('<img src=x'));
  assert.ok(!bundle.indexHtml.includes('<svg onload='));
  assert.ok(!bundle.indexHtml.includes('<iframe'));
  assert.ok(!bundle.indexHtml.includes('javascript:alert'));
  assert.ok(bundle.indexHtml.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; Sons'));
  assert.ok(bundle.indexHtml.includes('St. Mark&#39;s &amp; Co.'));
  assert.equal(safeTelHref('javascript:alert(9)'), null);
  assert.equal(safeMailtoHref('" onfocus="alert(2)"@evil.test'), null);

  // Confirm preview banner, noindex tags, and robots.txt are present.
  assert.ok(bundle.indexHtml.includes('data-preview-banner'));
  assert.ok(bundle.indexHtml.includes('name="robots" content="noindex, nofollow, noarchive"'));
  assert.ok(bundle.indexHtml.includes('name="googlebot" content="noindex, nofollow"'));
  assert.equal(bundle.robotsTxt, 'User-agent: *\nDisallow: /\n');
});

test('all 6 templates and 4 color presets render cleanly with zero external URLs or private data', () => {
  const secretMarker = 'PRIVATE_GROOT_NOTE_9988';
  const tempRoot = makeTempDir('groot-proto-tpl-');
  const db = openDatabase(':memory:');
  try {
    runMigrations(db, migrationsDir);
    const leads = new LeadRepository(db);
    const prototypes = new PrototypeRepository(db);
    const unconfiguredHosting: HostingProvider = {
      id: 'netlify',
      label: 'Netlify',
      isConfigured: () => false,
      publishStaticSite: async () => {
        throw new Error('Should not publish');
      },
      deleteSite: async () => {},
    };
    const service = new PrototypeService({
      prototypesRoot: tempRoot,
      leads,
      prototypes,
      hosting: unconfiguredHosting,
    });

    const lead = leads.create({
      name: 'Cedar Table',
      ownerName: 'PRIVATE_OWNER_NAME',
      category: 'Restaurant',
      area: 'Indiranagar',
      address: '42 12th Main',
      phone: '+91 98765 11122',
      email: 'hello@cedartable.example',
      websiteStatus: 'no_website',
      notes: secretMarker,
    });

    for (const templateId of PROTOTYPE_TEMPLATE_IDS) {
      const preset = COLOR_PRESET_IDS[PROTOTYPE_TEMPLATE_IDS.indexOf(templateId) % COLOR_PRESET_IDS.length];
      const spec = service.getDefaultSpecForLead(lead.id, templateId);
      const bundle = renderPrototypeBundle(
        {
          name: lead.name,
          category: lead.category,
          area: lead.area,
          address: lead.address,
          phone: lead.phone,
          email: lead.email,
        },
        { ...spec, colorPreset: preset },
      );

      assert.ok(bundle.indexHtml.includes('Cedar Table'));
      assert.ok(bundle.indexHtml.includes('Indiranagar'));
      assert.ok(bundle.indexHtml.includes(escapeHtml(getTemplateMeta(templateId).itemsHeading)));
      assert.ok(bundle.indexHtml.includes('Photo will go here:'));
      assert.ok(bundle.indexHtml.includes('tel:+919876511122'));
      assert.ok(bundle.indexHtml.includes('mailto:hello@cedartable.example'));

      // Never leak Groot private data.
      assert.ok(!bundle.indexHtml.includes(secretMarker));
      assert.ok(!bundle.indexHtml.includes('PRIVATE_OWNER_NAME'));
      assert.ok(!bundle.indexHtml.includes('no_website'));

      // No external images/fonts/scripts, no long dashes, no emoji.
      assert.ok(!/https?:\/\//i.test(bundle.indexHtml));
      assert.ok(!/https?:\/\//i.test(bundle.stylesCss));
      assert.ok(!/[\u2013\u2014]/.test(bundle.indexHtml));
      assert.ok(!/[\u2013\u2014]/.test(bundle.stylesCss));
      assert.ok(!/\p{Extended_Pictographic}/u.test(bundle.indexHtml));
    }

    // Live preview also omits private notes.
    const liveHtml = service.buildLivePreviewHtml(lead.id, service.getDefaultSpecForLead(lead.id, 'cafe'));
    assert.ok(!liveHtml.includes(secretMarker));
    assert.ok(!liveHtml.includes('PRIVATE_OWNER_NAME'));
  } finally {
    db.close();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('version numbering and offline zip export work without hosting configured', () => {
  const tempRoot = makeTempDir('groot-proto-zip-');
  const db = openDatabase(':memory:');
  try {
    runMigrations(db, migrationsDir);
    const leads = new LeadRepository(db);
    const prototypes = new PrototypeRepository(db);
    const hosting: HostingProvider = {
      id: 'netlify',
      label: 'Netlify',
      isConfigured: () => false,
      publishStaticSite: async () => {
        throw new Error('Not configured');
      },
      deleteSite: async () => {},
    };
    const service = new PrototypeService({
      prototypesRoot: tempRoot,
      leads,
      prototypes,
      hosting,
    });

    const lead = leads.create({
      name: 'Banyan Roasters',
      category: 'Cafe',
      area: 'Mysuru',
      websiteStatus: 'no_website',
    });

    const spec = service.getDefaultSpecForLead(lead.id, 'cafe');
    const v1 = service.buildAndSaveVersion({ leadId: lead.id, ...spec });
    const v2 = service.buildAndSaveVersion({ leadId: lead.id, ...spec, colorPreset: 'terracotta' });
    const v3 = service.buildAndSaveVersion({ leadId: lead.id, ...spec, colorPreset: 'coastal' });

    assert.equal(v1.version, 1);
    assert.equal(v2.version, 2);
    assert.equal(v3.version, 3);
    assert.deepEqual(
      prototypes.listForLead(lead.id).map((p) => p.version),
      [3, 2, 1],
    );

    const exported = service.exportZip(v2.id);
    assert.equal(exported.filename, 'banyan-roasters-v2.zip');
    assert.deepEqual(listZipEntryNames(exported.buffer), [
      'index.html',
      'styles.css',
      'script.js',
      'robots.txt',
    ]);
  } finally {
    db.close();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('NetlifyHostingProvider uses POST deploy, cleans up on failure, and never leaks token', async () => {
  const tempRoot = makeTempDir('groot-hosting-');
  const db = openDatabase(':memory:');
  try {
    runMigrations(db, migrationsDir);
    const configPath = path.join(tempRoot, 'hosting.config.json');
    const store = new HostingConfigStore(configPath);
    const fakeToken = 'nfp_SECRETTOKEN_987654321_XYZ9';

    assert.equal(store.getPublicStatus().configured, false);
    const status = store.setNetlifyToken(fakeToken);
    assert.equal(status.configured, true);
    assert.equal(status.tokenLastFour, 'XYZ9');
    assert.ok(!JSON.stringify(status).includes(fakeToken));

    // Confirm token never lands anywhere in SQLite.
    const dbDump = db
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((row) => JSON.stringify(row))
      .join('\n');
    assert.ok(!dbDump.includes(fakeToken));

    assert.equal(redactSecret(`Failed with ${fakeToken}`, fakeToken), 'Failed with [redacted]');

    const calls: Array<{ url: string; method: string; contentType: string | null }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';
      const headers = new Headers(init?.headers);
      assert.equal(headers.get('Authorization'), `Bearer ${fakeToken}`);
      calls.push({ url, method, contentType: headers.get('Content-Type') });

      if (url.endsWith('/sites') && method === 'POST') {
        return new Response(
          JSON.stringify({ id: 'site-123', ssl_url: 'https://groot-abc.netlify.app' }),
          { status: 201 },
        );
      }
      if (url.endsWith('/sites/site-123/deploys') && method === 'POST') {
        return new Response(
          JSON.stringify({ ssl_url: 'https://groot-abc.netlify.app' }),
          { status: 200 },
        );
      }
      if (url.endsWith('/sites/site-123') && method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      return new Response('not found', { status: 404 });
    };

    const provider = new NetlifyHostingProvider({
      configStore: store,
      fetchImpl: mockFetch,
    });
    const published = await provider.publishStaticSite({
      siteName: 'groot-abc',
      zipBuffer: Buffer.from([0x50, 0x4b, 0x03, 0x04]),
    });
    assert.equal(published.siteId, 'site-123');
    assert.equal(published.url, 'https://groot-abc.netlify.app');
    assert.deepEqual(calls, [
      { url: 'https://api.netlify.com/api/v1/sites', method: 'POST', contentType: 'application/json' },
      { url: 'https://api.netlify.com/api/v1/sites/site-123/deploys', method: 'POST', contentType: 'application/zip' },
    ]);

    // Network error echoes token -> must be redacted.
    const leakingFetch: typeof fetch = async () => {
      throw new Error(`socket failed for token ${fakeToken}`);
    };
    const failingProvider = new NetlifyHostingProvider({
      configStore: store,
      fetchImpl: leakingFetch,
    });
    await assert.rejects(
      () => failingProvider.deleteSite('site-123'),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.ok(!err.message.includes(fakeToken));
        assert.ok(err.message.includes('[redacted]'));
        return true;
      },
    );

    // Failed deploy triggers best-effort DELETE cleanup.
    const cleanupCalls: string[] = [];
    const deployFailFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';
      cleanupCalls.push(`${method} ${url}`);
      if (url.endsWith('/sites') && method === 'POST') {
        return new Response(JSON.stringify({ id: 'site-cleanup' }), { status: 201 });
      }
      if (url.includes('/deploys') && method === 'POST') {
        return new Response('boom', { status: 500 });
      }
      return new Response(null, { status: 204 });
    };
    const cleanupProvider = new NetlifyHostingProvider({
      configStore: store,
      fetchImpl: deployFailFetch,
    });
    await assert.rejects(() =>
      cleanupProvider.publishStaticSite({
        siteName: 'groot-fail',
        zipBuffer: Buffer.from([1, 2, 3]),
      }),
    );
    assert.deepEqual(cleanupCalls, [
      'POST https://api.netlify.com/api/v1/sites',
      'POST https://api.netlify.com/api/v1/sites/site-cleanup/deploys',
      'DELETE https://api.netlify.com/api/v1/sites/site-cleanup',
    ]);

    store.clearNetlifyToken();
    assert.equal(store.getPublicStatus().configured, false);
  } finally {
    db.close();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('expiry, revoke, and send-preview approval flow move stage and schedule 2-day follow-up', async () => {
  const tempRoot = makeTempDir('groot-proto-flow-');
  const db = openDatabase(':memory:');
  try {
    runMigrations(db, migrationsDir);
    const leads = new LeadRepository(db);
    const templates = new TemplateRepository(db);
    const messages = new MessageRepository(db);
    const pipeline = new PipelineRepository(db);
    const followUps = new FollowUpRepository(db);
    const prototypes = new PrototypeRepository(db);

    const deletedSites: string[] = [];
    let siteCounter = 0;
    const fakeHosting: HostingProvider = {
      id: 'netlify',
      label: 'Netlify',
      isConfigured: () => true,
      publishStaticSite: async ({ siteName }) => {
        siteCounter += 1;
        return {
          siteId: `remote-${siteCounter}`,
          url: `https://${siteName}.netlify.app`,
        };
      },
      deleteSite: async (siteId) => {
        deletedSites.push(siteId);
      },
    };

    const prototypeService = new PrototypeService({
      prototypesRoot: tempRoot,
      leads,
      prototypes,
      hosting: fakeHosting,
    });
    const outreach = new OutreachService({
      leads,
      templates,
      messages,
      pipeline,
      followUps,
    });

    const lead = leads.create({
      name: 'Harbor Inn',
      category: 'Hotel',
      area: 'Kochi',
      whatsapp: '+91 98765 55443',
      websiteStatus: 'no_website',
    });
    pipeline.setStageManual(lead.id, 'interested');

    const v1 = prototypeService.buildAndSaveVersion({
      leadId: lead.id,
      ...prototypeService.getDefaultSpecForLead(lead.id, 'hotel'),
    });

    const startTime = new Date('2026-12-01T10:00:00.000Z');
    const link1 = await prototypeService.publishPreview({
      prototypeId: v1.id,
      expiryDays: 7,
      now: startTime,
    });
    assert.equal(link1.status, 'active');
    assert.match(link1.siteName, /^groot-[0-9a-f]{20}$/);

    // Not expired yet at +6 days.
    const checkEarly = await prototypeService.checkExpiredLinks(
      new Date('2026-12-07T09:59:59.000Z'),
    );
    assert.equal(checkEarly.expiredCount, 0);
    assert.deepEqual(deletedSites, []);

    // Compose send-preview draft with a non-preview template lacking {preview_link}; URL is auto-appended.
    const regularWa = templates.list('whatsapp').find((tpl) => tpl.category !== 'preview');
    assert.ok(regularWa);
    const composed = outreach.composeDrafts({
      leadIds: [lead.id],
      templateId: regularWa.id,
      channel: 'whatsapp',
      previewLinkId: link1.id,
      previewUrl: link1.url,
    });
    const draft = composed.created[0];
    assert.equal(draft.previewLinkId, link1.id);
    assert.ok(draft.body.includes(link1.url));

    // Step 3 approval gate still blocks unapproved preview send.
    assert.throws(() => outreach.prepareSend({ messageId: draft.id }), MessageStateError);
    assert.throws(() => outreach.confirmSent({ messageId: draft.id }), MessageStateError);

    // Approve and confirm sent -> moves to prototype_sent + creates 2-day follow-up.
    messages.approve(draft.id);
    const sent = outreach.confirmSent({ messageId: draft.id });
    assert.equal(sent.message.deliveryStatus, 'sent');
    assert.equal(leads.getById(lead.id)?.stage, 'prototype_sent');

    const leadFollowUps = followUps.listForLead(lead.id);
    assert.equal(leadFollowUps.length, 1);
    const expectedDue = addDaysToDateKey(
      getLocalDateKey(new Date(sent.message.sentAt ?? Date.now())),
      2,
    );
    assert.equal(leadFollowUps[0].dueAt, expectedDue);
    assert.equal(leadFollowUps[0].reason, 'Check the preview feedback');

    // Expiry deletes the remote site and flips status to expired.
    const checkAfter = await prototypeService.checkExpiredLinks(
      new Date('2026-12-08T10:00:01.000Z'),
    );
    assert.equal(checkAfter.expiredCount, 1);
    assert.equal(checkAfter.deletedRemoteCount, 1);
    assert.equal(prototypes.getPreviewLinkById(link1.id)?.status, 'expired');
    assert.deepEqual(deletedSites, ['remote-1']);

    // Manual revoke deletes immediately.
    const link2 = await prototypeService.publishPreview({
      prototypeId: v1.id,
      expiryDays: 7,
      now: startTime,
    });
    const revoked = await prototypeService.revokePreviewLink(link2.id);
    assert.equal(revoked.status, 'revoked');
    assert.ok(revoked.revokedAt);
    assert.ok(revoked.deletedRemoteAt);
    assert.deepEqual(deletedSites, ['remote-1', 'remote-2']);
  } finally {
    db.close();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});
