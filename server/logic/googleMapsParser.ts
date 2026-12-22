import type { WebsiteStatus } from '../data/leadTypes.ts';
import type { RawLeadCandidate } from '../data/sources/types.ts';
import { GOOGLE_MAPS_SELECTORS } from '../data/sources/googleMapsSelectors.ts';

export interface ExtractedGoogleMapsListing {
  externalId: string;
  name: string | null;
  category: string | null;
  address: string | null;
  phone: string | null;
  websiteHref: string | null;
  openingHours: string | null;
  ratingText: string | null;
  reviewCountText: string | null;
  detailLoaded: boolean;
}

export function cleanText(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/\s+/g, ' ').trim();
  return cleaned.length > 0 ? cleaned : null;
}

function stripLabelPrefix(value: string | null, prefix: RegExp): string | null {
  if (!value) return null;
  return cleanText(value.replace(prefix, ''));
}

export function parseGoogleRating(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const match = /\b([0-5](?:\.\d{1,2})?)\b/.exec(raw.replace(/,/g, '.'));
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value < 0 || value > 5) return null;
  return value;
}

export function parseGoogleReviewCount(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/\s+/g, ' ');
  const match = /(\d[\d,]*)/.exec(cleaned);
  if (!match) return null;
  const count = Number(match[1].replace(/,/g, ''));
  if (!Number.isInteger(count) || count < 0) return null;
  return count;
}

export function normalizeGoogleWebsiteUrl(rawHref: string | null | undefined): string | null {
  if (!rawHref) return null;
  const trimmed = rawHref.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    // Unwrap Google redirect links when present so we store the business's real site URL.
    if (
      (parsed.hostname === 'www.google.com' || parsed.hostname === 'google.com') &&
      parsed.pathname === '/url'
    ) {
      const target = parsed.searchParams.get('q') ?? parsed.searchParams.get('url');
      if (target) {
        return normalizeGoogleWebsiteUrl(target);
      }
      return null;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    // Never treat google.com itself as the business website.
    if (/^(www\.)?google\./i.test(parsed.hostname) || parsed.hostname.endsWith('.google.com')) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function detectGoogleBlock(input: { url: string; bodyText: string }): boolean {
  const lowerUrl = input.url.toLowerCase();
  if (GOOGLE_MAPS_SELECTORS.blockUrlPatterns.some((pat) => lowerUrl.includes(pat))) {
    return true;
  }
  const lowerBody = input.bodyText.toLowerCase();
  return GOOGLE_MAPS_SELECTORS.blockTextPatterns.some((pat) => lowerBody.includes(pat));
}

export function buildCandidateFromGoogleListing(
  listing: ExtractedGoogleMapsListing,
  query: { category: string; area: string },
): RawLeadCandidate | null {
  const name = cleanText(listing.name);
  if (!name) return null;

  const website = normalizeGoogleWebsiteUrl(listing.websiteHref);
  // If detail pane loaded cleanly: website present -> has_website; no website button -> no_website.
  // If detail pane could not be verified: keep not_verified (never guess no_website).
  const websiteStatus: WebsiteStatus = website
    ? 'has_website'
    : listing.detailLoaded
      ? 'no_website'
      : 'not_verified';

  const address = stripLabelPrefix(cleanText(listing.address), /^address\s*:\s*/i);
  const phone = stripLabelPrefix(cleanText(listing.phone), /^phone\s*:\s*/i);
  const openingHours = stripLabelPrefix(
    cleanText(listing.openingHours),
    /^(hours|opening hours)\s*:\s*/i,
  );
  const rating = parseGoogleRating(listing.ratingText);
  const reviewCount = parseGoogleReviewCount(listing.reviewCountText);

  return {
    externalId: listing.externalId,
    source: 'Google Maps (unofficial)',
    name,
    category: cleanText(listing.category) ?? query.category,
    address,
    area: query.area,
    phone,
    whatsapp: null,
    email: null,
    website,
    websiteStatus,
    socialLinks: {},
    openingHours,
    rating,
    reviewCount,
    lat: null,
    lon: null,
  };
}

function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function extractAttr(fragment: string, attrName: string): string | null {
  const re = new RegExp(`${attrName}\\s*=\\s*"([^"]*)"`, 'i');
  const match = re.exec(fragment);
  return match ? decodeHtmlEntities(match[1]) : null;
}

function extractInnerText(fragment: string): string | null {
  const stripped = fragment.replace(/<[^>]+>/g, ' ');
  return cleanText(decodeHtmlEntities(stripped));
}

// Pure fixture parser used by unit tests against saved Google Maps HTML snippets.
export function parseGoogleMapsFixtureHtml(
  html: string,
  query: { category: string; area: string },
): RawLeadCandidate[] {
  const results: RawLeadCandidate[] = [];
  const sectionRegex = /<section([^>]*data-place-panel="true"[^>]*)>([\s\S]*?)<\/section>/gi;
  let index = 0;

  for (const match of html.matchAll(sectionRegex)) {
    index += 1;
    const openAttrs = match[1] ?? '';
    const panel = match[2] ?? '';

    const placeId = extractAttr(openAttrs, 'data-place-id') ?? `fixture-${index}`;
    const detailLoaded = extractAttr(openAttrs, 'data-detail-loaded') !== 'false';

    const h1Match = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(panel);
    const catMatch = /<button[^>]*data-item-id="category"[^>]*>([\s\S]*?)<\/button>/i.exec(panel);
    const addrMatch = /<button[^>]*data-item-id="address"[^>]*>([\s\S]*?)<\/button>/i.exec(panel);
    const phoneMatch = /<button[^>]*data-item-id="phone:[^"]*"[^>]*>([\s\S]*?)<\/button>/i.exec(panel);
    const siteTagMatch = /<a[^>]*data-item-id="authority"[^>]*>/i.exec(panel);
    const hoursMatch = /<div[^>]*data-item-id="oh"[^>]*>([\s\S]*?)<\/div>/i.exec(panel);
    const ratingMatch = /<span[^>]*aria-label="[^"]*stars[^"]*"[^>]*>/i.exec(panel);
    const reviewMatch = /<span[^>]*aria-label="[^"]*reviews?[^"]*"[^>]*>/i.exec(panel);

    const candidate = buildCandidateFromGoogleListing(
      {
        externalId: `gmaps:${placeId}`,
        name: h1Match ? extractInnerText(h1Match[1]) : null,
        category: catMatch ? extractInnerText(catMatch[1]) : null,
        address: addrMatch ? extractInnerText(addrMatch[1]) : null,
        phone: phoneMatch ? extractInnerText(phoneMatch[1]) : null,
        websiteHref: siteTagMatch ? extractAttr(siteTagMatch[0], 'href') : null,
        openingHours: hoursMatch ? extractInnerText(hoursMatch[1]) : null,
        ratingText: ratingMatch ? extractAttr(ratingMatch[0], 'aria-label') : null,
        reviewCountText: reviewMatch ? extractAttr(reviewMatch[0], 'aria-label') : null,
        detailLoaded,
      },
      query,
    );
    if (candidate) {
      results.push(candidate);
    }
  }

  return results;
}
