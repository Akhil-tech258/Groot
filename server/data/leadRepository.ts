import crypto from 'node:crypto';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import {
  buildLeadDedupeKey,
  mergeSourcesList,
  sanitizeSocialLinks,
  shouldMergeAcrossSources,
} from '../logic/leadDedupe.ts';
import {
  normalizePhoneNumber,
  type PhoneType,
} from '../logic/phoneNormalizer.ts';
import type { LeadStage } from '../logic/stageRules.ts';
import type {
  LeadListFilters,
  LeadPatchInput,
  LeadRecord,
  LeadWriteInput,
  SocialLinks,
  WebsiteStatus,
} from './leadTypes.ts';

interface LeadRow {
  id: string;
  business_name: string;
  owner_name: string | null;
  category: string;
  city: string | null;
  address: string | null;
  area: string | null;
  phone: string | null;
  phone_raw: string | null;
  phone_normalized: string | null;
  phone_type: PhoneType | null;
  whatsapp: string | null;
  whatsapp_raw: string | null;
  whatsapp_normalized: string | null;
  whatsapp_type: PhoneType | null;
  email: string | null;
  existing_website: string | null;
  website_status: WebsiteStatus;
  social_links_json: string | null;
  opening_hours: string | null;
  rating: number | null;
  review_count: number | null;
  source: string | null;
  sources_json: string | null;
  external_id: string | null;
  lat: number | null;
  lon: number | null;
  found_at: string | null;
  stage: LeadStage;
  notes: string | null;
  excluded: number;
  dedupe_key: string | null;
  created_at: string;
  updated_at: string;
}

export class DuplicateLeadError extends Error {
  readonly existingLeadId: string;

  constructor(existingLeadId: string, message = 'A lead with the same name and location already exists.') {
    super(message);
    this.name = 'DuplicateLeadError';
    this.existingLeadId = existingLeadId;
  }
}

export class LeadNotFoundError extends Error {
  constructor(id: string) {
    super(`Lead not found: ${id}`);
    this.name = 'LeadNotFoundError';
  }
}

function parseSocialLinks(json: string | null): SocialLinks {
  if (!json) {
    return {};
  }
  try {
    const parsed = JSON.parse(json) as SocialLinks;
    return sanitizeSocialLinks(parsed);
  } catch {
    return {};
  }
}

function parseSourcesJson(json: string | null, fallbackSource: string | null): string[] {
  if (json) {
    try {
      const parsed = JSON.parse(json) as unknown;
      if (Array.isArray(parsed)) {
        const cleaned = parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
        if (cleaned.length > 0) {
          return mergeSourcesList(cleaned, []);
        }
      }
    } catch {
      // Fall through to single source string.
    }
  }
  return fallbackSource && fallbackSource.trim() ? [fallbackSource.trim()] : ['Manual'];
}

function cleanOptionalText(value: string | null | undefined): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function cleanRating(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 5) {
    return null;
  }
  return value;
}

function cleanReviewCount(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    return null;
  }
  return value;
}

function mapRow(row: LeadRow): LeadRecord {
  const area = row.area ?? row.city ?? null;
  const sources = parseSourcesJson(row.sources_json, row.source);
  return {
    id: row.id,
    name: row.business_name,
    ownerName: row.owner_name ?? null,
    category: row.category,
    address: row.address,
    area,
    phone: row.phone,
    phoneRaw: row.phone_raw ?? row.phone ?? null,
    phoneNormalized: row.phone_normalized ?? null,
    phoneType: row.phone_type ?? 'unknown',
    whatsapp: row.whatsapp,
    whatsappRaw: row.whatsapp_raw ?? row.whatsapp ?? null,
    whatsappNormalized: row.whatsapp_normalized ?? null,
    whatsappType: row.whatsapp_type ?? 'unknown',
    email: row.email,
    website: row.existing_website,
    websiteStatus: row.website_status,
    socialLinks: parseSocialLinks(row.social_links_json),
    openingHours: row.opening_hours ?? null,
    rating: typeof row.rating === 'number' ? row.rating : null,
    reviewCount: typeof row.review_count === 'number' ? row.review_count : null,
    source: row.source ?? sources.join(', '),
    sources,
    externalId: row.external_id,
    lat: row.lat,
    lon: row.lon,
    foundAt: row.found_at ?? row.created_at,
    stage: row.stage,
    notes: row.notes,
    excluded: row.excluded === 1,
    dedupeKey:
      row.dedupe_key ??
      buildLeadDedupeKey({
        name: row.business_name,
        address: row.address,
        area,
      }),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class LeadRepository {
  private readonly db: DatabaseSync;
  private readonly getDefaultCountryCode: () => string;

  constructor(db: DatabaseSync, options: { getDefaultCountryCode?: () => string } = {}) {
    this.db = db;
    this.getDefaultCountryCode = options.getDefaultCountryCode ?? (() => '91');
  }

  private resolveCountryCode(): string {
    return this.getDefaultCountryCode() || '91';
  }

  list(filters: LeadListFilters = {}): LeadRecord[] {
    const clauses: string[] = [];
    const params: SQLInputValue[] = [];

    if (!filters.includeExcluded) {
      clauses.push('excluded = 0');
    }

    if (filters.websiteStatus) {
      clauses.push('website_status = ?');
      params.push(filters.websiteStatus);
    }

    if (filters.category && filters.category.trim().length > 0) {
      clauses.push('LOWER(category) = LOWER(?)');
      params.push(filters.category.trim());
    }

    if (filters.q && filters.q.trim().length > 0) {
      const pattern = `%${filters.q.trim().toLowerCase()}%`;
      clauses.push(
        `(LOWER(business_name) LIKE ? OR LOWER(COALESCE(address, '')) LIKE ? OR LOWER(COALESCE(area, city, '')) LIKE ? OR LOWER(COALESCE(phone, '')) LIKE ? OR LOWER(COALESCE(phone_normalized, '')) LIKE ? OR LOWER(COALESCE(email, '')) LIKE ? OR LOWER(category) LIKE ?)`,
      );
      params.push(pattern, pattern, pattern, pattern, pattern, pattern, pattern);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db
      .prepare(
        `SELECT * FROM leads ${where} ORDER BY found_at DESC, created_at DESC, business_name ASC`,
      )
      .all(...params) as unknown as LeadRow[];
    return rows.map(mapRow);
  }

  getById(id: string): LeadRecord | null {
    const row = this.db.prepare('SELECT * FROM leads WHERE id = ?').get(id) as
      | LeadRow
      | undefined;
    return row ? mapRow(row) : null;
  }

  getByDedupeKey(dedupeKey: string): LeadRecord | null {
    const row = this.db
      .prepare('SELECT * FROM leads WHERE dedupe_key = ?')
      .get(dedupeKey) as LeadRow | undefined;
    return row ? mapRow(row) : null;
  }

  findMergeMatch(input: { name: string; address?: string | null; area?: string | null }): LeadRecord | null {
    const exactKey = buildLeadDedupeKey(input);
    const exact = this.getByDedupeKey(exactKey);
    if (exact) return exact;

    const candidates = this.db
      .prepare('SELECT * FROM leads')
      .all() as unknown as LeadRow[];
    for (const row of candidates) {
      if (
        shouldMergeAcrossSources(
          { name: row.business_name, address: row.address, area: row.area ?? row.city },
          input,
        )
      ) {
        return mapRow(row);
      }
    }
    return null;
  }

  countSummary(): {
    total: number;
    excluded: number;
    noWebsite: number;
    notVerified: number;
    hasWebsite: number;
    categories: string[];
  } {
    const counts = this.db
      .prepare(
        `SELECT
           SUM(CASE WHEN excluded = 0 THEN 1 ELSE 0 END) AS total,
           SUM(CASE WHEN excluded = 1 THEN 1 ELSE 0 END) AS excluded,
           SUM(CASE WHEN excluded = 0 AND website_status = 'no_website' THEN 1 ELSE 0 END) AS no_website,
           SUM(CASE WHEN excluded = 0 AND website_status = 'not_verified' THEN 1 ELSE 0 END) AS not_verified,
           SUM(CASE WHEN excluded = 0 AND website_status = 'has_website' THEN 1 ELSE 0 END) AS has_website
         FROM leads`,
      )
      .get() as {
      total: number | null;
      excluded: number | null;
      no_website: number | null;
      not_verified: number | null;
      has_website: number | null;
    };

    const categoryRows = this.db
      .prepare(
        `SELECT DISTINCT category FROM leads WHERE TRIM(category) != '' ORDER BY LOWER(category) ASC`,
      )
      .all() as Array<{ category: string }>;

    return {
      total: counts.total ?? 0,
      excluded: counts.excluded ?? 0,
      noWebsite: counts.no_website ?? 0,
      notVerified: counts.not_verified ?? 0,
      hasWebsite: counts.has_website ?? 0,
      categories: categoryRows.map((row) => row.category),
    };
  }

  create(input: LeadWriteInput): LeadRecord {
    const name = input.name.trim();
    const category = input.category.trim();
    if (!name) {
      throw new Error('Business name is required.');
    }
    if (!category) {
      throw new Error('Category is required.');
    }

    const address = cleanOptionalText(input.address);
    const area = cleanOptionalText(input.area);
    const website = cleanOptionalText(input.website);
    const dedupeKey = buildLeadDedupeKey({ name, address, area });

    const existing = this.getByDedupeKey(dedupeKey);
    if (existing) {
      throw new DuplicateLeadError(existing.id);
    }

    const cc = this.resolveCountryCode();
    const phoneInfo = normalizePhoneNumber(cleanOptionalText(input.phone), cc);
    const waInfo = normalizePhoneNumber(cleanOptionalText(input.whatsapp), cc);

    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const foundAt = cleanOptionalText(input.foundAt) ?? now;
    const websiteStatus: WebsiteStatus =
      input.websiteStatus ?? (website ? 'has_website' : 'not_verified');
    const socialLinks = sanitizeSocialLinks(input.socialLinks);
    const primarySource = cleanOptionalText(input.source) ?? 'Manual';
    const sources = mergeSourcesList(input.sources ?? [primarySource], []);

    this.db
      .prepare(
        `INSERT INTO leads (
           id, business_name, owner_name, category, city, address, area,
           phone, phone_raw, phone_normalized, phone_type,
           whatsapp, whatsapp_raw, whatsapp_normalized, whatsapp_type,
           email, existing_website, website_status, social_links_json,
           opening_hours, rating, review_count,
           source, sources_json, external_id, lat, lon,
           found_at, notes, excluded, dedupe_key, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        name,
        cleanOptionalText(input.ownerName),
        category,
        area,
        address,
        area,
        phoneInfo.raw,
        phoneInfo.raw,
        phoneInfo.normalized,
        phoneInfo.phoneType,
        waInfo.raw,
        waInfo.raw,
        waInfo.normalized,
        waInfo.phoneType,
        cleanOptionalText(input.email),
        website,
        websiteStatus,
        JSON.stringify(socialLinks),
        cleanOptionalText(input.openingHours),
        cleanRating(input.rating),
        cleanReviewCount(input.reviewCount),
        sources.join(', '),
        JSON.stringify(sources),
        cleanOptionalText(input.externalId),
        typeof input.lat === 'number' ? input.lat : null,
        typeof input.lon === 'number' ? input.lon : null,
        foundAt,
        cleanOptionalText(input.notes),
        input.excluded ? 1 : 0,
        dedupeKey,
        now,
        now,
      );

    // Record initial stage ('new') in the audit log for every newly created lead.
    this.db
      .prepare(
        `INSERT INTO lead_stage_log (id, lead_id, from_stage, to_stage, reason, detail, changed_at)
         VALUES (?, ?, NULL, 'new', 'initial', 'Lead created', ?)`,
      )
      .run(crypto.randomUUID(), id, now);

    const created = this.getById(id);
    if (!created) {
      throw new Error('Failed to load saved lead.');
    }
    return created;
  }

  insertManySkipDuplicates(inputs: LeadWriteInput[]): {
    inserted: LeadRecord[];
    duplicatesSkipped: number;
  } {
    const inserted: LeadRecord[] = [];
    let duplicatesSkipped = 0;

    this.db.exec('BEGIN IMMEDIATE;');
    try {
      for (const input of inputs) {
        const dedupeKey = buildLeadDedupeKey({
          name: input.name,
          address: cleanOptionalText(input.address),
          area: cleanOptionalText(input.area),
        });
        if (this.getByDedupeKey(dedupeKey)) {
          duplicatesSkipped += 1;
          continue;
        }
        inserted.push(this.create(input));
      }
      this.db.exec('COMMIT;');
    } catch (error) {
      this.db.exec('ROLLBACK;');
      throw error;
    }

    return { inserted, duplicatesSkipped };
  }

  // Merges incoming leads by name+location across sources.
  // Never overwrites a real non-empty value with an empty/null value.
  upsertManyMerge(inputs: LeadWriteInput[]): {
    inserted: LeadRecord[];
    merged: LeadRecord[];
    duplicatesSkipped: number;
  } {
    const inserted: LeadRecord[] = [];
    const merged: LeadRecord[] = [];
    let duplicatesSkipped = 0;

    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const cc = this.resolveCountryCode();
      for (const input of inputs) {
        const existing = this.findMergeMatch({
          name: input.name,
          address: cleanOptionalText(input.address),
          area: cleanOptionalText(input.area),
        });

        if (!existing) {
          inserted.push(this.create(input));
          continue;
        }

        const incomingSource = cleanOptionalText(input.source) ?? 'Manual';
        const mergedSources = mergeSourcesList(
          existing.sources,
          input.sources ?? [incomingSource],
        );

        const nextPhoneRaw = existing.phoneRaw ?? cleanOptionalText(input.phone);
        const phoneInfo = normalizePhoneNumber(nextPhoneRaw, cc);
        const nextWaRaw = existing.whatsappRaw ?? cleanOptionalText(input.whatsapp);
        const waInfo = normalizePhoneNumber(nextWaRaw, cc);

        const nextWebsite = existing.website ?? cleanOptionalText(input.website);
        const nextWebsiteStatus: WebsiteStatus = nextWebsite
          ? 'has_website'
          : existing.websiteStatus === 'no_website' || input.websiteStatus === 'no_website'
            ? 'no_website'
            : existing.websiteStatus;

        const nextSocial: SocialLinks = {
          ...sanitizeSocialLinks(input.socialLinks),
          ...existing.socialLinks,
        };

        const nextAddress = existing.address ?? cleanOptionalText(input.address);
        const nextEmail = existing.email ?? cleanOptionalText(input.email);
        const nextOpeningHours = existing.openingHours ?? cleanOptionalText(input.openingHours);
        const nextRating = existing.rating ?? cleanRating(input.rating);
        const nextReviewCount = existing.reviewCount ?? cleanReviewCount(input.reviewCount);
        const nextLat = existing.lat ?? (typeof input.lat === 'number' ? input.lat : null);
        const nextLon = existing.lon ?? (typeof input.lon === 'number' ? input.lon : null);

        const changed =
          mergedSources.length !== existing.sources.length ||
          nextPhoneRaw !== existing.phoneRaw ||
          nextWaRaw !== existing.whatsappRaw ||
          nextWebsite !== existing.website ||
          nextWebsiteStatus !== existing.websiteStatus ||
          nextAddress !== existing.address ||
          nextEmail !== existing.email ||
          nextOpeningHours !== existing.openingHours ||
          nextRating !== existing.rating ||
          nextReviewCount !== existing.reviewCount ||
          nextLat !== existing.lat ||
          nextLon !== existing.lon ||
          JSON.stringify(nextSocial) !== JSON.stringify(existing.socialLinks);

        if (!changed) {
          duplicatesSkipped += 1;
          continue;
        }

        const now = new Date().toISOString();
        this.db
          .prepare(
            `UPDATE leads
             SET address = ?,
                 phone = ?,
                 phone_raw = ?,
                 phone_normalized = ?,
                 phone_type = ?,
                 whatsapp = ?,
                 whatsapp_raw = ?,
                 whatsapp_normalized = ?,
                 whatsapp_type = ?,
                 email = ?,
                 existing_website = ?,
                 website_status = ?,
                 social_links_json = ?,
                 opening_hours = ?,
                 rating = ?,
                 review_count = ?,
                 source = ?,
                 sources_json = ?,
                 lat = ?,
                 lon = ?,
                 updated_at = ?
             WHERE id = ?`,
          )
          .run(
            nextAddress,
            phoneInfo.raw,
            phoneInfo.raw,
            phoneInfo.normalized,
            phoneInfo.phoneType,
            waInfo.raw,
            waInfo.raw,
            waInfo.normalized,
            waInfo.phoneType,
            nextEmail,
            nextWebsite,
            nextWebsiteStatus,
            JSON.stringify(nextSocial),
            nextOpeningHours,
            nextRating,
            nextReviewCount,
            mergedSources.join(', '),
            JSON.stringify(mergedSources),
            nextLat,
            nextLon,
            now,
            existing.id,
          );

        const updated = this.getById(existing.id);
        if (updated) {
          merged.push(updated);
        }
      }
      this.db.exec('COMMIT;');
    } catch (error) {
      this.db.exec('ROLLBACK;');
      throw error;
    }

    return { inserted, merged, duplicatesSkipped };
  }

  update(id: string, patch: LeadPatchInput): LeadRecord {
    const current = this.getById(id);
    if (!current) {
      throw new LeadNotFoundError(id);
    }

    const name = patch.name !== undefined ? patch.name.trim() : current.name;
    const category = patch.category !== undefined ? patch.category.trim() : current.category;
    if (!name) {
      throw new Error('Business name is required.');
    }
    if (!category) {
      throw new Error('Category is required.');
    }

    const address =
      patch.address !== undefined ? cleanOptionalText(patch.address) : current.address;
    const area = patch.area !== undefined ? cleanOptionalText(patch.area) : current.area;
    const website =
      patch.website !== undefined ? cleanOptionalText(patch.website) : current.website;
    const dedupeKey = buildLeadDedupeKey({ name, address, area });

    const collision = this.getByDedupeKey(dedupeKey);
    if (collision && collision.id !== id) {
      throw new DuplicateLeadError(
        collision.id,
        'Another lead already uses this business name and location.',
      );
    }

    const cc = this.resolveCountryCode();
    const rawPhone =
      patch.phone !== undefined ? cleanOptionalText(patch.phone) : current.phoneRaw;
    const phoneInfo = normalizePhoneNumber(rawPhone, cc);
    const rawWa =
      patch.whatsapp !== undefined ? cleanOptionalText(patch.whatsapp) : current.whatsappRaw;
    const waInfo = normalizePhoneNumber(rawWa, cc);

    const socialLinks =
      patch.socialLinks !== undefined
        ? sanitizeSocialLinks(patch.socialLinks)
        : current.socialLinks;
    const websiteStatus: WebsiteStatus =
      patch.websiteStatus ?? (patch.website !== undefined && website ? 'has_website' : current.websiteStatus);
    const now = new Date().toISOString();

    this.db
      .prepare(
        `UPDATE leads
         SET business_name = ?,
             owner_name = ?,
             category = ?,
             city = ?,
             address = ?,
             area = ?,
             phone = ?,
             phone_raw = ?,
             phone_normalized = ?,
             phone_type = ?,
             whatsapp = ?,
             whatsapp_raw = ?,
             whatsapp_normalized = ?,
             whatsapp_type = ?,
             email = ?,
             existing_website = ?,
             website_status = ?,
             social_links_json = ?,
             opening_hours = ?,
             rating = ?,
             review_count = ?,
             source = ?,
             notes = ?,
             excluded = ?,
             dedupe_key = ?,
             updated_at = ?
         WHERE id = ?`,
      )
      .run(
        name,
        patch.ownerName !== undefined ? cleanOptionalText(patch.ownerName) : current.ownerName,
        category,
        area,
        address,
        area,
        phoneInfo.raw,
        phoneInfo.raw,
        phoneInfo.normalized,
        phoneInfo.phoneType,
        waInfo.raw,
        waInfo.raw,
        waInfo.normalized,
        waInfo.phoneType,
        patch.email !== undefined ? cleanOptionalText(patch.email) : current.email,
        website,
        websiteStatus,
        JSON.stringify(socialLinks),
        patch.openingHours !== undefined ? cleanOptionalText(patch.openingHours) : current.openingHours,
        patch.rating !== undefined ? cleanRating(patch.rating) : current.rating,
        patch.reviewCount !== undefined ? cleanReviewCount(patch.reviewCount) : current.reviewCount,
        patch.source !== undefined ? cleanOptionalText(patch.source) : current.source,
        patch.notes !== undefined ? cleanOptionalText(patch.notes) : current.notes,
        patch.excluded !== undefined ? (patch.excluded ? 1 : 0) : current.excluded ? 1 : 0,
        dedupeKey,
        now,
        id,
      );

    const updated = this.getById(id);
    if (!updated) {
      throw new LeadNotFoundError(id);
    }
    return updated;
  }

  reclassifyAllPhones(countryCode: string): number {
    const rows = this.db
      .prepare('SELECT id, phone_raw, phone, whatsapp_raw, whatsapp FROM leads')
      .all() as Array<{
      id: string;
      phone_raw: string | null;
      phone: string | null;
      whatsapp_raw: string | null;
      whatsapp: string | null;
    }>;
    const stmt = this.db.prepare(
      `UPDATE leads
       SET phone_raw = ?, phone_normalized = ?, phone_type = ?,
           whatsapp_raw = ?, whatsapp_normalized = ?, whatsapp_type = ?
       WHERE id = ?`,
    );
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      for (const row of rows) {
        const pInfo = normalizePhoneNumber(row.phone_raw ?? row.phone, countryCode);
        const wInfo = normalizePhoneNumber(row.whatsapp_raw ?? row.whatsapp, countryCode);
        stmt.run(
          pInfo.raw,
          pInfo.normalized,
          pInfo.phoneType,
          wInfo.raw,
          wInfo.normalized,
          wInfo.phoneType,
          row.id,
        );
      }
      this.db.exec('COMMIT;');
    } catch (error) {
      this.db.exec('ROLLBACK;');
      throw error;
    }
    return rows.length;
  }

  setExcludedBulk(ids: string[], excluded: boolean): number {
    if (ids.length === 0) {
      return 0;
    }
    const now = new Date().toISOString();
    const stmt = this.db.prepare('UPDATE leads SET excluded = ?, updated_at = ? WHERE id = ?');
    let changed = 0;

    this.db.exec('BEGIN IMMEDIATE;');
    try {
      for (const id of ids) {
        const result = stmt.run(excluded ? 1 : 0, now, id);
        changed += Number(result.changes);
      }
      this.db.exec('COMMIT;');
    } catch (error) {
      this.db.exec('ROLLBACK;');
      throw error;
    }
    return changed;
  }
}
