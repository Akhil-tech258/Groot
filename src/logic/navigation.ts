import type { PageId } from '../data/types';

export interface NavItemDefinition {
  id: PageId;
  label: string;
  placeholderHeading: string;
  placeholderCopy: string;
}

export const NAV_ITEMS: readonly NavItemDefinition[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    placeholderHeading: 'No activity yet',
    placeholderCopy: 'Lead summaries, replies, and upcoming follow-ups will appear here in a later step.',
  },
  {
    id: 'leads',
    label: 'Leads',
    placeholderHeading: 'No leads added',
    placeholderCopy: 'Local businesses such as restaurants and hotels that need a website will be managed here.',
  },
  {
    id: 'outreach',
    label: 'Outreach',
    placeholderHeading: 'Outreach not started',
    placeholderCopy: 'WhatsApp and email drafts from templates will sit here for your explicit approval before anything is sent.',
  },
  {
    id: 'follow-ups',
    label: 'Follow-ups',
    placeholderHeading: 'No follow-ups scheduled',
    placeholderCopy: 'Reminders to check back with contacted businesses will be tracked in this section.',
  },
  {
    id: 'proposals',
    label: 'Proposals',
    placeholderHeading: 'No proposals drafted',
    placeholderCopy: 'Website prototypes and quotes for interested leads will live here.',
  },
  {
    id: 'settings',
    label: 'Settings',
    placeholderHeading: 'Settings',
    placeholderCopy: '',
  },
];

export function getNavItem(id: PageId): NavItemDefinition {
  return NAV_ITEMS.find((item) => item.id === id) ?? NAV_ITEMS[0];
}
