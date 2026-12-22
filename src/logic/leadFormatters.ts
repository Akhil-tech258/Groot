import type { Lead, PhoneType, SocialLinks, WebsiteStatus } from '../data/types';

export const SOCIAL_FIELDS: ReadonlyArray<{ key: keyof SocialLinks; label: string; short: string }> = [
  { key: 'instagram', label: 'Instagram', short: 'IG' },
  { key: 'facebook', label: 'Facebook', short: 'FB' },
  { key: 'twitter', label: 'X / Twitter', short: 'X' },
  { key: 'linkedin', label: 'LinkedIn', short: 'LI' },
  { key: 'youtube', label: 'YouTube', short: 'YT' },
  { key: 'tiktok', label: 'TikTok', short: 'TT' },
  { key: 'telegram', label: 'Telegram', short: 'TG' },
];

export const WEBSITE_STATUS_OPTIONS: ReadonlyArray<{ value: WebsiteStatus; label: string }> = [
  { value: 'no_website', label: 'No website' },
  { value: 'not_verified', label: 'Not verified' },
  { value: 'has_website', label: 'Has website' },
];

export function formatWebsiteStatus(status: WebsiteStatus): string {
  switch (status) {
    case 'has_website':
      return 'Has website';
    case 'no_website':
      return 'No website';
    case 'not_verified':
      return 'Not verified';
  }
}

export function isOsmOnlyWithoutWebsite(
  lead: Pick<Lead, 'sources' | 'source' | 'websiteStatus'>,
): boolean {
  if (lead.websiteStatus === 'has_website') return false;
  const list = lead.sources && lead.sources.length > 0 ? lead.sources : lead.source ? [lead.source] : [];
  return list.length > 0 && list.every((src) => src.toLowerCase().includes('openstreetmap'));
}

export function formatLeadWebsiteBadge(
  lead: Pick<Lead, 'sources' | 'source' | 'websiteStatus'>,
): string {
  if (isOsmOnlyWithoutWebsite(lead)) {
    return 'No website listed';
  }
  return formatWebsiteStatus(lead.websiteStatus);
}

export function formatPhoneTypeLabel(phoneType: PhoneType): string {
  switch (phoneType) {
    case 'mobile':
      return 'Looks like a mobile number';
    case 'landline':
      return 'Landline';
    case 'unknown':
      return 'Unknown';
  }
}

export function formatGoogleRating(rating: number | null, reviewCount: number | null): string | null {
  if (rating === null && reviewCount === null) return null;
  if (rating !== null && reviewCount !== null) {
    return `${rating} (${reviewCount.toLocaleString('en-IN')} ${reviewCount === 1 ? 'review' : 'reviews'})`;
  }
  if (rating !== null) return String(rating);
  return `${reviewCount!.toLocaleString('en-IN')} ${reviewCount === 1 ? 'review' : 'reviews'}`;
}

export function formatFoundDate(isoString: string): string {
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) {
    return isoString;
  }
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}

// Ensures rendered external links strictly use http or https.
export function safeHttpHref(raw: string | null | undefined): string | null {
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function formatDisplayHost(raw: string): string {
  const safe = safeHttpHref(raw);
  if (!safe) {
    return raw;
  }
  try {
    const parsed = new URL(safe);
    const host = parsed.hostname.replace(/^www\./, '');
    const path = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/$/, '');
    const combined = `${host}${path}`;
    return combined.length > 36 ? `${combined.slice(0, 35)}...` : combined;
  } catch {
    return raw;
  }
}

export function listActiveSocialEntries(
  socialLinks: SocialLinks,
): Array<{ key: keyof SocialLinks; label: string; short: string; value: string; href: string | null }> {
  const entries: Array<{
    key: keyof SocialLinks;
    label: string;
    short: string;
    value: string;
    href: string | null;
  }> = [];

  for (const field of SOCIAL_FIELDS) {
    const value = socialLinks[field.key];
    if (typeof value === 'string' && value.trim().length > 0) {
      entries.push({
        key: field.key,
        label: field.label,
        short: field.short,
        value: value.trim(),
        href: safeHttpHref(value.trim()),
      });
    }
  }
  return entries;
}
