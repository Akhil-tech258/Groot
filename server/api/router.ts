import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { OwnerProfileRepository } from '../data/ownerProfileRepository.ts';
import {
  ProposalNotFoundError,
  ProposalStateError,
  type ProposalDeliverableInput,
  type ProposalRepository,
} from '../data/proposalRepository.ts';
import {
  formatMinorCurrency,
  isCurrencyCode,
  SUPPORTED_CURRENCIES,
} from '../logic/proposalMoney.ts';
import { PROPOSAL_STARTER_PRESETS } from '../logic/proposalPresets.ts';
import { isProposalStatus } from '../logic/proposalRules.ts';
import type { ProposalService } from '../logic/proposalService.ts';
import {
  HostingError,
} from '../data/hosting/types.ts';
import type { HostingConfigStore } from '../data/hostingConfigStore.ts';
import {
  PreviewLinkNotFoundError,
  PrototypeNotFoundError,
  type PrototypeRepository,
} from '../data/prototypeRepository.ts';
import type { PrototypeService } from '../logic/prototypeService.ts';
import {
  COLOR_PRESETS,
  isColorPresetId,
  isPrototypeTemplateId,
  PROTOTYPE_TEMPLATES,
  type PrototypeMenuItem,
} from '../logic/prototypeTemplates.ts';
import {
  DeviceNotFoundError,
  PairingError,
  type PhoneAccessRepository,
} from '../data/phoneAccessRepository.ts';
import type { DashboardSummary } from '../logic/dashboardService.ts';
import type { RemoteTransportState } from '../logic/lanServerController.ts';
import {
  extractBearerToken,
  isRequestOriginAllowed,
} from '../logic/phoneAuth.ts';
import type { CallRepository } from '../data/callRepository.ts';
import {
  FollowUpNotFoundError,
  type FollowUpRepository,
} from '../data/followUpRepository.ts';
import type { LeadFinderSettingsRepository } from '../data/leadFinderSettingsRepository.ts';
import {
  DuplicateLeadError,
  LeadNotFoundError,
  type LeadRepository,
} from '../data/leadRepository.ts';
import type { PipelineRepository } from '../data/pipelineRepository.ts';
import type {
  LeadPatchInput,
  LeadWriteInput,
  SocialLinks,
  WebsiteStatus,
} from '../data/leadTypes.ts';
import {
  MessageNotFoundError,
  MessageStateError,
  type MessageRepository,
} from '../data/messageRepository.ts';
import {
  TemplateNotFoundError,
  type TemplateRepository,
} from '../data/templateRepository.ts';
import { LeadSourceError } from '../data/sources/types.ts';
import type {
  MessageApprovalStatus,
  MessageChannel,
  MessageDeliveryStatus,
} from '../logic/approvalPolicy.ts';
import type { HealthSnapshot } from '../logic/healthService.ts';
import type { LeadFinderService } from '../logic/leadFinderService.ts';
import { buildCallTalkingOutline, type CallOutlineSection } from '../logic/callOutline.ts';
import { isCallOutcome } from '../logic/callRules.ts';
import { listSuggestedCategories } from '../logic/osmCategories.ts';
import {
  getLocalDateKey,
  isValidDateKey,
  type FollowUpChannel,
} from '../logic/followUpRules.ts';
import {
  isLeadStage,
  isReplyType,
} from '../logic/stageRules.ts';
import {
  DailyLimitReachedError,
  type OutreachService,
} from '../logic/outreachService.ts';

const MAX_BODY_BYTES = 256 * 1024;
const VALID_WEBSITE_STATUSES = new Set<WebsiteStatus>([
  'has_website',
  'no_website',
  'not_verified',
]);
const VALID_CHANNELS = new Set<MessageChannel>(['whatsapp', 'email']);
const VALID_FOLLOW_UP_CHANNELS = new Set<FollowUpChannel>(['whatsapp', 'email', 'call', 'other']);
const VALID_APPROVAL_STATUSES = new Set<MessageApprovalStatus>([
  'pending',
  'approved',
  'rejected',
]);
const VALID_DELIVERY_STATUSES = new Set<MessageDeliveryStatus>([
  'draft',
  'queued',
  'sent',
  'failed',
  'received',
]);

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  const json = JSON.stringify(body);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(json);
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buffer.length;
    if (totalBytes > MAX_BODY_BYTES) {
      throw new Error('BODY_TOO_LARGE');
    }
    chunks.push(buffer);
  }

  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) {
    return {};
  }
  const parsed = JSON.parse(raw) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('INVALID_JSON_OBJECT');
  }
  return parsed as Record<string, unknown>;
}

function asOptionalString(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') return undefined;
  return value;
}

function asSocialLinks(value: unknown): SocialLinks | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const obj = value as Record<string, unknown>;
  const links: SocialLinks = {};
  const keys: Array<keyof SocialLinks> = [
    'instagram',
    'facebook',
    'twitter',
    'linkedin',
    'youtube',
    'tiktok',
    'telegram',
  ];
  for (const key of keys) {
    if (typeof obj[key] === 'string') {
      links[key] = obj[key];
    }
  }
  return links;
}

function asWebsiteStatus(value: unknown): WebsiteStatus | undefined {
  if (typeof value === 'string' && VALID_WEBSITE_STATUSES.has(value as WebsiteStatus)) {
    return value as WebsiteStatus;
  }
  return undefined;
}

function asChannel(value: unknown): MessageChannel | undefined {
  if (typeof value === 'string' && VALID_CHANNELS.has(value as MessageChannel)) {
    return value as MessageChannel;
  }
  return undefined;
}

function asFollowUpChannel(value: unknown): FollowUpChannel | undefined {
  if (typeof value === 'string' && VALID_FOLLOW_UP_CHANNELS.has(value as FollowUpChannel)) {
    return value as FollowUpChannel;
  }
  return undefined;
}

function parseDayBounds(
  dayStart: unknown,
  dayEnd: unknown,
): { startIso: string; endIso: string } | undefined {
  if (typeof dayStart !== 'string' || typeof dayEnd !== 'string') {
    return undefined;
  }
  const startMs = Date.parse(dayStart);
  const endMs = Date.parse(dayEnd);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return undefined;
  }
  if (endMs - startMs > 48 * 60 * 60 * 1000) {
    return undefined;
  }
  return {
    startIso: new Date(startMs).toISOString(),
    endIso: new Date(endMs).toISOString(),
  };
}

function parseLeadWriteInput(body: Record<string, unknown>): LeadWriteInput | string {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const category = typeof body.category === 'string' ? body.category.trim() : '';
  if (!name) return 'Business name is required.';
  if (!category) return 'Category is required.';

  if (body.websiteStatus !== undefined && !asWebsiteStatus(body.websiteStatus)) {
    return 'Invalid website status.';
  }

  return {
    name,
    ownerName: asOptionalString(body.ownerName),
    category,
    address: asOptionalString(body.address),
    area: asOptionalString(body.area),
    phone: asOptionalString(body.phone),
    whatsapp: asOptionalString(body.whatsapp),
    email: asOptionalString(body.email),
    website: asOptionalString(body.website),
    websiteStatus: asWebsiteStatus(body.websiteStatus),
    socialLinks: asSocialLinks(body.socialLinks),
    source: asOptionalString(body.source) ?? 'Manual',
    openingHours: asOptionalString(body.openingHours),
    rating: typeof body.rating === 'number' && Number.isFinite(body.rating) ? body.rating : null,
    reviewCount:
      typeof body.reviewCount === 'number' && Number.isInteger(body.reviewCount)
        ? body.reviewCount
        : null,
    notes: asOptionalString(body.notes),
  };
}

function parseLeadPatchInput(body: Record<string, unknown>): LeadPatchInput | string {
  if (body.websiteStatus !== undefined && !asWebsiteStatus(body.websiteStatus)) {
    return 'Invalid website status.';
  }

  const patch: LeadPatchInput = {};
  if (typeof body.name === 'string') patch.name = body.name;
  if ('ownerName' in body) patch.ownerName = asOptionalString(body.ownerName);
  if (typeof body.category === 'string') patch.category = body.category;
  if ('address' in body) patch.address = asOptionalString(body.address);
  if ('area' in body) patch.area = asOptionalString(body.area);
  if ('phone' in body) patch.phone = asOptionalString(body.phone);
  if ('whatsapp' in body) patch.whatsapp = asOptionalString(body.whatsapp);
  if ('email' in body) patch.email = asOptionalString(body.email);
  if ('website' in body) patch.website = asOptionalString(body.website);
  if ('websiteStatus' in body) patch.websiteStatus = asWebsiteStatus(body.websiteStatus);
  if ('socialLinks' in body) patch.socialLinks = asSocialLinks(body.socialLinks);
  if ('source' in body) patch.source = asOptionalString(body.source);
  if ('openingHours' in body) patch.openingHours = asOptionalString(body.openingHours);
  if ('rating' in body) {
    patch.rating =
      typeof body.rating === 'number' && Number.isFinite(body.rating) ? body.rating : null;
  }
  if ('reviewCount' in body) {
    patch.reviewCount =
      typeof body.reviewCount === 'number' && Number.isInteger(body.reviewCount)
        ? body.reviewCount
        : null;
  }
  if ('notes' in body) patch.notes = asOptionalString(body.notes);
  if (typeof body.excluded === 'boolean') patch.excluded = body.excluded;
  return patch;
}

function serveStaticAsset(staticDir: string, pathname: string, res: ServerResponse): void {
  if (!fs.existsSync(staticDir)) {
    sendJson(res, 404, {
      error: 'Frontend build not found. Run npm run build or npm run dev.',
    });
    return;
  }

  const normalized = pathname === '/' ? '/index.html' : pathname;
  const candidate = path.resolve(staticDir, `.${normalized}`);

  if (!candidate.startsWith(path.resolve(staticDir))) {
    sendJson(res, 403, { error: 'Forbidden path.' });
    return;
  }

  let targetPath = candidate;
  if (!fs.existsSync(targetPath) || fs.statSync(targetPath).isDirectory()) {
    if (path.extname(normalized) !== '') {
      sendJson(res, 404, { error: 'Not found.' });
      return;
    }
    targetPath = path.join(staticDir, 'index.html');
  }

  const ext = path.extname(targetPath).toLowerCase();
  const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
  const cacheControl = ext === '.html' ? 'no-store' : 'public, max-age=3600';

  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
  });
  fs.createReadStream(targetPath).pipe(res);
}

function parsePrototypeItems(value: unknown): PrototypeMenuItem[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item)))
    .slice(0, 24)
    .map((item) => ({
      title: typeof item.title === 'string' ? item.title : '',
      detail: typeof item.detail === 'string' ? item.detail : '',
      note: typeof item.note === 'string' ? item.note : '',
    }));
}

function parsePrototypeSpecInput(body: Record<string, unknown>):
  | {
      templateId: (typeof PROTOTYPE_TEMPLATES)[number]['id'];
      colorPreset: (typeof COLOR_PRESETS)[number]['id'];
      tagline: string;
      aboutText: string;
      items: PrototypeMenuItem[];
      openingHours: string;
    }
  | string {
  if (!isPrototypeTemplateId(body.templateId)) {
    return 'Choose a valid prototype template.';
  }
  if (!isColorPresetId(body.colorPreset)) {
    return 'Choose a valid color preset.';
  }
  return {
    templateId: body.templateId,
    colorPreset: body.colorPreset,
    tagline: typeof body.tagline === 'string' ? body.tagline.slice(0, 240) : '',
    aboutText: typeof body.aboutText === 'string' ? body.aboutText.slice(0, 2000) : '',
    items: parsePrototypeItems(body.items),
    openingHours: typeof body.openingHours === 'string' ? body.openingHours.slice(0, 400) : '',
  };
}

function servePrototypeStaticAsset(
  absFolder: string,
  subPath: string,
  res: ServerResponse,
): void {
  const resolvedRoot = path.resolve(absFolder);
  const normalized = !subPath || subPath === '/' ? 'index.html' : subPath.replace(/^\/+/, '');
  const candidate = path.resolve(resolvedRoot, normalized);

  if (candidate !== resolvedRoot && !candidate.startsWith(`${resolvedRoot}${path.sep}`)) {
    sendJson(res, 403, { error: 'Forbidden path.' });
    return;
  }

  if (!fs.existsSync(candidate) || fs.statSync(candidate).isDirectory()) {
    sendJson(res, 404, { error: 'Prototype file not found.' });
    return;
  }

  const ext = path.extname(candidate).toLowerCase();
  const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
  });
  fs.createReadStream(candidate).pipe(res);
}

function buildInlinedSavedPrototypeHtml(absFolder: string): string {
  const indexPath = path.join(absFolder, 'index.html');
  if (!fs.existsSync(indexPath)) {
    throw new Error('Prototype file missing on disk: index.html');
  }
  let html = fs.readFileSync(indexPath, 'utf8');
  const cssPath = path.join(absFolder, 'styles.css');
  if (fs.existsSync(cssPath)) {
    const css = fs.readFileSync(cssPath, 'utf8');
    html = html.replace('<link rel="stylesheet" href="styles.css" />', () => `<style>${css}</style>`);
  }
  const jsPath = path.join(absFolder, 'script.js');
  if (fs.existsSync(jsPath)) {
    const js = fs.readFileSync(jsPath, 'utf8');
    html = html.replace('<script src="script.js" defer></script>', () => `<script>${js}</script>`);
  }
  return html;
}

function parseDeliverablesInput(value: unknown): ProposalDeliverableInput[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item)))
    .slice(0, 60)
    .map((item) => ({
      name: typeof item.name === 'string' ? item.name.slice(0, 160) : '',
      description: typeof item.description === 'string' ? item.description.slice(0, 500) : null,
      unitPriceMinor: Number(item.unitPriceMinor),
    }));
}

function parseMilestonesInput(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string')
    .slice(0, 30)
    .map((item) => item.slice(0, 240));
}

function formatShortDate(dateKey: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return dateKey;
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(y, m - 1, d));
}

function openFileInExplorer(absPath: string): void {
  if (process.platform === 'win32') {
    spawn('explorer.exe', [`/select,${absPath}`], {
      detached: true,
      stdio: 'ignore',
    }).unref();
  } else if (process.platform === 'darwin') {
    spawn('open', ['-R', absPath], {
      detached: true,
      stdio: 'ignore',
    }).unref();
  }
}

function handleApiError(res: ServerResponse, error: unknown): void {
  if (error instanceof ProposalStateError) {
    sendJson(res, error.httpStatus, { error: error.message });
    return;
  }
  if (error instanceof HostingError) {
    sendJson(res, error.httpStatus, { error: error.message, code: error.code });
    return;
  }
  if (error instanceof PairingError) {
    sendJson(res, error.httpStatus, { error: error.message, code: error.code });
    return;
  }
  if (error instanceof DailyLimitReachedError) {
    sendJson(res, 409, {
      error: error.message,
      code: 'DAILY_LIMIT_REACHED',
      dailyStatus: error.status,
    });
    return;
  }
  if (error instanceof MessageStateError) {
    sendJson(res, error.httpStatus, { error: error.message });
    return;
  }
  if (error instanceof LeadSourceError) {
    sendJson(res, error.httpStatus, { error: error.message, kind: error.kind });
    return;
  }
  if (error instanceof DuplicateLeadError) {
    sendJson(res, 409, { error: error.message, existingLeadId: error.existingLeadId });
    return;
  }
  if (
    error instanceof LeadNotFoundError ||
    error instanceof TemplateNotFoundError ||
    error instanceof MessageNotFoundError ||
    error instanceof FollowUpNotFoundError ||
    error instanceof DeviceNotFoundError ||
    error instanceof PrototypeNotFoundError ||
    error instanceof PreviewLinkNotFoundError ||
    error instanceof ProposalNotFoundError
  ) {
    sendJson(res, 404, { error: error.message });
    return;
  }
  if (error instanceof Error) {
    if (error.message === 'BODY_TOO_LARGE') {
      sendJson(res, 413, { error: 'Request payload is too large.' });
      return;
    }
    if (error.message === 'INVALID_JSON_OBJECT' || error instanceof SyntaxError) {
      sendJson(res, 400, { error: 'Request body must be a valid JSON object.' });
      return;
    }
    sendJson(res, 400, { error: error.message });
    return;
  }
  sendJson(res, 500, { error: 'Unexpected local server error.' });
}

export interface RouterDependencies {
  staticDir: string;
  getHealth: () => HealthSnapshot;
  leads: LeadRepository;
  leadFinder: LeadFinderService;
  leadFinderSettings: LeadFinderSettingsRepository;
  templates: TemplateRepository;
  messages: MessageRepository;
  outreach: OutreachService;
  pipeline: PipelineRepository;
  followUps: FollowUpRepository;
  calls: CallRepository;
  phoneAccess: PhoneAccessRepository;
  prototypes: PrototypeRepository;
  prototypeService: PrototypeService;
  hostingConfig: HostingConfigStore;
  ownerProfile: OwnerProfileRepository;
  proposals: ProposalRepository;
  proposalService: ProposalService;
  getDashboardSummary: (params: {
    todayKey: string;
    dayBounds?: { startIso: string; endIso: string };
  }) => DashboardSummary;
  getLanState: () => RemoteTransportState;
  setLanEnabled: (enabled: boolean) => Promise<RemoteTransportState>;
  accessMode: 'local' | 'lan';
  allowedOrigins: Set<string>;
}

export function createRequestHandler(deps: RouterDependencies) {
  return (req: IncomingMessage, res: ServerResponse): void => {
    void (async () => {
      try {
        const method = req.method ?? 'GET';
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        const pathname = decodeURIComponent(url.pathname);

        if (pathname.startsWith('/api/')) {
          const originHeader =
            typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
          const fetchSiteHeader =
            typeof req.headers['sec-fetch-site'] === 'string'
              ? req.headers['sec-fetch-site']
              : undefined;
          if (
            !isRequestOriginAllowed({
              origin: originHeader,
              secFetchSite: fetchSiteHeader,
              allowedOrigins: deps.allowedOrigins,
            })
          ) {
            sendJson(res, 403, { error: 'Unexpected request origin.' });
            return;
          }
        }

        if (pathname === '/api/health') {
          if (method !== 'GET') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          sendJson(res, 200, deps.getHealth());
          return;
        }

        if (pathname === '/api/auth/session') {
          if (method !== 'GET') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          const phoneSettings = deps.phoneAccess.getSettings();
          if (deps.accessMode === 'local') {
            sendJson(res, 200, {
              mode: 'local',
              authenticated: true,
              phoneConnectionEnabled: phoneSettings.enabled,
            });
            return;
          }
          const token = extractBearerToken(req.headers.authorization);
          const device = deps.phoneAccess.authenticateToken(token);
          sendJson(res, 200, {
            mode: 'lan',
            authenticated: Boolean(device),
            deviceName: device?.name ?? null,
            phoneConnectionEnabled: phoneSettings.enabled,
          });
          return;
        }

        if (pathname === '/api/phone/pair') {
          if (method !== 'POST') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          const body = await readJsonBody(req);
          const code = typeof body.code === 'string' ? body.code : '';
          const deviceName = typeof body.deviceName === 'string' ? body.deviceName : '';
          const paired = deps.phoneAccess.pairWithCode(code, deviceName);
          sendJson(res, 201, paired);
          return;
        }

        // Desktop-only phone connection and hosting credential management routes.
        const isPhoneAdminRoute =
          pathname === '/api/phone/settings' ||
          pathname === '/api/phone/pairing-code' ||
          pathname === '/api/phone/devices' ||
          /^\/api\/phone\/devices\/[^/]+\/revoke$/.test(pathname);

        const isHostingAdminRoute =
          pathname === '/api/hosting/status' ||
          pathname === '/api/hosting/netlify';

        if (isHostingAdminRoute) {
          if (deps.accessMode !== 'local') {
            sendJson(res, 403, { error: 'Hosting credentials can only be managed on the laptop.' });
            return;
          }
          if (pathname === '/api/hosting/status') {
            if (method !== 'GET') {
              sendJson(res, 405, { error: 'Method not allowed.' });
              return;
            }
            sendJson(res, 200, deps.hostingConfig.getPublicStatus());
            return;
          }
          if (pathname === '/api/hosting/netlify') {
            if (method === 'PUT') {
              const body = await readJsonBody(req);
              const token = typeof body.token === 'string' ? body.token : '';
              const status = deps.hostingConfig.setNetlifyToken(token);
              sendJson(res, 200, status);
              return;
            }
            if (method === 'DELETE') {
              const status = deps.hostingConfig.clearNetlifyToken();
              sendJson(res, 200, status);
              return;
            }
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
        }

        if (isPhoneAdminRoute) {
          if (deps.accessMode !== 'local') {
            sendJson(res, 403, { error: 'Phone connection settings can only be changed on the laptop.' });
            return;
          }

          if (pathname === '/api/phone/settings') {
            if (method === 'GET') {
              sendJson(res, 200, {
                settings: deps.phoneAccess.getSettings(),
                lan: deps.getLanState(),
                devices: deps.phoneAccess.listDevices(),
              });
              return;
            }
            if (method === 'PATCH') {
              const body = await readJsonBody(req);
              if (typeof body.enabled !== 'boolean') {
                sendJson(res, 400, { error: 'enabled must be true or false.' });
                return;
              }
              const settings = deps.phoneAccess.setEnabled(body.enabled);
              const lan = await deps.setLanEnabled(body.enabled);
              sendJson(res, 200, {
                settings,
                lan,
                devices: deps.phoneAccess.listDevices(),
              });
              return;
            }
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }

          if (pathname === '/api/phone/pairing-code') {
            if (method !== 'POST') {
              sendJson(res, 405, { error: 'Method not allowed.' });
              return;
            }
            const created = deps.phoneAccess.createPairingCode();
            sendJson(res, 201, created);
            return;
          }

          if (pathname === '/api/phone/devices') {
            if (method !== 'GET') {
              sendJson(res, 405, { error: 'Method not allowed.' });
              return;
            }
            sendJson(res, 200, { devices: deps.phoneAccess.listDevices() });
            return;
          }

          const revokeMatch = /^\/api\/phone\/devices\/([^/]+)\/revoke$/.exec(pathname);
          if (revokeMatch) {
            if (method !== 'POST') {
              sendJson(res, 405, { error: 'Method not allowed.' });
              return;
            }
            deps.phoneAccess.revokeDevice(revokeMatch[1]);
            sendJson(res, 200, {
              revoked: true,
              devices: deps.phoneAccess.listDevices(),
            });
            return;
          }
        }

        // Authentication gate for every remaining API route when accessed over the LAN.
        if (pathname.startsWith('/api/') && deps.accessMode === 'lan') {
          if (!deps.phoneAccess.getSettings().enabled) {
            sendJson(res, 403, {
              error: 'Phone connection is turned off on the laptop.',
              code: 'PHONE_ACCESS_OFF',
            });
            return;
          }
          const token = extractBearerToken(req.headers.authorization);
          const device = deps.phoneAccess.authenticateToken(token);
          if (!device) {
            sendJson(res, 401, {
              error: 'Pairing required. Enter a one-time code from your laptop to connect.',
              code: 'DEVICE_UNAUTHORIZED',
            });
            return;
          }
        }

        // Dashboard summary counts
        if (pathname === '/api/dashboard/summary') {
          if (method !== 'GET') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          const rawToday = url.searchParams.get('today');
          const todayKey = isValidDateKey(rawToday) ? rawToday : getLocalDateKey();
          const dayBounds = parseDayBounds(
            url.searchParams.get('dayStart'),
            url.searchParams.get('dayEnd'),
          );
          sendJson(res, 200, deps.getDashboardSummary({ todayKey, dayBounds }));
          return;
        }

        if (pathname === '/api/leads/categories') {
          if (method !== 'GET') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          sendJson(res, 200, { categories: listSuggestedCategories() });
          return;
        }

        if (pathname === '/api/lead-finder/settings') {
          if (method === 'GET') {
            sendJson(res, 200, {
              ...deps.leadFinderSettings.get(),
              sources: deps.leadFinder.listSources(),
            });
            return;
          }
          if (method === 'PATCH' || method === 'PUT') {
            if (deps.accessMode !== 'local') {
              sendJson(res, 403, { error: 'Lead finder settings can only be changed on the laptop.' });
              return;
            }
            const body = await readJsonBody(req);
            const prev = deps.leadFinderSettings.get();
            const updated = deps.leadFinderSettings.update({
              defaultCountryCode:
                typeof body.defaultCountryCode === 'string' ? body.defaultCountryCode : undefined,
              googleMapsEnabled:
                typeof body.googleMapsEnabled === 'boolean' ? body.googleMapsEnabled : undefined,
              googleMapsHeadless:
                typeof body.googleMapsHeadless === 'boolean' ? body.googleMapsHeadless : undefined,
            });
            if (updated.defaultCountryCode !== prev.defaultCountryCode) {
              deps.leads.reclassifyAllPhones(updated.defaultCountryCode);
            }
            sendJson(res, 200, {
              ...updated,
              sources: deps.leadFinder.listSources(),
            });
            return;
          }
          sendJson(res, 405, { error: 'Method not allowed.' });
          return;
        }

        if (pathname === '/api/leads/search') {
          if (method !== 'POST') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          const body = await readJsonBody(req);
          const category = typeof body.category === 'string' ? body.category : '';
          const area = typeof body.area === 'string' ? body.area : '';
          const sourceId = typeof body.sourceId === 'string' ? body.sourceId : undefined;
          const onlyNoWebsite =
            typeof body.onlyNoWebsite === 'boolean' ? body.onlyNoWebsite : true;
          const summary = await deps.leadFinder.searchAndSave({
            category,
            area,
            sourceId,
            onlyNoWebsite,
          });
          sendJson(res, 200, summary);
          return;
        }

        if (pathname === '/api/leads/bulk-exclude') {
          if (method !== 'POST') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          const body = await readJsonBody(req);
          const ids = Array.isArray(body.ids)
            ? body.ids.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
            : [];
          const excluded = Boolean(body.excluded);
          if (ids.length === 0) {
            sendJson(res, 400, { error: 'Select at least one lead.' });
            return;
          }
          const updatedCount = deps.leads.setExcludedBulk(ids, excluded);
          sendJson(res, 200, { updatedCount, excluded });
          return;
        }

        if (pathname === '/api/leads') {
          if (method === 'GET') {
            const q = url.searchParams.get('q') ?? undefined;
            const category = url.searchParams.get('category') ?? undefined;
            const rawStatus = url.searchParams.get('websiteStatus');
            const websiteStatus = rawStatus ? asWebsiteStatus(rawStatus) : undefined;
            const includeExcluded = url.searchParams.get('includeExcluded') === 'true';

            const leads = deps.leads.list({
              q,
              category,
              websiteStatus,
              includeExcluded,
            });
            const summary = deps.leads.countSummary();
            sendJson(res, 200, { leads, summary });
            return;
          }

          if (method === 'POST') {
            const body = await readJsonBody(req);
            const parsed = parseLeadWriteInput(body);
            if (typeof parsed === 'string') {
              sendJson(res, 400, { error: parsed });
              return;
            }
            const lead = deps.leads.create(parsed);
            sendJson(res, 201, { lead });
            return;
          }

          sendJson(res, 405, { error: 'Method not allowed.' });
          return;
        }

        // Pipeline view
        if (pathname === '/api/pipeline') {
          if (method !== 'GET') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          const rawStage = url.searchParams.get('stage');
          if (rawStage && !isLeadStage(rawStage)) {
            sendJson(res, 400, { error: 'Invalid pipeline stage.' });
            return;
          }
          const stage = rawStage && isLeadStage(rawStage) ? rawStage : undefined;
          const overview = deps.pipeline.getPipelineOverview(stage);
          sendJson(res, 200, overview);
          return;
        }

        // Unified Lead workspace (details, messages, replies, stage log, follow-ups)
        const leadWorkspaceMatch = /^\/api\/leads\/([^/]+)\/workspace$/.exec(pathname);
        if (leadWorkspaceMatch) {
          if (method !== 'GET') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          const leadId = leadWorkspaceMatch[1];
          const lead = deps.leads.getById(leadId);
          if (!lead) {
            sendJson(res, 404, { error: 'Lead not found.' });
            return;
          }
          const rawToday = url.searchParams.get('today');
          const todayKey = isValidDateKey(rawToday) ? rawToday : getLocalDateKey();
          const messages = deps.messages.list({ leadId });
          const replies = deps.pipeline.listRepliesForLead(leadId);
          const stageLog = deps.pipeline.listStageLogForLead(leadId);
          const followUps = deps.followUps.listForLead(leadId);
          const calls = deps.calls.listCallsForLead(leadId);
          const prototypes = deps.prototypes.listForLead(leadId);
          const previewLinks = deps.prototypes.listPreviewLinksForLead(leadId);
          const proposals = deps.proposals.listForLead(leadId, todayKey);
          const suggestedFollowUp =
            deps.followUps
              .listSuggestedAfterThreeDays(todayKey)
              .find((item) => item.leadId === leadId) ?? null;
          sendJson(res, 200, {
            lead,
            messages,
            replies,
            stageLog,
            followUps,
            calls,
            prototypes,
            previewLinks,
            proposals,
            suggestedFollowUp,
          });
          return;
        }

        // Prototype catalog and builder endpoints
        if (pathname === '/api/prototypes/catalog') {
          if (method !== 'GET') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          sendJson(res, 200, {
            templates: PROTOTYPE_TEMPLATES.map((tpl) => ({
              id: tpl.id,
              label: tpl.label,
              itemsHeading: tpl.itemsHeading,
              ctaLabel: tpl.ctaLabel,
              gallerySlots: tpl.gallerySlots,
              defaultHours: tpl.defaultHours,
              defaultItems: tpl.defaultItems,
            })),
            colorPresets: COLOR_PRESETS,
          });
          return;
        }

        const leadProtoDefaultMatch = /^\/api\/leads\/([^/]+)\/prototypes\/default$/.exec(pathname);
        if (leadProtoDefaultMatch) {
          if (method !== 'GET') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          const leadId = leadProtoDefaultMatch[1];
          if (!deps.leads.getById(leadId)) {
            sendJson(res, 404, { error: 'Lead not found.' });
            return;
          }
          const rawTemplate = url.searchParams.get('templateId');
          if (rawTemplate && !isPrototypeTemplateId(rawTemplate)) {
            sendJson(res, 400, { error: 'Choose a valid prototype template.' });
            return;
          }
          const spec = deps.prototypeService.getDefaultSpecForLead(
            leadId,
            rawTemplate && isPrototypeTemplateId(rawTemplate) ? rawTemplate : undefined,
          );
          sendJson(res, 200, { spec });
          return;
        }

        const leadProtoPreviewMatch = /^\/api\/leads\/([^/]+)\/prototypes\/preview-html$/.exec(pathname);
        if (leadProtoPreviewMatch) {
          if (method !== 'POST') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          const leadId = leadProtoPreviewMatch[1];
          if (!deps.leads.getById(leadId)) {
            sendJson(res, 404, { error: 'Lead not found.' });
            return;
          }
          const body = await readJsonBody(req);
          const parsed = parsePrototypeSpecInput(body);
          if (typeof parsed === 'string') {
            sendJson(res, 400, { error: parsed });
            return;
          }
          const html = deps.prototypeService.buildLivePreviewHtml(leadId, parsed);
          sendJson(res, 200, { html });
          return;
        }

        const leadPrototypesMatch = /^\/api\/leads\/([^/]+)\/prototypes$/.exec(pathname);
        if (leadPrototypesMatch) {
          const leadId = leadPrototypesMatch[1];
          if (!deps.leads.getById(leadId)) {
            sendJson(res, 404, { error: 'Lead not found.' });
            return;
          }
          if (method === 'GET') {
            sendJson(res, 200, {
              prototypes: deps.prototypes.listForLead(leadId),
              previewLinks: deps.prototypes.listPreviewLinksForLead(leadId),
            });
            return;
          }
          if (method === 'POST') {
            const body = await readJsonBody(req);
            const parsed = parsePrototypeSpecInput(body);
            if (typeof parsed === 'string') {
              sendJson(res, 400, { error: parsed });
              return;
            }
            const prototype = deps.prototypeService.buildAndSaveVersion({
              leadId,
              ...parsed,
            });
            sendJson(res, 201, { prototype });
            return;
          }
          sendJson(res, 405, { error: 'Method not allowed.' });
          return;
        }

        const protoHtmlMatch = /^\/api\/prototypes\/([^/]+)\/html$/.exec(pathname);
        if (protoHtmlMatch) {
          if (method !== 'GET') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          const { absFolder } = deps.prototypeService.getPrototypeFolderAbs(protoHtmlMatch[1]);
          const html = buildInlinedSavedPrototypeHtml(absFolder);
          sendJson(res, 200, { html });
          return;
        }

        const protoZipMatch = /^\/api\/prototypes\/([^/]+)\/zip$/.exec(pathname);
        if (protoZipMatch) {
          if (method !== 'GET') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          const { filename, buffer } = deps.prototypeService.exportZip(protoZipMatch[1]);
          res.writeHead(200, {
            'Content-Type': 'application/zip',
            'Content-Disposition': `attachment; filename="${filename}"`,
            'Content-Length': buffer.length,
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          });
          res.end(buffer);
          return;
        }

        const protoPublishMatch = /^\/api\/prototypes\/([^/]+)\/publish$/.exec(pathname);
        if (protoPublishMatch) {
          if (method !== 'POST') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          const body = await readJsonBody(req);
          const expiryDays =
            body.expiryDays === undefined ? 7 : Number(body.expiryDays);
          const previewLink = await deps.prototypeService.publishPreview({
            prototypeId: protoPublishMatch[1],
            expiryDays,
          });
          sendJson(res, 201, { previewLink });
          return;
        }

        const previewRevokeMatch = /^\/api\/preview-links\/([^/]+)\/revoke$/.exec(pathname);
        if (previewRevokeMatch) {
          if (method !== 'POST') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          const previewLink = await deps.prototypeService.revokePreviewLink(previewRevokeMatch[1]);
          sendJson(res, 200, { previewLink });
          return;
        }

        const previewSendDraftMatch = /^\/api\/preview-links\/([^/]+)\/send-draft$/.exec(pathname);
        if (previewSendDraftMatch) {
          if (method !== 'POST') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          const link = deps.prototypes.getPreviewLinkById(previewSendDraftMatch[1]);
          if (!link) {
            sendJson(res, 404, { error: 'Preview link not found.' });
            return;
          }
          if (link.status !== 'active' || Date.parse(link.expiresAt) <= Date.now()) {
            sendJson(res, 409, { error: 'Only active preview links that have not expired can be sent.' });
            return;
          }
          const body = await readJsonBody(req);
          const channel = asChannel(body.channel);
          if (!channel) {
            sendJson(res, 400, { error: 'Channel must be whatsapp or email.' });
            return;
          }
          const templateId = typeof body.templateId === 'string' ? body.templateId.trim() : '';
          if (!templateId) {
            sendJson(res, 400, { error: 'Choose a template first.' });
            return;
          }
          const result = deps.outreach.composeDrafts({
            leadIds: [link.leadId],
            templateId,
            channel,
            previewLinkId: link.id,
            previewUrl: link.url,
          });
          sendJson(res, 201, result);
          return;
        }

        // Call preparation screen data & auto-save draft
        const callPrepResetMatch = /^\/api\/leads\/([^/]+)\/call-prep\/reset-outline$/.exec(pathname);
        if (callPrepResetMatch) {
          if (method !== 'POST') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          const leadId = callPrepResetMatch[1];
          const lead = deps.leads.getById(leadId);
          if (!lead) {
            sendJson(res, 404, { error: 'Lead not found.' });
            return;
          }
          const draft = deps.calls.resetOutline(leadId);
          const messages = deps.messages.list({ leadId });
          const replies = deps.pipeline.listRepliesForLead(leadId);
          const defaultOutline = buildCallTalkingOutline({
            name: lead.name,
            ownerName: lead.ownerName,
            category: lead.category,
            area: lead.area,
            websiteStatus: lead.websiteStatus,
            website: lead.website,
            stage: lead.stage,
            latestReply: replies[0]?.replyType ?? null,
            hasSentMessage: messages.some((msg) => msg.deliveryStatus === 'sent'),
          });
          sendJson(res, 200, { draft, defaultOutline, activeOutline: defaultOutline, hasCustomOutline: false });
          return;
        }

        const callPrepMatch = /^\/api\/leads\/([^/]+)\/call-prep$/.exec(pathname);
        if (callPrepMatch) {
          const leadId = callPrepMatch[1];
          const lead = deps.leads.getById(leadId);
          if (!lead) {
            sendJson(res, 404, { error: 'Lead not found.' });
            return;
          }
          if (method === 'GET') {
            const messages = deps.messages.list({ leadId });
            const replies = deps.pipeline.listRepliesForLead(leadId);
            const calls = deps.calls.listCallsForLead(leadId);
            const followUps = deps.followUps.listForLead(leadId);
            const draft = deps.calls.getDraft(leadId);
            const defaultOutline = buildCallTalkingOutline({
              name: lead.name,
              ownerName: lead.ownerName,
              category: lead.category,
              area: lead.area,
              websiteStatus: lead.websiteStatus,
              website: lead.website,
              stage: lead.stage,
              latestReply: replies[0]?.replyType ?? null,
              hasSentMessage: messages.some((msg) => msg.deliveryStatus === 'sent'),
            });
            const hasCustomOutline = Boolean(draft.customOutline && draft.customOutline.length > 0);
            sendJson(res, 200, {
              lead,
              messages,
              replies,
              calls,
              followUps,
              draft,
              defaultOutline,
              activeOutline: hasCustomOutline ? draft.customOutline : defaultOutline,
              hasCustomOutline,
            });
            return;
          }

          if (method === 'PUT') {
            const body = await readJsonBody(req);
            let customOutline: CallOutlineSection[] | null | undefined;
            if ('customOutline' in body) {
              if (body.customOutline === null) {
                customOutline = null;
              } else if (Array.isArray(body.customOutline)) {
                customOutline = body.customOutline
                  .filter(
                    (item): item is CallOutlineSection =>
                      Boolean(
                        item &&
                          typeof item === 'object' &&
                          typeof (item as CallOutlineSection).id === 'string' &&
                          typeof (item as CallOutlineSection).title === 'string' &&
                          typeof (item as CallOutlineSection).body === 'string',
                      ),
                  )
                  .map((item) => ({
                    id: item.id,
                    title: item.title,
                    body: item.body,
                  }));
              }
            }
            const draft = deps.calls.saveDraft(leadId, {
              prepNotes: typeof body.prepNotes === 'string' ? body.prepNotes : undefined,
              liveNotes: typeof body.liveNotes === 'string' ? body.liveNotes : undefined,
              customOutline,
            });
            sendJson(res, 200, { draft });
            return;
          }

          sendJson(res, 405, { error: 'Method not allowed.' });
          return;
        }

        // Record a completed call outcome
        const leadCallsMatch = /^\/api\/leads\/([^/]+)\/calls$/.exec(pathname);
        if (leadCallsMatch) {
          if (method !== 'POST') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          const body = await readJsonBody(req);
          if (!isCallOutcome(body.outcome)) {
            sendJson(res, 400, { error: 'Invalid call outcome.' });
            return;
          }
          if (body.stageOverride !== undefined && body.stageOverride !== null && !isLeadStage(body.stageOverride)) {
            sendJson(res, 400, { error: 'Invalid pipeline stage override.' });
            return;
          }

          let nextFollowUp:
            | { dueDate: string; channel: FollowUpChannel; reason: string }
            | null = null;
          if (
            body.nextFollowUp &&
            typeof body.nextFollowUp === 'object' &&
            !Array.isArray(body.nextFollowUp)
          ) {
            const fu = body.nextFollowUp as Record<string, unknown>;
            nextFollowUp = {
              dueDate: typeof fu.dueDate === 'string' ? fu.dueDate.trim() : '',
              channel: asFollowUpChannel(fu.channel) ?? 'call',
              reason: typeof fu.reason === 'string' ? fu.reason.trim() : '',
            };
          }

          const durationSeconds =
            typeof body.durationSeconds === 'number'
              ? body.durationSeconds
              : body.durationSeconds === null
                ? null
                : undefined;

          const result = deps.calls.recordCall({
            leadId: leadCallsMatch[1],
            followUpId: asOptionalString(body.followUpId),
            completeLinkedFollowUp: Boolean(body.completeLinkedFollowUp),
            outcome: body.outcome,
            durationSeconds,
            notes: asOptionalString(body.notes),
            prepNotes: asOptionalString(body.prepNotes),
            stageOverride:
              typeof body.stageOverride === 'string' && isLeadStage(body.stageOverride)
                ? body.stageOverride
                : null,
            nextFollowUp,
          });
          const lead = deps.leads.getById(leadCallsMatch[1]);
          sendJson(res, 201, { ...result, lead });
          return;
        }

        // Manual lead stage update
        const leadStageMatch = /^\/api\/leads\/([^/]+)\/stage$/.exec(pathname);
        if (leadStageMatch) {
          if (method !== 'PATCH') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          const body = await readJsonBody(req);
          if (!isLeadStage(body.stage)) {
            sendJson(res, 400, { error: 'Invalid pipeline stage.' });
            return;
          }
          const stageLog = deps.pipeline.setStageManual(
            leadStageMatch[1],
            body.stage,
            asOptionalString(body.detail),
          );
          const lead = deps.leads.getById(leadStageMatch[1]);
          sendJson(res, 200, { lead, stageLog });
          return;
        }

        // Record or change a reply on a lead (optionally tied to a sent message + follow-up)
        const leadRepliesMatch = /^\/api\/leads\/([^/]+)\/replies$/.exec(pathname);
        if (leadRepliesMatch) {
          if (method !== 'POST') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          const body = await readJsonBody(req);
          if (!isReplyType(body.replyType)) {
            sendJson(res, 400, { error: 'Invalid reply option.' });
            return;
          }

          let followUp:
            | {
                dueDate: string;
                channel: FollowUpChannel;
                reason: string;
                note?: string | null;
              }
            | null = null;
          if (body.followUp && typeof body.followUp === 'object' && !Array.isArray(body.followUp)) {
            const fu = body.followUp as Record<string, unknown>;
            const dueDate = typeof fu.dueDate === 'string' ? fu.dueDate.trim() : '';
            const channel = asFollowUpChannel(fu.channel) ?? 'whatsapp';
            const reason = typeof fu.reason === 'string' ? fu.reason.trim() : '';
            followUp = {
              dueDate,
              channel,
              reason,
              note: asOptionalString(fu.note),
            };
          }

          const result = deps.pipeline.recordReply({
            leadId: leadRepliesMatch[1],
            messageId: asOptionalString(body.messageId),
            replyType: body.replyType,
            note: asOptionalString(body.note),
            followUp,
          });
          const lead = deps.leads.getById(leadRepliesMatch[1]);
          sendJson(res, 201, { ...result, lead });
          return;
        }

        // Owner profile & default currency (readable on phone for display, editable on laptop).
        if (pathname === '/api/owner-profile') {
          if (method === 'GET') {
            sendJson(res, 200, deps.ownerProfile.get());
            return;
          }
          if (method === 'PUT' || method === 'PATCH') {
            if (deps.accessMode !== 'local') {
              sendJson(res, 403, { error: 'Owner profile settings can only be changed on the laptop.' });
              return;
            }
            const body = await readJsonBody(req);
            if (body.defaultCurrency !== undefined && !isCurrencyCode(body.defaultCurrency)) {
              sendJson(res, 400, { error: 'Choose a supported currency (INR, USD, EUR, or GBP).' });
              return;
            }
            const profile = deps.ownerProfile.update({
              ownerName: typeof body.ownerName === 'string' ? body.ownerName : undefined,
              businessName: typeof body.businessName === 'string' ? body.businessName : undefined,
              phone: typeof body.phone === 'string' ? body.phone : undefined,
              email: typeof body.email === 'string' ? body.email : undefined,
              defaultCurrency: isCurrencyCode(body.defaultCurrency) ? body.defaultCurrency : undefined,
            });
            sendJson(res, 200, profile);
            return;
          }
          sendJson(res, 405, { error: 'Method not allowed.' });
          return;
        }

        // Proposals catalog, CRUD, versioning, status rules, printable document, PDF export, and send draft.
        if (pathname === '/api/proposals/catalog') {
          if (method !== 'GET') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          sendJson(res, 200, {
            presets: PROPOSAL_STARTER_PRESETS,
            currencies: SUPPORTED_CURRENCIES,
            defaultCurrency: deps.ownerProfile.get().defaultCurrency,
          });
          return;
        }

        if (pathname === '/api/proposals') {
          if (method === 'GET') {
            const rawStatus = url.searchParams.get('status');
            if (rawStatus && !isProposalStatus(rawStatus)) {
              sendJson(res, 400, { error: 'Invalid proposal status filter.' });
              return;
            }
            const q = url.searchParams.get('q') ?? undefined;
            const leadId = url.searchParams.get('leadId') ?? undefined;
            const rawToday = url.searchParams.get('today');
            const todayKey = isValidDateKey(rawToday) ? rawToday : getLocalDateKey();
            const proposals = deps.proposals.list(
              {
                status: rawStatus && isProposalStatus(rawStatus) ? rawStatus : undefined,
                q,
                leadId,
              },
              todayKey,
            );
            const summary = deps.proposals.getSummary();
            const reminders = deps.proposals.listNoResponseReminders();
            sendJson(res, 200, { proposals, summary, reminders });
            return;
          }

          if (method === 'POST') {
            const body = await readJsonBody(req);
            const leadId = typeof body.leadId === 'string' ? body.leadId.trim() : '';
            if (!leadId) {
              sendJson(res, 400, { error: 'Choose a lead for this proposal.' });
              return;
            }
            const profileCurrency = deps.ownerProfile.get().defaultCurrency;
            const currency = isCurrencyCode(body.currency) ? body.currency : profileCurrency;
            const advancePercent =
              body.advancePercent === undefined ? 50 : Number(body.advancePercent);
            const timelineDays =
              body.timelineDays === undefined || body.timelineDays === null || body.timelineDays === ''
                ? null
                : Number(body.timelineDays);
            const proposal = deps.proposals.create({
              leadId,
              title: typeof body.title === 'string' ? body.title : '',
              summary: asOptionalString(body.summary),
              deliverables: parseDeliverablesInput(body.deliverables),
              currency,
              timelineDays,
              milestones: parseMilestonesInput(body.milestones),
              advancePercent,
              paymentTermsNote: asOptionalString(body.paymentTermsNote),
              validUntil: asOptionalString(body.validUntil),
              clientNotes: asOptionalString(body.clientNotes),
              privateNotes: asOptionalString(body.privateNotes),
            });
            sendJson(res, 201, { proposal });
            return;
          }

          sendJson(res, 405, { error: 'Method not allowed.' });
          return;
        }

        const proposalStatusMatch = /^\/api\/proposals\/([^/]+)\/status$/.exec(pathname);
        if (proposalStatusMatch) {
          if (method !== 'POST') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          const body = await readJsonBody(req);
          if (!isProposalStatus(body.status)) {
            sendJson(res, 400, { error: 'Invalid proposal status.' });
            return;
          }
          const reason =
            typeof body.reason === 'string' && body.reason.trim()
              ? body.reason.trim().slice(0, 200)
              : 'Updated manually';
          const result = deps.proposalService.changeStatus(
            proposalStatusMatch[1],
            body.status,
            reason,
          );
          sendJson(res, 200, {
            ...result,
            statusLog: deps.proposals.listStatusLog(proposalStatusMatch[1]),
          });
          return;
        }

        const proposalHtmlMatch = /^\/api\/proposals\/([^/]+)\/html$/.exec(pathname);
        if (proposalHtmlMatch) {
          if (method !== 'GET') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          const versionParam = url.searchParams.get('version');
          const version = versionParam ? Number(versionParam) : undefined;
          const html = deps.proposalService.renderDocumentHtml(proposalHtmlMatch[1], {
            version: version && Number.isInteger(version) ? version : undefined,
            includeToolbar: false,
          });
          sendJson(res, 200, { html });
          return;
        }

        const proposalPdfMatch = /^\/api\/proposals\/([^/]+)\/pdf$/.exec(pathname);
        if (proposalPdfMatch) {
          if (method !== 'GET') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          if (deps.accessMode !== 'local') {
            sendJson(res, 403, { error: 'PDF export is available on the laptop.' });
            return;
          }
          const versionParam = url.searchParams.get('version');
          const version = versionParam ? Number(versionParam) : undefined;
          const exported = deps.proposalService.exportPdfToDisk(
            proposalPdfMatch[1],
            version && Number.isInteger(version) ? version : undefined,
          );
          res.writeHead(200, {
            'Content-Type': 'application/pdf',
            'Content-Disposition': `attachment; filename="${exported.filename}"`,
            'Content-Length': exported.buffer.length,
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          });
          res.end(exported.buffer);
          return;
        }

        const proposalOpenPdfMatch = /^\/api\/proposals\/([^/]+)\/open-pdf-folder$/.exec(pathname);
        if (proposalOpenPdfMatch) {
          if (method !== 'POST') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          if (deps.accessMode !== 'local') {
            sendJson(res, 403, { error: 'Opening the PDF folder is available on the laptop only.' });
            return;
          }
          const body = await readJsonBody(req);
          const version =
            typeof body.version === 'number' && Number.isInteger(body.version)
              ? body.version
              : undefined;
          const exported = deps.proposalService.exportPdfToDisk(proposalOpenPdfMatch[1], version);
          try {
            openFileInExplorer(exported.absPath);
          } catch {
            // Even if the OS file manager cannot launch, return the exact path so owner can find it.
          }
          sendJson(res, 200, {
            filename: exported.filename,
            absPath: exported.absPath,
            relPath: exported.relPath,
          });
          return;
        }

        const proposalSendDraftMatch = /^\/api\/proposals\/([^/]+)\/send-draft$/.exec(pathname);
        if (proposalSendDraftMatch) {
          if (method !== 'POST') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          const proposal = deps.proposals.getById(proposalSendDraftMatch[1]);
          if (!proposal) {
            sendJson(res, 404, { error: 'Proposal not found.' });
            return;
          }
          if (proposal.status === 'archived' || proposal.status === 'declined') {
            sendJson(res, 409, { error: 'Restore or update this proposal before sending it.' });
            return;
          }
          const body = await readJsonBody(req);
          const channel = asChannel(body.channel);
          if (!channel) {
            sendJson(res, 400, { error: 'Channel must be whatsapp or email.' });
            return;
          }
          const templateId = typeof body.templateId === 'string' ? body.templateId.trim() : '';
          if (!templateId) {
            sendJson(res, 400, { error: 'Choose a template first.' });
            return;
          }
          // Explicitly omit privateNotes when composing any client-facing message.
          const result = deps.outreach.composeDrafts({
            leadIds: [proposal.leadId],
            templateId,
            channel,
            proposalId: proposal.id,
            proposalVersion: proposal.currentVersion,
            proposalContext: {
              title: proposal.title,
              summary: proposal.summary,
              totalText: formatMinorCurrency(proposal.totalMinor, proposal.currency),
              advanceText: formatMinorCurrency(proposal.advanceMinor, proposal.currency),
              validUntilText: formatShortDate(proposal.validUntil),
            },
          });
          sendJson(res, 201, result);
          return;
        }

        const proposalMatch = /^\/api\/proposals\/([^/]+)$/.exec(pathname);
        if (proposalMatch) {
          const proposalId = proposalMatch[1];
          if (method === 'GET') {
            const proposal = deps.proposals.getById(proposalId);
            if (!proposal) {
              sendJson(res, 404, { error: 'Proposal not found.' });
              return;
            }
            const versions = deps.proposals.listVersions(proposalId);
            const statusLog = deps.proposals.listStatusLog(proposalId);
            const messages = deps.messages.list({ leadId: proposal.leadId }).filter(
              (msg) => msg.proposalId === proposalId,
            );
            sendJson(res, 200, {
              proposal,
              versions,
              statusLog,
              messages,
              ownerProfile: deps.ownerProfile.get(),
            });
            return;
          }

          if (method === 'PATCH') {
            const body = await readJsonBody(req);
            const timelineDays =
              'timelineDays' in body
                ? body.timelineDays === null || body.timelineDays === ''
                  ? null
                  : Number(body.timelineDays)
                : undefined;
            const result = deps.proposals.update(proposalId, {
              title: typeof body.title === 'string' ? body.title : undefined,
              summary: 'summary' in body ? asOptionalString(body.summary) : undefined,
              deliverables:
                'deliverables' in body ? parseDeliverablesInput(body.deliverables) : undefined,
              currency: isCurrencyCode(body.currency) ? body.currency : undefined,
              timelineDays,
              milestones: 'milestones' in body ? parseMilestonesInput(body.milestones) : undefined,
              advancePercent:
                typeof body.advancePercent === 'number' ? body.advancePercent : undefined,
              paymentTermsNote:
                'paymentTermsNote' in body ? asOptionalString(body.paymentTermsNote) : undefined,
              validUntil: typeof body.validUntil === 'string' ? body.validUntil : undefined,
              clientNotes: 'clientNotes' in body ? asOptionalString(body.clientNotes) : undefined,
              privateNotes: 'privateNotes' in body ? asOptionalString(body.privateNotes) : undefined,
            });
            sendJson(res, 200, {
              ...result,
              versions: deps.proposals.listVersions(proposalId),
              statusLog: deps.proposals.listStatusLog(proposalId),
            });
            return;
          }

          sendJson(res, 405, { error: 'Method not allowed.' });
          return;
        }

        // Follow-ups board & CRUD
        if (pathname === '/api/follow-ups') {
          if (method === 'GET') {
            const rawToday = url.searchParams.get('today');
            const todayKey = isValidDateKey(rawToday) ? rawToday : getLocalDateKey();
            const board = deps.followUps.listBoard(todayKey);
            const proposalReminders = deps.proposals.listNoResponseReminders();
            sendJson(res, 200, { ...board, proposalReminders });
            return;
          }

          if (method === 'POST') {
            const body = await readJsonBody(req);
            const leadId = typeof body.leadId === 'string' ? body.leadId.trim() : '';
            const dueDate = typeof body.dueDate === 'string' ? body.dueDate.trim() : '';
            const channel = asFollowUpChannel(body.channel);
            if (!leadId) {
              sendJson(res, 400, { error: 'Choose a lead for this follow-up.' });
              return;
            }
            if (!channel) {
              sendJson(res, 400, { error: 'Invalid follow-up channel.' });
              return;
            }
            const followUp = deps.followUps.create({
              leadId,
              messageId: asOptionalString(body.messageId),
              dueDate,
              channel,
              reason: asOptionalString(body.reason),
              note: asOptionalString(body.note),
            });
            sendJson(res, 201, { followUp });
            return;
          }

          sendJson(res, 405, { error: 'Method not allowed.' });
          return;
        }

        const followUpCompleteMatch = /^\/api\/follow-ups\/([^/]+)\/complete$/.exec(pathname);
        if (followUpCompleteMatch) {
          if (method !== 'POST') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          const followUp = deps.followUps.complete(followUpCompleteMatch[1]);
          sendJson(res, 200, { followUp });
          return;
        }

        const followUpMatch = /^\/api\/follow-ups\/([^/]+)$/.exec(pathname);
        if (followUpMatch) {
          const followUpId = followUpMatch[1];
          if (method === 'PATCH') {
            const body = await readJsonBody(req);
            const dueDate = typeof body.dueDate === 'string' ? body.dueDate.trim() : '';
            const followUp = deps.followUps.reschedule(followUpId, dueDate);
            sendJson(res, 200, { followUp });
            return;
          }
          if (method === 'DELETE') {
            deps.followUps.remove(followUpId);
            sendJson(res, 200, { deleted: true });
            return;
          }
          sendJson(res, 405, { error: 'Method not allowed.' });
          return;
        }

        const leadMatch = /^\/api\/leads\/([^/]+)$/.exec(pathname);
        if (leadMatch) {
          const leadId = leadMatch[1];
          if (method === 'GET') {
            const lead = deps.leads.getById(leadId);
            if (!lead) {
              sendJson(res, 404, { error: 'Lead not found.' });
              return;
            }
            sendJson(res, 200, { lead });
            return;
          }

          if (method === 'PATCH') {
            const body = await readJsonBody(req);
            const parsed = parseLeadPatchInput(body);
            if (typeof parsed === 'string') {
              sendJson(res, 400, { error: parsed });
              return;
            }
            const lead = deps.leads.update(leadId, parsed);
            sendJson(res, 200, { lead });
            return;
          }

          sendJson(res, 405, { error: 'Method not allowed.' });
          return;
        }

        // Templates endpoints
        if (pathname === '/api/templates') {
          if (method === 'GET') {
            const rawChannel = url.searchParams.get('channel');
            const channel = rawChannel ? asChannel(rawChannel) : undefined;
            const templates = deps.templates.list(channel);
            sendJson(res, 200, { templates });
            return;
          }

          if (method === 'POST') {
            const body = await readJsonBody(req);
            const channel = asChannel(body.channel);
            if (!channel) {
              sendJson(res, 400, { error: 'Channel must be whatsapp or email.' });
              return;
            }
            const template = deps.templates.create({
              name: typeof body.name === 'string' ? body.name : '',
              channel,
              category: asOptionalString(body.category),
              subject: asOptionalString(body.subject),
              body: typeof body.body === 'string' ? body.body : '',
            });
            sendJson(res, 201, { template });
            return;
          }

          sendJson(res, 405, { error: 'Method not allowed.' });
          return;
        }

        const templateDupMatch = /^\/api\/templates\/([^/]+)\/duplicate$/.exec(pathname);
        if (templateDupMatch) {
          if (method !== 'POST') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          const template = deps.templates.duplicate(templateDupMatch[1]);
          sendJson(res, 201, { template });
          return;
        }

        const templateMatch = /^\/api\/templates\/([^/]+)$/.exec(pathname);
        if (templateMatch) {
          const templateId = templateMatch[1];
          if (method === 'PATCH') {
            const body = await readJsonBody(req);
            if (body.channel !== undefined && !asChannel(body.channel)) {
              sendJson(res, 400, { error: 'Channel must be whatsapp or email.' });
              return;
            }
            const template = deps.templates.update(templateId, {
              name: typeof body.name === 'string' ? body.name : undefined,
              channel: asChannel(body.channel),
              category: 'category' in body ? asOptionalString(body.category) : undefined,
              subject: 'subject' in body ? asOptionalString(body.subject) : undefined,
              body: typeof body.body === 'string' ? body.body : undefined,
            });
            sendJson(res, 200, { template });
            return;
          }

          if (method === 'DELETE') {
            deps.templates.delete(templateId);
            sendJson(res, 200, { deleted: true });
            return;
          }

          sendJson(res, 405, { error: 'Method not allowed.' });
          return;
        }

        // Outreach settings & daily send status
        if (pathname === '/api/outreach/status') {
          if (method !== 'GET') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          const dayBounds = parseDayBounds(
            url.searchParams.get('dayStart'),
            url.searchParams.get('dayEnd'),
          );
          const status = deps.outreach.getDailySendStatus(dayBounds);
          sendJson(res, 200, status);
          return;
        }

        if (pathname === '/api/outreach/settings') {
          if (method !== 'PATCH') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          const body = await readJsonBody(req);
          const dailySendLimit = Number(body.dailySendLimit);
          const settings = deps.messages.updateDailySendLimit(dailySendLimit);
          const dayBounds = parseDayBounds(body.dayStart, body.dayEnd);
          const status = deps.outreach.getDailySendStatus(dayBounds);
          sendJson(res, 200, { settings, status });
          return;
        }

        // Messages compose, approval, click-to-chat send prep, confirm-sent, and history
        if (pathname === '/api/messages/compose') {
          if (method !== 'POST') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          const body = await readJsonBody(req);
          const channel = asChannel(body.channel);
          if (!channel) {
            sendJson(res, 400, { error: 'Channel must be whatsapp or email.' });
            return;
          }
          const templateId = typeof body.templateId === 'string' ? body.templateId.trim() : '';
          if (!templateId) {
            sendJson(res, 400, { error: 'Choose a template first.' });
            return;
          }
          const leadIds = Array.isArray(body.leadIds)
            ? body.leadIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
            : [];
          const result = deps.outreach.composeDrafts({ leadIds, templateId, channel });
          sendJson(res, 201, result);
          return;
        }

        if (pathname === '/api/messages') {
          if (method !== 'GET') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          const leadId = url.searchParams.get('leadId') ?? undefined;
          const rawChannel = url.searchParams.get('channel');
          const channel = rawChannel ? asChannel(rawChannel) : undefined;
          const rawDelivery = url.searchParams.get('deliveryStatus');
          const deliveryStatus =
            rawDelivery && VALID_DELIVERY_STATUSES.has(rawDelivery as MessageDeliveryStatus)
              ? (rawDelivery as MessageDeliveryStatus)
              : undefined;
          const rawApproval = url.searchParams.get('approvalStatus');
          const approvalStatus =
            rawApproval && VALID_APPROVAL_STATUSES.has(rawApproval as MessageApprovalStatus)
              ? (rawApproval as MessageApprovalStatus)
              : undefined;

          const messages = deps.messages.list({
            leadId,
            channel,
            deliveryStatus,
            approvalStatus,
          });
          sendJson(res, 200, { messages });
          return;
        }

        const msgActionMatch = /^\/api\/messages\/([^/]+)\/(approve|clear-approval|prepare-send|confirm-sent)$/.exec(
          pathname,
        );
        if (msgActionMatch) {
          if (method !== 'POST') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          const messageId = msgActionMatch[1];
          const action = msgActionMatch[2];

          if (action === 'approve') {
            const message = deps.messages.approve(messageId);
            sendJson(res, 200, { message });
            return;
          }

          if (action === 'clear-approval') {
            const message = deps.messages.clearApproval(messageId);
            sendJson(res, 200, { message });
            return;
          }

          const body = await readJsonBody(req);
          const dayBounds = parseDayBounds(body.dayStart, body.dayEnd);
          const overrideDailyLimit = Boolean(body.overrideDailyLimit);

          if (action === 'prepare-send') {
            const result = deps.outreach.prepareSend({
              messageId,
              overrideDailyLimit,
              dayBounds,
            });
            sendJson(res, 200, result);
            return;
          }

          if (action === 'confirm-sent') {
            const result = deps.outreach.confirmSent({
              messageId,
              overrideDailyLimit,
              dayBounds,
            });
            sendJson(res, 200, result);
            return;
          }
        }

        const messageMatch = /^\/api\/messages\/([^/]+)$/.exec(pathname);
        if (messageMatch) {
          const messageId = messageMatch[1];
          if (method === 'PATCH') {
            const body = await readJsonBody(req);
            const result = deps.messages.updateDraft(messageId, {
              recipient: typeof body.recipient === 'string' ? body.recipient : undefined,
              subject: 'subject' in body ? asOptionalString(body.subject) : undefined,
              body: typeof body.body === 'string' ? body.body : undefined,
            });
            sendJson(res, 200, result);
            return;
          }

          if (method === 'DELETE') {
            deps.messages.deleteDraft(messageId);
            sendJson(res, 200, { deleted: true });
            return;
          }

          sendJson(res, 405, { error: 'Method not allowed.' });
          return;
        }

        // Serve printable proposal document tab on desktop.
        const proposalDocMatch = /^\/proposal-document\/([^/]+)$/.exec(pathname);
        if (proposalDocMatch) {
          if (deps.accessMode !== 'local') {
            sendJson(res, 403, { error: 'Printable proposal tabs are only available on the laptop.' });
            return;
          }
          if (method !== 'GET' && method !== 'HEAD') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          const versionParam = url.searchParams.get('version');
          const version = versionParam ? Number(versionParam) : undefined;
          const html = deps.proposalService.renderDocumentHtml(proposalDocMatch[1], {
            version: version && Number.isInteger(version) ? version : undefined,
            includeToolbar: true,
          });
          res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
            'X-Robots-Tag': 'noindex, nofollow, noarchive',
          });
          res.end(html);
          return;
        }

        // Serve saved prototype versions directly on desktop for opening in a full browser tab.
        const protoStaticMatch = /^\/prototype-preview\/([^/]+)(\/.*)?$/.exec(pathname);
        if (protoStaticMatch) {
          if (deps.accessMode !== 'local') {
            sendJson(res, 403, { error: 'Direct preview tabs are only available on the laptop.' });
            return;
          }
          if (method !== 'GET' && method !== 'HEAD') {
            sendJson(res, 405, { error: 'Method not allowed.' });
            return;
          }
          const { absFolder } = deps.prototypeService.getPrototypeFolderAbs(protoStaticMatch[1]);
          servePrototypeStaticAsset(absFolder, protoStaticMatch[2] ?? '/index.html', res);
          return;
        }

        if (pathname.startsWith('/api/')) {
          sendJson(res, 404, { error: 'API route not found.' });
          return;
        }

        if (method !== 'GET' && method !== 'HEAD') {
          sendJson(res, 405, { error: 'Method not allowed.' });
          return;
        }

        serveStaticAsset(deps.staticDir, pathname, res);
      } catch (error) {
        handleApiError(res, error);
      }
    })();
  };
}
