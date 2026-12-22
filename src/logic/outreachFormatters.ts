import type { Lead, MessageChannel, OutreachMessage, WebsiteStatus } from '../data/types';

export const PLACEHOLDER_CHIPS = [
  { token: '{business_name}', label: 'Business name' },
  { token: '{category}', label: 'Category' },
  { token: '{area}', label: 'Area' },
  { token: '{owner_name}', label: 'Owner name' },
  { token: '{website_status}', label: 'Website status' },
  { token: '{rating}', label: 'Rating on Google' },
  { token: '{reviews}', label: 'Review count' },
  { token: '{preview_link}', label: 'Preview link' },
  { token: '{proposal_title}', label: 'Proposal title' },
  { token: '{proposal_summary}', label: 'Proposal summary' },
  { token: '{proposal_total}', label: 'Proposal total' },
  { token: '{proposal_advance}', label: 'Proposal advance' },
  { token: '{proposal_valid_until}', label: 'Valid until' },
] as const;

export function formatChannelLabel(channel: MessageChannel): string {
  return channel === 'whatsapp' ? 'WhatsApp' : 'Email';
}

export function formatDateTime(isoString: string | null | undefined): string {
  if (!isoString) {
    return 'Not recorded';
  }
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function formatStatusCopy(status: WebsiteStatus): string {
  switch (status) {
    case 'has_website':
      return 'has a website';
    case 'no_website':
      return 'no website';
    case 'not_verified':
      return 'website not yet verified';
  }
}

export function previewTemplateText(
  templateText: string,
  lead: Pick<Lead, 'name' | 'category' | 'area' | 'ownerName' | 'websiteStatus'> & {
    rating?: number | null;
    reviewCount?: number | null;
  },
  previewLink?: string | null,
  proposalContext?: {
    title?: string;
    summary?: string;
    total?: string;
    advance?: string;
    validUntil?: string;
  },
): string {
  const values: Record<string, string> = {
    business_name: lead.name.trim() || 'your business',
    category: lead.category.trim().toLowerCase() || 'local business',
    area: lead.area?.trim() || 'your area',
    owner_name: lead.ownerName?.trim() || 'there',
    website_status: formatStatusCopy(lead.websiteStatus),
    rating: typeof lead.rating === 'number' ? String(lead.rating) : '',
    reviews: typeof lead.reviewCount === 'number' ? String(lead.reviewCount) : '',
    preview_link: previewLink?.trim() || 'https://preview.example.netlify.app',
    proposal_title: proposalContext?.title ?? 'Website proposal',
    proposal_summary: proposalContext?.summary ?? 'Scope summary goes here.',
    proposal_total: proposalContext?.total ?? 'INR 25,000',
    proposal_advance: proposalContext?.advance ?? 'INR 12,500',
    proposal_valid_until: proposalContext?.validUntil ?? '14 days from today',
  };

  return templateText.replace(/\{([a-z_]+)\}/gi, (match, rawKey: string) => {
    const key = rawKey.toLowerCase();
    if (!(key in values)) return match;
    if ((key === 'rating' || key === 'reviews') && values[key] === '') {
      // Never invent a fallback rating or review count.
      return match;
    }
    return values[key];
  });
}

export function formatMessageStateLabel(message: OutreachMessage): string {
  if (message.deliveryStatus === 'sent') {
    return 'Sent';
  }
  if (message.approvalStatus === 'approved') {
    return 'Approved';
  }
  return 'Needs approval';
}

export function getMessageStateKey(message: OutreachMessage): 'sent' | 'approved' | 'pending' {
  if (message.deliveryStatus === 'sent') return 'sent';
  if (message.approvalStatus === 'approved') return 'approved';
  return 'pending';
}
