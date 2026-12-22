import type { DatabaseSync } from 'node:sqlite';
import type { LeadSearchResult, RawLeadCandidate } from './types.ts';

export interface CachedSearchRecord {
  cacheKey: string;
  category: string;
  area: string;
  resolvedArea: string;
  searchScopeNote: string | null;
  candidates: RawLeadCandidate[];
  fetchedAt: string;
  expiresAt: string;
}

const DEFAULT_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function buildSearchCacheKey(sourceId: string, category: string, area: string): string {
  const norm = (value: string) =>
    value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  return `${norm(sourceId)}::${norm(category)}::${norm(area)}`;
}

export class SearchCacheRepository {
  private readonly db: DatabaseSync;
  private readonly ttlMs: number;

  constructor(db: DatabaseSync, ttlMs = DEFAULT_CACHE_TTL_MS) {
    this.db = db;
    this.ttlMs = ttlMs;
  }

  getFresh(cacheKey: string, now = new Date()): CachedSearchRecord | null {
    const row = this.db
      .prepare(
        `SELECT cache_key, category, area, resolved_area, search_scope_note, results_json, fetched_at, expires_at
         FROM osm_search_cache
         WHERE cache_key = ?`,
      )
      .get(cacheKey) as
      | {
          cache_key: string;
          category: string;
          area: string;
          resolved_area: string;
          search_scope_note: string | null;
          results_json: string;
          fetched_at: string;
          expires_at: string;
        }
      | undefined;

    if (!row) {
      return null;
    }

    if (Date.parse(row.expires_at) <= now.getTime()) {
      return null;
    }

    try {
      const candidates = JSON.parse(row.results_json) as RawLeadCandidate[];
      return {
        cacheKey: row.cache_key,
        category: row.category,
        area: row.area,
        resolvedArea: row.resolved_area,
        searchScopeNote: row.search_scope_note,
        candidates,
        fetchedAt: row.fetched_at,
        expiresAt: row.expires_at,
      };
    } catch {
      return null;
    }
  }

  save(
    cacheKey: string,
    result: LeadSearchResult,
    now = new Date(),
    ttlOverrideMs?: number,
  ): void {
    const fetchedAt = result.fetchedAt || now.toISOString();
    const effectiveTtl = ttlOverrideMs ?? this.ttlMs;
    const expiresAt = new Date(now.getTime() + effectiveTtl).toISOString();

    this.db
      .prepare(
        `INSERT INTO osm_search_cache (
           cache_key, category, area, resolved_area, search_scope_note,
           results_json, result_count, fetched_at, expires_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(cache_key) DO UPDATE SET
           resolved_area = excluded.resolved_area,
           search_scope_note = excluded.search_scope_note,
           results_json = excluded.results_json,
           result_count = excluded.result_count,
           fetched_at = excluded.fetched_at,
           expires_at = excluded.expires_at`,
      )
      .run(
        cacheKey,
        result.query.category,
        result.query.area,
        result.resolvedArea,
        result.searchScopeNote,
        JSON.stringify(result.candidates),
        result.candidates.length,
        fetchedAt,
        expiresAt,
      );
  }
}
