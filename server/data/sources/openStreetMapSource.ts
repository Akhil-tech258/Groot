import { resolveOsmCategory } from '../../logic/osmCategories.ts';
import {
  buildOverpassQuery,
  parseOverpassResponse,
  resolveSearchRegion,
  type NominatimPlace,
  type OverpassResponse,
} from '../../logic/osmParser.ts';
import {
  LeadSourceError,
  type LeadSearchQuery,
  type LeadSearchResult,
  type LeadSourceAdapter,
} from './types.ts';

export interface OpenStreetMapSourceOptions {
  nominatimBaseUrl?: string;
  overpassUrl?: string;
  userAgent?: string;
  minRequestSpacingMs?: number;
  nominatimTimeoutMs?: number;
  overpassTimeoutMs?: number;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
}

const DEFAULT_USER_AGENT = 'GrootLeadFinder/0.2 (private local desktop web app; http://127.0.0.1)';
const DEFAULT_NOMINATIM_URL = 'https://nominatim.openstreetmap.org';
const DEFAULT_OVERPASS_URL = 'https://overpass-api.de/api/interpreter';

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');
}

export class OpenStreetMapSource implements LeadSourceAdapter {
  readonly id = 'openstreetmap';
  readonly label = 'OpenStreetMap';

  private readonly nominatimBaseUrl: string;
  private readonly overpassUrl: string;
  private readonly userAgent: string;
  private readonly minRequestSpacingMs: number;
  private readonly nominatimTimeoutMs: number;
  private readonly overpassTimeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly sleepImpl: (ms: number) => Promise<void>;

  // Strictly serialize upstream calls so we send one request at a time and honor rate limits.
  private requestQueue: Promise<void> = Promise.resolve();
  private lastNominatimFinishedAt = 0;

  constructor(options: OpenStreetMapSourceOptions = {}) {
    this.nominatimBaseUrl = options.nominatimBaseUrl ?? DEFAULT_NOMINATIM_URL;
    this.overpassUrl = options.overpassUrl ?? DEFAULT_OVERPASS_URL;
    this.userAgent = options.userAgent ?? DEFAULT_USER_AGENT;
    this.minRequestSpacingMs = options.minRequestSpacingMs ?? 1100;
    this.nominatimTimeoutMs = options.nominatimTimeoutMs ?? 15000;
    this.overpassTimeoutMs = options.overpassTimeoutMs ?? 32000;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.sleepImpl = options.sleepImpl ?? defaultSleep;
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const resultPromise = this.requestQueue.then(task, task);
    this.requestQueue = resultPromise.then(
      () => undefined,
      () => undefined,
    );
    return resultPromise;
  }

  private async fetchWithTimeout(
    url: string,
    init: RequestInit,
    timeoutMs: number,
    externalSignal?: AbortSignal,
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) {
        clearTimeout(timer);
        throw new LeadSourceError('timeout', 'Search was cancelled.', 499);
      }
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }

    try {
      return await this.fetchImpl(url, {
        ...init,
        signal: controller.signal,
      });
    } catch (error) {
      if (isAbortError(error)) {
        throw new LeadSourceError(
          'timeout',
          'OpenStreetMap took too long to respond. Try a smaller area or retry in a moment.',
          504,
        );
      }
      throw new LeadSourceError(
        'network_error',
        'Could not reach OpenStreetMap. Check your internet connection and try again.',
        502,
      );
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    }
  }

  private checkResponseStatus(response: Response, serviceName: string): void {
    if (response.status === 429) {
      throw new LeadSourceError(
        'rate_limited',
        `${serviceName} asked us to slow down. Wait a minute and try again.`,
        429,
      );
    }
    if (response.status === 504 || response.status === 408) {
      throw new LeadSourceError(
        'timeout',
        `${serviceName} timed out on this search. Try a smaller area such as a neighborhood.`,
        504,
      );
    }
    if (!response.ok) {
      throw new LeadSourceError(
        'upstream_error',
        `${serviceName} returned status ${response.status}. Try again shortly.`,
        502,
      );
    }
  }

  async search(query: LeadSearchQuery, options: { signal?: AbortSignal } = {}): Promise<LeadSearchResult> {
    const categoryText = query.category.trim();
    const areaText = query.area.trim();
    if (!categoryText || !areaText) {
      throw new LeadSourceError(
        'invalid_query',
        'Enter both a business category and an area name.',
        400,
      );
    }

    const resolvedCategory = resolveOsmCategory(categoryText);
    if (!resolvedCategory) {
      throw new LeadSourceError(
        'unsupported_category',
        `Category "${categoryText}" is not mapped yet. Try Restaurant, Cafe, Hotel, Salon, Clinic, Bakery, Gym, Pharmacy, or an OpenStreetMap tag like shop=clothes.`,
        400,
      );
    }

    return this.enqueue(async () => {
      const elapsed = Date.now() - this.lastNominatimFinishedAt;
      if (this.lastNominatimFinishedAt > 0 && elapsed < this.minRequestSpacingMs) {
        await this.sleepImpl(this.minRequestSpacingMs - elapsed);
      }

      const geocodeUrl = new URL('/search', this.nominatimBaseUrl);
      geocodeUrl.searchParams.set('format', 'jsonv2');
      geocodeUrl.searchParams.set('limit', '1');
      geocodeUrl.searchParams.set('q', areaText);

      let nominatimResponse: Response;
      try {
        nominatimResponse = await this.fetchWithTimeout(
          geocodeUrl.toString(),
          {
            method: 'GET',
            headers: {
              Accept: 'application/json',
              'User-Agent': this.userAgent,
            },
          },
          this.nominatimTimeoutMs,
          options.signal,
        );
      } finally {
        this.lastNominatimFinishedAt = Date.now();
      }

      this.checkResponseStatus(nominatimResponse, 'Nominatim geocoder');

      const places = (await nominatimResponse.json()) as NominatimPlace[];
      if (!Array.isArray(places) || places.length === 0) {
        throw new LeadSourceError(
          'area_not_found',
          `Could not find area "${areaText}". Try adding a city, state, or country name.`,
          404,
        );
      }

      const region = resolveSearchRegion(places[0], areaText);
      const overpassQuery = buildOverpassQuery(resolvedCategory.tags, region.filterClause);

      const overpassResponse = await this.fetchWithTimeout(
        this.overpassUrl,
        {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'User-Agent': this.userAgent,
          },
          body: new URLSearchParams({ data: overpassQuery }).toString(),
        },
        this.overpassTimeoutMs,
        options.signal,
      );

      this.checkResponseStatus(overpassResponse, 'OpenStreetMap Overpass');

      const payload = (await overpassResponse.json()) as OverpassResponse;
      const parsed = parseOverpassResponse(payload, {
        categoryLabel: resolvedCategory.label,
        areaLabel: areaText,
      });

      const limitNote = parsed.reachedLimit
        ? 'Showing the first 200 matches. Try a smaller neighborhood for more.'
        : null;
      const searchScopeNote = [region.scopeNote, limitNote].filter(Boolean).join(' ') || null;

      return {
        source: this.label,
        query: {
          category: resolvedCategory.label,
          area: areaText,
        },
        resolvedArea: region.displayArea,
        searchScopeNote,
        candidates: parsed.candidates,
        fromCache: false,
        fetchedAt: new Date().toISOString(),
      };
    });
  }
}
