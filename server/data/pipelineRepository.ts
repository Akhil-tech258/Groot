import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  isValidDateKey,
  type FollowUpChannel,
} from '../logic/followUpRules.ts';
import {
  PIPELINE_STAGES,
  REPLY_LABELS,
  resolveStageForReply,
  resolveStageOnMessageSent,
  type LeadStage,
  type ReplyType,
  type StageChangeReason,
} from '../logic/stageRules.ts';
import { LeadNotFoundError } from './leadRepository.ts';

export interface LeadReplyRecord {
  id: string;
  leadId: string;
  messageId: string | null;
  replyType: ReplyType;
  previousReplyType: ReplyType | null;
  note: string | null;
  recordedAt: string;
}

export interface StageLogRecord {
  id: string;
  leadId: string;
  fromStage: LeadStage | null;
  toStage: LeadStage;
  reason: StageChangeReason;
  detail: string | null;
  changedAt: string;
}

export interface PipelineLeadItem {
  id: string;
  name: string;
  category: string;
  area: string | null;
  stage: LeadStage;
  websiteStatus: string;
  latestReply: ReplyType | null;
  lastSentAt: string | null;
  nextFollowUpDate: string | null;
}

export interface PipelineGroup {
  stage: LeadStage;
  count: number;
  leads: PipelineLeadItem[];
}

export interface CreateFollowUpPayload {
  dueDate: string;
  channel: FollowUpChannel;
  reason: string;
  note?: string | null;
}

export class PipelineRepository {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  private insertStageLog(input: {
    leadId: string;
    fromStage: LeadStage | null;
    toStage: LeadStage;
    reason: StageChangeReason;
    detail?: string | null;
    changedAt: string;
  }): StageLogRecord {
    const id = crypto.randomUUID();
    this.db
      .prepare(
        `INSERT INTO lead_stage_log (id, lead_id, from_stage, to_stage, reason, detail, changed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.leadId,
        input.fromStage,
        input.toStage,
        input.reason,
        input.detail ?? null,
        input.changedAt,
      );

    return {
      id,
      leadId: input.leadId,
      fromStage: input.fromStage,
      toStage: input.toStage,
      reason: input.reason,
      detail: input.detail ?? null,
      changedAt: input.changedAt,
    };
  }

  private getLeadStage(leadId: string): LeadStage {
    const row = this.db
      .prepare('SELECT stage FROM leads WHERE id = ?')
      .get(leadId) as { stage: LeadStage } | undefined;
    if (!row) {
      throw new LeadNotFoundError(leadId);
    }
    return row.stage;
  }

  recordInitialStage(leadId: string, changedAt = new Date().toISOString()): void {
    this.insertStageLog({
      leadId,
      fromStage: null,
      toStage: 'new',
      reason: 'initial',
      detail: 'Lead created',
      changedAt,
    });
  }

  onMessageSent(leadId: string, sentAt = new Date().toISOString()): StageLogRecord | null {
    const currentStage = this.getLeadStage(leadId);
    const nextStage = resolveStageOnMessageSent(currentStage);
    if (!nextStage) {
      return null;
    }

    this.db
      .prepare('UPDATE leads SET stage = ?, updated_at = ? WHERE id = ?')
      .run(nextStage, sentAt, leadId);

    return this.insertStageLog({
      leadId,
      fromStage: currentStage,
      toStage: nextStage,
      reason: 'sent_message',
      detail: 'Message marked as sent',
      changedAt: sentAt,
    });
  }

  onPreviewSent(leadId: string, sentAt = new Date().toISOString()): StageLogRecord | null {
    const currentStage = this.getLeadStage(leadId);
    if (currentStage === 'prototype_sent' || currentStage === 'proposal_sent' || currentStage === 'won') {
      return null;
    }

    this.db
      .prepare('UPDATE leads SET stage = ?, updated_at = ? WHERE id = ?')
      .run('prototype_sent', sentAt, leadId);

    return this.insertStageLog({
      leadId,
      fromStage: currentStage,
      toStage: 'prototype_sent',
      reason: 'sent_message',
      detail: 'Preview link sent',
      changedAt: sentAt,
    });
  }

  onProposalStatusChanged(input: {
    leadId: string;
    toStage: 'proposal_sent' | 'won' | 'lost';
    detail: string;
    changedAt?: string;
  }): StageLogRecord | null {
    const currentStage = this.getLeadStage(input.leadId);
    if (currentStage === input.toStage) {
      return null;
    }
    // Never demote a Won lead when another proposal is sent later.
    if (input.toStage === 'proposal_sent' && currentStage === 'won') {
      return null;
    }
    const changedAt = input.changedAt ?? new Date().toISOString();
    this.db
      .prepare('UPDATE leads SET stage = ?, updated_at = ? WHERE id = ?')
      .run(input.toStage, changedAt, input.leadId);

    return this.insertStageLog({
      leadId: input.leadId,
      fromStage: currentStage,
      toStage: input.toStage,
      reason: 'proposal_status',
      detail: input.detail,
      changedAt,
    });
  }

  setStageManual(leadId: string, nextStage: LeadStage, detail?: string | null): StageLogRecord | null {
    const currentStage = this.getLeadStage(leadId);
    if (currentStage === nextStage) {
      return null;
    }

    const now = new Date().toISOString();
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      this.db
        .prepare('UPDATE leads SET stage = ?, updated_at = ? WHERE id = ?')
        .run(nextStage, now, leadId);
      const log = this.insertStageLog({
        leadId,
        fromStage: currentStage,
        toStage: nextStage,
        reason: 'manual',
        detail: detail ?? 'Updated manually',
        changedAt: now,
      });
      this.db.exec('COMMIT;');
      return log;
    } catch (error) {
      this.db.exec('ROLLBACK;');
      throw error;
    }
  }

  recordReply(input: {
    leadId: string;
    messageId?: string | null;
    replyType: ReplyType;
    note?: string | null;
    followUp?: CreateFollowUpPayload | null;
  }): {
    reply: LeadReplyRecord;
    stageLog: StageLogRecord | null;
    newStage: LeadStage;
    createdFollowUpId: string | null;
  } {
    const currentStage = this.getLeadStage(input.leadId);
    const messageId = input.messageId ?? null;

    if (input.followUp && input.replyType !== 'not_interested') {
      if (!isValidDateKey(input.followUp.dueDate)) {
        throw new Error('Pick a valid follow-up date (YYYY-MM-DD).');
      }
      if (!input.followUp.reason.trim()) {
        throw new Error('Follow-up reason is required.');
      }
    }

    const now = new Date().toISOString();
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const prevRow = messageId
        ? (this.db
            .prepare(
              `SELECT reply_type FROM lead_replies
               WHERE lead_id = ? AND message_id = ?
               ORDER BY recorded_at DESC, rowid DESC
               LIMIT 1`,
            )
            .get(input.leadId, messageId) as { reply_type: ReplyType } | undefined)
        : (this.db
            .prepare(
              `SELECT reply_type FROM lead_replies
               WHERE lead_id = ?
               ORDER BY recorded_at DESC, rowid DESC
               LIMIT 1`,
            )
            .get(input.leadId) as { reply_type: ReplyType } | undefined);

      const previousReplyType = prevRow?.reply_type ?? null;
      const replyId = crypto.randomUUID();

      this.db
        .prepare(
          `INSERT INTO lead_replies (id, lead_id, message_id, reply_type, previous_reply_type, note, recorded_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          replyId,
          input.leadId,
          messageId,
          input.replyType,
          previousReplyType,
          input.note?.trim() || null,
          now,
        );

      const targetStage = resolveStageForReply(input.replyType);
      let stageLog: StageLogRecord | null = null;
      if (targetStage !== currentStage) {
        this.db
          .prepare('UPDATE leads SET stage = ?, updated_at = ? WHERE id = ?')
          .run(targetStage, now, input.leadId);
        stageLog = this.insertStageLog({
          leadId: input.leadId,
          fromStage: currentStage,
          toStage: targetStage,
          reason: 'reply_button',
          detail: REPLY_LABELS[input.replyType],
          changedAt: now,
        });
      }

      let createdFollowUpId: string | null = null;
      if (input.followUp && input.replyType !== 'not_interested') {
        createdFollowUpId = crypto.randomUUID();
        this.db
          .prepare(
            `INSERT INTO follow_ups (
               id, lead_id, message_id, due_at, channel, reason, note, source_reply_id,
               status, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
          )
          .run(
            createdFollowUpId,
            input.leadId,
            messageId,
            input.followUp.dueDate,
            input.followUp.channel,
            input.followUp.reason.trim(),
            input.followUp.note?.trim() || null,
            replyId,
            now,
            now,
          );
      }

      this.db.exec('COMMIT;');
      return {
        reply: {
          id: replyId,
          leadId: input.leadId,
          messageId,
          replyType: input.replyType,
          previousReplyType,
          note: input.note?.trim() || null,
          recordedAt: now,
        },
        stageLog,
        newStage: targetStage,
        createdFollowUpId,
      };
    } catch (error) {
      this.db.exec('ROLLBACK;');
      throw error;
    }
  }

  listRepliesForLead(leadId: string): LeadReplyRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, lead_id, message_id, reply_type, previous_reply_type, note, recorded_at
         FROM lead_replies
         WHERE lead_id = ?
         ORDER BY recorded_at DESC, rowid DESC`,
      )
      .all(leadId) as Array<{
      id: string;
      lead_id: string;
      message_id: string | null;
      reply_type: ReplyType;
      previous_reply_type: ReplyType | null;
      note: string | null;
      recorded_at: string;
    }>;

    return rows.map((row) => ({
      id: row.id,
      leadId: row.lead_id,
      messageId: row.message_id,
      replyType: row.reply_type,
      previousReplyType: row.previous_reply_type,
      note: row.note,
      recordedAt: row.recorded_at,
    }));
  }

  listStageLogForLead(leadId: string): StageLogRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, lead_id, from_stage, to_stage, reason, detail, changed_at
         FROM lead_stage_log
         WHERE lead_id = ?
         ORDER BY changed_at DESC, rowid DESC`,
      )
      .all(leadId) as Array<{
      id: string;
      lead_id: string;
      from_stage: LeadStage | null;
      to_stage: LeadStage;
      reason: StageChangeReason;
      detail: string | null;
      changed_at: string;
    }>;

    return rows.map((row) => ({
      id: row.id,
      leadId: row.lead_id,
      fromStage: row.from_stage,
      toStage: row.to_stage,
      reason: row.reason,
      detail: row.detail,
      changedAt: row.changed_at,
    }));
  }

  getPipelineOverview(filterStage?: LeadStage): {
    groups: PipelineGroup[];
    counts: Record<LeadStage, number>;
    total: number;
  } {
    const rows = this.db
      .prepare(
        `SELECT
           l.id,
           l.business_name AS name,
           l.category,
           COALESCE(l.area, l.city) AS area,
           l.stage,
           l.website_status,
           (
             SELECT r.reply_type
             FROM lead_replies r
             WHERE r.lead_id = l.id
             ORDER BY r.recorded_at DESC, r.rowid DESC
             LIMIT 1
           ) AS latest_reply,
           (
             SELECT MAX(m.sent_at)
             FROM messages m
             WHERE m.lead_id = l.id
               AND m.direction = 'outbound'
               AND m.delivery_status = 'sent'
           ) AS last_sent_at,
           (
             SELECT MIN(f.due_at)
             FROM follow_ups f
             WHERE f.lead_id = l.id
               AND f.status = 'pending'
           ) AS next_follow_up_date
         FROM leads l
         WHERE l.excluded = 0
         ORDER BY l.updated_at DESC, l.business_name ASC`,
      )
      .all() as Array<{
      id: string;
      name: string;
      category: string;
      area: string | null;
      stage: LeadStage;
      website_status: string;
      latest_reply: ReplyType | null;
      last_sent_at: string | null;
      next_follow_up_date: string | null;
    }>;

    const counts: Record<LeadStage, number> = {
      new: 0,
      contacted: 0,
      replied: 0,
      interested: 0,
      prototype_sent: 0,
      proposal_sent: 0,
      won: 0,
      lost: 0,
    };

    const grouped = new Map<LeadStage, PipelineLeadItem[]>();
    for (const stage of PIPELINE_STAGES) {
      grouped.set(stage, []);
    }

    for (const row of rows) {
      counts[row.stage] += 1;
      grouped.get(row.stage)?.push({
        id: row.id,
        name: row.name,
        category: row.category,
        area: row.area,
        stage: row.stage,
        websiteStatus: row.website_status,
        latestReply: row.latest_reply,
        lastSentAt: row.last_sent_at,
        nextFollowUpDate: row.next_follow_up_date,
      });
    }

    const stagesToInclude = filterStage ? [filterStage] : [...PIPELINE_STAGES];
    const groups: PipelineGroup[] = stagesToInclude.map((stage) => {
      const leads = grouped.get(stage) ?? [];
      return {
        stage,
        count: leads.length,
        leads,
      };
    });

    return {
      groups,
      counts,
      total: rows.length,
    };
  }
}
