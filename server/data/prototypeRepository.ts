import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  ColorPresetId,
  PrototypeMenuItem,
  PrototypeTemplateId,
} from '../logic/prototypeTemplates.ts';
import { LeadNotFoundError } from './leadRepository.ts';

export type PreviewLinkStatus = 'active' | 'expired' | 'revoked';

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

export class PrototypeNotFoundError extends Error {
  constructor(id: string) {
    super(`Prototype not found: ${id}`);
    this.name = 'PrototypeNotFoundError';
  }
}

export class PreviewLinkNotFoundError extends Error {
  constructor(id: string) {
    super(`Preview link not found: ${id}`);
    this.name = 'PreviewLinkNotFoundError';
  }
}

function parseItemsJson(raw: string): PrototypeMenuItem[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is PrototypeMenuItem => Boolean(item && typeof item === 'object'))
      .map((item) => ({
        title: typeof item.title === 'string' ? item.title : '',
        detail: typeof item.detail === 'string' ? item.detail : '',
        note: typeof item.note === 'string' ? item.note : '',
      }));
  } catch {
    return [];
  }
}

function mapPrototype(row: {
  id: string;
  lead_id: string;
  version: number;
  template_id: PrototypeTemplateId;
  color_preset: ColorPresetId;
  tagline: string;
  about_text: string;
  items_json: string;
  opening_hours: string;
  folder_path: string;
  created_at: string;
}): PrototypeRecord {
  return {
    id: row.id,
    leadId: row.lead_id,
    version: row.version,
    templateId: row.template_id,
    colorPreset: row.color_preset,
    tagline: row.tagline,
    aboutText: row.about_text,
    items: parseItemsJson(row.items_json),
    openingHours: row.opening_hours,
    folderPath: row.folder_path,
    createdAt: row.created_at,
  };
}

function mapPreviewLink(row: {
  id: string;
  prototype_id: string;
  lead_id: string;
  provider: string;
  site_id: string;
  site_name: string;
  url: string;
  status: PreviewLinkStatus;
  expires_at: string;
  revoked_at: string | null;
  deleted_remote_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}): PreviewLinkRecord {
  return {
    id: row.id,
    prototypeId: row.prototype_id,
    leadId: row.lead_id,
    provider: row.provider,
    siteId: row.site_id,
    siteName: row.site_name,
    url: row.url,
    status: row.status,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    deletedRemoteAt: row.deleted_remote_at,
    lastError: row.last_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class PrototypeRepository {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  getNextVersion(leadId: string): number {
    const row = this.db
      .prepare('SELECT MAX(version) AS max_ver FROM prototypes WHERE lead_id = ?')
      .get(leadId) as { max_ver: number | null };
    return (row.max_ver ?? 0) + 1;
  }

  create(input: {
    id?: string;
    leadId: string;
    version: number;
    templateId: PrototypeTemplateId;
    colorPreset: ColorPresetId;
    tagline: string;
    aboutText: string;
    items: PrototypeMenuItem[];
    openingHours: string;
    folderPath: string;
  }): PrototypeRecord {
    const exists = this.db.prepare('SELECT id FROM leads WHERE id = ?').get(input.leadId);
    if (!exists) {
      throw new LeadNotFoundError(input.leadId);
    }

    const id = input.id ?? crypto.randomUUID();
    const now = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO prototypes (
           id, lead_id, version, template_id, color_preset, tagline,
           about_text, items_json, opening_hours, folder_path, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.leadId,
        input.version,
        input.templateId,
        input.colorPreset,
        input.tagline,
        input.aboutText,
        JSON.stringify(input.items),
        input.openingHours,
        input.folderPath,
        now,
      );

    const created = this.getById(id);
    if (!created) {
      throw new Error('Failed to load created prototype.');
    }
    return created;
  }

  getById(id: string): PrototypeRecord | null {
    const row = this.db
      .prepare('SELECT * FROM prototypes WHERE id = ?')
      .get(id) as Parameters<typeof mapPrototype>[0] | undefined;
    return row ? mapPrototype(row) : null;
  }

  listForLead(leadId: string): PrototypeRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM prototypes WHERE lead_id = ? ORDER BY version DESC')
      .all(leadId) as Array<Parameters<typeof mapPrototype>[0]>;
    return rows.map(mapPrototype);
  }

  createPreviewLink(input: {
    prototypeId: string;
    leadId: string;
    provider: string;
    siteId: string;
    siteName: string;
    url: string;
    expiresAt: string;
  }): PreviewLinkRecord {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO preview_links (
           id, prototype_id, lead_id, provider, site_id, site_name, url,
           status, expires_at, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
      )
      .run(
        id,
        input.prototypeId,
        input.leadId,
        input.provider,
        input.siteId,
        input.siteName,
        input.url,
        input.expiresAt,
        now,
        now,
      );

    const created = this.getPreviewLinkById(id);
    if (!created) {
      throw new Error('Failed to load preview link.');
    }
    return created;
  }

  getPreviewLinkById(id: string): PreviewLinkRecord | null {
    const row = this.db
      .prepare('SELECT * FROM preview_links WHERE id = ?')
      .get(id) as Parameters<typeof mapPreviewLink>[0] | undefined;
    return row ? mapPreviewLink(row) : null;
  }

  listPreviewLinksForLead(leadId: string): PreviewLinkRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM preview_links WHERE lead_id = ? ORDER BY created_at DESC')
      .all(leadId) as Array<Parameters<typeof mapPreviewLink>[0]>;
    return rows.map(mapPreviewLink);
  }

  listDueForExpiry(nowIso: string): PreviewLinkRecord[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM preview_links
         WHERE (status = 'active' AND expires_at <= ?)
            OR (status = 'expired' AND deleted_remote_at IS NULL)
         ORDER BY expires_at ASC`,
      )
      .all(nowIso) as Array<Parameters<typeof mapPreviewLink>[0]>;
    return rows.map(mapPreviewLink);
  }

  markExpired(id: string, deletedRemoteAt: string | null, lastError: string | null): PreviewLinkRecord {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE preview_links
         SET status = 'expired',
             deleted_remote_at = COALESCE(?, deleted_remote_at),
             last_error = ?,
             updated_at = ?
         WHERE id = ?`,
      )
      .run(deletedRemoteAt, lastError, now, id);
    const updated = this.getPreviewLinkById(id);
    if (!updated) throw new PreviewLinkNotFoundError(id);
    return updated;
  }

  markRevoked(id: string, deletedRemoteAt: string | null, lastError: string | null): PreviewLinkRecord {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE preview_links
         SET status = 'revoked',
             revoked_at = COALESCE(revoked_at, ?),
             deleted_remote_at = COALESCE(?, deleted_remote_at),
             last_error = ?,
             updated_at = ?
         WHERE id = ?`,
      )
      .run(now, deletedRemoteAt, lastError, now, id);
    const updated = this.getPreviewLinkById(id);
    if (!updated) throw new PreviewLinkNotFoundError(id);
    return updated;
  }
}
