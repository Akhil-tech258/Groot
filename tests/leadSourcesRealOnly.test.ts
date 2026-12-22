import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../server/data/database.ts';
import { LeadFinderSettingsRepository } from '../server/data/leadFinderSettingsRepository.ts';
import { LeadRepository } from '../server/data/leadRepository.ts';
import { MessageRepository, MessageStateError } from '../server/data/messageRepository.ts';
import { runMigrations } from '../server/data/migrate.ts';
import { PipelineRepository } from '../server/data/pipelineRepository.ts';
import { GoogleMapsSource } from '../server/data/sources/googleMapsSource.ts';
import { GOOGLE_MAPS_LIMITS } from '../server/data/sources/googleMapsSelectors.ts';
import {
  buildSearchCacheKey,
  SearchCacheRepository,
} from '../server/data/sources/searchCacheRepository.ts';
import { LeadSourceError, type LeadSourceAdapter } from '../server/data/sources/types.ts';
import { TemplateRepository } from '../server/data/templateRepository.ts';
import {
  detectGoogleBlock,
  parseGoogleMapsFixtureHtml,
} from '../server/logic/googleMapsParser.ts';
import { LeadFinderService } from '../server/logic/leadFinderService.ts';
import { OutreachService } from '../server/logic/outreachService.ts';
import { fillTemplatePlaceholders } from '../server/logic/outreachTemplates.ts';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(testDir, '..');
const migrationsDir = path.join(rootDir, 'server', 'data', 'migrations');

test('no-fabrication guard: lead source code has zero randomness or synthesized data', () => {
  const sourceFiles = [
    path.join(rootDir, 'server', 'data', 'sources', 'types.ts'),
    path.join(rootDir, 'server', 'data', 'sources', 'openStreetMapSource.ts'),
    path.join(rootDir, 'server', 'data', 'sources', 'googleMapsSource.ts'),
    path.join(rootDir, 'server', 'data', 'sources', 'googleMapsSelectors.ts'),
    path.join(rootDir, 'server', 'data', 'sources', 'searchCacheRepository.ts'),
    path.join(rootDir, 'server', 'logic', 'googleMapsParser.ts'),
    path.join(rootDir, 'server', 'logic', 'osmParser.ts'),
    path.join(rootDir, 'server', 'logic', 'osmCategories.ts'),
    path.join(rootDir, 'server', 'logic', 'leadFinderService.ts'),
    path.join(rootDir, 'server', 'logic', 'leadDedupe.ts'),
  ];

  const forbiddenPatterns: Array<[string, RegExp]> = [
    ['Math.random', /Math\.random/],
    ['crypto random', /crypto\.random(Int|Bytes|UUID)/],
    ['generate_synthesized', /generate_synthesized/i],
    ['CATEGORY_NAMES', /CATEGORY_NAMES/],
    ['CITY_STREETS', /CITY_STREETS/],
    ['scrape_http_places', /scrape_http_places/i],
    ['default rating 4.5', /\?\?\s*4\.5|\|\|\s*4\.5|defaultRating/i],
    ['stock photo domain', /unsplash\.com|pexels\.com/i],
    ['fake or mock lead', /\b(fakeLead|mockLead|synthesizedLead)\b/i],
  ];

  for (const filePath of sourceFiles) {
    const content = fs.readFileSync(filePath, 'utf8');
    for (const [label, pattern] of forbiddenPatterns) {
      assert.ok(
        !pattern.test(content),
        `No-fabrication rule violated (${label}) in ${path.relative(rootDir, filePath)}`,
      );
    }
  }
});

test('parses Google Maps fixture HTML honestly, keeping missing fields empty and detecting blocks', () => {
  const fixturePath = path.join(testDir, 'fixtures', 'google_maps_sample.html');
  const html = fs.readFileSync(fixturePath, 'utf8');
  const parsed = parseGoogleMapsFixtureHtml(html, { category: 'Cafe', area: 'Tirupati' });
  assert.equal(parsed.length, 3);

  const saffron = parsed[0];
  assert.equal(saffron.name, 'Saffron Cafe');
  assert.equal(saffron.website, 'https://saffroncafe.example/');
  assert.equal(saffron.websiteStatus, 'has_website');
  assert.equal(saffron.rating, 4.6);
  assert.equal(saffron.reviewCount, 1234);
  assert.equal(saffron.openingHours, 'Open daily 08:00 to 22:00');
  assert.equal(saffron.phone, '+91 98450 79479');

  const mess = parsed[1];
  assert.equal(mess.name, 'Sri Balaji Mess');
  assert.equal(mess.website, null);
  assert.equal(mess.websiteStatus, 'no_website');
  assert.equal(mess.rating, null);
  assert.equal(mess.reviewCount, null);
  assert.equal(mess.openingHours, null);
  assert.equal(mess.phone, '0877-2234567');

  const unverified = parsed[2];
  assert.equal(unverified.website, null);
  assert.equal(unverified.websiteStatus, 'not_verified');

  assert.equal(
    detectGoogleBlock({ url: 'https://www.google.com/sorry/index?continue=...', bodyText: '' }),
    true,
  );
  assert.equal(
    detectGoogleBlock({
      url: 'https://www.google.com/maps/search/cafe',
      bodyText: 'Our systems have detected unusual traffic from your computer network.',
    }),
    true,
  );
  assert.equal(
    detectGoogleBlock({
      url: 'https://www.google.com/maps/search/cafe',
      bodyText: 'Showing cafes in Tirupati',
    }),
    false,
  );
});

test('Google Maps stays off by default, caches for 24h, handles partial/blocked searches, filters websites, and merges across sources', async () => {
  const db = openDatabase(':memory:');
  try {
    runMigrations(db, migrationsDir);
    const settings = new LeadFinderSettingsRepository(db);
    assert.equal(settings.get().googleMapsEnabled, false);
    assert.equal(settings.get().googleMapsHeadless, false);
    assert.equal(settings.get().defaultCountryCode, '91');

    const gmapsReal = new GoogleMapsSource({ settings });
    await assert.rejects(
      () => gmapsReal.search({ category: 'Cafe', area: 'Tirupati' }),
      (err: unknown) => err instanceof LeadSourceError && err.kind === 'source_disabled',
    );

    const leads = new LeadRepository(db, {
      getDefaultCountryCode: () => settings.get().defaultCountryCode,
    });
    const cache = new SearchCacheRepository(db);

    const osmStub: LeadSourceAdapter = {
      id: 'openstreetmap',
      label: 'OpenStreetMap',
      search: async () => ({
        source: 'OpenStreetMap',
        query: { category: 'Restaurant', area: 'Tirupati' },
        resolvedArea: 'Tirupati',
        searchScopeNote: null,
        candidates: [
          {
            externalId: 'osm:node/1',
            source: 'OpenStreetMap',
            name: 'Sri Balaji Mess',
            category: 'Restaurant',
            address: null,
            area: 'Tirupati',
            phone: null,
            whatsapp: null,
            email: 'balaji@example.com',
            website: null,
            websiteStatus: 'not_verified',
            socialLinks: { instagram: 'https://instagram.com/balajimess' },
            lat: 13.6288,
            lon: 79.4192,
          },
          {
            externalId: 'osm:node/2',
            source: 'OpenStreetMap',
            name: 'Web Ready Diner',
            category: 'Restaurant',
            address: '10 Main Rd',
            area: 'Tirupati',
            phone: '+91 98450 79479',
            whatsapp: null,
            email: null,
            website: 'https://webready.example/',
            websiteStatus: 'has_website',
            socialLinks: {},
            lat: null,
            lon: null,
          },
        ],
        fromCache: false,
        fetchedAt: '2026-12-22T04:00:00.000Z',
      }),
    };

    let gmapsCalls = 0;
    const gmapsPartialStub: LeadSourceAdapter = {
      id: 'google_maps',
      label: 'Google Maps (unofficial)',
      cacheTtlMs: GOOGLE_MAPS_LIMITS.cacheTtlMs,
      search: async () => {
        gmapsCalls += 1;
        return {
          source: 'Google Maps (unofficial)',
          query: { category: 'Restaurant', area: 'Tirupati' },
          resolvedArea: 'Tirupati',
          searchScopeNote: null,
          partial: gmapsCalls === 1,
          warningMessage: gmapsCalls === 1 ? 'Google blocked this search partway through.' : null,
          candidates: [
            {
              externalId: 'gmaps:0x2',
              source: 'Google Maps (unofficial)',
              name: 'Sri Balaji Mess',
              category: 'Restaurant',
              address: '45 Tilak Rd, Tirupati',
              area: 'Tirupati',
              phone: '0877-2234567',
              whatsapp: null,
              email: null,
              website: null,
              websiteStatus: 'no_website',
              socialLinks: {},
              openingHours: '07:00 to 22:00',
              rating: 4.4,
              reviewCount: 312,
              lat: null,
              lon: null,
            },
          ],
          fromCache: false,
          fetchedAt: '2026-12-22T04:05:00.000Z',
        };
      },
    };

    const finder = new LeadFinderService({
      sources: [osmStub, gmapsPartialStub],
      defaultSourceId: 'openstreetmap',
      cache,
      leads,
    });

    // 1. OSM search with onlyNoWebsite = true skips Web Ready Diner and keeps Not verified Sri Balaji Mess.
    const osmRes = await finder.searchAndSave({
      sourceId: 'openstreetmap',
      category: 'Restaurant',
      area: 'Tirupati',
      onlyNoWebsite: true,
    });
    assert.equal(osmRes.totalFound, 2);
    assert.equal(osmRes.skippedHasWebsite, 1);
    assert.equal(osmRes.leadsAdded, 1);
    assert.equal(leads.countSummary().noWebsite, 0);
    assert.equal(leads.countSummary().notVerified, 1);

    // 2. Partial blocked Google Maps search merges real fields into Sri Balaji Mess and does NOT cache partial result.
    const gmPartial = await finder.searchAndSave({
      sourceId: 'google_maps',
      category: 'Restaurant',
      area: 'Tirupati',
      onlyNoWebsite: true,
    });
    assert.equal(gmPartial.partial, true);
    assert.equal(gmPartial.leadsMerged, 1);
    assert.equal(leads.list().length, 1);

    const merged = leads.list()[0];
    assert.equal(merged.email, 'balaji@example.com'); // kept from OSM
    assert.equal(merged.socialLinks.instagram, 'https://instagram.com/balajimess'); // kept from OSM
    assert.equal(merged.phoneRaw, '0877-2234567'); // added from Google Maps
    assert.equal(merged.phoneNormalized, '918772234567');
    assert.equal(merged.phoneType, 'landline');
    assert.equal(merged.openingHours, '07:00 to 22:00');
    assert.equal(merged.rating, 4.4);
    assert.equal(merged.reviewCount, 312);
    assert.equal(merged.websiteStatus, 'no_website');
    assert.deepEqual(merged.sources, ['OpenStreetMap', 'Google Maps (unofficial)']);

    // Partial result was not cached, so next call fetches cleanly and caches for 24h.
    const gmComplete = await finder.searchAndSave({
      sourceId: 'google_maps',
      category: 'Restaurant',
      area: 'Tirupati',
      onlyNoWebsite: true,
    });
    assert.equal(gmComplete.fromCache, false);
    assert.equal(gmapsCalls, 2);
    const gmCached = await finder.searchAndSave({
      sourceId: 'google_maps',
      category: 'Restaurant',
      area: 'Tirupati',
      onlyNoWebsite: true,
    });
    assert.equal(gmCached.fromCache, true);
    assert.equal(gmapsCalls, 2);

    const cacheKey = buildSearchCacheKey('google_maps', 'Restaurant', 'Tirupati');
    const cachedRecord = cache.getFresh(cacheKey);
    assert.ok(cachedRecord);
    const ttlDiff = Date.parse(cachedRecord.expiresAt) - Date.parse(cachedRecord.fetchedAt);
    assert.ok(ttlDiff > 23 * 60 * 60 * 1000 && ttlDiff <= 25 * 60 * 60 * 1000);
  } finally {
    db.close();
  }
});

test('missing {rating} and {reviews} placeholders stay unfilled and block approval', () => {
  const db = openDatabase(':memory:');
  try {
    runMigrations(db, migrationsDir);
    const leads = new LeadRepository(db);
    const templates = new TemplateRepository(db);
    const messages = new MessageRepository(db);
    const pipeline = new PipelineRepository(db);
    const outreach = new OutreachService({ leads, templates, messages, pipeline });

    const withRating = fillTemplatePlaceholders('Loved your {rating} rating ({reviews} reviews).', {
      name: 'Cafe A',
      category: 'Cafe',
      websiteStatus: 'no_website',
      rating: 4.7,
      reviewCount: 89,
    });
    assert.equal(withRating.text, 'Loved your 4.7 rating (89 reviews).');
    assert.deepEqual(withRating.missingPlaceholders, []);

    const withoutRating = fillTemplatePlaceholders('Loved your {rating} rating ({reviews} reviews).', {
      name: 'Cafe B',
      category: 'Cafe',
      websiteStatus: 'not_verified',
      rating: null,
      reviewCount: null,
    });
    assert.equal(withoutRating.text, 'Loved your {rating} rating ({reviews} reviews).');
    assert.deepEqual(withoutRating.missingPlaceholders.sort(), ['{rating}', '{reviews}']);

    const leadNoRating = leads.create({
      name: 'Cafe B',
      category: 'Cafe',
      whatsapp: '+91 98450 79479',
      websiteStatus: 'no_website',
      rating: null,
      reviewCount: null,
    });
    const tpl = templates.create({
      name: 'Google rating pitch',
      channel: 'whatsapp',
      body: 'Hi {business_name}, saw your {rating} rating ({reviews} reviews).',
    });

    const composed = outreach.composeDrafts({
      leadIds: [leadNoRating.id],
      templateId: tpl.id,
      channel: 'whatsapp',
    });
    const draft = composed.created[0];
    assert.ok(draft.body.includes('{rating}'));
    assert.deepEqual(draft.missingPlaceholders.sort(), ['{rating}', '{reviews}']);

    // Approval must fail while unreplaced {rating} / {reviews} remain.
    assert.throws(() => messages.approve(draft.id), MessageStateError);

    // Removing them allows owner approval.
    messages.updateDraft(draft.id, { body: 'Hi Cafe B, quick website idea for you.' });
    const approved = messages.approve(draft.id);
    assert.equal(approved.approvalStatus, 'approved');
    assert.deepEqual(approved.missingPlaceholders, []);
  } finally {
    db.close();
  }
});
