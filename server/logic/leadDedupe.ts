import type { SocialLinks } from '../data/leadTypes.ts';

export function normalizeLocationToken(value: string | null | undefined): string {
  if (!value) {
    return '';
  }
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Builds a deterministic duplicate key from normalized business name plus best available location.
export function buildLeadDedupeKey(input: {
  name: string;
  address?: string | null;
  area?: string | null;
}): string {
  const name = normalizeLocationToken(input.name);
  const address = normalizeLocationToken(input.address);
  const area = normalizeLocationToken(input.area);
  const location = address || area;
  return `${name}|${location}`;
}

export function sanitizeSocialLinks(raw: SocialLinks | null | undefined): SocialLinks {
  if (!raw) {
    return {};
  }
  const clean: SocialLinks = {};
  const keys: Array<keyof SocialLinks> = [
    'instagram',
    'facebook',
    'twitter',
    'linkedin',
    'youtube',
    'tiktok',
    'telegram',
  ];
  for (const key of keys) {
    const value = raw[key];
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed.length > 0) {
        clean[key] = trimmed;
      }
    }
  }
  return clean;
}

export function mergeSourcesList(
  existing: string[] | null | undefined,
  incoming: string[] | null | undefined,
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const source of [...(existing ?? []), ...(incoming ?? [])]) {
    const trimmed = source.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(trimmed);
    }
  }
  return result;
}

// Returns true when two listings clearly refer to the same business across sources
// (e.g. OSM has only area "Tirupati" or a shorter street line, Google has full street + pincode).
export function shouldMergeAcrossSources(
  a: { name: string; address?: string | null; area?: string | null },
  b: { name: string; address?: string | null; area?: string | null },
): boolean {
  const nameA = normalizeLocationToken(a.name);
  const nameB = normalizeLocationToken(b.name);
  if (!nameA || nameA !== nameB) return false;

  const addrA = normalizeLocationToken(a.address);
  const addrB = normalizeLocationToken(b.address);
  const areaA = normalizeLocationToken(a.area);
  const areaB = normalizeLocationToken(b.area);

  if (addrA && addrB && addrA === addrB) return true;
  if ((!addrA || !addrB) && areaA && areaB && areaA === areaB) return true;
  if (addrA && addrB) {
    const shortAddr = addrA.length <= addrB.length ? addrA : addrB;
    const longAddr = addrA.length <= addrB.length ? addrB : addrA;
    if (shortAddr.length >= 6 && longAddr.includes(shortAddr)) {
      return true;
    }
  }
  return false;
}

export interface MergeableLeadCandidate {
  name: string;
  category: string;
  address: string | null;
  area: string;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  website: string | null;
  websiteStatus: 'has_website' | 'no_website' | 'not_verified';
  socialLinks: SocialLinks;
  openingHours?: string | null;
  rating?: number | null;
  reviewCount?: number | null;
  source: string;
  externalId: string;
  lat: number | null;
  lon: number | null;
}

// Deduplicates a batch by name+location while preserving every real non-empty detail.
export function deduplicateCandidates<T extends MergeableLeadCandidate>(candidates: T[]): T[] {
  const byKey = new Map<string, T>();

  for (const candidate of candidates) {
    const key = buildLeadDedupeKey({
      name: candidate.name,
      address: candidate.address,
      area: candidate.area,
    });
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, {
        ...candidate,
        socialLinks: { ...candidate.socialLinks },
      });
      continue;
    }

    const mergedSocial: SocialLinks = {
      ...candidate.socialLinks,
      ...existing.socialLinks,
    };
    const mergedWebsite = existing.website ?? candidate.website;
    const mergedStatus = mergedWebsite
      ? 'has_website'
      : existing.websiteStatus === 'no_website' || candidate.websiteStatus === 'no_website'
        ? 'no_website'
        : existing.websiteStatus;

    byKey.set(key, {
      ...existing,
      address: existing.address ?? candidate.address,
      phone: existing.phone ?? candidate.phone,
      whatsapp: existing.whatsapp ?? candidate.whatsapp,
      email: existing.email ?? candidate.email,
      website: mergedWebsite,
      websiteStatus: mergedStatus,
      socialLinks: mergedSocial,
      openingHours: existing.openingHours ?? candidate.openingHours ?? null,
      rating: existing.rating ?? candidate.rating ?? null,
      reviewCount: existing.reviewCount ?? candidate.reviewCount ?? null,
      lat: existing.lat ?? candidate.lat,
      lon: existing.lon ?? candidate.lon,
    });
  }

  return Array.from(byKey.values());
}
