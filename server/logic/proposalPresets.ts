export interface StarterDeliverablePreset {
  id: string;
  label: string;
  description: string;
  defaultTitle: string;
  defaultSummary: string;
  defaultTimelineDays: number;
  defaultAdvancePercent: number;
  defaultMilestones: string[];
  deliverables: Array<{
    name: string;
    description: string;
    unitPriceMinor: number;
  }>;
}

// Values are stored as exact integers in minor units (paise for INR).
export const PROPOSAL_STARTER_PRESETS: readonly StarterDeliverablePreset[] = [
  {
    id: 'one-page',
    label: 'Simple one-page site',
    description: 'Single responsive page with clear sections and contact details.',
    defaultTitle: 'One-page website',
    defaultSummary:
      'A fast, mobile-friendly one-page website presenting your business, key services, photos, opening hours, and direct WhatsApp or email contact.',
    defaultTimelineDays: 7,
    defaultAdvancePercent: 50,
    defaultMilestones: [
      'Day 2: Share layout preview with your text and photos',
      'Day 5: Review feedback and make final adjustments',
      'Day 7: Publish live on your domain and hand over',
    ],
    deliverables: [
      {
        name: 'Layout and visual design',
        description: 'Custom mobile-first page design matched to your business colors and logo.',
        unitPriceMinor: 600_000,
      },
      {
        name: 'Page build and content setup',
        description: 'Responsive HTML, CSS, and interactive menu/contact sections with your copy.',
        unitPriceMinor: 600_000,
      },
      {
        name: 'Testing, search basics, and launch',
        description: 'Mobile checks, page speed polish, basic search metadata, and domain setup.',
        unitPriceMinor: 300_000,
      },
    ],
  },
  {
    id: 'multi-page',
    label: 'Multi-page business site',
    description: 'Up to 5 pages for businesses that need separate service and about pages.',
    defaultTitle: 'Multi-page business website',
    defaultSummary:
      'A clean multi-page website giving customers dedicated pages for your story, full service details, photo gallery, and direct inquiry contact.',
    defaultTimelineDays: 14,
    defaultAdvancePercent: 50,
    defaultMilestones: [
      'Day 3: Confirm page list, copy, and visual direction',
      'Day 8: Share working staging link for review',
      'Day 12: Apply revisions and run device checks',
      'Day 14: Launch live website and share walkthrough',
    ],
    deliverables: [
      {
        name: 'Structure and page planning',
        description: 'Sitemap for up to 5 pages plus content checklist for text and photos.',
        unitPriceMinor: 500_000,
      },
      {
        name: 'Visual design system',
        description: 'Consistent typography, palette, spacing, and reusable section layouts.',
        unitPriceMinor: 1_200_000,
      },
      {
        name: 'Up to 5 pages built',
        description: 'Home, About, Services, Gallery, and Contact built for desktop and phone.',
        unitPriceMinor: 1_300_000,
      },
      {
        name: 'Contact setup, QA, and handover',
        description: 'Direct WhatsApp/email links, browser testing, launch, and short guide.',
        unitPriceMinor: 500_000,
      },
    ],
  },
  {
    id: 'booking-menu',
    label: 'Site with booking or menu section',
    description: 'Tailored for restaurants, hotels, salons, and clinics needing structured lists or inquiries.',
    defaultTitle: 'Website with menu or booking inquiries',
    defaultSummary:
      'A tailored website with an organized menu, room list, or appointment inquiry flow so customers can check details and reach you directly.',
    defaultTimelineDays: 18,
    defaultAdvancePercent: 50,
    defaultMilestones: [
      'Day 4: Gather menu/service list and confirm layout draft',
      'Day 11: Deliver working preview with menu or booking flow',
      'Day 15: Final review rounds and content updates',
      'Day 18: Go live with domain setup and update instructions',
    ],
    deliverables: [
      {
        name: 'Custom layout and core pages',
        description: 'Home, about, gallery, location, and hours designed for mobile visitors.',
        unitPriceMinor: 1_400_000,
      },
      {
        name: 'Structured menu or booking section',
        description: 'Categorized menu, rooms, or appointment options with clear pricing notes.',
        unitPriceMinor: 1_600_000,
      },
      {
        name: 'Inquiry flow and mobile polish',
        description: 'Tap-to-call, WhatsApp, and email inquiry links tuned for quick bookings.',
        unitPriceMinor: 1_000_000,
      },
      {
        name: 'Launch and simple editing guide',
        description: 'Domain hookup, testing across screens, and instructions for future updates.',
        unitPriceMinor: 500_000,
      },
    ],
  },
];
