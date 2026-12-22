import crypto from 'node:crypto';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import {
  assertCanSendOutboundMessage,
  computeMessageDigest,
  type MessageApprovalStatus,
  type MessageChannel,
  type MessageDeliveryStatus,
} from '../logic/approvalPolicy.ts';
import { findUnresolvedPlaceholders } from '../logic/outreachTemplates.ts';
import type { ReplyType } from '../logic/stageRules.ts';
import type { MessageRecord, OutreachSettings } from './outreachTypes.ts';

interface MessageRow {
  id: string;
  lead_id: string;
  lead_name: string;
  lead_category: string;
  lead_area: string | null;
  template_id: string | null;
  channel: MessageChannel;
  direction: 'outbound' | 'inbound';
  recipient: string;
  subject: string | null;
  body: string;
  body_sha256: string;
  approval_status: MessageApprovalStatus;
  approved_at: string | null;
  approved_body_sha256: string | null;
  delivery_status: MessageDeliveryStatus;
  sent_at: string | null;
  received_at: string | null;
  created_at: string;
  updated_at: string;
  lead_previously_sent_at: string | null;
  latest_reply: ReplyType | null;
  latest_reply_at: string | null;
  preview_link_id: string | null;
  proposal_id: string | null;
  proposal_version: number | null;
}

export class MessageNotFoundError extends Error {
  constructor(id: string) {
    super(`Message not found: ${id}`);
    this.name = 'MessageNotFoundError';
  }
}

export class MessageStateError extends Error {
  readonly httpStatus: number;

  constructor(message: string, httpStatus = 409) {
    super(message);
    this.name = 'MessageStateError';
    this.httpStatus = httpStatus;
  }
}

function cleanOptional(value: string | null | undefined): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function mapRow(row: MessageRow): MessageRecord {
  return {
    id: row.id,
    leadId: row.lead_id,
    leadName: row.lead_name,
    leadCategory: row.lead_category,
    leadArea: row.lead_area,
    templateId: row.template_id,
    channel: row.channel,
    direction: row.direction,
    recipient: row.recipient,
    subject: row.subject,
    body: row.body,
    bodySha256: row.body_sha256,
    approvalStatus: row.approval_status,
    approvedAt: row.approved_at,
    approvedBodySha256: row.approved_body_sha256,
    deliveryStatus: row.delivery_status,
    sentAt: row.sent_at,
    receivedAt: row.received_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    leadPreviouslySentAt: row.lead_previously_sent_at,
    latestReply: row.latest_reply,
    latestReplyAt: row.latest_reply_at,
    previewLinkId: row.preview_link_id ?? null,
    proposalId: row.proposal_id ?? null,
    proposalVersion: row.proposal_version ?? null,
    missingPlaceholders: Array.from(
      new Set([
        ...findUnresolvedPlaceholders(row.subject),
        ...findUnresolvedPlaceholders(row.body),
      ]),
    ),
  };
}

const SELECT_WITH_LEAD = `
  SELECT
    m.*,
    l.business_name AS lead_name,
    l.category AS lead_category,
    COALESCE(l.area, l.city) AS lead_area,
    (
      SELECT MAX(prev.sent_at)
      FROM messages prev
      WHERE prev.lead_id = m.lead_id
        AND prev.direction = 'outbound'
        AND prev.delivery_status = 'sent'
        AND prev.id != m.id
    ) AS lead_previously_sent_at,
    (
      SELECT r.reply_type
      FROM lead_replies r
      WHERE r.message_id = m.id
      ORDER BY r.recorded_at DESC, r.rowid DESC
      LIMIT 1
    ) AS latest_reply,
    (
      SELECT r.recorded_at
      FROM lead_replies r
      WHERE r.message_id = m.id
      ORDER BY r.recorded_at DESC, r.rowid DESC
      LIMIT 1
    ) AS latest_reply_at
  FROM messages m
  INNER JOIN leads l ON l.id = m.lead_id
`;

export class MessageRepository {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  list(filters: {
    leadId?: string;
    channel?: MessageChannel;
    deliveryStatus?: MessageDeliveryStatus;
    approvalStatus?: MessageApprovalStatus;
  } = {}): MessageRecord[] {
    const clauses: string[] = [];
    const params: SQLInputValue[] = [];

    if (filters.leadId) {
      clauses.push('m.lead_id = ?');
      params.push(filters.leadId);
    }
    if (filters.channel) {
      clauses.push('m.channel = ?');
      params.push(filters.channel);
    }
    if (filters.deliveryStatus) {
      clauses.push('m.delivery_status = ?');
      params.push(filters.deliveryStatus);
    }
    if (filters.approvalStatus) {
      clauses.push('m.approval_status = ?');
      params.push(filters.approvalStatus);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db
      .prepare(
        `${SELECT_WITH_LEAD}
         ${where}
         ORDER BY
           CASE WHEN m.delivery_status = 'sent' THEN 1 ELSE 0 END ASC,
           COALESCE(m.sent_at, m.updated_at, m.created_at) DESC`,
      )
      .all(...params) as unknown as MessageRow[];

    return rows.map(mapRow);
  }

  getById(id: string): MessageRecord | null {
    const row = this.db
      .prepare(`${SELECT_WITH_LEAD} WHERE m.id = ?`)
      .get(id) as MessageRow | undefined;
    return row ? mapRow(row) : null;
  }

  getLastSentByLeadIds(leadIds: string[]): Map<string, string> {
    const result = new Map<string, string>();
    if (leadIds.length === 0) {
      return result;
    }
    const placeholders = leadIds.map(() => '?').join(', ');
    const rows = this.db
      .prepare(
        `SELECT lead_id, MAX(sent_at) AS last_sent_at
         FROM messages
         WHERE direction = 'outbound'
           AND delivery_status = 'sent'
           AND lead_id IN (${placeholders})
         GROUP BY lead_id`,
      )
      .all(...leadIds) as Array<{ lead_id: string; last_sent_at: string | null }>;

    for (const row of rows) {
      if (row.last_sent_at) {
        result.set(row.lead_id, row.last_sent_at);
      }
    }
    return result;
  }

  createDraft(input: {
    leadId: string;
    templateId?: string | null;
    channel: MessageChannel;
    recipient: string;
    subject?: string | null;
    body: string;
    previewLinkId?: string | null;
    proposalId?: string | null;
    proposalVersion?: number | null;
  }): MessageRecord {
    const recipient = input.recipient.trim();
    const body = input.body.trim();
    if (!recipient) {
      throw new Error('Recipient is required.');
    }
    if (!body) {
      throw new Error('Message body is required.');
    }

    const subject = input.channel === 'email' ? cleanOptional(input.subject) : null;
    const digest = computeMessageDigest({
      channel: input.channel,
      recipient,
      subject,
      body,
    });

    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO messages (
           id, lead_id, template_id, channel, direction, recipient, subject, body,
           body_sha256, approval_status, approved_at, approved_body_sha256,
           delivery_status, sent_at, preview_link_id, proposal_id, proposal_version, created_at, updated_at
         ) VALUES (?, ?, ?, ?, 'outbound', ?, ?, ?, ?, 'pending', NULL, NULL, 'draft', NULL, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.leadId,
        cleanOptional(input.templateId),
        input.channel,
        recipient,
        subject,
        body,
        digest,
        cleanOptional(input.previewLinkId),
        cleanOptional(input.proposalId),
        input.proposalVersion ?? null,
        now,
        now,
      );

    const created = this.getById(id);
    if (!created) {
      throw new Error('Failed to load created message draft.');
    }
    return created;
  }

  updateDraft(
    id: string,
    patch: {
      recipient?: string;
      subject?: string | null;
      body?: string;
    },
  ): { message: MessageRecord; approvalCleared: boolean } {
    const current = this.getById(id);
    if (!current) {
      throw new MessageNotFoundError(id);
    }
    if (current.deliveryStatus === 'sent') {
      throw new MessageStateError('Sent messages cannot be edited.');
    }

    const recipient = patch.recipient !== undefined ? patch.recipient.trim() : current.recipient;
    const body = patch.body !== undefined ? patch.body.trim() : current.body;
    const subject =
      current.channel === 'email'
        ? patch.subject !== undefined
          ? cleanOptional(patch.subject)
          : current.subject
        : null;

    if (!recipient) {
      throw new Error('Recipient is required.');
    }
    if (!body) {
      throw new Error('Message body is required.');
    }

    const contentChanged =
      recipient !== current.recipient ||
      (subject ?? '') !== (current.subject ?? '') ||
      body !== current.body;

    if (!contentChanged) {
      return { message: current, approvalCleared: false };
    }

    const digest = computeMessageDigest({
      channel: current.channel,
      recipient,
      subject,
      body,
    });
    const approvalCleared = current.approvalStatus === 'approved';
    const now = new Date().toISOString();

    // Always clear approval when message content changes, honoring the SQLite trigger.
    this.db
      .prepare(
        `UPDATE messages
         SET recipient = ?,
             subject = ?,
             body = ?,
             body_sha256 = ?,
             approval_status = 'pending',
             approved_at = NULL,
             approved_body_sha256 = NULL,
             delivery_status = 'draft',
             updated_at = ?
         WHERE id = ?`,
      )
      .run(recipient, subject, body, digest, now, id);

    const updated = this.getById(id);
    if (!updated) {
      throw new MessageNotFoundError(id);
    }
    return { message: updated, approvalCleared };
  }

  approve(id: string): MessageRecord {
    const current = this.getById(id);
    if (!current) {
      throw new MessageNotFoundError(id);
    }
    if (current.direction !== 'outbound') {
      throw new MessageStateError('Only outbound messages can be approved.');
    }
    if (current.deliveryStatus === 'sent') {
      throw new MessageStateError('Message has already been marked as sent.');
    }
    if (current.missingPlaceholders.length > 0) {
      throw new MessageStateError(
        `Cannot approve yet: missing real value for ${current.missingPlaceholders.join(', ')}. Edit the draft to remove or replace it before approving.`,
        409,
      );
    }

    const digest = computeMessageDigest({
      channel: current.channel,
      recipient: current.recipient,
      subject: current.subject,
      body: current.body,
    });
    const now = new Date().toISOString();

    this.db
      .prepare(
        `UPDATE messages
         SET body_sha256 = ?,
             approval_status = 'approved',
             approved_at = ?,
             approved_body_sha256 = ?,
             updated_at = ?
         WHERE id = ?`,
      )
      .run(digest, now, digest, now, id);

    const updated = this.getById(id);
    if (!updated) {
      throw new MessageNotFoundError(id);
    }
    return updated;
  }

  clearApproval(id: string): MessageRecord {
    const current = this.getById(id);
    if (!current) {
      throw new MessageNotFoundError(id);
    }
    if (current.deliveryStatus === 'sent') {
      throw new MessageStateError('Sent messages cannot be changed back to pending.');
    }
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE messages
         SET approval_status = 'pending',
             approved_at = NULL,
             approved_body_sha256 = NULL,
             delivery_status = 'draft',
             updated_at = ?
         WHERE id = ?`,
      )
      .run(now, id);

    const updated = this.getById(id);
    if (!updated) {
      throw new MessageNotFoundError(id);
    }
    return updated;
  }

  deleteDraft(id: string): void {
    const current = this.getById(id);
    if (!current) {
      throw new MessageNotFoundError(id);
    }
    if (current.deliveryStatus === 'sent') {
      throw new MessageStateError('Sent messages stay in history and cannot be deleted.');
    }
    this.db.prepare('DELETE FROM messages WHERE id = ?').run(id);
  }

  assertApprovedForSend(id: string): MessageRecord {
    const current = this.getById(id);
    if (!current) {
      throw new MessageNotFoundError(id);
    }
    try {
      assertCanSendOutboundMessage({
        direction: current.direction,
        channel: current.channel,
        recipient: current.recipient,
        subject: current.subject,
        body: current.body,
        approvalStatus: current.approvalStatus,
        approvedAt: current.approvedAt,
        approvedBodySha256: current.approvedBodySha256,
      });
    } catch (error) {
      throw new MessageStateError(
        error instanceof Error ? error.message : 'Approval is required before sending.',
        409,
      );
    }
    return current;
  }

  markSent(id: string, sentAt = new Date().toISOString()): MessageRecord {
    const current = this.assertApprovedForSend(id);
    if (current.deliveryStatus === 'sent') {
      return current;
    }

    this.db
      .prepare(
        `UPDATE messages
         SET delivery_status = 'sent',
             sent_at = ?,
             updated_at = ?
         WHERE id = ?`,
      )
      .run(sentAt, sentAt, id);

    const updated = this.getById(id);
    if (!updated) {
      throw new MessageNotFoundError(id);
    }
    return updated;
  }

  countSentBetween(startIso: string, endIso: string): number {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS count
         FROM messages
         WHERE direction = 'outbound'
           AND delivery_status = 'sent'
           AND sent_at IS NOT NULL
           AND sent_at >= ?
           AND sent_at < ?`,
      )
      .get(startIso, endIso) as { count: number };
    return row.count;
  }

  getLastSentAt(): string | null {
    const row = this.db
      .prepare(
        `SELECT MAX(sent_at) AS last_sent_at
         FROM messages
         WHERE direction = 'outbound' AND delivery_status = 'sent'`,
      )
      .get() as { last_sent_at: string | null };
    return row.last_sent_at;
  }

  getSettings(): OutreachSettings {
    const row = this.db
      .prepare('SELECT daily_send_limit, updated_at FROM outreach_settings WHERE id = 1')
      .get() as { daily_send_limit: number; updated_at: string } | undefined;

    if (!row) {
      const now = new Date().toISOString();
      this.db
        .prepare('INSERT INTO outreach_settings (id, daily_send_limit, updated_at) VALUES (1, 10, ?)')
        .run(now);
      return { dailySendLimit: 10, updatedAt: now };
    }

    return {
      dailySendLimit: row.daily_send_limit,
      updatedAt: row.updated_at,
    };
  }

  updateDailySendLimit(limit: number): OutreachSettings {
    if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
      throw new Error('Daily send limit must be a whole number between 1 and 500.');
    }
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO outreach_settings (id, daily_send_limit, updated_at)
         VALUES (1, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           daily_send_limit = excluded.daily_send_limit,
           updated_at = excluded.updated_at`,
      )
      .run(limit, now);
    return { dailySendLimit: limit, updatedAt: now };
  }
}
