import {
  notifyDeviceUnauthorized,
  readDeviceToken,
} from './deviceAuthStorage';
import type {
  CallOutcome,
  CallOutlineSection,
  CallPrepData,
  CallPrepDraft,
  CallRecord,
  ComposeDraftsResult,
  CurrencyCode,
  DailySendStatus,
  DashboardSummary,
  DatabaseHealth,
  FollowUpBoard,
  FollowUpChannel,
  FollowUpItem,
  HostingStatus,
  Lead,
  LeadDraftInput,
  LeadFinderSettings,
  LeadListResponse,
  LeadReply,
  LeadSearchSummary,
  LeadStage,
  LeadWorkspace,
  MessageChannel,
  MessageDeliveryStatus,
  MessageTemplate,
  OutreachMessage,
  OwnerProfile,
  PairedDevice,
  PairingCodeResponse,
  PhoneSettingsResponse,
  PipelineOverview,
  PreviewLinkRecord,
  ProposalDetailResponse,
  ProposalRecord,
  ProposalReminder,
  ProposalStarterPreset,
  ProposalStatus,
  ProposalStatusLogRecord,
  ProposalSummary,
  ProposalVersionRecord,
  PrototypeBuildSpec,
  PrototypeColorPreset,
  PrototypeRecord,
  PrototypeTemplateId,
  PrototypeTemplateMeta,
  ReplyType,
  SessionInfo,
  StageLogEntry,
  TemplateDraftInput,
  WebsiteStatus,
} from './types';

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = readDeviceToken();
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return fetch(input, { ...init, headers });
}

async function readJson<T>(response: Response, skipAuthRedirect = false): Promise<T> {
  const payload = (await response.json().catch(() => null)) as
    | (T & { error?: string; code?: string })
    | null;
  if (!response.ok) {
    const message =
      payload && typeof payload.error === 'string'
        ? payload.error
        : `Request failed with status ${response.status}`;
    if (
      !skipAuthRedirect &&
      (response.status === 401 || payload?.code === 'PHONE_ACCESS_OFF')
    ) {
      notifyDeviceUnauthorized(message);
    }
    throw new ApiError(response.status, message, payload?.code);
  }
  return payload as T;
}

export function getLocalDayBounds(): { dayStart: string; dayEnd: string } {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  return {
    dayStart: start.toISOString(),
    dayEnd: end.toISOString(),
  };
}

export function getLocalTodayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export async function fetchDatabaseHealth(signal?: AbortSignal): Promise<DatabaseHealth> {
  const response = await apiFetch('/api/health', {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  return readJson<DatabaseHealth>(response, true);
}

/* Auth & Phone connection */
export async function fetchSession(signal?: AbortSignal): Promise<SessionInfo> {
  const response = await apiFetch('/api/auth/session', {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  return readJson<SessionInfo>(response, true);
}

export async function pairPhoneDevice(input: {
  code: string;
  deviceName: string;
}): Promise<{ token: string; device: PairedDevice }> {
  const response = await apiFetch('/api/phone/pair', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(input),
  });
  return readJson<{ token: string; device: PairedDevice }>(response, true);
}

export async function fetchPhoneSettings(signal?: AbortSignal): Promise<PhoneSettingsResponse> {
  const response = await apiFetch('/api/phone/settings', {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  return readJson<PhoneSettingsResponse>(response);
}

export async function setPhoneConnectionEnabled(enabled: boolean): Promise<PhoneSettingsResponse> {
  const response = await apiFetch('/api/phone/settings', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ enabled }),
  });
  return readJson<PhoneSettingsResponse>(response);
}

export async function generatePairingCode(): Promise<PairingCodeResponse> {
  const response = await apiFetch('/api/phone/pairing-code', {
    method: 'POST',
    headers: { Accept: 'application/json' },
  });
  return readJson<PairingCodeResponse>(response);
}

export async function revokePairedDevice(id: string): Promise<{ devices: PairedDevice[] }> {
  const response = await apiFetch(`/api/phone/devices/${encodeURIComponent(id)}/revoke`, {
    method: 'POST',
    headers: { Accept: 'application/json' },
  });
  return readJson<{ devices: PairedDevice[] }>(response);
}

/* Dashboard */
export async function fetchDashboardSummary(signal?: AbortSignal): Promise<DashboardSummary> {
  const { dayStart, dayEnd } = getLocalDayBounds();
  const url = new URL('/api/dashboard/summary', window.location.origin);
  url.searchParams.set('today', getLocalTodayKey());
  url.searchParams.set('dayStart', dayStart);
  url.searchParams.set('dayEnd', dayEnd);
  const response = await apiFetch(`${url.pathname}${url.search}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  return readJson<DashboardSummary>(response);
}

/* Leads */
export async function fetchSuggestedCategories(signal?: AbortSignal): Promise<string[]> {
  const response = await apiFetch('/api/leads/categories', {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  const data = await readJson<{ categories: string[] }>(response);
  return data.categories;
}

export interface FetchLeadsParams {
  q?: string;
  category?: string;
  websiteStatus?: WebsiteStatus | '';
  includeExcluded?: boolean;
}

export async function fetchLeads(
  params: FetchLeadsParams,
  signal?: AbortSignal,
): Promise<LeadListResponse> {
  const url = new URL('/api/leads', window.location.origin);
  if (params.q && params.q.trim()) url.searchParams.set('q', params.q.trim());
  if (params.category && params.category.trim()) url.searchParams.set('category', params.category.trim());
  if (params.websiteStatus) url.searchParams.set('websiteStatus', params.websiteStatus);
  if (params.includeExcluded) url.searchParams.set('includeExcluded', 'true');

  const response = await apiFetch(`${url.pathname}${url.search}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  return readJson<LeadListResponse>(response);
}

export async function fetchLeadFinderSettings(signal?: AbortSignal): Promise<LeadFinderSettings> {
  const response = await apiFetch('/api/lead-finder/settings', {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  return readJson<LeadFinderSettings>(response);
}

export async function updateLeadFinderSettings(patch: {
  defaultCountryCode?: string;
  googleMapsEnabled?: boolean;
  googleMapsHeadless?: boolean;
}): Promise<LeadFinderSettings> {
  const response = await apiFetch('/api/lead-finder/settings', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(patch),
  });
  return readJson<LeadFinderSettings>(response);
}

export async function searchOpenStreetMapLeads(
  input: {
    category: string;
    area: string;
    sourceId?: string;
    onlyNoWebsite?: boolean;
  },
  signal?: AbortSignal,
): Promise<LeadSearchSummary> {
  const response = await apiFetch('/api/leads/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(input),
    signal,
  });
  return readJson<LeadSearchSummary>(response);
}

export async function createManualLead(input: LeadDraftInput): Promise<Lead> {
  const response = await apiFetch('/api/leads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ ...input, source: 'Manual' }),
  });
  const data = await readJson<{ lead: Lead }>(response);
  return data.lead;
}

export async function updateLead(
  id: string,
  patch: Partial<LeadDraftInput> & { excluded?: boolean },
): Promise<Lead> {
  const response = await apiFetch(`/api/leads/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(patch),
  });
  const data = await readJson<{ lead: Lead }>(response);
  return data.lead;
}

export async function bulkSetLeadsExcluded(
  ids: string[],
  excluded: boolean,
): Promise<{ updatedCount: number; excluded: boolean }> {
  const response = await apiFetch('/api/leads/bulk-exclude', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ ids, excluded }),
  });
  return readJson<{ updatedCount: number; excluded: boolean }>(response);
}

/* Templates */
export async function fetchTemplates(
  channel?: MessageChannel,
  signal?: AbortSignal,
): Promise<MessageTemplate[]> {
  const url = new URL('/api/templates', window.location.origin);
  if (channel) url.searchParams.set('channel', channel);
  const response = await apiFetch(`${url.pathname}${url.search}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  const data = await readJson<{ templates: MessageTemplate[] }>(response);
  return data.templates;
}

export async function createTemplate(input: TemplateDraftInput): Promise<MessageTemplate> {
  const response = await apiFetch('/api/templates', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await readJson<{ template: MessageTemplate }>(response);
  return data.template;
}

export async function updateTemplate(
  id: string,
  patch: Partial<TemplateDraftInput>,
): Promise<MessageTemplate> {
  const response = await apiFetch(`/api/templates/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(patch),
  });
  const data = await readJson<{ template: MessageTemplate }>(response);
  return data.template;
}

export async function duplicateTemplate(id: string): Promise<MessageTemplate> {
  const response = await apiFetch(`/api/templates/${encodeURIComponent(id)}/duplicate`, {
    method: 'POST',
    headers: { Accept: 'application/json' },
  });
  const data = await readJson<{ template: MessageTemplate }>(response);
  return data.template;
}

export async function deleteTemplate(id: string): Promise<void> {
  const response = await apiFetch(`/api/templates/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Accept: 'application/json' },
  });
  await readJson<{ deleted: boolean }>(response);
}

/* Outreach status & settings */
export async function fetchOutreachStatus(signal?: AbortSignal): Promise<DailySendStatus> {
  const { dayStart, dayEnd } = getLocalDayBounds();
  const url = new URL('/api/outreach/status', window.location.origin);
  url.searchParams.set('dayStart', dayStart);
  url.searchParams.set('dayEnd', dayEnd);
  const response = await apiFetch(`${url.pathname}${url.search}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  return readJson<DailySendStatus>(response);
}

export async function updateDailySendLimit(
  dailySendLimit: number,
): Promise<{ status: DailySendStatus }> {
  const { dayStart, dayEnd } = getLocalDayBounds();
  const response = await apiFetch('/api/outreach/settings', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ dailySendLimit, dayStart, dayEnd }),
  });
  return readJson<{ status: DailySendStatus }>(response);
}

/* Messages */
export async function fetchMessages(
  params: { leadId?: string; channel?: MessageChannel; deliveryStatus?: MessageDeliveryStatus } = {},
  signal?: AbortSignal,
): Promise<OutreachMessage[]> {
  const url = new URL('/api/messages', window.location.origin);
  if (params.leadId) url.searchParams.set('leadId', params.leadId);
  if (params.channel) url.searchParams.set('channel', params.channel);
  if (params.deliveryStatus) url.searchParams.set('deliveryStatus', params.deliveryStatus);
  const response = await apiFetch(`${url.pathname}${url.search}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  const data = await readJson<{ messages: OutreachMessage[] }>(response);
  return data.messages;
}

export async function composeOutreachDrafts(input: {
  leadIds: string[];
  templateId: string;
  channel: MessageChannel;
}): Promise<ComposeDraftsResult> {
  const response = await apiFetch('/api/messages/compose', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(input),
  });
  return readJson<ComposeDraftsResult>(response);
}

export async function updateMessageDraft(
  id: string,
  patch: { recipient?: string; subject?: string | null; body?: string },
): Promise<{ message: OutreachMessage; approvalCleared: boolean }> {
  const response = await apiFetch(`/api/messages/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(patch),
  });
  return readJson<{ message: OutreachMessage; approvalCleared: boolean }>(response);
}

export async function deleteMessageDraft(id: string): Promise<void> {
  const response = await apiFetch(`/api/messages/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Accept: 'application/json' },
  });
  await readJson<{ deleted: boolean }>(response);
}

export async function approveMessage(id: string): Promise<OutreachMessage> {
  const response = await apiFetch(`/api/messages/${encodeURIComponent(id)}/approve`, {
    method: 'POST',
    headers: { Accept: 'application/json' },
  });
  const data = await readJson<{ message: OutreachMessage }>(response);
  return data.message;
}

export async function clearMessageApproval(id: string): Promise<OutreachMessage> {
  const response = await apiFetch(`/api/messages/${encodeURIComponent(id)}/clear-approval`, {
    method: 'POST',
    headers: { Accept: 'application/json' },
  });
  const data = await readJson<{ message: OutreachMessage }>(response);
  return data.message;
}

export async function prepareMessageSend(
  id: string,
  overrideDailyLimit = false,
): Promise<{
  message: OutreachMessage;
  url: string;
  dailyStatus: DailySendStatus;
  alreadyContactedAt: string | null;
}> {
  const { dayStart, dayEnd } = getLocalDayBounds();
  const response = await apiFetch(`/api/messages/${encodeURIComponent(id)}/prepare-send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ overrideDailyLimit, dayStart, dayEnd }),
  });
  return readJson(response);
}

export async function confirmMessageSent(
  id: string,
  overrideDailyLimit = false,
): Promise<{ message: OutreachMessage; dailyStatus: DailySendStatus }> {
  const { dayStart, dayEnd } = getLocalDayBounds();
  const response = await apiFetch(`/api/messages/${encodeURIComponent(id)}/confirm-sent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ overrideDailyLimit, dayStart, dayEnd }),
  });
  return readJson(response);
}

/* Pipeline, replies, lead workspace, and follow-ups */
export async function fetchPipeline(
  stage?: LeadStage | '',
  signal?: AbortSignal,
): Promise<PipelineOverview> {
  const url = new URL('/api/pipeline', window.location.origin);
  if (stage) url.searchParams.set('stage', stage);
  const response = await apiFetch(`${url.pathname}${url.search}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  return readJson<PipelineOverview>(response);
}

export async function fetchLeadWorkspace(
  leadId: string,
  signal?: AbortSignal,
): Promise<LeadWorkspace> {
  const url = new URL(`/api/leads/${encodeURIComponent(leadId)}/workspace`, window.location.origin);
  url.searchParams.set('today', getLocalTodayKey());
  const response = await apiFetch(`${url.pathname}${url.search}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  return readJson<LeadWorkspace>(response);
}

export async function updateLeadStage(
  leadId: string,
  stage: LeadStage,
  detail?: string,
): Promise<{ lead: Lead; stageLog: StageLogEntry | null }> {
  const response = await apiFetch(`/api/leads/${encodeURIComponent(leadId)}/stage`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ stage, detail }),
  });
  return readJson(response);
}

export async function recordLeadReply(
  leadId: string,
  input: {
    replyType: ReplyType;
    messageId?: string | null;
    note?: string | null;
    followUp?: {
      dueDate: string;
      channel: FollowUpChannel;
      reason: string;
      note?: string | null;
    } | null;
  },
): Promise<{
  reply: LeadReply;
  stageLog: StageLogEntry | null;
  newStage: LeadStage;
  createdFollowUpId: string | null;
  lead: Lead;
}> {
  const response = await apiFetch(`/api/leads/${encodeURIComponent(leadId)}/replies`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(input),
  });
  return readJson(response);
}

export async function fetchFollowUpBoard(signal?: AbortSignal): Promise<FollowUpBoard> {
  const url = new URL('/api/follow-ups', window.location.origin);
  url.searchParams.set('today', getLocalTodayKey());
  const response = await apiFetch(`${url.pathname}${url.search}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  return readJson<FollowUpBoard>(response);
}

export async function createFollowUp(input: {
  leadId: string;
  messageId?: string | null;
  dueDate: string;
  channel: FollowUpChannel;
  reason?: string | null;
  note?: string | null;
}): Promise<FollowUpItem> {
  const response = await apiFetch('/api/follow-ups', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await readJson<{ followUp: FollowUpItem }>(response);
  return data.followUp;
}

export async function rescheduleFollowUp(id: string, dueDate: string): Promise<FollowUpItem> {
  const response = await apiFetch(`/api/follow-ups/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ dueDate }),
  });
  const data = await readJson<{ followUp: FollowUpItem }>(response);
  return data.followUp;
}

export async function completeFollowUp(id: string): Promise<FollowUpItem> {
  const response = await apiFetch(`/api/follow-ups/${encodeURIComponent(id)}/complete`, {
    method: 'POST',
    headers: { Accept: 'application/json' },
  });
  const data = await readJson<{ followUp: FollowUpItem }>(response);
  return data.followUp;
}

export async function deleteFollowUp(id: string): Promise<void> {
  const response = await apiFetch(`/api/follow-ups/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Accept: 'application/json' },
  });
  await readJson<{ deleted: boolean }>(response);
}

/* Call preparation & call notes */
export async function fetchCallPrep(leadId: string, signal?: AbortSignal): Promise<CallPrepData> {
  const response = await apiFetch(`/api/leads/${encodeURIComponent(leadId)}/call-prep`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  return readJson<CallPrepData>(response);
}

export async function saveCallPrepDraft(
  leadId: string,
  patch: {
    prepNotes?: string;
    liveNotes?: string;
    customOutline?: CallOutlineSection[] | null;
  },
): Promise<CallPrepDraft> {
  const response = await apiFetch(`/api/leads/${encodeURIComponent(leadId)}/call-prep`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(patch),
  });
  const data = await readJson<{ draft: CallPrepDraft }>(response);
  return data.draft;
}

export async function resetCallOutline(leadId: string): Promise<{
  draft: CallPrepDraft;
  defaultOutline: CallOutlineSection[];
  activeOutline: CallOutlineSection[];
  hasCustomOutline: boolean;
}> {
  const response = await apiFetch(
    `/api/leads/${encodeURIComponent(leadId)}/call-prep/reset-outline`,
    {
      method: 'POST',
      headers: { Accept: 'application/json' },
    },
  );
  return readJson(response);
}

export async function recordCallOutcome(
  leadId: string,
  input: {
    outcome: CallOutcome;
    durationSeconds: number | null;
    notes: string | null;
    prepNotes: string | null;
    followUpId?: string | null;
    completeLinkedFollowUp?: boolean;
    stageOverride?: LeadStage | null;
    nextFollowUp?: {
      dueDate: string;
      channel: FollowUpChannel;
      reason: string;
    } | null;
  },
): Promise<{
  call: CallRecord;
  newStage: LeadStage;
  stageChanged: boolean;
  createdFollowUpId: string | null;
  lead: Lead;
}> {
  const response = await apiFetch(`/api/leads/${encodeURIComponent(leadId)}/calls`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(input),
  });
  return readJson(response);
}

/* Hosting credentials (laptop only) */
export async function fetchHostingStatus(signal?: AbortSignal): Promise<HostingStatus> {
  const response = await apiFetch('/api/hosting/status', {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  return readJson<HostingStatus>(response);
}

export async function saveNetlifyToken(token: string): Promise<HostingStatus> {
  const response = await apiFetch('/api/hosting/netlify', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ token }),
  });
  return readJson<HostingStatus>(response);
}

export async function clearNetlifyToken(): Promise<HostingStatus> {
  const response = await apiFetch('/api/hosting/netlify', {
    method: 'DELETE',
    headers: { Accept: 'application/json' },
  });
  return readJson<HostingStatus>(response);
}

/* Prototypes & preview links */
export async function fetchPrototypeCatalog(signal?: AbortSignal): Promise<{
  templates: PrototypeTemplateMeta[];
  colorPresets: PrototypeColorPreset[];
}> {
  const response = await apiFetch('/api/prototypes/catalog', {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  return readJson(response);
}

export async function fetchDefaultPrototypeSpec(
  leadId: string,
  templateId?: PrototypeTemplateId,
  signal?: AbortSignal,
): Promise<PrototypeBuildSpec> {
  const url = new URL(
    `/api/leads/${encodeURIComponent(leadId)}/prototypes/default`,
    window.location.origin,
  );
  if (templateId) {
    url.searchParams.set('templateId', templateId);
  }
  const response = await apiFetch(`${url.pathname}${url.search}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  const data = await readJson<{ spec: PrototypeBuildSpec }>(response);
  return data.spec;
}

export async function renderPrototypePreviewHtml(
  leadId: string,
  spec: PrototypeBuildSpec,
  signal?: AbortSignal,
): Promise<string> {
  const response = await apiFetch(
    `/api/leads/${encodeURIComponent(leadId)}/prototypes/preview-html`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(spec),
      signal,
    },
  );
  const data = await readJson<{ html: string }>(response);
  return data.html;
}

export async function buildPrototypeVersion(
  leadId: string,
  spec: PrototypeBuildSpec,
): Promise<PrototypeRecord> {
  const response = await apiFetch(`/api/leads/${encodeURIComponent(leadId)}/prototypes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(spec),
  });
  const data = await readJson<{ prototype: PrototypeRecord }>(response);
  return data.prototype;
}

export async function fetchSavedPrototypeHtml(
  prototypeId: string,
  signal?: AbortSignal,
): Promise<string> {
  const response = await apiFetch(
    `/api/prototypes/${encodeURIComponent(prototypeId)}/html`,
    {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    },
  );
  const data = await readJson<{ html: string }>(response);
  return data.html;
}

export async function downloadPrototypeZip(prototypeId: string): Promise<string> {
  const response = await apiFetch(`/api/prototypes/${encodeURIComponent(prototypeId)}/zip`, {
    method: 'GET',
  });
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new ApiError(
      response.status,
      payload?.error ?? `Could not export zip (status ${response.status}).`,
    );
  }
  const disposition = response.headers.get('Content-Disposition') ?? '';
  const match = /filename="([^"]+)"/.exec(disposition);
  const filename = match ? match[1] : 'prototype.zip';
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  return filename;
}

export async function publishPrototypePreview(
  prototypeId: string,
  expiryDays: number,
): Promise<PreviewLinkRecord> {
  const response = await apiFetch(
    `/api/prototypes/${encodeURIComponent(prototypeId)}/publish`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ expiryDays }),
    },
  );
  const data = await readJson<{ previewLink: PreviewLinkRecord }>(response);
  return data.previewLink;
}

export async function revokePreviewLink(linkId: string): Promise<PreviewLinkRecord> {
  const response = await apiFetch(
    `/api/preview-links/${encodeURIComponent(linkId)}/revoke`,
    {
      method: 'POST',
      headers: { Accept: 'application/json' },
    },
  );
  const data = await readJson<{ previewLink: PreviewLinkRecord }>(response);
  return data.previewLink;
}

export async function createPreviewSendDraft(
  linkId: string,
  input: { channel: MessageChannel; templateId: string },
): Promise<ComposeDraftsResult> {
  const response = await apiFetch(
    `/api/preview-links/${encodeURIComponent(linkId)}/send-draft`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(input),
    },
  );
  return readJson<ComposeDraftsResult>(response);
}

/* Owner profile & proposals */
export async function fetchOwnerProfile(signal?: AbortSignal): Promise<OwnerProfile> {
  const response = await apiFetch('/api/owner-profile', {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  return readJson<OwnerProfile>(response);
}

export async function updateOwnerProfile(patch: {
  ownerName?: string;
  businessName?: string;
  phone?: string;
  email?: string;
  defaultCurrency?: CurrencyCode;
}): Promise<OwnerProfile> {
  const response = await apiFetch('/api/owner-profile', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(patch),
  });
  return readJson<OwnerProfile>(response);
}

export async function fetchProposalCatalog(signal?: AbortSignal): Promise<{
  presets: ProposalStarterPreset[];
  currencies: CurrencyCode[];
  defaultCurrency: CurrencyCode;
}> {
  const response = await apiFetch('/api/proposals/catalog', {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  return readJson(response);
}

export async function fetchProposals(
  params: { status?: ProposalStatus | ''; q?: string; leadId?: string } = {},
  signal?: AbortSignal,
): Promise<{
  proposals: ProposalRecord[];
  summary: ProposalSummary;
  reminders: ProposalReminder[];
}> {
  const url = new URL('/api/proposals', window.location.origin);
  url.searchParams.set('today', getLocalTodayKey());
  if (params.status) url.searchParams.set('status', params.status);
  if (params.q && params.q.trim()) url.searchParams.set('q', params.q.trim());
  if (params.leadId) url.searchParams.set('leadId', params.leadId);
  const response = await apiFetch(`${url.pathname}${url.search}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  return readJson(response);
}

export async function fetchProposalDetail(
  id: string,
  signal?: AbortSignal,
): Promise<ProposalDetailResponse> {
  const response = await apiFetch(`/api/proposals/${encodeURIComponent(id)}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  return readJson<ProposalDetailResponse>(response);
}

export async function createProposal(input: {
  leadId: string;
  title: string;
  summary?: string | null;
  deliverables: Array<{ name: string; description?: string | null; unitPriceMinor: number }>;
  currency: CurrencyCode;
  timelineDays?: number | null;
  milestones?: string[];
  advancePercent: number;
  paymentTermsNote?: string | null;
  validUntil?: string | null;
  clientNotes?: string | null;
  privateNotes?: string | null;
}): Promise<ProposalRecord> {
  const response = await apiFetch('/api/proposals', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await readJson<{ proposal: ProposalRecord }>(response);
  return data.proposal;
}

export async function updateProposal(
  id: string,
  patch: {
    title?: string;
    summary?: string | null;
    deliverables?: Array<{ name: string; description?: string | null; unitPriceMinor: number }>;
    currency?: CurrencyCode;
    timelineDays?: number | null;
    milestones?: string[];
    advancePercent?: number;
    paymentTermsNote?: string | null;
    validUntil?: string;
    clientNotes?: string | null;
    privateNotes?: string | null;
  },
): Promise<{
  proposal: ProposalRecord;
  createdNewVersion: boolean;
  versions: ProposalVersionRecord[];
  statusLog: ProposalStatusLogRecord[];
}> {
  const response = await apiFetch(`/api/proposals/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(patch),
  });
  return readJson(response);
}

export async function changeProposalStatus(
  id: string,
  status: ProposalStatus,
  reason?: string,
): Promise<{
  proposal: ProposalRecord;
  leadStageChangedTo: string | null;
  statusLog: ProposalStatusLogRecord[];
}> {
  const response = await apiFetch(`/api/proposals/${encodeURIComponent(id)}/status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ status, reason }),
  });
  return readJson(response);
}

export async function fetchProposalHtml(
  id: string,
  version?: number,
  signal?: AbortSignal,
): Promise<string> {
  const url = new URL(`/api/proposals/${encodeURIComponent(id)}/html`, window.location.origin);
  if (version) url.searchParams.set('version', String(version));
  const response = await apiFetch(`${url.pathname}${url.search}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  const data = await readJson<{ html: string }>(response);
  return data.html;
}

export async function downloadProposalPdf(id: string, version?: number): Promise<string> {
  const url = new URL(`/api/proposals/${encodeURIComponent(id)}/pdf`, window.location.origin);
  if (version) url.searchParams.set('version', String(version));
  const response = await apiFetch(`${url.pathname}${url.search}`, { method: 'GET' });
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new ApiError(
      response.status,
      payload?.error ?? `Could not export PDF (status ${response.status}).`,
    );
  }
  const disposition = response.headers.get('Content-Disposition') ?? '';
  const match = /filename="([^"]+)"/.exec(disposition);
  const filename = match ? match[1] : 'proposal.pdf';
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  return filename;
}

export async function openProposalPdfFolder(
  id: string,
  version?: number,
): Promise<{ filename: string; absPath: string; relPath: string }> {
  const response = await apiFetch(
    `/api/proposals/${encodeURIComponent(id)}/open-pdf-folder`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(version ? { version } : {}),
    },
  );
  return readJson(response);
}

export async function createProposalSendDraft(
  id: string,
  input: { channel: MessageChannel; templateId: string },
): Promise<ComposeDraftsResult> {
  const response = await apiFetch(`/api/proposals/${encodeURIComponent(id)}/send-draft`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(input),
  });
  return readJson<ComposeDraftsResult>(response);
}
