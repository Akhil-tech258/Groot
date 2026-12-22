import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { MessageChannel } from '../logic/approvalPolicy.ts';
import type {
  TemplatePatchInput,
  TemplateRecord,
  TemplateWriteInput,
} from './outreachTypes.ts';

interface TemplateRow {
  id: string;
  name: string;
  channel: MessageChannel;
  category: string | null;
  subject: string | null;
  body: string;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export class TemplateNotFoundError extends Error {
  constructor(id: string) {
    super(`Template not found: ${id}`);
    this.name = 'TemplateNotFoundError';
  }
}

function cleanOptional(value: string | null | undefined): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function mapRow(row: TemplateRow): TemplateRecord {
  return {
    id: row.id,
    name: row.name,
    channel: row.channel,
    category: row.category,
    subject: row.subject,
    body: row.body,
    isActive: row.is_active === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class TemplateRepository {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  list(channel?: MessageChannel): TemplateRecord[] {
    const rows = channel
      ? (this.db
          .prepare(
            `SELECT * FROM templates
             WHERE is_active = 1 AND channel = ?
             ORDER BY updated_at DESC, name ASC`,
          )
          .all(channel) as unknown as TemplateRow[])
      : (this.db
          .prepare(
            `SELECT * FROM templates
             WHERE is_active = 1
             ORDER BY channel ASC, updated_at DESC, name ASC`,
          )
          .all() as unknown as TemplateRow[]);
    return rows.map(mapRow);
  }

  getById(id: string): TemplateRecord | null {
    const row = this.db
      .prepare('SELECT * FROM templates WHERE id = ? AND is_active = 1')
      .get(id) as TemplateRow | undefined;
    return row ? mapRow(row) : null;
  }

  create(input: TemplateWriteInput): TemplateRecord {
    const name = input.name.trim();
    const body = input.body.trim();
    if (!name) {
      throw new Error('Template name is required.');
    }
    if (!body) {
      throw new Error('Template body is required.');
    }
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const subject = input.channel === 'email' ? cleanOptional(input.subject) : null;

    this.db
      .prepare(
        `INSERT INTO templates (id, name, channel, category, subject, body, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      )
      .run(id, name, input.channel, cleanOptional(input.category), subject, body, now, now);

    const created = this.getById(id);
    if (!created) {
      throw new Error('Failed to load created template.');
    }
    return created;
  }

  update(id: string, patch: TemplatePatchInput): TemplateRecord {
    const current = this.getById(id);
    if (!current) {
      throw new TemplateNotFoundError(id);
    }

    const name = patch.name !== undefined ? patch.name.trim() : current.name;
    const channel = patch.channel ?? current.channel;
    const body = patch.body !== undefined ? patch.body.trim() : current.body;
    if (!name) {
      throw new Error('Template name is required.');
    }
    if (!body) {
      throw new Error('Template body is required.');
    }

    const rawSubject = patch.subject !== undefined ? cleanOptional(patch.subject) : current.subject;
    const subject = channel === 'email' ? rawSubject : null;
    const category = patch.category !== undefined ? cleanOptional(patch.category) : current.category;
    const now = new Date().toISOString();

    this.db
      .prepare(
        `UPDATE templates
         SET name = ?, channel = ?, category = ?, subject = ?, body = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(name, channel, category, subject, body, now, id);

    const updated = this.getById(id);
    if (!updated) {
      throw new TemplateNotFoundError(id);
    }
    return updated;
  }

  duplicate(id: string): TemplateRecord {
    const current = this.getById(id);
    if (!current) {
      throw new TemplateNotFoundError(id);
    }
    return this.create({
      name: `${current.name} (copy)`,
      channel: current.channel,
      category: current.category,
      subject: current.subject,
      body: current.body,
    });
  }

  delete(id: string): void {
    const current = this.getById(id);
    if (!current) {
      throw new TemplateNotFoundError(id);
    }
    // Preserve foreign key integrity for historical messages by soft-deleting.
    this.db
      .prepare('UPDATE templates SET is_active = 0, updated_at = ? WHERE id = ?')
      .run(new Date().toISOString(), id);
  }
}
