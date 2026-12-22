export interface OsmTagFilter {
  key: string;
  value: string;
}

export interface CategoryDefinition {
  id: string;
  label: string;
  aliases: string[];
  tags: OsmTagFilter[];
}

export const OSM_CATEGORIES: readonly CategoryDefinition[] = [
  {
    id: 'restaurant',
    label: 'Restaurant',
    aliases: ['restaurant', 'restaurants', 'diner', 'eatery', 'dining'],
    tags: [{ key: 'amenity', value: 'restaurant' }],
  },
  {
    id: 'cafe',
    label: 'Cafe',
    aliases: ['cafe', 'cafes', 'coffee', 'coffee shop', 'tea shop'],
    tags: [{ key: 'amenity', value: 'cafe' }],
  },
  {
    id: 'hotel',
    label: 'Hotel',
    aliases: ['hotel', 'hotels', 'lodge', 'inn'],
    tags: [{ key: 'tourism', value: 'hotel' }],
  },
  {
    id: 'guest_house',
    label: 'Guest house',
    aliases: ['guest house', 'guesthouse', 'homestay', 'b&b', 'bed and breakfast'],
    tags: [{ key: 'tourism', value: 'guest_house' }],
  },
  {
    id: 'resort',
    label: 'Resort',
    aliases: ['resort', 'resorts'],
    tags: [{ key: 'tourism', value: 'resort' }],
  },
  {
    id: 'bakery',
    label: 'Bakery',
    aliases: ['bakery', 'bakeries', 'pastry', 'cake shop'],
    tags: [{ key: 'shop', value: 'bakery' }],
  },
  {
    id: 'fast_food',
    label: 'Fast food',
    aliases: ['fast food', 'fast_food', 'quick service', 'burger', 'pizza'],
    tags: [{ key: 'amenity', value: 'fast_food' }],
  },
  {
    id: 'bar',
    label: 'Bar',
    aliases: ['bar', 'bars', 'pub', 'pubs', 'brewery'],
    tags: [
      { key: 'amenity', value: 'bar' },
      { key: 'amenity', value: 'pub' },
    ],
  },
  {
    id: 'salon',
    label: 'Salon',
    aliases: ['salon', 'salons', 'hair salon', 'beauty salon', 'parlor', 'parlour', 'barber'],
    tags: [
      { key: 'shop', value: 'hairdresser' },
      { key: 'shop', value: 'beauty' },
    ],
  },
  {
    id: 'spa',
    label: 'Spa',
    aliases: ['spa', 'spas', 'massage', 'wellness'],
    tags: [
      { key: 'leisure', value: 'spa' },
      { key: 'shop', value: 'massage' },
    ],
  },
  {
    id: 'clinic',
    label: 'Clinic',
    aliases: ['clinic', 'clinics', 'medical clinic', 'doctor', 'doctors', 'hospital'],
    tags: [
      { key: 'amenity', value: 'clinic' },
      { key: 'amenity', value: 'doctors' },
      { key: 'healthcare', value: 'clinic' },
    ],
  },
  {
    id: 'dentist',
    label: 'Dentist',
    aliases: ['dentist', 'dentists', 'dental', 'dental clinic'],
    tags: [{ key: 'amenity', value: 'dentist' }],
  },
  {
    id: 'pharmacy',
    label: 'Pharmacy',
    aliases: ['pharmacy', 'pharmacies', 'chemist', 'medical store'],
    tags: [{ key: 'amenity', value: 'pharmacy' }],
  },
  {
    id: 'veterinary',
    label: 'Veterinary',
    aliases: ['vet', 'veterinary', 'pet clinic', 'animal hospital'],
    tags: [{ key: 'amenity', value: 'veterinary' }],
  },
  {
    id: 'gym',
    label: 'Gym',
    aliases: ['gym', 'gyms', 'fitness', 'fitness center', 'yoga'],
    tags: [{ key: 'leisure', value: 'fitness_centre' }],
  },
  {
    id: 'clothing',
    label: 'Clothing store',
    aliases: ['clothing', 'clothes', 'boutique', 'fashion', 'apparel'],
    tags: [{ key: 'shop', value: 'clothes' }],
  },
  {
    id: 'jewelry',
    label: 'Jewelry',
    aliases: ['jewelry', 'jewellery', 'jeweler'],
    tags: [{ key: 'shop', value: 'jewelry' }],
  },
  {
    id: 'optician',
    label: 'Optician',
    aliases: ['optician', 'optical', 'eyewear'],
    tags: [{ key: 'shop', value: 'optician' }],
  },
  {
    id: 'florist',
    label: 'Florist',
    aliases: ['florist', 'flower shop', 'flowers'],
    tags: [{ key: 'shop', value: 'florist' }],
  },
  {
    id: 'hardware',
    label: 'Hardware',
    aliases: ['hardware', 'hardware store', 'tools'],
    tags: [{ key: 'shop', value: 'hardware' }],
  },
  {
    id: 'auto_repair',
    label: 'Auto repair',
    aliases: ['auto repair', 'car repair', 'mechanic', 'garage'],
    tags: [{ key: 'shop', value: 'car_repair' }],
  },
  {
    id: 'bookshop',
    label: 'Bookshop',
    aliases: ['bookstore', 'bookshop', 'books'],
    tags: [{ key: 'shop', value: 'books' }],
  },
  {
    id: 'real_estate',
    label: 'Real estate',
    aliases: ['real estate', 'property', 'realtor'],
    tags: [{ key: 'office', value: 'estate_agent' }],
  },
  {
    id: 'lawyer',
    label: 'Lawyer',
    aliases: ['lawyer', 'law firm', 'attorney', 'advocate'],
    tags: [{ key: 'office', value: 'lawyer' }],
  },
  {
    id: 'accountant',
    label: 'Accountant',
    aliases: ['accountant', 'accounting', 'tax'],
    tags: [{ key: 'office', value: 'accountant' }],
  },
  {
    id: 'travel_agency',
    label: 'Travel agency',
    aliases: ['travel agency', 'tour operator', 'tours'],
    tags: [{ key: 'shop', value: 'travel_agency' }],
  },
];

export interface ResolvedCategory {
  label: string;
  tags: OsmTagFilter[];
}

export function resolveOsmCategory(rawInput: string): ResolvedCategory | null {
  const cleaned = rawInput.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!cleaned) {
    return null;
  }

  for (const def of OSM_CATEGORIES) {
    if (def.id === cleaned || def.label.toLowerCase() === cleaned || def.aliases.includes(cleaned)) {
      return { label: def.label, tags: def.tags };
    }
  }

  // Allow direct OpenStreetMap key=value syntax for advanced queries.
  const rawMatch = /^([a-z_]+)=([a-z0-9_]+)$/.exec(cleaned);
  if (rawMatch) {
    const valueLabel = rawMatch[2].replace(/_/g, ' ');
    return {
      label: valueLabel.charAt(0).toUpperCase() + valueLabel.slice(1),
      tags: [{ key: rawMatch[1], value: rawMatch[2] }],
    };
  }

  return null;
}

export function listSuggestedCategories(): string[] {
  return OSM_CATEGORIES.map((def) => def.label);
}
