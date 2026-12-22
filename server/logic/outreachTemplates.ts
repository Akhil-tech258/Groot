import type { WebsiteStatus } from '../data/leadTypes.ts';

export const TEMPLATE_PLACEHOLDERS = [
  { key: 'business_name', label: 'Business name' },
  { key: 'category', label: 'Category' },
  { key: 'area', label: 'Area' },
  { key: 'owner_name', label: 'Owner name' },
  { key: 'website_status', label: 'Website status' },
  { key: 'rating', label: 'Rating on Google' },
  { key: 'reviews', label: 'Review count' },
  { key: 'preview_link', label: 'Preview link' },
  { key: 'proposal_title', label: 'Proposal title' },
  { key: 'proposal_summary', label: 'Proposal summary' },
  { key: 'proposal_total', label: 'Proposal total' },
  { key: 'proposal_advance', label: 'Proposal advance' },
  { key: 'proposal_valid_until', label: 'Valid until' },
] as const;

export const STRICT_NO_FABRICATION_PLACEHOLDERS = ['rating', 'reviews'] as const;

export interface TemplateLeadContext {
  name: string;
  category: string;
  area?: string | null;
  ownerName?: string | null;
  websiteStatus: WebsiteStatus;
  rating?: number | null;
  reviewCount?: number | null;
  previewLink?: string | null;
  proposalTitle?: string | null;
  proposalSummary?: string | null;
  proposalTotal?: string | null;
  proposalAdvance?: string | null;
  proposalValidUntil?: string | null;
}

export interface RenderedTemplateText {
  text: string;
  usedFallbacks: string[];
  missingPlaceholders: string[];
}

export function formatWebsiteStatusForCopy(status: WebsiteStatus): string {
  switch (status) {
    case 'has_website':
      return 'has a website';
    case 'no_website':
      return 'no website';
    case 'not_verified':
      return 'website not yet verified';
  }
}

export function findUnresolvedPlaceholders(text: string | null | undefined): string[] {
  if (!text) return [];
  const found = new Set<string>();
  const matches = text.matchAll(/\{(rating|reviews)\}/gi);
  for (const match of matches) {
    found.add(`{${match[1].toLowerCase()}}`);
  }
  return Array.from(found);
}

// Never invent or fill {rating} or {reviews} when real values are absent.
export function fillTemplatePlaceholders(
  templateText: string,
  lead: TemplateLeadContext,
): RenderedTemplateText {
  const usedFallbacks = new Set<string>();
  const missingPlaceholders = new Set<string>();

  const hasRating = typeof lead.rating === 'number' && Number.isFinite(lead.rating);
  const hasReviews = typeof lead.reviewCount === 'number' && Number.isInteger(lead.reviewCount);

  const values: Record<string, string> = {
    business_name: lead.name.trim() || 'your business',
    category: lead.category.trim().toLowerCase() || 'local business',
    area: lead.area?.trim() || '',
    owner_name: lead.ownerName?.trim() || '',
    website_status: formatWebsiteStatusForCopy(lead.websiteStatus),
    rating: hasRating ? String(lead.rating) : '',
    reviews: hasReviews ? String(lead.reviewCount) : '',
    preview_link: lead.previewLink?.trim() || '',
    proposal_title: lead.proposalTitle?.trim() || '',
    proposal_summary: lead.proposalSummary?.trim() || '',
    proposal_total: lead.proposalTotal?.trim() || '',
    proposal_advance: lead.proposalAdvance?.trim() || '',
    proposal_valid_until: lead.proposalValidUntil?.trim() || '',
  };

  const fallbacks: Record<string, string> = {
    business_name: 'your business',
    category: 'local business',
    area: 'your area',
    owner_name: 'there',
  };

  const text = templateText.replace(/\{([a-z_]+)\}/gi, (match, rawKey: string) => {
    const key = rawKey.toLowerCase();
    if (!(key in values)) {
      return match;
    }
    const resolved = values[key];
    if (resolved.length > 0) {
      return resolved;
    }
    if ((STRICT_NO_FABRICATION_PLACEHOLDERS as readonly string[]).includes(key)) {
      missingPlaceholders.add(`{${key}}`);
      return match;
    }
    const fallback = fallbacks[key];
    if (fallback) {
      usedFallbacks.add(key);
      return fallback;
    }
    return match;
  });

  return {
    text,
    usedFallbacks: Array.from(usedFallbacks),
    missingPlaceholders: Array.from(missingPlaceholders),
  };
}
