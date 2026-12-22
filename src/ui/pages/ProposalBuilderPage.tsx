import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  changeProposalStatus,
  downloadProposalPdf,
  fetchProposalCatalog,
  fetchProposalDetail,
  fetchProposalHtml,
  openProposalPdfFolder,
  updateProposal,
} from '../../data/apiClient';
import type {
  CurrencyCode,
  ProposalDetailResponse,
  ProposalStarterPreset,
  ProposalStatus,
} from '../../data/types';
import {
  formatChannelLabel,
  formatDateTime,
  formatMessageStateLabel,
  getMessageStateKey,
} from '../../logic/outreachFormatters';
import {
  calculateTotalsExact,
  CURRENCIES,
  formatMinorCurrency,
  formatMinorForInput,
  formatProposalStatusLabel,
  getAllowedNextStatuses,
  parseMajorToMinorSafe,
} from '../../logic/proposalFormatters';
import { ActionButton } from '../components/ActionButton';
import { SendProposalModal } from '../components/SendProposalModal';
import { SurfaceCard } from '../components/SurfaceCard';

export interface ProposalBuilderPageProps {
  proposalId: string;
  isPhoneMode: boolean;
  onBackToProposals: () => void;
  onOpenLead: (leadId: string) => void;
  onOpenOutreachReview: () => void;
}

interface EditableDeliverable {
  name: string;
  description: string;
  priceText: string;
}

export function ProposalBuilderPage({
  proposalId,
  isPhoneMode,
  onBackToProposals,
  onOpenLead,
  onOpenOutreachReview,
}: ProposalBuilderPageProps) {
  const [detail, setDetail] = useState<ProposalDetailResponse | null>(null);
  const [presets, setPresets] = useState<ProposalStarterPreset[]>([]);
  const [viewMode, setViewMode] = useState<'edit' | 'document'>('edit');
  const [docHtml, setDocHtml] = useState('');
  const [previewVersion, setPreviewVersion] = useState<number | undefined>(undefined);

  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>('INR');
  const [deliverables, setDeliverables] = useState<EditableDeliverable[]>([]);
  const [timelineDays, setTimelineDays] = useState('');
  const [milestones, setMilestones] = useState<string[]>([]);
  const [advancePercent, setAdvancePercent] = useState('50');
  const [paymentTermsNote, setPaymentTermsNote] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [clientNotes, setClientNotes] = useState('');
  const [privateNotes, setPrivateNotes] = useState('');

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sendModalOpen, setSendModalOpen] = useState(false);

  const hydrateForm = useCallback((res: ProposalDetailResponse) => {
    const p = res.proposal;
    setTitle(p.title);
    setSummary(p.summary ?? '');
    setCurrency(p.currency);
    setDeliverables(
      p.deliverables.map((d) => ({
        name: d.name,
        description: d.description ?? '',
        priceText: formatMinorForInput(d.unitPriceMinor),
      })),
    );
    setTimelineDays(p.timelineDays ? String(p.timelineDays) : '');
    setMilestones(p.milestones);
    setAdvancePercent(String(p.advancePercent));
    setPaymentTermsNote(p.paymentTermsNote ?? '');
    setValidUntil(p.validUntil);
    setClientNotes(p.clientNotes ?? '');
    setPrivateNotes(p.privateNotes ?? '');
  }, []);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setError(null);
      try {
        const [res, catalog] = await Promise.all([
          fetchProposalDetail(proposalId, signal),
          fetchProposalCatalog(signal),
        ]);
        setDetail(res);
        setPresets(catalog.presets);
        hydrateForm(res);
      } catch (err: unknown) {
        if (signal?.aborted) return;
        setError(err instanceof Error ? err.message : 'Could not load proposal.');
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [proposalId, hydrateForm],
  );

  useEffect(() => {
    setLoading(true);
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const loadDocumentPreview = useCallback(
    async (version?: number) => {
      try {
        const html = await fetchProposalHtml(proposalId, version);
        setPreviewVersion(version);
        setDocHtml(html);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Could not load proposal document.');
      }
    },
    [proposalId],
  );

  useEffect(() => {
    if (viewMode === 'document') {
      void loadDocumentPreview(previewVersion);
    }
  }, [viewMode, previewVersion, loadDocumentPreview]);

  const parsedPrices = useMemo(
    () => deliverables.map((d) => parseMajorToMinorSafe(d.priceText)),
    [deliverables],
  );
  const hasInvalidPrice = parsedPrices.some((p) => p === null);
  const numericAdvance = Number(advancePercent);
  const validAdvance =
    Number.isInteger(numericAdvance) && numericAdvance >= 0 && numericAdvance <= 100
      ? numericAdvance
      : 50;

  const liveTotals = useMemo(
    () =>
      calculateTotalsExact(
        parsedPrices.map((p) => p ?? 0),
        validAdvance,
      ),
    [parsedPrices, validAdvance],
  );

  const handleSave = async (): Promise<boolean> => {
    if (!detail) return false;
    if (!title.trim()) {
      setError('Proposal title is required.');
      return false;
    }
    if (hasInvalidPrice) {
      setError('Fix invalid deliverable prices (numbers with up to 2 decimals).');
      return false;
    }
    if (!Number.isInteger(numericAdvance) || numericAdvance < 0 || numericAdvance > 100) {
      setError('Advance percentage must be a whole number between 0 and 100.');
      return false;
    }

    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await updateProposal(detail.proposal.id, {
        title: title.trim(),
        summary,
        currency,
        deliverables: deliverables.map((d, idx) => ({
          name: d.name,
          description: d.description,
          unitPriceMinor: parsedPrices[idx] ?? 0,
        })),
        timelineDays: timelineDays.trim() ? Number(timelineDays) : null,
        milestones,
        advancePercent: numericAdvance,
        paymentTermsNote,
        validUntil,
        clientNotes,
        privateNotes,
      });
      const updatedDetail: ProposalDetailResponse = {
        ...detail,
        proposal: res.proposal,
        versions: res.versions,
        statusLog: res.statusLog,
      };
      setDetail(updatedDetail);
      hydrateForm(updatedDetail);
      setNotice(
        res.createdNewVersion
          ? `Saved as new version v${res.proposal.currentVersion}. Earlier sent version v${res.proposal.sentVersion} is preserved in history.`
          : `Saved proposal v${res.proposal.currentVersion}.`,
      );
      if (viewMode === 'document') {
        void loadDocumentPreview(undefined);
      }
      return true;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not save proposal.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleStatusChange = async (target: ProposalStatus) => {
    if (!detail) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await changeProposalStatus(detail.proposal.id, target);
      setDetail({
        ...detail,
        proposal: res.proposal,
        statusLog: res.statusLog,
      });
      setNotice(
        `Status changed to ${formatProposalStatusLabel(target)}${
          res.leadStageChangedTo ? `. Lead moved to ${res.leadStageChangedTo.replace(/_/g, ' ')}.` : '.'
        }`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not change status.');
    } finally {
      setBusy(false);
    }
  };

  const handleApplyPreset = (preset: ProposalStarterPreset) => {
    setSummary(preset.defaultSummary);
    setDeliverables(
      preset.deliverables.map((d) => ({
        name: d.name,
        description: d.description,
        priceText: formatMinorForInput(d.unitPriceMinor),
      })),
    );
    setTimelineDays(String(preset.defaultTimelineDays));
    setMilestones([...preset.defaultMilestones]);
    setAdvancePercent(String(preset.defaultAdvancePercent));
    setNotice(`Loaded "${preset.label}" starter set. Review and click Save proposal.`);
  };

  const moveDeliverable = (index: number, delta: -1 | 1) => {
    setDeliverables((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const handleExportPdf = async (version?: number) => {
    if (!detail) return;
    setBusy(true);
    setError(null);
    try {
      const filename = await downloadProposalPdf(detail.proposal.id, version);
      setNotice(`Exported ${filename}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not export PDF.');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenPdfFolder = async (version?: number) => {
    if (!detail) return;
    setBusy(true);
    setError(null);
    try {
      const res = await openProposalPdfFolder(detail.proposal.id, version);
      setNotice(`Opened folder with ${res.filename} selected (${res.relPath}).`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not open PDF folder.');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !detail) {
    return (
      <SurfaceCard>
        <p className="leads-state-heading" role="status">Loading proposal...</p>
      </SurfaceCard>
    );
  }

  if (!detail) {
    return (
      <SurfaceCard>
        <div className="leads-state-box">
          <h2 className="leads-state-heading">Proposal unavailable</h2>
          <p className="leads-state-copy">{error ?? 'This proposal could not be found.'}</p>
          <button type="button" className="secondary-button tactile-press" onClick={onBackToProposals}>
            Back to Proposals
          </button>
        </div>
      </SurfaceCard>
    );
  }

  const { proposal, versions, statusLog, messages } = detail;
  const allowedNext = getAllowedNextStatuses(proposal.status, proposal.previousStatus);

  return (
    <div className="proposal-builder-page">
      <div className="inline-actions">
        <button
          type="button"
          className="secondary-button secondary-button--compact tactile-press"
          onClick={onBackToProposals}
        >
          Back to Proposals
        </button>
        <button
          type="button"
          className="ghost-button tactile-press"
          onClick={() => onOpenLead(proposal.leadId)}
        >
          Open {proposal.leadName}
        </button>
      </div>

      {notice ? (
        <div className="inline-banner inline-banner--info" role="status">
          {notice}
        </div>
      ) : null}
      {error ? (
        <div className="inline-banner inline-banner--error" role="alert">
          {error}
        </div>
      ) : null}

      <SurfaceCard className="proposal-card-stack">
        <div className="outreach-pane-header">
          <div className="detail-title-group">
            <h2 className="leads-section-title">{proposal.title}</h2>
            <div className="detail-meta-row">
              <span className="proposal-status-pill" data-status={proposal.status}>
                {formatProposalStatusLabel(proposal.status)}
              </span>
              <span className="meta-tag tabular-nums">v{proposal.currentVersion}</span>
              {proposal.sentVersion ? (
                <span className="meta-caption tabular-nums">
                  Sent to client: v{proposal.sentVersion}
                </span>
              ) : null}
              {proposal.expired ? (
                <span className="proposal-warn-tag">Expired</span>
              ) : proposal.expiringSoon ? (
                <span className="proposal-warn-tag">Expiring soon</span>
              ) : null}
              <span className="meta-caption">{proposal.leadName}</span>
            </div>
          </div>

          <div className="inline-actions">
            {proposal.status !== 'archived' && proposal.status !== 'declined' ? (
              <button
                type="button"
                className="forest-button secondary-button--compact tactile-press"
                disabled={busy}
                onClick={() => setSendModalOpen(true)}
              >
                Send proposal
              </button>
            ) : null}
            <ActionButton
              label={busy ? 'Saving...' : 'Save proposal'}
              onClick={() => void handleSave()}
              disabled={busy}
            />
          </div>
        </div>

        <div className="proposal-status-bar">
          <div className="inline-actions">
            <span className="form-label form-label--subtle">Move status:</span>
            {allowedNext.map((target) => (
              <button
                key={target}
                type="button"
                className="secondary-button secondary-button--compact tactile-press"
                disabled={busy}
                onClick={() => void handleStatusChange(target)}
              >
                {proposal.status === 'archived'
                  ? `Restore to ${formatProposalStatusLabel(target)}`
                  : target === 'archived'
                    ? 'Archive'
                    : `Mark ${formatProposalStatusLabel(target)}`}
              </button>
            ))}
          </div>

          <div className="inline-actions">
            <button
              type="button"
              className={
                viewMode === 'edit'
                  ? 'forest-button secondary-button--compact tactile-press'
                  : 'secondary-button secondary-button--compact tactile-press'
              }
              onClick={() => setViewMode('edit')}
            >
              Builder
            </button>
            <button
              type="button"
              className={
                viewMode === 'document'
                  ? 'forest-button secondary-button--compact tactile-press'
                  : 'secondary-button secondary-button--compact tactile-press'
              }
              onClick={() => {
                setPreviewVersion(undefined);
                setViewMode('document');
              }}
            >
              Document preview
            </button>
            {!isPhoneMode ? (
              <>
                <button
                  type="button"
                  className="secondary-button secondary-button--compact tactile-press"
                  disabled={busy}
                  onClick={() =>
                    window.open(
                      `/proposal-document/${encodeURIComponent(proposal.id)}`,
                      '_blank',
                      'noopener,noreferrer',
                    )
                  }
                >
                  Printable tab
                </button>
                <button
                  type="button"
                  className="secondary-button secondary-button--compact tactile-press"
                  disabled={busy}
                  onClick={() => void handleExportPdf()}
                >
                  Export PDF
                </button>
                <button
                  type="button"
                  className="ghost-button tactile-press"
                  disabled={busy}
                  onClick={() => void handleOpenPdfFolder()}
                >
                  Open PDF folder
                </button>
              </>
            ) : null}
          </div>
        </div>

        {isPhoneMode ? (
          <div className="inline-banner inline-banner--info">
            On your phone you can view proposals, change status, and approve the sending message. Export PDF and attach the file on your laptop.
          </div>
        ) : null}

        {proposal.sentVersion !== null ? (
          <div className="inline-banner inline-banner--info">
            Editing client-facing fields creates a new version and keeps v{proposal.sentVersion} intact in version history.
          </div>
        ) : null}
      </SurfaceCard>

      {viewMode === 'document' ? (
        <SurfaceCard className="proposal-card-stack">
          <div className="outreach-pane-header">
            <h3 className="outreach-pane-title">
              Client document preview {previewVersion ? `(v${previewVersion})` : `(v${proposal.currentVersion})`}
            </h3>
            <span className="meta-caption">Private notes are excluded. All fields are HTML-escaped.</span>
          </div>
          <iframe
            className="proposal-doc-frame"
            title="Proposal document preview"
            srcDoc={docHtml}
            sandbox=""
          />
        </SurfaceCard>
      ) : (
        <div className="proposal-builder-grid">
          <div className="proposal-card-stack">
            <SurfaceCard className="proposal-card-stack">
              <div className="outreach-pane-header">
                <h3 className="outreach-pane-title">Scope and details</h3>
              </div>

              <div className="form-field">
                <label className="form-label form-label--subtle" htmlFor="prop-title">Title</label>
                <input
                  id="prop-title"
                  type="text"
                  className="text-input"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>

              <div className="form-field">
                <label className="form-label form-label--subtle" htmlFor="prop-summary">Scope summary</label>
                <textarea
                  id="prop-summary"
                  className="textarea-input"
                  rows={3}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="Describe what you will build in plain language..."
                />
              </div>

              <div className="form-field">
                <span className="form-label form-label--subtle">Starter deliverable sets</span>
                <div className="proposal-preset-row">
                  {presets.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className="secondary-button secondary-button--compact tactile-press"
                      onClick={() => handleApplyPreset(preset)}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            </SurfaceCard>

            <SurfaceCard className="proposal-card-stack">
              <div className="outreach-pane-header">
                <h3 className="outreach-pane-title">Deliverables</h3>
                <button
                  type="button"
                  className="secondary-button secondary-button--compact tactile-press"
                  onClick={() =>
                    setDeliverables((prev) => [
                      ...prev,
                      { name: '', description: '', priceText: '0' },
                    ])
                  }
                >
                  Add item
                </button>
              </div>

              {deliverables.length === 0 ? (
                <p className="detail-empty">No deliverables yet. Add an item or pick a starter set above.</p>
              ) : (
                <div className="proposal-deliverables-list">
                  {deliverables.map((item, idx) => (
                    <div key={idx} className="proposal-deliverable-row">
                      <div className="proposal-deliverable-top">
                        <input
                          type="text"
                          className="text-input"
                          aria-label={`Deliverable ${idx + 1} name`}
                          placeholder="Deliverable name"
                          value={item.name}
                          onChange={(e) =>
                            setDeliverables((prev) =>
                              prev.map((d, i) => (i === idx ? { ...d, name: e.target.value } : d)),
                            )
                          }
                        />
                        <input
                          type="text"
                          inputMode="decimal"
                          className="text-input tabular-nums"
                          aria-label={`Deliverable ${idx + 1} price`}
                          placeholder="Price"
                          value={item.priceText}
                          onChange={(e) =>
                            setDeliverables((prev) =>
                              prev.map((d, i) =>
                                i === idx ? { ...d, priceText: e.target.value } : d,
                              ),
                            )
                          }
                        />
                        <div className="inline-actions">
                          <button
                            type="button"
                            className="ghost-button tactile-press"
                            aria-label="Move up"
                            disabled={idx === 0}
                            onClick={() => moveDeliverable(idx, -1)}
                          >
                            Up
                          </button>
                          <button
                            type="button"
                            className="ghost-button tactile-press"
                            aria-label="Move down"
                            disabled={idx === deliverables.length - 1}
                            onClick={() => moveDeliverable(idx, 1)}
                          >
                            Down
                          </button>
                          <button
                            type="button"
                            className="ghost-button tactile-press"
                            onClick={() =>
                              setDeliverables((prev) => prev.filter((_, i) => i !== idx))
                            }
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                      <input
                        type="text"
                        className="text-input"
                        aria-label={`Deliverable ${idx + 1} description`}
                        placeholder="Short description"
                        value={item.description}
                        onChange={(e) =>
                          setDeliverables((prev) =>
                            prev.map((d, i) =>
                              i === idx ? { ...d, description: e.target.value } : d,
                            ),
                          )
                        }
                      />
                    </div>
                  ))}
                </div>
              )}
            </SurfaceCard>

            <SurfaceCard className="proposal-card-stack">
              <h3 className="outreach-pane-title">Schedule and payment terms</h3>
              <div className="proposal-three-col">
                <div className="form-field">
                  <label className="form-label form-label--subtle" htmlFor="prop-currency">Currency</label>
                  <select
                    id="prop-currency"
                    className="select-input"
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                  >
                    {CURRENCIES.map((c) => (
                      <option key={c.code} value={c.code}>{c.label}</option>
                    ))}
                  </select>
                </div>

                <div className="form-field">
                  <label className="form-label form-label--subtle" htmlFor="prop-timeline">Timeline (days)</label>
                  <input
                    id="prop-timeline"
                    type="number"
                    min={1}
                    max={365}
                    className="text-input tabular-nums"
                    value={timelineDays}
                    onChange={(e) => setTimelineDays(e.target.value)}
                  />
                </div>

                <div className="form-field">
                  <label className="form-label form-label--subtle" htmlFor="prop-valid">Valid until</label>
                  <input
                    id="prop-valid"
                    type="date"
                    className="text-input tabular-nums"
                    value={validUntil}
                    onChange={(e) => setValidUntil(e.target.value)}
                  />
                </div>
              </div>

              <div className="proposal-two-col">
                <div className="form-field">
                  <label className="form-label form-label--subtle" htmlFor="prop-advance">Advance (%)</label>
                  <input
                    id="prop-advance"
                    type="number"
                    min={0}
                    max={100}
                    className="text-input tabular-nums"
                    value={advancePercent}
                    onChange={(e) => setAdvancePercent(e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <label className="form-label form-label--subtle" htmlFor="prop-terms-note">Payment note (optional)</label>
                  <input
                    id="prop-terms-note"
                    type="text"
                    className="text-input"
                    value={paymentTermsNote}
                    onChange={(e) => setPaymentTermsNote(e.target.value)}
                    placeholder="UPI or bank transfer on milestones"
                  />
                </div>
              </div>

              <div className="form-field">
                <div className="outreach-pane-header">
                  <span className="form-label form-label--subtle">Milestones (optional)</span>
                  <button
                    type="button"
                    className="secondary-button secondary-button--compact tactile-press"
                    onClick={() => setMilestones((prev) => [...prev, ''])}
                  >
                    Add milestone
                  </button>
                </div>
                {milestones.map((ms, idx) => (
                  <div key={idx} className="proposal-milestone-row">
                    <input
                      type="text"
                      className="text-input"
                      value={ms}
                      placeholder={`Milestone ${idx + 1}`}
                      onChange={(e) =>
                        setMilestones((prev) =>
                          prev.map((m, i) => (i === idx ? e.target.value : m)),
                        )
                      }
                    />
                    <button
                      type="button"
                      className="ghost-button tactile-press"
                      onClick={() => setMilestones((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            </SurfaceCard>

            <SurfaceCard className="proposal-card-stack">
              <div className="form-field">
                <label className="form-label form-label--subtle" htmlFor="prop-client-notes">
                  Notes for the client (shown on proposal)
                </label>
                <textarea
                  id="prop-client-notes"
                  className="textarea-input"
                  rows={3}
                  value={clientNotes}
                  onChange={(e) => setClientNotes(e.target.value)}
                  placeholder="Optional details shown to the client on the PDF and document."
                />
              </div>
            </SurfaceCard>

            <SurfaceCard className="proposal-card-stack proposal-private-notes">
              <div className="form-field">
                <label className="form-label" htmlFor="prop-private-notes">
                  Private notes (never shown to client)
                </label>
                <span className="meta-caption">
                  Strictly excluded from the HTML document, PDF export, version snapshots, and outreach messages.
                </span>
                <textarea
                  id="prop-private-notes"
                  className="textarea-input"
                  rows={3}
                  value={privateNotes}
                  onChange={(e) => setPrivateNotes(e.target.value)}
                  placeholder="Walk-away price, internal reminders, margin notes..."
                />
              </div>
            </SurfaceCard>
          </div>

          <div className="proposal-card-stack">
            <SurfaceCard className="proposal-card-stack">
              <h3 className="outreach-pane-title">Live totals</h3>
              <div className="proposal-totals-box tabular-nums">
                <div className="proposal-total-line proposal-total-line--grand">
                  <span>Total</span>
                  <span>{formatMinorCurrency(liveTotals.totalMinor, currency)}</span>
                </div>
                <div className="proposal-total-line">
                  <span>Advance ({validAdvance}%)</span>
                  <span>{formatMinorCurrency(liveTotals.advanceMinor, currency)}</span>
                </div>
                <div className="proposal-total-line">
                  <span>On delivery ({100 - validAdvance}%)</span>
                  <span>{formatMinorCurrency(liveTotals.balanceMinor, currency)}</span>
                </div>
              </div>
              {hasInvalidPrice ? (
                <div className="inline-banner inline-banner--error">
                  One or more prices are invalid. Use digits with up to 2 decimal places.
                </div>
              ) : null}
              <span className="meta-caption">
                Stored as exact whole-number smallest units ({currency}) with zero floating-point rounding drift.
              </span>
            </SurfaceCard>

            <SurfaceCard className="proposal-card-stack">
              <h3 className="outreach-pane-title">Version history ({versions.length})</h3>
              <div className="proposal-deliverables-list">
                {versions.map((ver) => (
                  <div key={ver.id} className="proposal-version-row">
                    <div className="detail-title-group">
                      <div className="proposal-row-title-line tabular-nums">
                        <strong>v{ver.version}</strong>
                        {ver.wasSent ? (
                          <span className="proposal-status-pill" data-status="accepted">
                            Sent to client
                          </span>
                        ) : null}
                        <span className="meta-caption">
                          {formatMinorCurrency(ver.totalMinor, ver.currency)}
                        </span>
                      </div>
                      <span className="meta-caption tabular-nums">
                        {ver.sentAt
                          ? `Sent ${formatDateTime(ver.sentAt)}`
                          : `Saved ${formatDateTime(ver.createdAt)}`}
                      </span>
                    </div>
                    <div className="inline-actions">
                      <button
                        type="button"
                        className="secondary-button secondary-button--compact tactile-press"
                        onClick={() => {
                          setPreviewVersion(ver.version);
                          setViewMode('document');
                        }}
                      >
                        View
                      </button>
                      {!isPhoneMode ? (
                        <button
                          type="button"
                          className="ghost-button tactile-press"
                          disabled={busy}
                          onClick={() => void handleExportPdf(ver.version)}
                        >
                          PDF
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </SurfaceCard>

            <SurfaceCard className="proposal-card-stack">
              <h3 className="outreach-pane-title">Status log</h3>
              {statusLog.length === 0 ? (
                <p className="detail-empty">No status changes yet.</p>
              ) : (
                <ul className="audit-log-list">
                  {statusLog.map((entry) => (
                    <li key={entry.id} className="audit-log-item">
                      <span className="audit-log-main">
                        {entry.fromStatus ? (
                          <>
                            {formatProposalStatusLabel(entry.fromStatus)} to{' '}
                            <strong>{formatProposalStatusLabel(entry.toStatus)}</strong>
                          </>
                        ) : (
                          <strong>{formatProposalStatusLabel(entry.toStatus)}</strong>
                        )}
                        <span className="audit-reason-tag">{entry.reason}</span>
                      </span>
                      <span className="audit-log-time tabular-nums">
                        {formatDateTime(entry.changedAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </SurfaceCard>

            {messages.length > 0 ? (
              <SurfaceCard className="proposal-card-stack">
                <h3 className="outreach-pane-title">Messages carrying this proposal</h3>
                <div className="proto-linked-messages">
                  {messages.map((msg) => (
                    <div key={msg.id} className="proto-linked-msg-item">
                      <span className="channel-badge" data-channel={msg.channel}>
                        {formatChannelLabel(msg.channel)}
                      </span>
                      <span className="msg-state-pill" data-state={getMessageStateKey(msg)}>
                        {formatMessageStateLabel(msg)}
                      </span>
                      {msg.proposalVersion ? (
                        <span className="meta-caption tabular-nums">v{msg.proposalVersion}</span>
                      ) : null}
                      <span className="tabular-nums">
                        {msg.sentAt
                          ? `Sent ${formatDateTime(msg.sentAt)}`
                          : `Drafted ${formatDateTime(msg.createdAt)}`}
                      </span>
                    </div>
                  ))}
                </div>
              </SurfaceCard>
            ) : null}
          </div>
        </div>
      )}

      {sendModalOpen ? (
        <SendProposalModal
          proposal={proposal}
          isPhoneMode={isPhoneMode}
          onClose={() => setSendModalOpen(false)}
          onDraftCreated={() => {
            setSendModalOpen(false);
            onOpenOutreachReview();
          }}
        />
      ) : null}
    </div>
  );
}
