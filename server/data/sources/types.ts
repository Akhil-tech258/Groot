import type { SocialLinks, WebsiteStatus } from '../leadTypes.ts';

export interface LeadSearchQuery {
  category: string;
  area: string;
}

export interface RawLeadCandidate {
  externalId: string;
  source: string;
  name: string;
  category: string;
  address: string | null;
  area: string;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  website: string | null;
  websiteStatus: WebsiteStatus;
  socialLinks: SocialLinks;
  openingHours?: string | null;
  rating?: number | null;
  reviewCount?: number | null;
  lat: number | null;
  lon: number | null;
}

export interface LeadSearchResult {
  source: string;
  query: LeadSearchQuery;
  resolvedArea: string;
  searchScopeNote: string | null;
  candidates: RawLeadCandidate[];
  fromCache: boolean;
  partial?: boolean;
  warningMessage?: string | null;
  fetchedAt: string;
}

export type LeadSourceErrorKind =
  | 'invalid_query'
  | 'unsupported_category'
  | 'area_not_found'
  | 'rate_limited'
  | 'timeout'
  | 'upstream_error'
  | 'network_error'
  | 'source_disabled'
  | 'blocked';

export class LeadSourceError extends Error {
  readonly kind: LeadSourceErrorKind;
  readonly httpStatus: number;

  constructor(kind: LeadSourceErrorKind, message: string, httpStatus = 502) {
    super(message);
    this.name = 'LeadSourceError';
    this.kind = kind;
    this.httpStatus = httpStatus;
  }
}

// Contract for interchangeable lead providers (OpenStreetMap default, Google Maps unofficial optional).
export interface LeadSourceAdapter {
  readonly id: string;
  readonly label: string;
  readonly cacheTtlMs?: number;
  search(query: LeadSearchQuery, options?: { signal?: AbortSignal }): Promise<LeadSearchResult>;
}
