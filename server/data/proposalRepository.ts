import crypto from 'node:crypto';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { getLocalDateKey, isValidDateKey } from '../logic/followUpRules.ts';
import {
  calculateProposalTotals,
  isCurrencyCode,
  type CurrencyCode,
} from '../logic/proposalMoney.ts';
import {
  assertValidProposalTransition,
  daysUntilAutoArchive,
  defaultValidUntilKey,
  getNoResponseState,
  isExpiredDate,
  isExpiringSoon,
  type ActiveProposalStatus,
  type ProposalStatus,
} from '../logic/proposalRules.ts';
import { LeadNotFoundError } from './leadRepository.ts';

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
  previousStatus: ActiveProposalStatus | null;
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

export interface ProposalDeliverableInput {
  name: string;
  description?: string | null;
  unitPriceMinor: number;
}

export interface ProposalWriteInput {
  leadId: string;
  title: string;
  summary?: string | null;
  deliverables: ProposalDeliverableInput[];
  currency: CurrencyCode;
  timelineDays?: number | null;
  milestones?: string[];
  advancePercent: number;
  paymentTermsNote?: string | null;
  validUntil?: string | null;
  clientNotes?: string | null;
  privateNotes?: string | null;
}

export interface ProposalPatchInput {
  title?: string;
  summary?: string | null;
  deliverables?: ProposalDeliverableInput[];
  currency?: CurrencyCode;
  timelineDays?: number | null;
  milestones?: string[];
  advancePercent?: number;
  paymentTermsNote?: string | null;
  validUntil?: string;
  clientNotes?: string | null;
  privateNotes?: string | null;
}

export class ProposalNotFoundError extends Error {
  constructor(id: string) {
    super(`Proposal not found: ${id}`);
    this.name = 'ProposalNotFoundError';
  }
}

export class ProposalStateError extends Error {
  readonly httpStatus: number;

  constructor(message: string, httpStatus = 409) {
    super(message);
    this.name = 'ProposalStateError';
    this.httpStatus = httpStatus;
  }
}

interface ProposalRow {
  id: string;
  lead_id: string;
  lead_name: string;
  lead_category: string;
  lead_area: string | null;
  lead_address: string | null;
  lead_phone: string | null;
  lead_whatsapp: string | null;
  lead_email: string | null;
  title: string;
  summary: string | null;
  price_amount: number | null;
  currency: CurrencyCode;
  timeline_days: number | null;
  milestones_json: string;
  advance_percent: number;
  payment_terms_note: string | null;
  valid_until: string;
  client_notes: string | null;
  private_notes: string | null;
  status: ProposalStatus;
  previous_status: ActiveProposalStatus | null;
  current_version: number;
  sent_version: number | null;
  sent_at: string | null;
  last_status_changed_at: string;
  decided_at: string | null;
  archived_at: string | null;
  pdf_path: string | null;
  created_at: string;
  updated_at: string;
}

function parseMilestones(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((m): m is string => typeof m === 'string');
  } catch {
    return [];
  }
}

function parseDeliverablesJson(raw: string): ProposalDeliverable[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item, idx) => ({
        id: typeof item.id === 'string' ? item.id : `deliv-${idx}`,
        sortOrder: typeof item.sortOrder === 'number' ? item.sortOrder : idx,
        name: typeof item.name === 'string' ? item.name : '',
        description: typeof item.description === 'string' ? item.description : null,
        unitPriceMinor: typeof item.unitPriceMinor === 'number' ? item.unitPriceMinor : 0,
      }));
  } catch {
    return [];
  }
}

function normalizeDeliverables(items: ProposalDeliverableInput[]): ProposalDeliverable[] {
  return items
    .map((item, idx) => ({
      id: crypto.randomUUID(),
      sortOrder: idx,
      name: item.name.trim(),
      description: item.description?.trim() || null,
      unitPriceMinor: item.unitPriceMinor,
    }))
    .filter((item) => item.name.length > 0);
}

const SELECT_WITH_LEAD = `
  SELECT
    p.*,
    l.business_name AS lead_name,
    l.category AS lead_category,
    COALESCE(l.area, l.city) AS lead_area,
    l.address AS lead_address,
    l.phone AS lead_phone,
    l.whatsapp AS lead_whatsapp,
    l.email AS lead_email
  FROM proposals p
  INNER JOIN leads l ON l.id = p.lead_id
`;

export class ProposalRepository {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  private getDeliverables(proposalId: string): ProposalDeliverable[] {
    const rows = this.db
      .prepare(
        `SELECT id, sort_order, name, description, unit_price_minor
         FROM proposal_deliverables
         WHERE proposal_id = ?
         ORDER BY sort_order ASC`,
      )
      .all(proposalId) as Array<{
      id: string;
      sort_order: number;
      name: string;
      description: string | null;
      unit_price_minor: number;
    }>;

    return rows.map((row) => ({
      id: row.id,
      sortOrder: row.sort_order,
      name: row.name,
      description: row.description,
      unitPriceMinor: row.unit_price_minor,
    }));
  }

  private replaceDeliverables(proposalId: string, items: ProposalDeliverable[]): void {
    this.db.prepare('DELETE FROM proposal_deliverables WHERE proposal_id = ?').run(proposalId);
    const stmt = this.db.prepare(
      `INSERT INTO proposal_deliverables (id, proposal_id, sort_order, name, description, unit_price_minor)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    items.forEach((item, idx) => {
      stmt.run(item.id, proposalId, idx, item.name, item.description, item.unitPriceMinor);
    });
  }

  private hydrate(row: ProposalRow, todayKey: string, now: Date): ProposalRecord {
    const deliverables = this.getDeliverables(row.id);
    const totals = calculateProposalTotals(
      deliverables.length > 0 ? deliverables : row.price_amount ? [{ unitPriceMinor: row.price_amount }] : [],
      row.advance_percent,
    );
    const noResponseState = getNoResponseState(row.status, row.last_status_changed_at, now);
    const noResponseReminder = noResponseState === 'reminder';

    return {
      id: row.id,
      leadId: row.lead_id,
      leadName: row.lead_name,
      leadCategory: row.lead_category,
      leadArea: row.lead_area,
      leadAddress: row.lead_address,
      leadPhone: row.lead_phone,
      leadWhatsapp: row.lead_whatsapp,
      leadEmail: row.lead_email,
      title: row.title,
      summary: row.summary,
      deliverables,
      totalMinor: totals.totalMinor,
      advanceMinor: totals.advanceMinor,
      balanceMinor: totals.balanceMinor,
      currency: isCurrencyCode(row.currency) ? row.currency : 'INR',
      timelineDays: row.timeline_days,
      milestones: parseMilestones(row.milestones_json),
      advancePercent: row.advance_percent,
      paymentTermsNote: row.payment_terms_note,
      validUntil: row.valid_until,
      clientNotes: row.client_notes,
      privateNotes: row.private_notes,
      status: row.status,
      previousStatus: row.previous_status,
      currentVersion: row.current_version,
      sentVersion: row.sent_version,
      sentAt: row.sent_at,
      lastStatusChangedAt: row.last_status_changed_at,
      decidedAt: row.decided_at,
      archivedAt: row.archived_at,
      pdfPath: row.pdf_path,
      expiringSoon: isExpiringSoon(row.status, row.valid_until, todayKey),
      expired: isExpiredDate(row.status, row.valid_until, todayKey),
      noResponseReminder,
      daysLeftBeforeArchive: noResponseReminder
        ? daysUntilAutoArchive(row.last_status_changed_at, now)
        : null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private insertStatusLog(
    proposalId: string,
    fromStatus: ProposalStatus | null,
    toStatus: ProposalStatus,
    reason: string,
    changedAt: string,
  ): void {
    this.db
      .prepare(
        `INSERT INTO proposal_status_log (id, proposal_id, from_status, to_status, reason, changed_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(crypto.randomUUID(), proposalId, fromStatus, toStatus, reason, changedAt);
  }

  private writeVersionSnapshot(input: {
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
    now: string;
  }): void {
    this.db
      .prepare(
        `INSERT INTO proposal_versions (
           id, proposal_id, version, title, summary, deliverables_json,
           total_minor, advance_minor, balance_minor, currency, timeline_days,
           milestones_json, advance_percent, payment_terms_note, valid_until,
           client_notes, was_sent, sent_at, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(proposal_id, version) DO UPDATE SET
           title = excluded.title,
           summary = excluded.summary,
           deliverables_json = excluded.deliverables_json,
           total_minor = excluded.total_minor,
           advance_minor = excluded.advance_minor,
           balance_minor = excluded.balance_minor,
           currency = excluded.currency,
           timeline_days = excluded.timeline_days,
           milestones_json = excluded.milestones_json,
           advance_percent = excluded.advance_percent,
           payment_terms_note = excluded.payment_terms_note,
           valid_until = excluded.valid_until,
           client_notes = excluded.client_notes`,
      )
      .run(
        crypto.randomUUID(),
        input.proposalId,
        input.version,
        input.title,
        input.summary,
        JSON.stringify(input.deliverables),
        input.totalMinor,
        input.advanceMinor,
        input.balanceMinor,
        input.currency,
        input.timelineDays,
        JSON.stringify(input.milestones),
        input.advancePercent,
        input.paymentTermsNote,
        input.validUntil,
        input.clientNotes,
        input.wasSent ? 1 : 0,
        input.sentAt,
        input.now,
      );
  }

  create(input: ProposalWriteInput, now = new Date()): ProposalRecord {
    const exists = this.db.prepare('SELECT id FROM leads WHERE id = ?').get(input.leadId);
    if (!exists) {
      throw new LeadNotFoundError(input.leadId);
    }

    const title = input.title.trim();
    if (!title) {
      throw new Error('Proposal title is required.');
    }
    if (!isCurrencyCode(input.currency)) {
      throw new Error('Unsupported currency.');
    }

    const deliverables = normalizeDeliverables(input.deliverables);
    const totals = calculateProposalTotals(deliverables, input.advancePercent);
    const validUntil = input.validUntil?.trim() || defaultValidUntilKey(now);
    if (!isValidDateKey(validUntil)) {
      throw new Error('Pick a valid expiration date (YYYY-MM-DD).');
    }
    const timelineDays =
      input.timelineDays !== undefined && input.timelineDays !== null
        ? input.timelineDays
        : null;
    if (timelineDays !== null && (!Number.isInteger(timelineDays) || timelineDays < 1 || timelineDays > 365)) {
      throw new Error('Timeline must be a whole number of days between 1 and 365.');
    }

    const milestones = (input.milestones ?? []).map((m) => m.trim()).filter(Boolean);
    const id = crypto.randomUUID();
    const nowIso = now.toISOString();
    const summary = input.summary?.trim() || null;
    const paymentTermsNote = input.paymentTermsNote?.trim() || null;
    const clientNotes = input.clientNotes?.trim() || null;
    const privateNotes = input.privateNotes?.trim() || null;

    this.db.exec('BEGIN IMMEDIATE;');
    try {
      this.db
        .prepare(
          `INSERT INTO proposals (
             id, lead_id, title, summary, price_amount, currency, timeline_days,
             milestones_json, advance_percent, payment_terms_note, valid_until,
             client_notes, private_notes, status, previous_status, current_version,
             sent_version, sent_at, last_status_changed_at, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', NULL, 1, NULL, NULL, ?, ?, ?)`,
        )
        .run(
          id,
          input.leadId,
          title,
          summary,
          totals.totalMinor,
          input.currency,
          timelineDays,
          JSON.stringify(milestones),
          input.advancePercent,
          paymentTermsNote,
          validUntil,
          clientNotes,
          privateNotes,
          nowIso,
          nowIso,
          nowIso,
        );

      this.replaceDeliverables(id, deliverables);
      this.writeVersionSnapshot({
        proposalId: id,
        version: 1,
        title,
        summary,
        deliverables,
        totalMinor: totals.totalMinor,
        advanceMinor: totals.advanceMinor,
        balanceMinor: totals.balanceMinor,
        currency: input.currency,
        timelineDays,
        milestones,
        advancePercent: input.advancePercent,
        paymentTermsNote,
        validUntil,
        clientNotes,
        wasSent: false,
        sentAt: null,
        now: nowIso,
      });
      this.insertStatusLog(id, null, 'draft', 'Proposal created', nowIso);
      this.db.exec('COMMIT;');
    } catch (error) {
      this.db.exec('ROLLBACK;');
      throw error;
    }

    const created = this.getById(id, getLocalDateKey(now), now);
    if (!created) throw new Error('Failed to load created proposal.');
    return created;
  }

  getById(id: string, todayKey = getLocalDateKey(), now = new Date()): ProposalRecord | null {
    const row = this.db
      .prepare(`${SELECT_WITH_LEAD} WHERE p.id = ?`)
      .get(id) as ProposalRow | undefined;
    return row ? this.hydrate(row, todayKey, now) : null;
  }

  list(
    filters: { status?: ProposalStatus; q?: string; leadId?: string } = {},
    todayKey = getLocalDateKey(),
    now = new Date(),
  ): ProposalRecord[] {
    const clauses: string[] = [];
    const params: SQLInputValue[] = [];

    if (filters.status) {
      clauses.push('p.status = ?');
      params.push(filters.status);
    }
    if (filters.leadId) {
      clauses.push('p.lead_id = ?');
      params.push(filters.leadId);
    }
    if (filters.q && filters.q.trim()) {
      const pattern = `%${filters.q.trim().toLowerCase()}%`;
      clauses.push('(LOWER(p.title) LIKE ? OR LOWER(l.business_name) LIKE ? OR LOWER(COALESCE(p.summary, \'\')) LIKE ?)');
      params.push(pattern, pattern, pattern);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db
      .prepare(`${SELECT_WITH_LEAD} ${where} ORDER BY p.updated_at DESC, p.created_at DESC`)
      .all(...params) as unknown as ProposalRow[];

    return rows.map((row) => this.hydrate(row, todayKey, now));
  }

  listForLead(leadId: string, todayKey = getLocalDateKey(), now = new Date()): ProposalRecord[] {
    return this.list({ leadId }, todayKey, now);
  }

  listVersions(proposalId: string): ProposalVersionRecord[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM proposal_versions WHERE proposal_id = ? ORDER BY version DESC`,
      )
      .all(proposalId) as Array<{
      id: string;
      proposal_id: string;
      version: number;
      title: string;
      summary: string | null;
      deliverables_json: string;
      total_minor: number;
      advance_minor: number;
      balance_minor: number;
      currency: CurrencyCode;
      timeline_days: number | null;
      milestones_json: string;
      advance_percent: number;
      payment_terms_note: string | null;
      valid_until: string;
      client_notes: string | null;
      was_sent: number;
      sent_at: string | null;
      created_at: string;
    }>;

    return rows.map((row) => ({
      id: row.id,
      proposalId: row.proposal_id,
      version: row.version,
      title: row.title,
      summary: row.summary,
      deliverables: parseDeliverablesJson(row.deliverables_json),
      totalMinor: row.total_minor,
      advanceMinor: row.advance_minor,
      balanceMinor: row.balance_minor,
      currency: isCurrencyCode(row.currency) ? row.currency : 'INR',
      timelineDays: row.timeline_days,
      milestones: parseMilestones(row.milestones_json),
      advancePercent: row.advance_percent,
      paymentTermsNote: row.payment_terms_note,
      validUntil: row.valid_until,
      clientNotes: row.client_notes,
      wasSent: row.was_sent === 1,
      sentAt: row.sent_at,
      createdAt: row.created_at,
    }));
  }

  listStatusLog(proposalId: string): ProposalStatusLogRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, proposal_id, from_status, to_status, reason, changed_at
         FROM proposal_status_log
         WHERE proposal_id = ?
         ORDER BY changed_at DESC, rowid DESC`,
      )
      .all(proposalId) as Array<{
      id: string;
      proposal_id: string;
      from_status: ProposalStatus | null;
      to_status: ProposalStatus;
      reason: string;
      changed_at: string;
    }>;

    return rows.map((row) => ({
      id: row.id,
      proposalId: row.proposal_id,
      fromStatus: row.from_status,
      toStatus: row.to_status,
      reason: row.reason,
      changedAt: row.changed_at,
    }));
  }

  hasOtherOpenProposal(leadId: string, excludeProposalId: string): boolean {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS count
         FROM proposals
         WHERE lead_id = ?
           AND id != ?
           AND status IN ('sent', 'in_discussion')`,
      )
      .get(leadId, excludeProposalId) as { count: number };
    return row.count > 0;
  }

  update(
    id: string,
    patch: ProposalPatchInput,
    now = new Date(),
  ): { proposal: ProposalRecord; createdNewVersion: boolean } {
    const current = this.getById(id, getLocalDateKey(now), now);
    if (!current) {
      throw new ProposalNotFoundError(id);
    }

    const title = patch.title !== undefined ? patch.title.trim() : current.title;
    if (!title) {
      throw new Error('Proposal title is required.');
    }
    const currency = patch.currency ?? current.currency;
    if (!isCurrencyCode(currency)) {
      throw new Error('Unsupported currency.');
    }
    const deliverables =
      patch.deliverables !== undefined
        ? normalizeDeliverables(patch.deliverables)
        : current.deliverables;
    const advancePercent =
      patch.advancePercent !== undefined ? patch.advancePercent : current.advancePercent;
    const totals = calculateProposalTotals(deliverables, advancePercent);

    const validUntil = patch.validUntil !== undefined ? patch.validUntil.trim() : current.validUntil;
    if (!isValidDateKey(validUntil)) {
      throw new Error('Pick a valid expiration date (YYYY-MM-DD).');
    }

    const timelineDays =
      patch.timelineDays !== undefined ? patch.timelineDays : current.timelineDays;
    if (
      timelineDays !== null &&
      (!Number.isInteger(timelineDays) || timelineDays < 1 || timelineDays > 365)
    ) {
      throw new Error('Timeline must be a whole number of days between 1 and 365.');
    }

    const milestones =
      patch.milestones !== undefined
        ? patch.milestones.map((m) => m.trim()).filter(Boolean)
        : current.milestones;
    const summary = patch.summary !== undefined ? patch.summary?.trim() || null : current.summary;
    const paymentTermsNote =
      patch.paymentTermsNote !== undefined
        ? patch.paymentTermsNote?.trim() || null
        : current.paymentTermsNote;
    const clientNotes =
      patch.clientNotes !== undefined ? patch.clientNotes?.trim() || null : current.clientNotes;
    const privateNotes =
      patch.privateNotes !== undefined ? patch.privateNotes?.trim() || null : current.privateNotes;

    const clientFacingChanged =
      title !== current.title ||
      summary !== current.summary ||
      currency !== current.currency ||
      timelineDays !== current.timelineDays ||
      advancePercent !== current.advancePercent ||
      paymentTermsNote !== current.paymentTermsNote ||
      validUntil !== current.validUntil ||
      clientNotes !== current.clientNotes ||
      JSON.stringify(milestones) !== JSON.stringify(current.milestones) ||
      JSON.stringify(
        deliverables.map((d) => ({ n: d.name, d: d.description, p: d.unitPriceMinor })),
      ) !==
        JSON.stringify(
          current.deliverables.map((d) => ({ n: d.name, d: d.description, p: d.unitPriceMinor })),
        );

    // Editing client-facing fields after a proposal was ever sent creates a new version and keeps the old snapshot intact.
    const createNewVersion = clientFacingChanged && current.sentVersion !== null;
    const nextVersion = createNewVersion ? current.currentVersion + 1 : current.currentVersion;
    const nowIso = now.toISOString();

    this.db.exec('BEGIN IMMEDIATE;');
    try {
      this.db
        .prepare(
          `UPDATE proposals
           SET title = ?,
               summary = ?,
               price_amount = ?,
               currency = ?,
               timeline_days = ?,
               milestones_json = ?,
               advance_percent = ?,
               payment_terms_note = ?,
               valid_until = ?,
               client_notes = ?,
               private_notes = ?,
               current_version = ?,
               updated_at = ?
           WHERE id = ?`,
        )
        .run(
          title,
          summary,
          totals.totalMinor,
          currency,
          timelineDays,
          JSON.stringify(milestones),
          advancePercent,
          paymentTermsNote,
          validUntil,
          clientNotes,
          privateNotes,
          nextVersion,
          nowIso,
          id,
        );

      this.replaceDeliverables(id, deliverables);
      if (createNewVersion || current.sentVersion === null) {
        this.writeVersionSnapshot({
          proposalId: id,
          version: nextVersion,
          title,
          summary,
          deliverables,
          totalMinor: totals.totalMinor,
          advanceMinor: totals.advanceMinor,
          balanceMinor: totals.balanceMinor,
          currency,
          timelineDays,
          milestones,
          advancePercent,
          paymentTermsNote,
          validUntil,
          clientNotes,
          wasSent: false,
          sentAt: null,
          now: nowIso,
        });
      }
      this.db.exec('COMMIT;');
    } catch (error) {
      this.db.exec('ROLLBACK;');
      throw error;
    }

    const updated = this.getById(id, getLocalDateKey(now), now);
    if (!updated) throw new ProposalNotFoundError(id);
    return { proposal: updated, createdNewVersion: createNewVersion };
  }

  transitionStatus(
    id: string,
    targetStatus: ProposalStatus,
    reason: string,
    now = new Date(),
  ): ProposalRecord {
    const current = this.getById(id, getLocalDateKey(now), now);
    if (!current) {
      throw new ProposalNotFoundError(id);
    }

    try {
      assertValidProposalTransition(current.status, targetStatus, current.previousStatus);
    } catch (error) {
      throw new ProposalStateError(
        error instanceof Error ? error.message : 'Invalid status transition.',
        409,
      );
    }

    const nowIso = now.toISOString();
    const nextPrevious: ActiveProposalStatus | null =
      targetStatus === 'archived'
        ? (current.status as ActiveProposalStatus)
        : null;
    const nextSentVersion = targetStatus === 'sent' ? current.currentVersion : current.sentVersion;
    const nextSentAt =
      targetStatus === 'sent' ? nowIso : current.sentAt;
    const nextDecidedAt =
      targetStatus === 'accepted' || targetStatus === 'declined' ? nowIso : current.decidedAt;
    const nextArchivedAt = targetStatus === 'archived' ? nowIso : null;

    this.db.exec('BEGIN IMMEDIATE;');
    try {
      this.db
        .prepare(
          `UPDATE proposals
           SET status = ?,
               previous_status = ?,
               sent_version = ?,
               sent_at = ?,
               last_status_changed_at = ?,
               decided_at = ?,
               archived_at = ?,
               updated_at = ?
           WHERE id = ?`,
        )
        .run(
          targetStatus,
          nextPrevious,
          nextSentVersion,
          nextSentAt,
          nowIso,
          nextDecidedAt,
          nextArchivedAt,
          nowIso,
          id,
        );

      if (targetStatus === 'sent') {
        this.db
          .prepare(
            `UPDATE proposal_versions
             SET was_sent = 1, sent_at = COALESCE(sent_at, ?)
             WHERE proposal_id = ? AND version = ?`,
          )
          .run(nowIso, id, current.currentVersion);
      }

      this.insertStatusLog(id, current.status, targetStatus, reason, nowIso);
      this.db.exec('COMMIT;');
    } catch (error) {
      this.db.exec('ROLLBACK;');
      throw error;
    }

    const updated = this.getById(id, getLocalDateKey(now), now);
    if (!updated) throw new ProposalNotFoundError(id);
    return updated;
  }

  markVersionSent(id: string, version: number | null, sentAt: string): ProposalRecord {
    const current = this.getById(id);
    if (!current) throw new ProposalNotFoundError(id);
    const targetVersion = version ?? current.currentVersion;

    if (current.status === 'draft') {
      return this.transitionStatus(id, 'sent', 'Message marked as sent', new Date(sentAt));
    }

    // If already sent or in discussion and a revised version was sent, mark that version as sent and reset timer.
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      this.db
        .prepare(
          `UPDATE proposals
           SET sent_version = ?, sent_at = ?, last_status_changed_at = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(targetVersion, sentAt, sentAt, sentAt, id);
      this.db
        .prepare(
          `UPDATE proposal_versions
           SET was_sent = 1, sent_at = COALESCE(sent_at, ?)
           WHERE proposal_id = ? AND version = ?`,
        )
        .run(sentAt, id, targetVersion);
      this.insertStatusLog(
        id,
        current.status,
        current.status,
        `Re-sent version v${targetVersion}`,
        sentAt,
      );
      this.db.exec('COMMIT;');
    } catch (error) {
      this.db.exec('ROLLBACK;');
      throw error;
    }

    const updated = this.getById(id);
    if (!updated) throw new ProposalNotFoundError(id);
    return updated;
  }

  setPdfPath(id: string, relPath: string): void {
    this.db
      .prepare('UPDATE proposals SET pdf_path = ? WHERE id = ?')
      .run(relPath, id);
  }

  listNoResponseReminders(now = new Date()): ProposalReminder[] {
    const rows = this.list({ status: 'sent' }, getLocalDateKey(now), now);
    return rows
      .filter((p) => p.noResponseReminder && p.daysLeftBeforeArchive !== null)
      .map((p) => ({
        proposalId: p.id,
        leadId: p.leadId,
        leadName: p.leadName,
        title: p.title,
        sentAt: p.sentAt,
        lastStatusChangedAt: p.lastStatusChangedAt,
        daysLeftBeforeArchive: p.daysLeftBeforeArchive ?? 1,
      }));
  }

  listDueForAutoArchive(now = new Date()): ProposalRecord[] {
    const rows = this.list({ status: 'sent' }, getLocalDateKey(now), now);
    return rows.filter(
      (p) => getNoResponseState(p.status, p.lastStatusChangedAt, now) === 'auto_archive',
    );
  }

  getSummary(now = new Date()): {
    openValueByCurrency: Array<{ currency: CurrencyCode; totalMinor: number; count: number }>;
    acceptedValueByCurrency: Array<{ currency: CurrencyCode; totalMinor: number; count: number }>;
  } {
    const all = this.list({}, getLocalDateKey(now), now);
    const openMap = new Map<CurrencyCode, { totalMinor: number; count: number }>();
    const acceptedMap = new Map<CurrencyCode, { totalMinor: number; count: number }>();

    for (const p of all) {
      if (p.status === 'sent' || p.status === 'in_discussion') {
        const entry = openMap.get(p.currency) ?? { totalMinor: 0, count: 0 };
        entry.totalMinor += p.totalMinor;
        entry.count += 1;
        openMap.set(p.currency, entry);
      } else if (p.status === 'accepted') {
        const entry = acceptedMap.get(p.currency) ?? { totalMinor: 0, count: 0 };
        entry.totalMinor += p.totalMinor;
        entry.count += 1;
        acceptedMap.set(p.currency, entry);
      }
    }

    return {
      openValueByCurrency: Array.from(openMap.entries()).map(([currency, v]) => ({
        currency,
        totalMinor: v.totalMinor,
        count: v.count,
      })),
      acceptedValueByCurrency: Array.from(acceptedMap.entries()).map(([currency, v]) => ({
        currency,
        totalMinor: v.totalMinor,
        count: v.count,
      })),
    };
  }
}
