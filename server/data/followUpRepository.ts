import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  bucketFollowUps,
  getLocalDateKey,
  isThreeDayFollowUpDue,
  isValidDateKey,
  type FollowUpChannel,
  type FollowUpStatus,
} from '../logic/followUpRules.ts';
import type { LeadStage } from '../logic/stageRules.ts';
import { LeadNotFoundError } from './leadRepository.ts';

export interface FollowUpRecord {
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

export class FollowUpNotFoundError extends Error {
  constructor(id: string) {
    super(`Follow-up not found: ${id}`);
    this.name = 'FollowUpNotFoundError';
  }
}

interface FollowUpRow {
  id: string;
  lead_id: string;
  lead_name: string;
  lead_category: string;
  lead_area: string | null;
  lead_stage: LeadStage;
  message_id: string | null;
  due_at: string;
  channel: FollowUpChannel;
  reason: string | null;
  note: string | null;
  source_reply_id: string | null;
  status: FollowUpStatus;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

function mapRow(row: FollowUpRow): FollowUpRecord {
  return {
    id: row.id,
    leadId: row.lead_id,
    leadName: row.lead_name,
    leadCategory: row.lead_category,
    leadArea: row.lead_area,
    leadStage: row.lead_stage,
    messageId: row.message_id,
    dueAt: row.due_at,
    channel: row.channel,
    reason: row.reason,
    note: row.note,
    sourceReplyId: row.source_reply_id,
    status: row.status,
    completedAt: row.completed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const SELECT_WITH_LEAD = `
  SELECT
    f.*,
    l.business_name AS lead_name,
    l.category AS lead_category,
    COALESCE(l.area, l.city) AS lead_area,
    l.stage AS lead_stage
  FROM follow_ups f
  INNER JOIN leads l ON l.id = f.lead_id
`;

export class FollowUpRepository {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  getById(id: string): FollowUpRecord | null {
    const row = this.db
      .prepare(`${SELECT_WITH_LEAD} WHERE f.id = ?`)
      .get(id) as FollowUpRow | undefined;
    return row ? mapRow(row) : null;
  }

  listForLead(leadId: string): FollowUpRecord[] {
    const rows = this.db
      .prepare(
        `${SELECT_WITH_LEAD}
         WHERE f.lead_id = ?
         ORDER BY
           CASE WHEN f.status = 'pending' THEN 0 ELSE 1 END ASC,
           f.due_at ASC,
           f.created_at DESC`,
      )
      .all(leadId) as unknown as FollowUpRow[];
    return rows.map(mapRow);
  }

  listBoard(todayKey = getLocalDateKey(), now = new Date()): {
    todayKey: string;
    calls: FollowUpRecord[];
    overdue: FollowUpRecord[];
    dueToday: FollowUpRecord[];
    upcoming: FollowUpRecord[];
    suggested: SuggestedFollowUp[];
    totalPending: number;
  } {
    const rows = this.db
      .prepare(
        `${SELECT_WITH_LEAD}
         WHERE f.status = 'pending'
           AND l.excluded = 0
         ORDER BY f.due_at ASC, f.created_at ASC`,
      )
      .all() as unknown as FollowUpRow[];

    const pending = rows.map(mapRow);
    const buckets = bucketFollowUps(pending, todayKey);
    const calls = pending.filter((item) => item.channel === 'call');
    const suggested = this.listSuggestedAfterThreeDays(todayKey, now);

    return {
      todayKey,
      calls,
      overdue: buckets.overdue,
      dueToday: buckets.dueToday,
      upcoming: buckets.upcoming,
      suggested,
      totalPending: pending.length,
    };
  }

  listSuggestedAfterThreeDays(todayKey = getLocalDateKey(), now = new Date()): SuggestedFollowUp[] {
    const rows = this.db
      .prepare(
        `SELECT
           l.id AS lead_id,
           l.business_name AS lead_name,
           l.category AS lead_category,
           COALESCE(l.area, l.city) AS lead_area,
           l.stage,
           (
             SELECT m.sent_at
             FROM messages m
             WHERE m.lead_id = l.id
               AND m.direction = 'outbound'
               AND m.delivery_status = 'sent'
             ORDER BY m.sent_at DESC
             LIMIT 1
           ) AS last_sent_at,
           (
             SELECT m.channel
             FROM messages m
             WHERE m.lead_id = l.id
               AND m.direction = 'outbound'
               AND m.delivery_status = 'sent'
             ORDER BY m.sent_at DESC
             LIMIT 1
           ) AS last_sent_channel,
           EXISTS (
             SELECT 1 FROM lead_replies r WHERE r.lead_id = l.id
           ) AS has_reply,
           EXISTS (
             SELECT 1 FROM follow_ups f WHERE f.lead_id = l.id AND f.status = 'pending'
           ) AS has_pending
         FROM leads l
         WHERE l.excluded = 0
           AND l.stage = 'contacted'`,
      )
      .all() as Array<{
      lead_id: string;
      lead_name: string;
      lead_category: string;
      lead_area: string | null;
      stage: string;
      last_sent_at: string | null;
      last_sent_channel: FollowUpChannel | null;
      has_reply: number;
      has_pending: number;
    }>;

    const suggestions: SuggestedFollowUp[] = [];
    for (const row of rows) {
      if (!row.last_sent_at) continue;
      const due = isThreeDayFollowUpDue({
        lastSentAt: row.last_sent_at,
        hasAnyReply: row.has_reply === 1,
        hasPendingFollowUp: row.has_pending === 1,
        stage: row.stage,
        now,
      });
      if (!due) continue;

      suggestions.push({
        leadId: row.lead_id,
        leadName: row.lead_name,
        leadCategory: row.lead_category,
        leadArea: row.lead_area,
        channel: row.last_sent_channel ?? 'whatsapp',
        reason: 'No reply after 3 days',
        lastSentAt: row.last_sent_at,
        suggestedDueDate: todayKey,
      });
    }

    suggestions.sort((a, b) => a.lastSentAt.localeCompare(b.lastSentAt));
    return suggestions;
  }

  create(input: {
    leadId: string;
    messageId?: string | null;
    dueDate: string;
    channel: FollowUpChannel;
    reason?: string | null;
    note?: string | null;
    sourceReplyId?: string | null;
  }): FollowUpRecord {
    const leadExists = this.db
      .prepare('SELECT id FROM leads WHERE id = ?')
      .get(input.leadId) as { id: string } | undefined;
    if (!leadExists) {
      throw new LeadNotFoundError(input.leadId);
    }
    if (!isValidDateKey(input.dueDate)) {
      throw new Error('Pick a valid follow-up date (YYYY-MM-DD).');
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO follow_ups (
           id, lead_id, message_id, due_at, channel, reason, note, source_reply_id,
           status, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
      )
      .run(
        id,
        input.leadId,
        input.messageId ?? null,
        input.dueDate,
        input.channel,
        input.reason?.trim() || null,
        input.note?.trim() || null,
        input.sourceReplyId ?? null,
        now,
        now,
      );

    const created = this.getById(id);
    if (!created) {
      throw new Error('Failed to load created follow-up.');
    }
    return created;
  }

  reschedule(id: string, dueDate: string): FollowUpRecord {
    const current = this.getById(id);
    if (!current) {
      throw new FollowUpNotFoundError(id);
    }
    if (!isValidDateKey(dueDate)) {
      throw new Error('Pick a valid follow-up date (YYYY-MM-DD).');
    }
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE follow_ups
         SET due_at = ?, status = 'pending', updated_at = ?
         WHERE id = ?`,
      )
      .run(dueDate, now, id);

    const updated = this.getById(id);
    if (!updated) {
      throw new FollowUpNotFoundError(id);
    }
    return updated;
  }

  complete(id: string): FollowUpRecord {
    const current = this.getById(id);
    if (!current) {
      throw new FollowUpNotFoundError(id);
    }
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE follow_ups
         SET status = 'done', completed_at = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(now, now, id);

    const updated = this.getById(id);
    if (!updated) {
      throw new FollowUpNotFoundError(id);
    }
    return updated;
  }

  remove(id: string): void {
    const current = this.getById(id);
    if (!current) {
      throw new FollowUpNotFoundError(id);
    }
    this.db.prepare('DELETE FROM follow_ups WHERE id = ?').run(id);
  }
}
