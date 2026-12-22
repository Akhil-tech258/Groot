export type ThemeMode = 'light' | 'dark';

export type PageId =
  | 'dashboard'
  | 'leads'
  | 'outreach'
  | 'follow-ups'
  | 'proposals'
  | 'settings';

export type WebsiteStatus = 'has_website' | 'no_website' | 'not_verified';
export type PhoneType = 'mobile' | 'landline' | 'unknown';
export type MessageChannel = 'whatsapp' | 'email';
export type MessageApprovalStatus = 'pending' | 'approved' | 'rejected';
export type MessageDeliveryStatus = 'draft' | 'queued' | 'sent' | 'failed' | 'received';

export type LeadStage =
  | 'new'
  | 'contacted'
  | 'replied'
  | 'interested'
  | 'prototype_sent'
  | 'proposal_sent'
  | 'won'
  | 'lost';

export type ReplyType =
  | 'interested'
  | 'not_interested'
  | 'call_me_later'
  | 'asking_for_price';

export type StageChangeReason =
  | 'initial'
  | 'sent_message'
  | 'reply_button'
  | 'call_outcome'
  | 'proposal_status'
  | 'manual';
export type FollowUpChannel = 'whatsapp' | 'email' | 'call' | 'other';
export type FollowUpStatus = 'pending' | 'done' | 'snoozed' | 'cancelled';

export type CallOutcome =
  | 'interested'
  | 'needs_time'
  | 'discussed_price'
  | 'not_interested'
  | 'no_answer';

export interface CallOutlineSection {
  id: string;
  title: string;
  body: string;
}

export interface CallRecord {
  id: string;
  leadId: string;
  followUpId: string | null;
  outcome: CallOutcome;
  durationSeconds: number | null;
  notes: string | null;
  prepNotes: string | null;
  calledAt: string;
  createdAt: string;
}

export interface CallPrepDraft {
  leadId: string;
  prepNotes: string;
  liveNotes: string;
  customOutline: CallOutlineSection[] | null;
  updatedAt: string;
}

export interface CallPrepData {
  lead: Lead;
  messages: OutreachMessage[];
  replies: LeadReply[];
  calls: CallRecord[];
  followUps: FollowUpItem[];
  draft: CallPrepDraft;
  defaultOutline: CallOutlineSection[];
  activeOutline: CallOutlineSection[];
  hasCustomOutline: boolean;
}

export interface SocialLinks {
  instagram?: string;
  facebook?: string;
  twitter?: string;
  linkedin?: string;
  youtube?: string;
  tiktok?: string;
  telegram?: string;
}

export interface Lead {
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

export interface LeadSummary {
  total: number;
  excluded: number;
  noWebsite: number;
  notVerified: number;
  hasWebsite: number;
  categories: string[];
}

export interface LeadListResponse {
  leads: Lead[];
  summary: LeadSummary;
}

export interface LeadSearchSummary {
  sourceId?: string;
  source: string;
  category: string;
  area: string;
  resolvedArea: string;
  searchScopeNote: string | null;
  totalFound: number;
  leadsAdded: number;
  leadsMerged?: number;
  duplicatesSkipped: number;
  skippedHasWebsite?: number;
  onlyNoWebsite?: boolean;
  fromCache: boolean;
  partial?: boolean;
  warningMessage?: string | null;
  fetchedAt: string;
}

export interface LeadFinderSettings {
  defaultCountryCode: string;
  googleMapsEnabled: boolean;
  googleMapsHeadless: boolean;
  updatedAt: string;
  sources: Array<{ id: string; label: string }>;
}

export interface LeadDraftInput {
  name: string;
  ownerName: string | null;
  category: string;
  address: string | null;
  area: string | null;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  website: string | null;
  websiteStatus: WebsiteStatus;
  socialLinks: SocialLinks;
  source?: string | null;
  notes: string | null;
}

export interface MessageTemplate {
  id: string;
  name: string;
  channel: MessageChannel;
  category: string | null;
  subject: string | null;
  body: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TemplateDraftInput {
  name: string;
  channel: MessageChannel;
  subject: string | null;
  body: string;
}

export interface OutreachMessage {
  id: string;
  leadId: string;
  leadName: string;
  leadCategory: string;
  leadArea: string | null;
  templateId: string | null;
  channel: MessageChannel;
  direction: 'outbound' | 'inbound';
  recipient: string;
  subject: string | null;
  body: string;
  bodySha256: string;
  approvalStatus: MessageApprovalStatus;
  approvedAt: string | null;
  approvedBodySha256: string | null;
  deliveryStatus: MessageDeliveryStatus;
  sentAt: string | null;
  receivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  leadPreviouslySentAt: string | null;
  previewLinkId: string | null;
  proposalId: string | null;
  proposalVersion: number | null;
  missingPlaceholders: string[];
  latestReply: ReplyType | null;
  latestReplyAt: string | null;
}

export interface LeadReply {
  id: string;
  leadId: string;
  messageId: string | null;
  replyType: ReplyType;
  previousReplyType: ReplyType | null;
  note: string | null;
  recordedAt: string;
}

export interface StageLogEntry {
  id: string;
  leadId: string;
  fromStage: LeadStage | null;
  toStage: LeadStage;
  reason: StageChangeReason;
  detail: string | null;
  changedAt: string;
}

export interface FollowUpItem {
  id: string;
  leadId: string;
  leadName: string;
  leadCategory: string;
  leadArea: string | null;
  leadStage: LeadStage;
  messageId: string | null;
  dueAt: string;
  channel: FollowUpChannel;
  reason: string | null;
  note: string | null;
  sourceReplyId: string | null;
  status: FollowUpStatus;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SuggestedFollowUp {
  leadId: string;
  leadName: string;
  leadCategory: string;
  leadArea: string | null;
  channel: FollowUpChannel;
  reason: string;
  lastSentAt: string;
  suggestedDueDate: string;
}

export interface FollowUpBoard {
  todayKey: string;
  calls: FollowUpItem[];
  overdue: FollowUpItem[];
  dueToday: FollowUpItem[];
  upcoming: FollowUpItem[];
  suggested: SuggestedFollowUp[];
  proposalReminders?: ProposalReminder[];
  totalPending: number;
}

export interface PipelineLeadItem {
  id: string;
  name: string;
  category: string;
  area: string | null;
  stage: LeadStage;
  websiteStatus: WebsiteStatus;
  latestReply: ReplyType | null;
  lastSentAt: string | null;
  nextFollowUpDate: string | null;
}

export interface PipelineGroup {
  stage: LeadStage;
  count: number;
  leads: PipelineLeadItem[];
}

export interface PipelineOverview {
  groups: PipelineGroup[];
  counts: Record<LeadStage, number>;
  total: number;
}

export type PrototypeTemplateId =
  | 'restaurant'
  | 'hotel'
  | 'cafe'
  | 'salon'
  | 'clinic'
  | 'general';

export type ColorPresetId = 'forest' | 'terracotta' | 'coastal' | 'charcoal';

export type PreviewLinkStatus = 'active' | 'expired' | 'revoked';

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
  gallerySlots: [string, string, string];
  defaultHours: string;
  defaultItems: PrototypeMenuItem[];
}

export interface PrototypeBuildSpec {
  templateId: PrototypeTemplateId;
  colorPreset: ColorPresetId;
  tagline: string;
  aboutText: string;
  items: PrototypeMenuItem[];
  openingHours: string;
}

export interface PrototypeRecord {
  id: string;
  leadId: string;
  version: number;
  templateId: PrototypeTemplateId;
  colorPreset: ColorPresetId;
  tagline: string;
  aboutText: string;
  items: PrototypeMenuItem[];
  openingHours: string;
  folderPath: string;
  createdAt: string;
}

export interface PreviewLinkRecord {
  id: string;
  prototypeId: string;
  leadId: string;
  provider: string;
  siteId: string;
  siteName: string;
  url: string;
  status: PreviewLinkStatus;
  expiresAt: string;
  revokedAt: string | null;
  deletedRemoteAt: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface HostingStatus {
  provider: 'netlify';
  configured: boolean;
  tokenLastFour: string | null;
  updatedAt: string | null;
}

export type CurrencyCode = 'INR' | 'USD' | 'EUR' | 'GBP';

export type ProposalStatus =
  | 'draft'
  | 'sent'
  | 'in_discussion'
  | 'accepted'
  | 'declined'
  | 'archived';

export interface OwnerProfile {
  ownerName: string;
  businessName: string;
  phone: string;
  email: string;
  defaultCurrency: CurrencyCode;
  updatedAt: string;
}

export interface ProposalDeliverable {
  id: string;
  sortOrder: number;
  name: string;
  description: string | null;
  unitPriceMinor: number;
}

export interface ProposalVersionRecord {
  id: string;
  proposalId: string;
  version: number;
  title: string;
  summary: string | null;
  deliverables: ProposalDeliverable[];
  totalMinor: number;
  advanceMinor: number;
  balanceMinor: number;
  currency: CurrencyCode;
  timelineDays: number | null;
  milestones: string[];
  advancePercent: number;
  paymentTermsNote: string | null;
  validUntil: string;
  clientNotes: string | null;
  wasSent: boolean;
  sentAt: string | null;
  createdAt: string;
}

export interface ProposalStatusLogRecord {
  id: string;
  proposalId: string;
  fromStatus: ProposalStatus | null;
  toStatus: ProposalStatus;
  reason: string;
  changedAt: string;
}

export interface ProposalRecord {
  id: string;
  leadId: string;
  leadName: string;
  leadCategory: string;
  leadArea: string | null;
  leadAddress: string | null;
  leadPhone: string | null;
  leadWhatsapp: string | null;
  leadEmail: string | null;
  title: string;
  summary: string | null;
  deliverables: ProposalDeliverable[];
  totalMinor: number;
  advanceMinor: number;
  balanceMinor: number;
  currency: CurrencyCode;
  timelineDays: number | null;
  milestones: string[];
  advancePercent: number;
  paymentTermsNote: string | null;
  validUntil: string;
  clientNotes: string | null;
  privateNotes: string | null;
  status: ProposalStatus;
  previousStatus: Exclude<ProposalStatus, 'archived'> | null;
  currentVersion: number;
  sentVersion: number | null;
  sentAt: string | null;
  lastStatusChangedAt: string;
  decidedAt: string | null;
  archivedAt: string | null;
  pdfPath: string | null;
  expiringSoon: boolean;
  expired: boolean;
  noResponseReminder: boolean;
  daysLeftBeforeArchive: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProposalReminder {
  proposalId: string;
  leadId: string;
  leadName: string;
  title: string;
  sentAt: string | null;
  lastStatusChangedAt: string;
  daysLeftBeforeArchive: number;
}

export interface ProposalStarterPreset {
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

export interface ProposalSummary {
  openValueByCurrency: Array<{ currency: CurrencyCode; totalMinor: number; count: number }>;
  acceptedValueByCurrency: Array<{ currency: CurrencyCode; totalMinor: number; count: number }>;
}

export interface ProposalDetailResponse {
  proposal: ProposalRecord;
  versions: ProposalVersionRecord[];
  statusLog: ProposalStatusLogRecord[];
  messages: OutreachMessage[];
  ownerProfile: OwnerProfile;
}

export interface LeadWorkspace {
  lead: Lead;
  messages: OutreachMessage[];
  replies: LeadReply[];
  stageLog: StageLogEntry[];
  followUps: FollowUpItem[];
  calls: CallRecord[];
  prototypes: PrototypeRecord[];
  previewLinks: PreviewLinkRecord[];
  proposals: ProposalRecord[];
  suggestedFollowUp: SuggestedFollowUp | null;
}

export interface DailySendStatus {
  sentToday: number;
  dailySendLimit: number;
  remainingToday: number;
  limitReached: boolean;
  lastSentAt: string | null;
  recommendedDelaySeconds: number;
}

export interface ComposeDraftsResult {
  created: OutreachMessage[];
  skipped: Array<{
    leadId: string;
    leadName: string;
    reason: string;
  }>;
  alreadyContactedWarnings: Array<{
    leadId: string;
    leadName: string;
    lastSentAt: string;
  }>;
}

export interface DashboardSummary {
  leadsCount: number;
  noWebsiteCount: number;
  notVerifiedCount: number;
  sentToday: number;
  dailySendLimit: number;
  repliesCount: number;
  interestedCount: number;
  followUpsDueCount: number;
  overdueCount: number;
  callsDueCount: number;
}

export interface SessionInfo {
  mode: 'local' | 'lan';
  authenticated: boolean;
  deviceName?: string | null;
  phoneConnectionEnabled: boolean;
}

export interface PairedDevice {
  id: string;
  name: string;
  pairedAt: string;
  lastSeenAt: string | null;
  revokedAt: string | null;
}

export interface PhoneSettingsResponse {
  settings: {
    enabled: boolean;
    failedAttempts: number;
    lockedUntil: string | null;
    updatedAt: string;
  };
  lan: {
    running: boolean;
    addresses: string[];
    urls: string[];
    error: string | null;
  };
  devices: PairedDevice[];
}

export interface PairingCodeResponse {
  code: string;
  expiresAt: string;
  createdAt: string;
}

export interface DatabaseHealth {
  status: 'ok';
  database: 'ready';
  schemaVersion: number;
  migrationsApplied: number;
  tables: string[];
  approvalRequiredForSend: true;
}

export type DatabaseConnectionState =
  | { state: 'connecting' }
  | { state: 'ready'; health: DatabaseHealth }
  | { state: 'error'; message: string };
