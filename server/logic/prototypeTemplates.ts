export const PROTOTYPE_TEMPLATE_IDS = [
  'restaurant',
  'hotel',
  'cafe',
  'salon',
  'clinic',
  'general',
] as const;

export type PrototypeTemplateId = (typeof PROTOTYPE_TEMPLATE_IDS)[number];

export const COLOR_PRESET_IDS = [
  'forest',
  'terracotta',
  'coastal',
  'charcoal',
] as const;

export type ColorPresetId = (typeof COLOR_PRESET_IDS)[number];

export interface PrototypeMenuItem {
  title: string;
  detail: string;
  note: string;
}

export interface PrototypeColorPreset {
  id: ColorPresetId;
  label: string;
  bg: string;
  surface: string;
  ink: string;
  muted: string;
  primary: string;
  onPrimary: string;
  accent: string;
  border: string;
}

export interface PrototypeTemplateMeta {
  id: PrototypeTemplateId;
  label: string;
  itemsHeading: string;
  ctaLabel: string;
  layoutVariant: 'dining' | 'stay' | 'roastery' | 'studio' | 'care' | 'standard';
  gallerySlots: [string, string, string];
  defaultTagline: (businessName: string, area: string) => string;
  defaultAbout: (businessName: string, area: string) => string;
  defaultHours: string;
  defaultItems: PrototypeMenuItem[];
}

export const COLOR_PRESETS: readonly PrototypeColorPreset[] = [
  {
    id: 'forest',
    label: 'Forest',
    bg: '#f7f2e8',
    surface: '#efe8da',
    ink: '#1a231e',
    muted: '#4d5952',
    primary: '#1f4d3a',
    onPrimary: '#f6efe3',
    accent: '#c8643c',
    border: 'rgba(26, 35, 30, 0.14)',
  },
  {
    id: 'terracotta',
    label: 'Terracotta',
    bg: '#f9f2eb',
    surface: '#f1e5d8',
    ink: '#261b16',
    muted: '#5d4a40',
    primary: '#8f3f27',
    onPrimary: '#faf4ee',
    accent: '#2f5d4b',
    border: 'rgba(38, 27, 22, 0.14)',
  },
  {
    id: 'coastal',
    label: 'Coastal',
    bg: '#f3f6f6',
    surface: '#e6eeee',
    ink: '#16252b',
    muted: '#475c64',
    primary: '#1d4f60',
    onPrimary: '#f4f8f9',
    accent: '#b47b4a',
    border: 'rgba(22, 37, 43, 0.14)',
  },
  {
    id: 'charcoal',
    label: 'Charcoal',
    bg: '#f5f5f2',
    surface: '#eaeae4',
    ink: '#1c1e20',
    muted: '#52565a',
    primary: '#232629',
    onPrimary: '#f5f5f2',
    accent: '#8d693c',
    border: 'rgba(28, 30, 32, 0.14)',
  },
];

export const PROTOTYPE_TEMPLATES: readonly PrototypeTemplateMeta[] = [
  {
    id: 'restaurant',
    label: 'Restaurant',
    itemsHeading: 'From the kitchen',
    ctaLabel: 'See the menu',
    layoutVariant: 'dining',
    gallerySlots: ['Main dining room', 'Signature dish', 'Kitchen counter'],
    defaultTagline: (_name, area) =>
      area ? `Seasonal cooking and warm tables in ${area}.` : 'Seasonal cooking made fresh every day.',
    defaultAbout: (name, area) =>
      area
        ? `${name} serves straightforward, freshly prepared meals in ${area}. Whether you are stopping by for lunch or gathering for dinner, every plate is cooked to order with local produce.`
        : `${name} serves straightforward, freshly prepared meals cooked to order with local produce and familiar recipes.`,
    defaultHours: 'Tue to Sun: 12:00 to 22:30 (Mon closed)',
    defaultItems: [
      { title: 'House starters', detail: 'Rotating plates prepared each afternoon for the table.', note: 'Lunch & dinner' },
      { title: 'Signature mains', detail: 'Slow-cooked regional favorites and grilled daily specials.', note: 'Served fresh' },
      { title: 'Flatbreads & sides', detail: 'Hand-rolled breads, chutneys, and crisp seasonal greens.', note: 'Made in house' },
      { title: 'Desserts & drinks', detail: 'Traditional sweets, filter coffee, and fresh coolers.', note: 'All day' },
    ],
  },
  {
    id: 'hotel',
    label: 'Hotel',
    itemsHeading: 'Rooms & stay details',
    ctaLabel: 'Explore rooms',
    layoutVariant: 'stay',
    gallerySlots: ['Guest room interior', 'Courtyard or facade', 'Breakfast area'],
    defaultTagline: (_name, area) =>
      area ? `Quiet, comfortable stays right in ${area}.` : 'Quiet, comfortable stays designed for easy travel.',
    defaultAbout: (name, area) =>
      area
        ? `${name} welcomes travelers looking for calm rooms, reliable essentials, and attentive local hospitality in ${area}. Book directly by phone or email for current room availability.`
        : `${name} welcomes travelers looking for calm rooms, reliable essentials, and direct local hospitality.`,
    defaultHours: 'Reception: 24 hours | Check-in 13:00 | Check-out 11:00',
    defaultItems: [
      { title: 'Standard room', detail: 'Clean bedding, desk space, fast Wi-Fi, and private bath.', note: 'Solo or couple' },
      { title: 'Deluxe room', detail: 'Extra floor space, seating corner, and natural daylight.', note: 'Up to 2 guests' },
      { title: 'Family suite', detail: 'Connected sleeping space suited for longer stays and groups.', note: 'Up to 4 guests' },
      { title: 'Morning breakfast', detail: 'Fresh tea, coffee, fruit, and local hot dishes served daily.', note: '07:30 to 10:00' },
    ],
  },
  {
    id: 'cafe',
    label: 'Cafe',
    itemsHeading: 'Coffee & counter menu',
    ctaLabel: 'View menu',
    layoutVariant: 'roastery',
    gallerySlots: ['Espresso bar', 'Window seating', 'Fresh bakes'],
    defaultTagline: (_name, area) =>
      area ? `Fresh coffee, baked goods, and unhurried mornings in ${area}.` : 'Fresh coffee, baked goods, and unhurried mornings.',
    defaultAbout: (name, area) =>
      area
        ? `Drop into ${name} in ${area} for carefully pulled espresso, steeped teas, and simple plates baked through the morning. A comfortable corner for a catch-up or quiet hour.`
        : `Drop into ${name} for carefully pulled espresso, steeped teas, and simple plates baked fresh every morning.`,
    defaultHours: 'Daily: 08:00 to 21:00',
    defaultItems: [
      { title: 'Filter & espresso', detail: 'House roast served hot or over ice with dairy or oat milk.', note: 'All day' },
      { title: 'Teas & cold brews', detail: 'Loose-leaf blends and slow-steeped seasonal iced drinks.', note: 'Fresh batch' },
      { title: 'Morning bakes', detail: 'Croissants, loaves, and cookies pulled warm from the oven.', note: 'Till sold out' },
      { title: 'Light plates', detail: 'Toasts, sandwiches, and bowls made to order.', note: '09:00 to 18:00' },
    ],
  },
  {
    id: 'salon',
    label: 'Salon',
    itemsHeading: 'Services',
    ctaLabel: 'View services',
    layoutVariant: 'studio',
    gallerySlots: ['Styling chairs', 'Wash & care area', 'Finished look'],
    defaultTagline: (_name, area) =>
      area ? `Thoughtful cuts, color, and grooming in ${area}.` : 'Thoughtful cuts, color, and grooming by appointment.',
    defaultAbout: (name, area) =>
      area
        ? `${name} is a local studio in ${area} focused on unhurried appointments, careful listening, and looks that stay easy to manage after you leave the chair.`
        : `${name} is a local studio focused on unhurried appointments, careful listening, and easy-to-wear results.`,
    defaultHours: 'Tue to Sun: 10:00 to 20:00 (Mon closed)',
    defaultItems: [
      { title: 'Haircuts & styling', detail: 'Consultation, wash, tailored cut, and simple blow-dry finish.', note: '45 to 60 min' },
      { title: 'Color & toning', detail: 'Natural coverage, highlights, and gloss care suited to hair health.', note: 'By appointment' },
      { title: 'Beard & grooming', detail: 'Clean shape-up, trim, and hot towel finish.', note: '30 min' },
      { title: 'Skin & scalp care', detail: 'Gentle treatments designed for comfort and everyday upkeep.', note: 'Ask on call' },
    ],
  },
  {
    id: 'clinic',
    label: 'Clinic',
    itemsHeading: 'Care & consultations',
    ctaLabel: 'Book details',
    layoutVariant: 'care',
    gallerySlots: ['Reception & waiting area', 'Consultation room', 'Clinic exterior'],
    defaultTagline: (_name, area) =>
      area ? `Clear, attentive neighborhood care in ${area}.` : 'Clear, attentive neighborhood care for your family.',
    defaultAbout: (name, area) =>
      area
        ? `${name} provides accessible consultations and practical follow-up care in ${area}. Call or email our front desk to check slot timings before visiting.`
        : `${name} provides accessible consultations and practical follow-up care. Reach out to the front desk for current slot timings.`,
    defaultHours: 'Mon to Sat: 09:00 to 13:30, 16:30 to 20:00',
    defaultItems: [
      { title: 'General consultations', detail: 'Scheduled check-ups, symptom reviews, and care guidance.', note: 'Walk-in & call' },
      { title: 'Preventive checks', detail: 'Routine screenings and practical annual health reviews.', note: 'Morning slots' },
      { title: 'Follow-up visits', detail: 'Report reviews and ongoing care plan adjustments.', note: 'By slot' },
      { title: 'Family care guidance', detail: 'Straightforward support across age groups.', note: 'Front desk' },
    ],
  },
  {
    id: 'general',
    label: 'General business',
    itemsHeading: 'What we offer',
    ctaLabel: 'See details',
    layoutVariant: 'standard',
    gallerySlots: ['Shop or office front', 'Workspace inside', 'Work in progress'],
    defaultTagline: (_name, area) =>
      area ? `Reliable local service based in ${area}.` : 'Reliable local service built on clear communication.',
    defaultAbout: (name, area) =>
      area
        ? `${name} serves customers across ${area} with dependable work, honest timelines, and direct contact. Call or send an email for inquiries and current availability.`
        : `${name} serves local customers with dependable work, honest timelines, and direct communication.`,
    defaultHours: 'Mon to Sat: 09:30 to 19:00',
    defaultItems: [
      { title: 'Primary service', detail: 'Core work tailored to what local customers ask for most.', note: 'Available daily' },
      { title: 'Custom orders', detail: 'Specific requests quoted clearly before work starts.', note: 'By inquiry' },
      { title: 'Support & upkeep', detail: 'Follow-up help after delivery so everything stays running.', note: 'Direct contact' },
    ],
  },
];

export function isPrototypeTemplateId(value: unknown): value is PrototypeTemplateId {
  return (
    typeof value === 'string' &&
    (PROTOTYPE_TEMPLATE_IDS as readonly string[]).includes(value)
  );
}

export function isColorPresetId(value: unknown): value is ColorPresetId {
  return typeof value === 'string' && (COLOR_PRESET_IDS as readonly string[]).includes(value);
}

export function getTemplateMeta(id: PrototypeTemplateId): PrototypeTemplateMeta {
  return PROTOTYPE_TEMPLATES.find((tpl) => tpl.id === id) ?? PROTOTYPE_TEMPLATES[5];
}

export function getColorPreset(id: ColorPresetId): PrototypeColorPreset {
  return COLOR_PRESETS.find((preset) => preset.id === id) ?? COLOR_PRESETS[0];
}

export function suggestTemplateForCategory(category: string): PrototypeTemplateId {
  const lower = category.trim().toLowerCase();
  if (/restaurant|diner|eatery|dining|fast food|bar|bakery/.test(lower)) return 'restaurant';
  if (/hotel|resort|guest house|homestay|lodge|inn/.test(lower)) return 'hotel';
  if (/cafe|coffee|tea/.test(lower)) return 'cafe';
  if (/salon|barber|spa|beauty|hair/.test(lower)) return 'salon';
  if (/clinic|dentist|doctor|hospital|pharmacy|vet|medical|health/.test(lower)) return 'clinic';
  return 'general';
}
