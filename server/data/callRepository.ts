import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { CallOutlineSection } from '../logic/callOutline.ts';
import {
  CALL_OUTCOME_LABELS,
  resolveStageForCallOutcome,
  type CallOutcome,
} from '../logic/callRules.ts';
import { isValidDateKey, type FollowUpChannel } from '../logic/followUpRules.ts';
import type { LeadStage, StageChangeReason } from '../logic/stageRules.ts';
import { LeadNotFoundError } from './leadRepository.ts';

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

export interface CallPrepDraftRecord {
  leadId: string;
  prepNotes: string;
  liveNotes: string;
  customOutline: CallOutlineSection[] | null;
  updatedAt: string;
}

export interface RecordCallInput {
  leadId: string;
  followUpId?: string | null;
  completeLinkedFollowUp?: boolean;
  outcome: CallOutcome;
  durationSeconds?: number | null;
  notes?: string | null;
  prepNotes?: string | null;
  stageOverride?: LeadStage | null;
  nextFollowUp?: {
    dueDate: string;
    channel: FollowUpChannel;
    reason: string;
  } | null;
}

function parseOutlineJson(raw: string | null): CallOutlineSection[] | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return null;
    }
    const clean: CallOutlineSection[] = [];
    for (const item of parsed) {
      if (
        item &&
        typeof item === 'object' &&
        typeof (item as CallOutlineSection).id === 'string' &&
        typeof (item as CallOutlineSection).title === 'string' &&
        typeof (item as CallOutlineSection).body === 'string'
      ) {
        clean.push({
          id: (item as CallOutlineSection).id,
          title: (item as CallOutlineSection).title,
          body: (item as CallOutlineSection).body,
        });
      }
    }
    return clean.length > 0 ? clean : null;
  } catch {
    return null;
  }
}

export class CallRepository {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  private assertLeadExists(leadId: string): LeadStage {
    const row = this.db
      .prepare('SELECT stage FROM leads WHERE id = ?')
      .get(leadId) as { stage: LeadStage } | undefined;
    if (!row) {
      throw new LeadNotFoundError(leadId);
    }
    return row.stage;
  }

  listCallsForLead(leadId: string): CallRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, lead_id, follow_up_id, outcome, duration_seconds, notes, prep_notes, called_at, created_at
         FROM calls
         WHERE lead_id = ?
         ORDER BY called_at DESC, rowid DESC`,
      )
      .all(leadId) as Array<{
      id: string;
      lead_id: string;
      follow_up_id: string | null;
      outcome: CallOutcome;
      duration_seconds: number | null;
      notes: string | null;
      prep_notes: string | null;
      called_at: string;
      created_at: string;
    }>;

    return rows.map((row) => ({
      id: row.id,
      leadId: row.lead_id,
      followUpId: row.follow_up_id,
      outcome: row.outcome,
      durationSeconds: row.duration_seconds,
      notes: row.notes,
      prepNotes: row.prep_notes,
      calledAt: row.called_at,
      createdAt: row.created_at,
    }));
  }

  getDraft(leadId: string): CallPrepDraftRecord {
    this.assertLeadExists(leadId);
    const row = this.db
      .prepare(
        `SELECT lead_id, prep_notes, live_notes, custom_outline_json, updated_at
         FROM call_prep_drafts
         WHERE lead_id = ?`,
      )
      .get(leadId) as
      | {
          lead_id: string;
          prep_notes: string;
          live_notes: string;
          custom_outline_json: string | null;
          updated_at: string;
        }
      | undefined;

    if (!row) {
      return {
        leadId,
        prepNotes: '',
        liveNotes: '',
        customOutline: null,
        updatedAt: new Date().toISOString(),
      };
    }

    return {
      leadId: row.lead_id,
      prepNotes: row.prep_notes,
      liveNotes: row.live_notes,
      customOutline: parseOutlineJson(row.custom_outline_json),
      updatedAt: row.updated_at,
    };
  }

  saveDraft(
    leadId: string,
    patch: {
      prepNotes?: string;
      liveNotes?: string;
      customOutline?: CallOutlineSection[] | null;
    },
  ): CallPrepDraftRecord {
    const current = this.getDraft(leadId);
    const prepNotes = patch.prepNotes !== undefined ? patch.prepNotes : current.prepNotes;
    const liveNotes = patch.liveNotes !== undefined ? patch.liveNotes : current.liveNotes;
    const customOutline =
      patch.customOutline !== undefined ? patch.customOutline : current.customOutline;
    const now = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO call_prep_drafts (lead_id, prep_notes, live_notes, custom_outline_json, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(lead_id) DO UPDATE SET
           prep_notes = excluded.prep_notes,
           live_notes = excluded.live_notes,
           custom_outline_json = excluded.custom_outline_json,
           updated_at = excluded.updated_at`,
      )
      .run(
        leadId,
        prepNotes,
        liveNotes,
        customOutline ? JSON.stringify(customOutline) : null,
        now,
      );

    return {
      leadId,
      prepNotes,
      liveNotes,
      customOutline,
      updatedAt: now,
    };
  }

  resetOutline(leadId: string): CallPrepDraftRecord {
    return this.saveDraft(leadId, { customOutline: null });
  }

  recordCall(input: RecordCallInput): {
    call: CallRecord;
    newStage: LeadStage;
    stageChanged: boolean;
    createdFollowUpId: string | null;
  } {
    const currentStage = this.assertLeadExists(input.leadId);

    if (
      input.durationSeconds !== undefined &&
      input.durationSeconds !== null &&
      (!Number.isFinite(input.durationSeconds) || input.durationSeconds < 0)
    ) {
      throw new Error('Call duration must be zero or positive seconds.');
    }

    if (input.nextFollowUp) {
      if (!isValidDateKey(input.nextFollowUp.dueDate)) {
        throw new Error('Pick a valid follow-up date (YYYY-MM-DD).');
      }
      if (!input.nextFollowUp.reason.trim()) {
        throw new Error('Follow-up reason is required.');
      }
    }

    const now = new Date().toISOString();
    const durationSeconds =
      input.durationSeconds !== undefined && input.durationSeconds !== null
        ? Math.floor(input.durationSeconds)
        : null;
    const callId = crypto.randomUUID();
    const draft = this.getDraft(input.leadId);
    const prepNotes =
      input.prepNotes !== undefined ? input.prepNotes?.trim() || null : draft.prepNotes.trim() || null;
    const notes = input.notes?.trim() || null;

    const ruleStage = resolveStageForCallOutcome(input.outcome);
    const targetStage = input.stageOverride ?? ruleStage ?? currentStage;
    const stageReason: StageChangeReason =
      input.stageOverride && input.stageOverride !== ruleStage ? 'manual' : 'call_outcome';
    const stageDetail =
      stageReason === 'manual'
        ? `Override after call (${CALL_OUTCOME_LABELS[input.outcome]})`
        : CALL_OUTCOME_LABELS[input.outcome];

    this.db.exec('BEGIN IMMEDIATE;');
    try {
      this.db
        .prepare(
          `INSERT INTO calls (
             id, lead_id, follow_up_id, outcome, duration_seconds, notes, prep_notes, called_at, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          callId,
          input.leadId,
          input.followUpId ?? null,
          input.outcome,
          durationSeconds,
          notes,
          prepNotes,
          now,
          now,
        );

      let stageChanged = false;
      if (targetStage !== currentStage) {
        this.db
          .prepare('UPDATE leads SET stage = ?, updated_at = ? WHERE id = ?')
          .run(targetStage, now, input.leadId);
        this.db
          .prepare(
            `INSERT INTO lead_stage_log (id, lead_id, from_stage, to_stage, reason, detail, changed_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            crypto.randomUUID(),
            input.leadId,
            currentStage,
            targetStage,
            stageReason,
            stageDetail,
            now,
          );
        stageChanged = true;
      }

      if (input.completeLinkedFollowUp && input.followUpId) {
        this.db
          .prepare(
            `UPDATE follow_ups
             SET status = 'done', completed_at = ?, updated_at = ?
             WHERE id = ? AND lead_id = ?`,
          )
          .run(now, now, input.followUpId, input.leadId);
      }

      let createdFollowUpId: string | null = null;
      if (input.nextFollowUp) {
        createdFollowUpId = crypto.randomUUID();
        this.db
          .prepare(
            `INSERT INTO follow_ups (
               id, lead_id, due_at, channel, reason, status, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`,
          )
          .run(
            createdFollowUpId,
            input.leadId,
            input.nextFollowUp.dueDate,
            input.nextFollowUp.channel,
            input.nextFollowUp.reason.trim(),
            now,
            now,
          );
      }

      // Clear live draft notes after saving the call outcome so the next call starts clean.
      this.db
        .prepare('DELETE FROM call_prep_drafts WHERE lead_id = ?')
        .run(input.leadId);

      this.db.exec('COMMIT;');
      return {
        call: {
          id: callId,
          leadId: input.leadId,
          followUpId: input.followUpId ?? null,
          outcome: input.outcome,
          durationSeconds,
          notes,
          prepNotes,
          calledAt: now,
          createdAt: now,
        },
        newStage: targetStage,
        stageChanged,
        createdFollowUpId,
      };
    } catch (error) {
      this.db.exec('ROLLBACK;');
      throw error;
    }
  }
}
