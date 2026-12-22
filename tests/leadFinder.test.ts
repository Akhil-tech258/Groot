import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../server/data/database.ts';
import { DuplicateLeadError, LeadRepository } from '../server/data/leadRepository.ts';
import { runMigrations } from '../server/data/migrate.ts';
import { OpenStreetMapSource } from '../server/data/sources/openStreetMapSource.ts';
import { SearchCacheRepository } from '../server/data/sources/searchCacheRepository.ts';
import { LeadSourceError, type LeadSourceAdapter, type RawLeadCandidate } from '../server/data/sources/types.ts';
import { buildLeadDedupeKey, deduplicateCandidates } from '../server/logic/leadDedupe.ts';
import { LeadFinderService } from '../server/logic/leadFinderService.ts';
import { resolveOsmCategory } from '../server/logic/osmCategories.ts';
import {
  buildOverpassQuery,
  parseOverpassResponse,
  resolveSearchRegion,
} from '../server/logic/osmParser.ts';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(testDir, '..', 'server', 'data', 'migrations');

test('resolveOsmCategory maps aliases, raw key=value tags, and rejects unknown text', () => {
  const restaurant = resolveOsmCategory('restaurants');
  assert.equal(restaurant?.label, 'Restaurant');
  assert.deepEqual(restaurant?.tags, [{ key: 'amenity', value: 'restaurant' }]);

  const salon = resolveOsmCategory('Hair Salon');
  assert.equal(salon?.label, 'Salon');
  assert.ok((salon?.tags.length ?? 0) >= 2);

  const custom = resolveOsmCategory('craft=carpenter');
  assert.equal(custom?.label, 'Carpenter');
  assert.deepEqual(custom?.tags, [{ key: 'craft', value: 'carpenter' }]);

  assert.equal(resolveOsmCategory('unknown random niche'), null);
});

test('resolveSearchRegion uses bbox for compact areas and 8 km radius for huge regions', () => {
  const compact = resolveSearchRegion(
    {
      display_name: 'Indiranagar, Bengaluru',
      lat: '12.9784',
      lon: '77.6408',
      boundingbox: ['12.96', '12.99', '77.62', '77.66'],
    },
    'Indiranagar',
  );
  assert.equal(compact.scopeNote, null);
  assert.equal(compact.filterClause, '(12.96000,77.62000,12.99000,77.66000)');

  const large = resolveSearchRegion(
    {
      display_name: 'Bengaluru, Karnataka',
      lat: '12.9716',
      lon: '77.5946',
      boundingbox: ['12.70', '13.25', '77.35', '77.90'],
    },
    'Bengaluru',
  );
  assert.equal(large.filterClause, '(around:8000,12.97160,77.59460)');
  assert.ok(large.scopeNote?.includes('8 km'));

  const query = buildOverpassQuery([{ key: 'amenity', value: 'cafe' }], compact.filterClause);
  assert.ok(query.includes('[out:json][timeout:25];'));
  assert.ok(query.includes('nwr["amenity"="cafe"]["name"](12.96000,77.62000,12.99000,77.66000);'));
});

test('parseOverpassResponse extracts contacts, normalizes socials, and handles social-only URLs', () => {
  const parsed = parseOverpassResponse(
    {
      elements: [
        {
          type: 'node',
          id: 101,
          lat: 12.3051,
          lon: 76.6551,
          tags: {
            name: 'Banyan Kitchen',
            'addr:housenumber': '12',
            'addr:street': 'MG Road',
            'addr:city': 'Mysuru',
            'contact:phone': '+91 98765 00001',
            'contact:whatsapp': '+91 98765 00001',
            'contact:email': 'hello@banyan.example',
            website: 'banyankitchen.example',
            'contact:instagram': '@banyankitchen',
          },
        },
        {
          type: 'way',
          id: 202,
          center: { lat: 12.31, lon: 76.65 },
          tags: {
            name: 'Copper Cup Cafe',
            'addr:street': 'Kalidasa Road',
            website: 'https://www.instagram.com/coppercup/',
            'contact:facebook': 'coppercupcafe',
          },
        },
        {
          type: 'node',
          id: 303,
          lat: 12.32,
          lon: 76.66,
          tags: {
            amenity: 'restaurant',
          },
        },
      ],
    },
    { categoryLabel: 'Restaurant', areaLabel: 'Mysuru' },
  );

  assert.equal(parsed.reachedLimit, false);
  assert.equal(parsed.candidates.length, 2);

  const first = parsed.candidates[0];
  assert.equal(first.name, 'Banyan Kitchen');
  assert.equal(first.address, '12 MG Road, Mysuru');
  assert.equal(first.phone, '+91 98765 00001');
  assert.equal(first.whatsapp, '+91 98765 00001');
  assert.equal(first.email, 'hello@banyan.example');
  assert.equal(first.website, 'https://banyankitchen.example/');
  assert.equal(first.websiteStatus, 'has_website');
  assert.equal(first.socialLinks.instagram, 'https://instagram.com/banyankitchen');

  const second = parsed.candidates[1];
  assert.equal(second.name, 'Copper Cup Cafe');
  assert.equal(second.website, null);
  assert.equal(second.websiteStatus, 'not_verified');
  assert.equal(second.socialLinks.instagram, 'https://www.instagram.com/coppercup/');
  assert.equal(second.socialLinks.facebook, 'https://facebook.com/coppercupcafe');
});

test('deduplication merges identical name+location entries and preserves distinct branches', () => {
  const keyA = buildLeadDedupeKey({ name: 'Café Aroma!', address: '12, MG Road', area: 'Mysuru' });
  const keyB = buildLeadDedupeKey({ name: 'cafe aroma', address: '12 mg road', area: 'Mysuru' });
  const keyOtherBranch = buildLeadDedupeKey({ name: 'Cafe Aroma', address: '44 VV Mohalla', area: 'Mysuru' });
  assert.equal(keyA, keyB);
  assert.notEqual(keyA, keyOtherBranch);

  const candidates: RawLeadCandidate[] = [
    {
      externalId: 'osm:node/1',
      source: 'OpenStreetMap',
      name: 'Café Aroma',
      category: 'Cafe',
      address: '12 MG Road',
      area: 'Mysuru',
      phone: '+91 90000 11111',
      whatsapp: null,
      email: null,
      website: null,
      websiteStatus: 'not_verified',
      socialLinks: { instagram: 'https://instagram.com/cafearoma' },
      lat: 12.3,
      lon: 76.6,
    },
    {
      externalId: 'osm:way/2',
      source: 'OpenStreetMap',
      name: 'Cafe Aroma',
      category: 'Cafe',
      address: '12, MG Road',
      area: 'Mysuru',
      phone: null,
      whatsapp: null,
      email: 'info@cafearoma.example',
      website: 'https://cafearoma.example',
      websiteStatus: 'has_website',
      socialLinks: { facebook: 'https://facebook.com/cafearoma' },
      lat: 12.3,
      lon: 76.6,
    },
    {
      externalId: 'osm:node/3',
      source: 'OpenStreetMap',
      name: 'Cafe Aroma',
      category: 'Cafe',
      address: '44 VV Mohalla',
      area: 'Mysuru',
      phone: null,
      whatsapp: null,
      email: null,
      website: null,
      websiteStatus: 'not_verified',
      socialLinks: {},
      lat: 12.32,
      lon: 76.62,
    },
  ];
  const merged = deduplicateCandidates(candidates);

  assert.equal(merged.length, 2);
  assert.equal(merged[0].phone, '+91 90000 11111');
  assert.equal(merged[0].email, 'info@cafearoma.example');
  assert.equal(merged[0].website, 'https://cafearoma.example');
  assert.equal(merged[0].websiteStatus, 'has_website');
  assert.equal(merged[0].socialLinks.instagram, 'https://instagram.com/cafearoma');
  assert.equal(merged[0].socialLinks.facebook, 'https://facebook.com/cafearoma');
});

test('LeadFinderService caches results, skips DB duplicates, and supports filtering and exclusions', async () => {
  const db = openDatabase(':memory:');
  try {
    runMigrations(db, migrationsDir);
    const repo = new LeadRepository(db);
    const cache = new SearchCacheRepository(db);

    let callCount = 0;
    const stubSource: LeadSourceAdapter = {
      id: 'stub-source',
      label: 'OpenStreetMap',
      async search(query) {
        callCount += 1;
        return {
          source: 'OpenStreetMap',
          query,
          resolvedArea: 'Mysuru, Karnataka',
          searchScopeNote: null,
          fromCache: false,
          fetchedAt: '2026-12-20T12:00:00.000Z',
          candidates: [
            {
              externalId: 'osm:node/1',
              source: 'OpenStreetMap',
              name: 'Silk Spice',
              category: 'Restaurant',
              address: '5 Sayyaji Rao Road',
              area: 'Mysuru',
              phone: '+91 91111 22222',
              whatsapp: null,
              email: null,
              website: null,
              websiteStatus: 'not_verified',
              socialLinks: {},
              lat: null,
              lon: null,
            },
            {
              externalId: 'osm:way/2',
              source: 'OpenStreetMap',
              name: 'Silk Spice',
              category: 'Restaurant',
              address: '5, Sayyaji Rao Road',
              area: 'Mysuru',
              phone: null,
              whatsapp: null,
              email: 'contact@silkspice.example',
              website: null,
              websiteStatus: 'not_verified',
              socialLinks: {},
              lat: null,
              lon: null,
            },
          ],
        };
      },
    };

    const finder = new LeadFinderService({ source: stubSource, cache, leads: repo });
    const first = await finder.searchAndSave({ category: 'Restaurant', area: 'Mysuru' });
    assert.equal(callCount, 1);
    assert.equal(first.fromCache, false);
    assert.equal(first.totalFound, 1);
    assert.equal(first.leadsAdded, 1);
    assert.equal(first.duplicatesSkipped, 1);

    // Second identical search serves from cache without calling the upstream adapter.
    const second = await finder.searchAndSave({ category: 'restaurant', area: 'mysuru' });
    assert.equal(callCount, 1);
    assert.equal(second.fromCache, true);
    assert.equal(second.leadsAdded, 0);
    assert.equal(second.duplicatesSkipped, 1);

    // Manual duplicate with same name+address throws DuplicateLeadError.
    assert.throws(
      () =>
        repo.create({
          name: 'silk spice',
          category: 'Restaurant',
          address: '5 Sayyaji Rao Road',
          area: 'Mysuru',
          source: 'Manual',
        }),
      DuplicateLeadError,
    );

    const [saved] = repo.list();
    assert.equal(saved.email, 'contact@silkspice.example');
    assert.equal(saved.phone, '+91 91111 22222');

    // Update status to no_website and verify filtering.
    repo.update(saved.id, { websiteStatus: 'no_website' });
    assert.equal(repo.list({ websiteStatus: 'no_website' }).length, 1);
    assert.equal(repo.list({ websiteStatus: 'has_website' }).length, 0);

    // Bulk exclude hides lead from default list but keeps it visible when requested.
    repo.setExcludedBulk([saved.id], true);
    assert.equal(repo.list().length, 0);
    assert.equal(repo.list({ includeExcluded: true }).length, 1);
  } finally {
    db.close();
  }
});

test('OpenStreetMapSource serializes calls, sets User-Agent, and surfaces 429 rate limits cleanly', async () => {
  let inFlight = 0;
  let maxInFlight = 0;
  const userAgents: string[] = [];

  const mockFetch: typeof fetch = async (input, init) => {
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    const headers = new Headers(init?.headers);
    userAgents.push(headers.get('user-agent') ?? '');
    const url = typeof input === 'string' ? input : input.toString();

    await new Promise((resolve) => setTimeout(resolve, 15));
    try {
      if (url.includes('/search')) {
        if (url.includes('ratelimit')) {
          return new Response('', { status: 429 });
        }
        return new Response(
          JSON.stringify([
            {
              display_name: 'Mysuru, India',
              lat: '12.2958',
              lon: '76.6394',
              boundingbox: ['12.26', '12.34', '76.60', '76.69'],
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ elements: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    } finally {
      inFlight -= 1;
    }
  };

  const source = new OpenStreetMapSource({
    fetchImpl: mockFetch,
    minRequestSpacingMs: 0,
    sleepImpl: async () => undefined,
  });

  const [res1, res2] = await Promise.all([
    source.search({ category: 'cafe', area: 'Mysuru' }),
    source.search({ category: 'hotel', area: 'Mysuru' }),
  ]);

  assert.equal(maxInFlight, 1);
  assert.equal(res1.source, 'OpenStreetMap');
  assert.equal(res2.source, 'OpenStreetMap');
  assert.ok(userAgents.every((ua) => ua.includes('GrootLeadFinder')));

  await assert.rejects(
    () => source.search({ category: 'cafe', area: 'ratelimit' }),
    (error: unknown) =>
      error instanceof LeadSourceError && error.kind === 'rate_limited' && error.httpStatus === 429,
  );
});
