import type { SocialLinks, WebsiteStatus } from '../data/leadTypes.ts';
import type { RawLeadCandidate } from '../data/sources/types.ts';
import type { OsmTagFilter } from './osmCategories.ts';

export interface NominatimPlace {
  display_name?: string;
  lat?: string;
  lon?: string;
  boundingbox?: [string, string, string, string];
}

export interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

export interface OverpassResponse {
  elements?: OverpassElement[];
}

export interface ResolvedRegion {
  displayArea: string;
  filterClause: string;
  scopeNote: string | null;
}

const MAX_BBOX_SPAN_DEG = 0.28;
const FALLBACK_RADIUS_METERS = 8000;
const OVERPASS_ELEMENT_LIMIT = 200;

export function resolveSearchRegion(place: NominatimPlace, fallbackArea: string): ResolvedRegion {
  const displayArea = place.display_name?.trim() || fallbackArea.trim();
  const lat = place.lat ? Number(place.lat) : Number.NaN;
  const lon = place.lon ? Number(place.lon) : Number.NaN;

  if (place.boundingbox && place.boundingbox.length === 4) {
    const south = Number(place.boundingbox[0]);
    const north = Number(place.boundingbox[1]);
    const west = Number(place.boundingbox[2]);
    const east = Number(place.boundingbox[3]);

    const coordsValid =
      Number.isFinite(south) &&
      Number.isFinite(north) &&
      Number.isFinite(west) &&
      Number.isFinite(east) &&
      north > south &&
      east > west;

    if (coordsValid) {
      const latSpan = north - south;
      const lonSpan = east - west;
      if (latSpan <= MAX_BBOX_SPAN_DEG && lonSpan <= MAX_BBOX_SPAN_DEG) {
        return {
          displayArea,
          filterClause: `(${south.toFixed(5)},${west.toFixed(5)},${north.toFixed(5)},${east.toFixed(5)})`,
          scopeNote: null,
        };
      }
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        return {
          displayArea,
          filterClause: `(around:${FALLBACK_RADIUS_METERS},${lat.toFixed(5)},${lon.toFixed(5)})`,
          scopeNote: 'Large area narrowed to an 8 km radius around the center so OpenStreetMap stays responsive.',
        };
      }
    }
  }

  if (Number.isFinite(lat) && Number.isFinite(lon)) {
    return {
      displayArea,
      filterClause: `(around:${FALLBACK_RADIUS_METERS},${lat.toFixed(5)},${lon.toFixed(5)})`,
      scopeNote: 'Searched within an 8 km radius around the area center.',
    };
  }

  throw new Error('Geocoder result did not include usable coordinates.');
}

export function buildOverpassQuery(tags: OsmTagFilter[], filterClause: string): string {
  const lines = tags.map(
    (tag) => `  nwr["${tag.key}"="${tag.value}"]["name"]${filterClause};`,
  );
  return `[out:json][timeout:25];\n(\n${lines.join('\n')}\n);\nout center ${OVERPASS_ELEMENT_LIMIT};`;
}

function firstTag(tags: Record<string, string>, keys: string[]): string | null {
  for (const key of keys) {
    const val = tags[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return null;
}

export function formatOsmAddress(tags: Record<string, string>): string | null {
  const full = firstTag(tags, ['addr:full']);
  if (full) {
    return full;
  }

  const house = firstTag(tags, ['addr:housenumber']);
  const street = firstTag(tags, ['addr:street', 'addr:road']);
  const streetPart = [house, street].filter(Boolean).join(' ');
  const suburb = firstTag(tags, ['addr:suburb', 'addr:neighbourhood', 'addr:district']);
  const city = firstTag(tags, ['addr:city', 'addr:town', 'addr:village']);
  const postcode = firstTag(tags, ['addr:postcode']);

  const parts = [streetPart, suburb, city, postcode].filter(
    (part): part is string => Boolean(part && part.trim().length > 0),
  );

  return parts.length > 0 ? parts.join(', ') : null;
}

function normalizeHttpUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

function detectSocialPlatform(urlString: string): keyof SocialLinks | null {
  try {
    const host = new URL(urlString).hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'instagram.com' || host.endsWith('.instagram.com')) return 'instagram';
    if (host === 'facebook.com' || host === 'fb.com' || host.endsWith('.facebook.com')) return 'facebook';
    if (host === 'twitter.com' || host === 'x.com') return 'twitter';
    if (host === 'linkedin.com' || host.endsWith('.linkedin.com')) return 'linkedin';
    if (host === 'youtube.com' || host === 'youtu.be' || host.endsWith('.youtube.com')) return 'youtube';
    if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) return 'tiktok';
    if (host === 't.me' || host === 'telegram.me') return 'telegram';
    return null;
  } catch {
    return null;
  }
}

function normalizeSocialValue(platform: keyof SocialLinks, raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return '';
  }
  const asUrl = /^https?:\/\//i.test(trimmed) || trimmed.includes('.') ? normalizeHttpUrl(trimmed) : null;
  if (asUrl) {
    return asUrl;
  }
  const handle = trimmed.replace(/^@/, '');
  switch (platform) {
    case 'instagram':
      return `https://instagram.com/${handle}`;
    case 'facebook':
      return `https://facebook.com/${handle}`;
    case 'twitter':
      return `https://x.com/${handle}`;
    case 'linkedin':
      return `https://linkedin.com/in/${handle}`;
    case 'youtube':
      return `https://youtube.com/@${handle}`;
    case 'tiktok':
      return `https://tiktok.com/@${handle}`;
    case 'telegram':
      return `https://t.me/${handle}`;
  }
}

export function extractWebsiteAndSocials(tags: Record<string, string>): {
  website: string | null;
  websiteStatus: WebsiteStatus;
  socialLinks: SocialLinks;
} {
  const socialLinks: SocialLinks = {};

  const socialTagMap: Array<{ platform: keyof SocialLinks; keys: string[] }> = [
    { platform: 'instagram', keys: ['contact:instagram', 'instagram'] },
    { platform: 'facebook', keys: ['contact:facebook', 'facebook'] },
    { platform: 'twitter', keys: ['contact:twitter', 'twitter', 'contact:x'] },
    { platform: 'linkedin', keys: ['contact:linkedin', 'linkedin'] },
    { platform: 'youtube', keys: ['contact:youtube', 'youtube'] },
    { platform: 'tiktok', keys: ['contact:tiktok', 'tiktok'] },
    { platform: 'telegram', keys: ['contact:telegram', 'telegram'] },
  ];

  for (const entry of socialTagMap) {
    const rawVal = firstTag(tags, entry.keys);
    if (rawVal) {
      const normalized = normalizeSocialValue(entry.platform, rawVal);
      if (normalized) {
        socialLinks[entry.platform] = normalized;
      }
    }
  }

  let website: string | null = null;
  const rawWebsite = firstTag(tags, ['website', 'contact:website', 'url']);
  if (rawWebsite) {
    const normalizedUrl = normalizeHttpUrl(rawWebsite);
    if (normalizedUrl) {
      const socialPlatform = detectSocialPlatform(normalizedUrl);
      if (socialPlatform) {
        if (!socialLinks[socialPlatform]) {
          socialLinks[socialPlatform] = normalizedUrl;
        }
      } else {
        website = normalizedUrl;
      }
    }
  }

  // Absence of a website tag in OpenStreetMap does not prove the business has none.
  const websiteStatus: WebsiteStatus = website ? 'has_website' : 'not_verified';
  return { website, websiteStatus, socialLinks };
}

export function parseOverpassResponse(
  payload: OverpassResponse,
  options: { categoryLabel: string; areaLabel: string },
): { candidates: RawLeadCandidate[]; reachedLimit: boolean } {
  const elements = Array.isArray(payload.elements) ? payload.elements : [];
  const candidates: RawLeadCandidate[] = [];

  for (const element of elements) {
    const tags = element.tags;
    if (!tags) {
      continue;
    }
    const name = firstTag(tags, ['name']);
    if (!name) {
      continue;
    }

    const lat =
      typeof element.lat === 'number'
        ? element.lat
        : typeof element.center?.lat === 'number'
          ? element.center.lat
          : null;
    const lon =
      typeof element.lon === 'number'
        ? element.lon
        : typeof element.center?.lon === 'number'
          ? element.center.lon
          : null;

    const { website, websiteStatus, socialLinks } = extractWebsiteAndSocials(tags);
    const areaFromTags = firstTag(tags, ['addr:city', 'addr:town', 'addr:village']);

    candidates.push({
      externalId: `osm:${element.type}/${element.id}`,
      source: 'OpenStreetMap',
      name,
      category: options.categoryLabel,
      address: formatOsmAddress(tags),
      area: areaFromTags ?? options.areaLabel,
      phone: firstTag(tags, ['phone', 'contact:phone', 'mobile', 'contact:mobile']),
      whatsapp: firstTag(tags, ['contact:whatsapp', 'whatsapp']),
      email: firstTag(tags, ['email', 'contact:email']),
      website,
      websiteStatus,
      socialLinks,
      lat,
      lon,
    });
  }

  return {
    candidates,
    reachedLimit: elements.length >= OVERPASS_ELEMENT_LIMIT,
  };
}
