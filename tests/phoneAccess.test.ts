import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createRequestHandler } from '../server/api/router.ts';
import { CallRepository } from '../server/data/callRepository.ts';
import { openDatabase } from '../server/data/database.ts';
import { FollowUpRepository } from '../server/data/followUpRepository.ts';
import { HostingConfigStore } from '../server/data/hostingConfigStore.ts';
import { LeadFinderSettingsRepository } from '../server/data/leadFinderSettingsRepository.ts';
import { LeadRepository } from '../server/data/leadRepository.ts';
import { MessageRepository } from '../server/data/messageRepository.ts';
import { runMigrations } from '../server/data/migrate.ts';
import { OwnerProfileRepository } from '../server/data/ownerProfileRepository.ts';
import {
  PAIRING_CODE_TTL_MS,
  PAIRING_LOCKOUT_MS,
  PairingError,
  PhoneAccessRepository,
} from '../server/data/phoneAccessRepository.ts';
import { PipelineRepository } from '../server/data/pipelineRepository.ts';
import { ProposalRepository } from '../server/data/proposalRepository.ts';
import { PrototypeRepository } from '../server/data/prototypeRepository.ts';
import { TemplateRepository } from '../server/data/templateRepository.ts';
import { SearchCacheRepository } from '../server/data/sources/searchCacheRepository.ts';
import { getDashboardSummary } from '../server/logic/dashboardService.ts';
import { getHealthSnapshot } from '../server/logic/healthService.ts';
import { LeadFinderService } from '../server/logic/leadFinderService.ts';
import { OutreachService } from '../server/logic/outreachService.ts';
import { hashSecret, isPrivateIpv4, isRequestOriginAllowed } from '../server/logic/phoneAuth.ts';
import { ProposalService } from '../server/logic/proposalService.ts';
import { PrototypeService } from '../server/logic/prototypeService.ts';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(testDir, '..', 'server', 'data', 'migrations');

test('phone pairing defaults off, enforces 2-minute expiry, single use, and hashes tokens', () => {
  const db = openDatabase(':memory:');
  try {
    runMigrations(db, migrationsDir);
    const phone = new PhoneAccessRepository(db);
    assert.equal(phone.getSettings().enabled, false);

    // Cannot generate or pair while phone connection is off.
    assert.throws(() => phone.createPairingCode(), PairingError);
    assert.throws(() => phone.pairWithCode('123456', 'Phone'), PairingError);

    phone.setEnabled(true);
    const t0 = new Date('2026-12-21T10:00:00.000Z');
    const codeA = phone.createPairingCode(t0);
    assert.match(codeA.code, /^\d{6}$/);

    // Expired code fails.
    assert.throws(
      () => phone.pairWithCode(codeA.code, 'Phone', new Date(t0.getTime() + PAIRING_CODE_TTL_MS + 1000)),
      PairingError,
    );

    // Valid code pairs once and stores only SHA-256 hash of token.
    const t1 = new Date('2026-12-21T10:05:00.000Z');
    const codeB = phone.createPairingCode(t1);
    const paired = phone.pairWithCode(codeB.code, 'Pixel 8', new Date(t1.getTime() + 30_000));
    assert.ok(paired.token.length >= 40);
    assert.equal(paired.device.name, 'Pixel 8');

    const storedRow = db
      .prepare('SELECT token_sha256 FROM paired_devices WHERE id = ?')
      .get(paired.device.id) as { token_sha256: string };
    assert.equal(storedRow.token_sha256, hashSecret(paired.token));
    assert.notEqual(storedRow.token_sha256, paired.token);

    // Reusing the same code fails immediately.
    assert.throws(
      () => phone.pairWithCode(codeB.code, 'Second Phone', new Date(t1.getTime() + 35_000)),
      PairingError,
    );

    // Revoke takes effect immediately.
    assert.ok(phone.authenticateToken(paired.token));
    phone.revokeDevice(paired.device.id);
    assert.equal(phone.authenticateToken(paired.token), null);
  } finally {
    db.close();
  }
});

test('wrong pairing codes lock out after 5 attempts and unlock after 5 minutes', () => {
  const db = openDatabase(':memory:');
  try {
    runMigrations(db, migrationsDir);
    const phone = new PhoneAccessRepository(db);
    phone.setEnabled(true);

    const t0 = new Date('2026-12-21T11:00:00.000Z');
    const { code } = phone.createPairingCode(t0);

    for (let i = 0; i < 4; i += 1) {
      assert.throws(
        () => phone.pairWithCode('000000', 'Guess', new Date(t0.getTime() + i * 1000)),
        (err: unknown) => err instanceof PairingError && err.httpStatus === 401,
      );
    }

    // 5th wrong attempt triggers 429 lockout.
    assert.throws(
      () => phone.pairWithCode('000000', 'Guess', new Date(t0.getTime() + 5000)),
      (err: unknown) => err instanceof PairingError && err.httpStatus === 429 && err.code === 'PAIRING_LOCKED',
    );

    // Even the real code is blocked while locked.
    assert.throws(
      () => phone.pairWithCode(code, 'Real Phone', new Date(t0.getTime() + 60_000)),
      (err: unknown) => err instanceof PairingError && err.httpStatus === 429,
    );

    // After lockout elapses, pairing with a fresh code succeeds.
    const afterLock = new Date(t0.getTime() + PAIRING_LOCKOUT_MS + 10_000);
    const fresh = phone.createPairingCode(afterLock);
    const ok = phone.pairWithCode(fresh.code, 'Real Phone', new Date(afterLock.getTime() + 5000));
    assert.ok(ok.token);
  } finally {
    db.close();
  }
});

test('LAN router requires valid token on protected routes, blocks origins, admin routes, revoke, and off mode', async () => {
  const db = openDatabase(':memory:');
  let server: http.Server | null = null;
  try {
    const migrations = runMigrations(db, migrationsDir);
    const leads = new LeadRepository(db);
    const templates = new TemplateRepository(db);
    const messages = new MessageRepository(db);
    const pipeline = new PipelineRepository(db);
    const followUps = new FollowUpRepository(db);
    const calls = new CallRepository(db);
    const phoneAccess = new PhoneAccessRepository(db);
    const leadFinderSettings = new LeadFinderSettingsRepository(db);
    const ownerProfile = new OwnerProfileRepository(db);
    const proposals = new ProposalRepository(db);
    const proposalService = new ProposalService({
      proposalsRoot: path.join(testDir, '.nonexistent-proposals'),
      proposals,
      pipeline,
      ownerProfile,
      followUps,
    });
    const prototypes = new PrototypeRepository(db);
    const hostingConfig = new HostingConfigStore(path.join(testDir, '.nonexistent-hosting.json'));
    const prototypeService = new PrototypeService({
      prototypesRoot: path.join(testDir, '.nonexistent-prototypes'),
      leads,
      prototypes,
      hosting: {
        id: 'netlify',
        label: 'Netlify',
        isConfigured: () => false,
        publishStaticSite: async () => {
          throw new Error('Disabled in test');
        },
        deleteSite: async () => {},
      },
    });
    const cache = new SearchCacheRepository(db);
    const outreach = new OutreachService({ leads, templates, messages, pipeline });
    const leadFinder = new LeadFinderService({
      source: {
        id: 'stub',
        label: 'OpenStreetMap',
        async search(query) {
          return {
            source: 'OpenStreetMap',
            query,
            resolvedArea: 'Mysuru',
            searchScopeNote: null,
            candidates: [],
            fromCache: false,
            fetchedAt: new Date().toISOString(),
          };
        },
      },
      cache,
      leads,
    });

    const allowedOrigins = new Set<string>();
    const handler = createRequestHandler({
      staticDir: path.join(testDir, '..', 'dist'),
      getHealth: () => getHealthSnapshot(db, migrations),
      leads,
      leadFinder,
      leadFinderSettings,
      templates,
      messages,
      outreach,
      pipeline,
      followUps,
      calls,
      phoneAccess,
      prototypes,
      prototypeService,
      hostingConfig,
      ownerProfile,
      proposals,
      proposalService,
      getDashboardSummary: ({ todayKey, dayBounds }) =>
        getDashboardSummary({ db, leads, followUps, outreach, todayKey, dayBounds }),
      getLanState: () => ({ running: true, addresses: [], urls: [], error: null }),
      setLanEnabled: async () => ({ running: false, addresses: [], urls: [], error: null }),
      accessMode: 'lan',
      allowedOrigins,
    });

    server = http.createServer(handler);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;
    allowedOrigins.add(base);

    // 1. When Phone connection is OFF, health works, pair fails (403), protected routes return 403.
    assert.equal((await fetch(`${base}/api/health`)).status, 200);
    assert.equal((await fetch(`${base}/api/leads`)).status, 403);
    assert.equal(
      (
        await fetch(`${base}/api/phone/pair`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: base },
          body: JSON.stringify({ code: '123456', deviceName: 'Test' }),
        })
      ).status,
      403,
    );

    // 2. Turn Phone connection ON. Without token, EVERY protected API route returns 401.
    phoneAccess.setEnabled(true);
    const protectedGetRoutes = [
      '/api/dashboard/summary',
      '/api/leads',
      '/api/leads/categories',
      '/api/pipeline',
      '/api/templates',
      '/api/messages',
      '/api/outreach/status',
      '/api/follow-ups',
      '/api/prototypes/catalog',
      '/api/proposals',
      '/api/proposals/catalog',
    ];
    for (const route of protectedGetRoutes) {
      const res = await fetch(`${base}${route}`);
      assert.equal(res.status, 401, `Expected 401 on ${route}`);
    }

    // 3. Cross-origin request is rejected with 403.
    const badOrigin = await fetch(`${base}/api/health`, {
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(badOrigin.status, 403);

    // 4. Pair a phone over HTTP.
    const { code } = phoneAccess.createPairingCode();
    const pairRes = await fetch(`${base}/api/phone/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: base },
      body: JSON.stringify({ code, deviceName: 'My Phone' }),
    });
    assert.equal(pairRes.status, 201);
    const pairData = (await pairRes.json()) as { token: string; device: { id: string } };
    const authHeaders = { Authorization: `Bearer ${pairData.token}`, Origin: base };

    // 5. With valid token, protected routes work.
    assert.equal((await fetch(`${base}/api/leads`, { headers: authHeaders })).status, 200);
    assert.equal((await fetch(`${base}/api/dashboard/summary`, { headers: authHeaders })).status, 200);

    // 6. Desktop-only admin routes remain forbidden (403) from LAN even with a valid token.
    assert.equal((await fetch(`${base}/api/phone/settings`, { headers: authHeaders })).status, 403);
    assert.equal(
      (await fetch(`${base}/api/phone/pairing-code`, { method: 'POST', headers: authHeaders })).status,
      403,
    );
    assert.equal((await fetch(`${base}/api/hosting/status`, { headers: authHeaders })).status, 403);
    assert.equal(
      (
        await fetch(`${base}/api/hosting/netlify`, {
          method: 'PUT',
          headers: { ...authHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: 'nfp_1234567890123456' }),
        })
      ).status,
      403,
    );
    assert.equal(
      (await fetch(`${base}/api/hosting/netlify`, { method: 'DELETE', headers: authHeaders })).status,
      403,
    );
    assert.equal(
      (await fetch(`${base}/prototype-preview/any-id/index.html`, { headers: authHeaders })).status,
      403,
    );
    assert.equal(
      (
        await fetch(`${base}/api/owner-profile`, {
          method: 'PUT',
          headers: { ...authHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ ownerName: 'Hacker' }),
        })
      ).status,
      403,
    );
    assert.equal(
      (await fetch(`${base}/api/proposals/any-id/pdf`, { headers: authHeaders })).status,
      403,
    );
    assert.equal(
      (
        await fetch(`${base}/api/proposals/any-id/open-pdf-folder`, {
          method: 'POST',
          headers: authHeaders,
        })
      ).status,
      403,
    );
    assert.equal(
      (await fetch(`${base}/proposal-document/any-id`, { headers: authHeaders })).status,
      403,
    );
    assert.equal(
      (
        await fetch(`${base}/api/lead-finder/settings`, {
          method: 'PATCH',
          headers: { ...authHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ googleMapsEnabled: true }),
        })
      ).status,
      403,
    );
    assert.equal((await fetch(`${base}/api/proposals`, { headers: authHeaders })).status, 200);

    // 7. Revoke immediately breaks subsequent phone calls (401).
    phoneAccess.revokeDevice(pairData.device.id);
    assert.equal((await fetch(`${base}/api/leads`, { headers: authHeaders })).status, 401);

    // 8. Turning phone connection off revokes any other active devices too.
    const secondCode = phoneAccess.createPairingCode().code;
    const secondPair = phoneAccess.pairWithCode(secondCode, 'Second Phone');
    phoneAccess.setEnabled(false);
    assert.equal(phoneAccess.authenticateToken(secondPair.token), null);
    assert.equal(
      (
        await fetch(`${base}/api/leads`, {
          headers: { Authorization: `Bearer ${secondPair.token}` },
        })
      ).status,
      403,
    );
  } finally {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    db.close();
  }
});

test('private IPv4 and origin allowlist helpers behave strictly', () => {
  assert.equal(isPrivateIpv4('192.168.1.24'), true);
  assert.equal(isPrivateIpv4('10.0.0.5'), true);
  assert.equal(isPrivateIpv4('172.20.10.2'), true);
  assert.equal(isPrivateIpv4('8.8.8.8'), false);
  assert.equal(isPrivateIpv4('127.0.0.1'), false);

  const allowed = new Set(['http://192.168.1.24:4321']);
  assert.equal(isRequestOriginAllowed({ origin: 'http://192.168.1.24:4321', secFetchSite: 'same-origin', allowedOrigins: allowed }), true);
  assert.equal(isRequestOriginAllowed({ origin: 'http://192.168.1.99:4321', secFetchSite: 'same-origin', allowedOrigins: allowed }), false);
  assert.equal(isRequestOriginAllowed({ origin: undefined, secFetchSite: 'cross-site', allowedOrigins: allowed }), false);
});
