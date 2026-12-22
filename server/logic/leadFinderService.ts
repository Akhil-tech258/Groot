import type { LeadRepository } from '../data/leadRepository.ts';
import {
  buildSearchCacheKey,
  type SearchCacheRepository,
} from '../data/sources/searchCacheRepository.ts';
import {
  LeadSourceError,
  type LeadSearchQuery,
  type LeadSourceAdapter,
} from '../data/sources/types.ts';
import { deduplicateCandidates } from './leadDedupe.ts';

export interface LeadFinderSearchSummary {
  sourceId: string;
  source: string;
  category: string;
  area: string;
  resolvedArea: string;
  searchScopeNote: string | null;
  totalFound: number;
  leadsAdded: number;
  leadsMerged: number;
  duplicatesSkipped: number;
  skippedHasWebsite: number;
  onlyNoWebsite: boolean;
  fromCache: boolean;
  partial: boolean;
  warningMessage: string | null;
  fetchedAt: string;
}

export class LeadFinderService {
  private readonly sources: Map<string, LeadSourceAdapter>;
  private readonly defaultSourceId: string;
  private readonly cache: SearchCacheRepository;
  private readonly leads: LeadRepository;

  constructor(deps: {
    source?: LeadSourceAdapter;
    sources?: LeadSourceAdapter[];
    defaultSourceId?: string;
    cache: SearchCacheRepository;
    leads: LeadRepository;
  }) {
    this.sources = new Map();
    const list = deps.sources ?? (deps.source ? [deps.source] : []);
    for (const adapter of list) {
      this.sources.set(adapter.id, adapter);
    }
    if (this.sources.size === 0) {
      throw new Error('LeadFinderService requires at least one LeadSourceAdapter.');
    }
    this.defaultSourceId = deps.defaultSourceId ?? list[0].id;
    this.cache = deps.cache;
    this.leads = deps.leads;
  }

  listSources(): Array<{ id: string; label: string }> {
    return Array.from(this.sources.values()).map((s) => ({ id: s.id, label: s.label }));
  }

  async searchAndSave(
    query: LeadSearchQuery & { sourceId?: string; onlyNoWebsite?: boolean },
  ): Promise<LeadFinderSearchSummary> {
    const requestedId = query.sourceId?.trim() || this.defaultSourceId;
    const adapter = this.sources.get(requestedId);
    if (!adapter) {
      throw new LeadSourceError(
        'invalid_query',
        `Unknown lead source "${requestedId}".`,
        400,
      );
    }

    const category = query.category.trim();
    const area = query.area.trim();
    const onlyNoWebsite = query.onlyNoWebsite ?? true;
    const cacheKey = buildSearchCacheKey(adapter.id, category, area);

    const cached = this.cache.getFresh(cacheKey);
    const searchResult = cached
      ? {
          source: adapter.label,
          query: { category: cached.category, area: cached.area },
          resolvedArea: cached.resolvedArea,
          searchScopeNote: cached.searchScopeNote,
          candidates: cached.candidates,
          fromCache: true,
          partial: false,
          warningMessage: null,
          fetchedAt: cached.fetchedAt,
        }
      : await adapter.search({ category, area });

    const dedupedBatch = deduplicateCandidates(searchResult.candidates);
    const batchDuplicates = searchResult.candidates.length - dedupedBatch.length;
    const isPartial = Boolean(searchResult.partial);

    // Cache only complete results so blocked/partial searches can be retried cleanly later.
    if (!cached && !isPartial) {
      this.cache.save(
        cacheKey,
        {
          ...searchResult,
          candidates: dedupedBatch,
        },
        new Date(),
        adapter.cacheTtlMs,
      );
    }

    // Apply "Only keep leads with no website" without dropping Not verified listings.
    const eligible = onlyNoWebsite
      ? dedupedBatch.filter((candidate) => candidate.websiteStatus !== 'has_website')
      : dedupedBatch;
    const skippedHasWebsite = dedupedBatch.length - eligible.length;

    const saveResult = this.leads.upsertManyMerge(
      eligible.map((candidate) => ({
        name: candidate.name,
        category: candidate.category,
        address: candidate.address,
        area: candidate.area,
        phone: candidate.phone,
        whatsapp: candidate.whatsapp,
        email: candidate.email,
        website: candidate.website,
        websiteStatus: candidate.websiteStatus,
        socialLinks: candidate.socialLinks,
        openingHours: candidate.openingHours ?? null,
        rating: candidate.rating ?? null,
        reviewCount: candidate.reviewCount ?? null,
        source: candidate.source,
        sources: [candidate.source],
        externalId: candidate.externalId,
        lat: candidate.lat,
        lon: candidate.lon,
        foundAt: searchResult.fetchedAt,
      })),
    );

    return {
      sourceId: adapter.id,
      source: searchResult.source,
      category: searchResult.query.category,
      area: searchResult.query.area,
      resolvedArea: searchResult.resolvedArea,
      searchScopeNote: searchResult.searchScopeNote,
      totalFound: dedupedBatch.length,
      leadsAdded: saveResult.inserted.length,
      leadsMerged: saveResult.merged.length,
      duplicatesSkipped: batchDuplicates + saveResult.duplicatesSkipped,
      skippedHasWebsite,
      onlyNoWebsite,
      fromCache: searchResult.fromCache,
      partial: isPartial,
      warningMessage: searchResult.warningMessage ?? null,
      fetchedAt: searchResult.fetchedAt,
    };
  }
}
