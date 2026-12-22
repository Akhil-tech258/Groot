import type { PhoneType } from '../logic/phoneNormalizer.ts';
import type { LeadStage } from '../logic/stageRules.ts';

export type WebsiteStatus = 'has_website' | 'no_website' | 'not_verified';

export interface SocialLinks {
  instagram?: string;
  facebook?: string;
  twitter?: string;
  linkedin?: string;
  youtube?: string;
  tiktok?: string;
  telegram?: string;
}

export interface LeadRecord {
  id: string;
  name: string;
  ownerName: string | null;
  category: string;
  address: string | null;
  area: string | null;
  phone: string | null;
  phoneRaw: string | null;
  phoneNormalized: string | null;
  phoneType: PhoneType;
  whatsapp: string | null;
  whatsappRaw: string | null;
  whatsappNormalized: string | null;
  whatsappType: PhoneType;
  email: string | null;
  website: string | null;
  websiteStatus: WebsiteStatus;
  socialLinks: SocialLinks;
  openingHours: string | null;
  rating: number | null;
  reviewCount: number | null;
  source: string | null;
  sources: string[];
  externalId: string | null;
  lat: number | null;
  lon: number | null;
  foundAt: string;
  stage: LeadStage;
  notes: string | null;
  excluded: boolean;
  dedupeKey: string;
  createdAt: string;
  updatedAt: string;
}

export interface LeadListFilters {
  q?: string;
  category?: string;
  websiteStatus?: WebsiteStatus;
  includeExcluded?: boolean;
}

export interface LeadWriteInput {
  name: string;
  ownerName?: string | null;
  category: string;
  address?: string | null;
  area?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  email?: string | null;
  website?: string | null;
  websiteStatus?: WebsiteStatus;
  socialLinks?: SocialLinks;
  openingHours?: string | null;
  rating?: number | null;
  reviewCount?: number | null;
  source?: string | null;
  sources?: string[];
  externalId?: string | null;
  lat?: number | null;
  lon?: number | null;
  foundAt?: string | null;
  notes?: string | null;
  excluded?: boolean;
}

export interface LeadPatchInput {
  name?: string;
  ownerName?: string | null;
  category?: string;
  address?: string | null;
  area?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  email?: string | null;
  website?: string | null;
  websiteStatus?: WebsiteStatus;
  socialLinks?: SocialLinks;
  openingHours?: string | null;
  rating?: number | null;
  reviewCount?: number | null;
  source?: string | null;
  notes?: string | null;
  excluded?: boolean;
}
