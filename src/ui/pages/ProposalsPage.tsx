import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  createProposal,
  fetchLeads,
  fetchProposalCatalog,
  fetchProposals,
} from '../../data/apiClient';
import type {
  CurrencyCode,
  Lead,
  ProposalRecord,
  ProposalReminder,
  ProposalStarterPreset,
  ProposalStatus,
  ProposalSummary,
} from '../../data/types';
import {
  defaultValidUntilLocal,
  formatMinorCurrency,
  formatProposalDate,
  formatProposalStatusLabel,
  PROPOSAL_STATUS_OPTIONS,
} from '../../logic/proposalFormatters';
import { ActionButton } from '../components/ActionButton';
import { SurfaceCard } from '../components/SurfaceCard';

export interface ProposalsPageProps {
  syncTick: number;
  initialLeadId?: string | null;
  onConsumeInitialLead: () => void;
  onOpenProposal: (proposalId: string) => void;
  onOpenLead: (leadId: string) => void;
}

export function ProposalsPage({
  syncTick,
  initialLeadId,
  onConsumeInitialLead,
  onOpenProposal,
  onOpenLead,
}: ProposalsPageProps) {
  const [proposals, setProposals] = useState<ProposalRecord[]>([]);
  const [summary, setSummary] = useState<ProposalSummary>({
    openValueByCurrency: [],
    acceptedValueByCurrency: [],
  });
  const [reminders, setReminders] = useState<ProposalReminder[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [presets, setPresets] = useState<ProposalStarterPreset[]>([]);
  const [defaultCurrency, setDefaultCurrency] = useState<CurrencyCode>('INR');

  const [statusFilter, setStatusFilter] = useState<ProposalStatus | ''>('');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [newOpen, setNewOpen] = useState(false);
  const [selectedLeadId, setSelectedLeadId] = useState('');
  const [selectedPresetId, setSelectedPresetId] = useState('one-page');
  const [newTitle, setNewTitle] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setError(null);
      try {
        const [propRes, leadsRes, catalogRes] = await Promise.all([
          fetchProposals({ status: statusFilter, q: query }, signal),
          fetchLeads({ includeExcluded: false }, signal),
          fetchProposalCatalog(signal),
        ]);
        setProposals(propRes.proposals);
        setSummary(propRes.summary);
        setReminders(propRes.reminders);
        setLeads(leadsRes.leads);
        setPresets(catalogRes.presets);
        setDefaultCurrency(catalogRes.defaultCurrency);
        setSelectedLeadId((curr) =>
          curr || (initialLeadId ?? leadsRes.leads[0]?.id ?? ''),
        );
      } catch (err: unknown) {
        if (signal?.aborted) return;
        setError(err instanceof Error ? err.message : 'Could not load proposals.');
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [statusFilter, query, initialLeadId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    if (syncTick === 0 || newOpen) return;
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [syncTick, newOpen, load]);

  useEffect(() => {
    if (initialLeadId) {
      setSelectedLeadId(initialLeadId);
      setCreateError(null);
      setNewOpen(true);
      onConsumeInitialLead();
    }
  }, [initialLeadId, onConsumeInitialLead]);

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedLeadId) {
      setCreateError('Choose a lead for this proposal.');
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      const preset = presets.find((p) => p.id === selectedPresetId) ?? presets[0];
      const title = newTitle.trim() || preset?.defaultTitle || 'Website proposal';
      const created = await createProposal({
        leadId: selectedLeadId,
        title,
        summary: preset?.defaultSummary ?? '',
        deliverables: preset
          ? preset.deliverables.map((d) => ({
              name: d.name,
              description: d.description,
              unitPriceMinor: d.unitPriceMinor,
            }))
          : [],
        currency: defaultCurrency,
        timelineDays: preset?.defaultTimelineDays ?? 14,
        milestones: preset?.defaultMilestones ?? [],
        advancePercent: preset?.defaultAdvancePercent ?? 50,
        validUntil: defaultValidUntilLocal(14),
      });
      setNewOpen(false);
      setNewTitle('');
      onOpenProposal(created.id);
    } catch (err: unknown) {
      setCreateError(err instanceof Error ? err.message : 'Could not create proposal.');
    } finally {
      setCreating(false);
    }
  };

  const formatSummaryList = (
    entries: Array<{ currency: CurrencyCode; totalMinor: number; count: number }>,
  ): string => {
    if (entries.length === 0) return formatMinorCurrency(0, defaultCurrency);
    return entries.map((e) => formatMinorCurrency(e.totalMinor, e.currency)).join(' + ');
  };

  const openCount = summary.openValueByCurrency.reduce((acc, e) => acc + e.count, 0);
  const acceptedCount = summary.acceptedValueByCurrency.reduce((acc, e) => acc + e.count, 0);

  return (
    <div className="proposals-page">
      <div className="outreach-topbar">
        <div>
          <h2 className="leads-section-title">Proposals</h2>
          <p className="leads-section-copy">
            Exact integer pricing, versioned snapshots, printable PDFs, and approval before sending.
          </p>
        </div>

        <ActionButton
          label="New proposal"
          onClick={() => {
            setCreateError(null);
            setNewOpen(true);
          }}
        />
      </div>

      {/* Plain figures summary strip (not equal cards in a row) */}
      <SurfaceCard className="proposal-summary-strip">
        <div className="proposal-summary-figure">
          <span className="proposal-summary-label">Sent and In discussion ({openCount})</span>
          <span className="proposal-summary-value tabular-nums">
            {formatSummaryList(summary.openValueByCurrency)}
          </span>
        </div>
        <div className="proposal-summary-figure">
          <span className="proposal-summary-label">Accepted ({acceptedCount})</span>
          <span className="proposal-summary-value proposal-summary-value--accepted tabular-nums">
            {formatSummaryList(summary.acceptedValueByCurrency)}
          </span>
        </div>
      </SurfaceCard>

      {reminders.length > 0 ? (
        <SurfaceCard className="proposal-card-stack">
          <h3 className="outreach-pane-title">
            No-response reminders ({reminders.length})
          </h3>
          <div className="followup-rows">
            {reminders.map((rem) => (
              <div key={rem.proposalId} className="followup-row">
                <div className="followup-row-top">
                  <div className="followup-main">
                    <div className="history-title-line">
                      <button
                        type="button"
                        className="lead-name-button"
                        onClick={() => onOpenProposal(rem.proposalId)}
                      >
                        {rem.title}
                      </button>
                      <span className="proposal-warn-tag tabular-nums">
                        Archives in {rem.daysLeftBeforeArchive}{' '}
                        {rem.daysLeftBeforeArchive === 1 ? 'day' : 'days'}
                      </span>
                    </div>
                    <span className="lead-subline">
                      <button
                        type="button"
                        className="inline-link-button"
                        onClick={() => onOpenLead(rem.leadId)}
                      >
                        {rem.leadName}
                      </button>{' '}
                      has not responded since {formatProposalDate(rem.lastStatusChangedAt)}.
                    </span>
                  </div>
                  <button
                    type="button"
                    className="secondary-button secondary-button--compact tactile-press"
                    onClick={() => onOpenProposal(rem.proposalId)}
                  >
                    Open proposal
                  </button>
                </div>
              </div>
            ))}
          </div>
        </SurfaceCard>
      ) : null}

      {error ? (
        <div className="inline-banner inline-banner--error" role="alert">
          <span>{error}</span>
          <button type="button" className="inline-link-button" onClick={() => void load()}>
            Try again
          </button>
        </div>
      ) : null}

      <SurfaceCard className="proposal-filter-bar">
        <div className="filter-chips" role="tablist" aria-label="Filter proposals by status">
          <button
            type="button"
            className={statusFilter === '' ? 'filter-chip filter-chip--active' : 'filter-chip'}
            onClick={() => setStatusFilter('')}
          >
            All
          </button>
          {PROPOSAL_STATUS_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={statusFilter === opt.id ? 'filter-chip filter-chip--active' : 'filter-chip'}
              onClick={() => setStatusFilter(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <input
          type="search"
          className="text-input"
          placeholder="Search proposals by title or lead..."
          aria-label="Search proposals"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />

        {loading && proposals.length === 0 ? (
          <p className="leads-state-heading" role="status">Loading proposals...</p>
        ) : proposals.length === 0 ? (
          <div className="leads-state-box">
            <h3 className="leads-state-heading">No proposals yet</h3>
            <p className="leads-state-copy">
              {statusFilter || query.trim()
                ? 'No proposals match this filter or search.'
                : 'Create your first proposal from a lead or with the New proposal button.'}
            </p>
          </div>
        ) : (
          <div className="proposal-list">
            {proposals.map((prop) => (
              <button
                key={prop.id}
                type="button"
                className="proposal-list-row tactile-press"
                onClick={() => onOpenProposal(prop.id)}
              >
                <div className="proposal-row-main">
                  <div className="proposal-row-title-line">
                    <span className="proposal-row-title">{prop.title}</span>
                    <span className="proposal-status-pill" data-status={prop.status}>
                      {formatProposalStatusLabel(prop.status)}
                    </span>
                    <span className="meta-caption tabular-nums">v{prop.currentVersion}</span>
                    {prop.expired ? (
                      <span className="proposal-warn-tag">Expired</span>
                    ) : prop.expiringSoon ? (
                      <span className="proposal-warn-tag">Expiring soon</span>
                    ) : null}
                    {prop.noResponseReminder && prop.daysLeftBeforeArchive !== null ? (
                      <span className="proposal-warn-tag tabular-nums">
                        No response ({prop.daysLeftBeforeArchive}d left)
                      </span>
                    ) : null}
                  </div>
                  <span className="lead-subline">
                    <span>{prop.leadName}</span>
                    {prop.leadArea ? <span>{prop.leadArea}</span> : null}
                  </span>
                </div>
                <div className="proposal-row-right">
                  <span className="proposal-row-amount tabular-nums">
                    {formatMinorCurrency(prop.totalMinor, prop.currency)}
                  </span>
                  <span className="meta-caption tabular-nums">
                    Valid until {formatProposalDate(prop.validUntil)}
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </SurfaceCard>

      {newOpen ? (
        <div
          className="proto-modal-scrim"
          role="dialog"
          aria-modal="true"
          aria-label="New proposal"
          onClick={() => !creating && setNewOpen(false)}
        >
          <form
            className="proto-modal-card"
            onSubmit={(event) => void handleCreate(event)}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="outreach-pane-header">
              <div>
                <h2 className="outreach-pane-title">New proposal</h2>
                <p className="leads-section-copy">
                  Pick a lead and a starter deliverable set to edit right away.
                </p>
              </div>
              <button
                type="button"
                className="secondary-button secondary-button--compact tactile-press"
                onClick={() => setNewOpen(false)}
                disabled={creating}
              >
                Cancel
              </button>
            </div>

            {createError ? (
              <div className="inline-banner inline-banner--error" role="alert">
                {createError}
              </div>
            ) : null}

            <div className="form-field">
              <label className="form-label form-label--subtle" htmlFor="new-prop-lead">
                Lead
              </label>
              <select
                id="new-prop-lead"
                className="select-input"
                value={selectedLeadId}
                onChange={(event) => setSelectedLeadId(event.target.value)}
                disabled={creating}
                required
              >
                {leads.length === 0 ? (
                  <option value="">No leads saved yet</option>
                ) : (
                  leads.map((lead) => (
                    <option key={lead.id} value={lead.id}>
                      {lead.name}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="form-field">
              <label className="form-label form-label--subtle" htmlFor="new-prop-preset">
                Starter deliverable set
              </label>
              <select
                id="new-prop-preset"
                className="select-input"
                value={selectedPresetId}
                onChange={(event) => setSelectedPresetId(event.target.value)}
                disabled={creating}
              >
                {presets.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-field">
              <label className="form-label form-label--subtle" htmlFor="new-prop-title">
                Proposal title (optional)
              </label>
              <input
                id="new-prop-title"
                type="text"
                className="text-input"
                placeholder="Uses starter set title if left blank"
                value={newTitle}
                onChange={(event) => setNewTitle(event.target.value)}
                disabled={creating}
              />
            </div>

            <div className="template-editor-footer">
              <button
                type="button"
                className="secondary-button tactile-press"
                onClick={() => setNewOpen(false)}
                disabled={creating}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="forest-button tactile-press"
                disabled={creating || leads.length === 0}
              >
                {creating ? 'Creating...' : 'Create draft'}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
