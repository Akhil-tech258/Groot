import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  completeFollowUp,
  createFollowUp,
  downloadPrototypeZip,
  fetchLeadWorkspace,
  fetchSavedPrototypeHtml,
  fetchSuggestedCategories,
  rescheduleFollowUp,
  revokePreviewLink,
  updateLead,
  updateLeadStage,
} from '../../data/apiClient';
import type {
  FollowUpChannel,
  Lead,
  LeadDraftInput,
  LeadStage,
  LeadWorkspace,
  PreviewLinkRecord,
  PrototypeRecord,
} from '../../data/types';
import {
  formatCallDuration,
  formatCallOutcomeLabel,
} from '../../logic/callFormatters';
import {
  formatDisplayHost,
  formatFoundDate,
  formatGoogleRating,
  formatLeadWebsiteBadge,
  formatPhoneTypeLabel,
  isOsmOnlyWithoutWebsite,
  listActiveSocialEntries,
  safeHttpHref,
} from '../../logic/leadFormatters';
import {
  formatChannelLabel,
  formatDateTime,
  formatMessageStateLabel,
  getMessageStateKey,
} from '../../logic/outreachFormatters';
import {
  addDaysLocal,
  FOLLOW_UP_CHANNELS,
  formatDueDate,
  formatFollowUpChannelLabel,
  formatReplyLabel,
  formatStageLabel,
  formatStageReasonLabel,
  PIPELINE_STAGES,
} from '../../logic/pipelineFormatters';
import {
  formatMinorCurrency,
  formatProposalDate,
  formatProposalStatusLabel,
} from '../../logic/proposalFormatters';
import { ActionButton } from '../components/ActionButton';
import { LeadFormFields } from '../components/LeadFormFields';
import { PrototypePreviewModal } from '../components/PrototypePreviewModal';
import { ReplyControls } from '../components/ReplyControls';
import { SendPreviewModal } from '../components/SendPreviewModal';
import { SurfaceCard } from '../components/SurfaceCard';

export interface LeadPageProps {
  leadId: string;
  syncTick: number;
  isPhoneMode: boolean;
  onBack: () => void;
  onComposeOutreach: (leadId: string) => void;
  onPrepareCall: (leadId: string, followUpId?: string | null) => void;
  onBuildPrototype: (leadId: string) => void;
  onNewProposal: (leadId: string) => void;
  onOpenProposal: (proposalId: string) => void;
  onOpenOutreachReview: () => void;
}

function leadToDraft(lead: Lead): LeadDraftInput {
  return {
    name: lead.name,
    ownerName: lead.ownerName ?? '',
    category: lead.category,
    address: lead.address ?? '',
    area: lead.area ?? '',
    phone: lead.phone ?? '',
    whatsapp: lead.whatsapp ?? '',
    email: lead.email ?? '',
    website: lead.website ?? '',
    websiteStatus: lead.websiteStatus,
    socialLinks: { ...lead.socialLinks },
    notes: lead.notes ?? '',
  };
}

export function LeadPage({
  leadId,
  syncTick,
  isPhoneMode,
  onBack,
  onComposeOutreach,
  onPrepareCall,
  onBuildPrototype,
  onNewProposal,
  onOpenProposal,
  onOpenOutreachReview,
}: LeadPageProps) {
  const [workspace, setWorkspace] = useState<LeadWorkspace | null>(null);
  const [suggestedCategories, setSuggestedCategories] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<LeadDraftInput | null>(null);
  const [busy, setBusy] = useState(false);

  const [addingFollowUp, setAddingFollowUp] = useState(false);
  const [fuDate, setFuDate] = useState(() => addDaysLocal(1));
  const [fuChannel, setFuChannel] = useState<FollowUpChannel>('whatsapp');
  const [fuReason, setFuReason] = useState('');
  const [rescheduleId, setRescheduleId] = useState<string | null>(null);
  const [protoBusyId, setProtoBusyId] = useState<string | null>(null);
  const [modalPreview, setModalPreview] = useState<{ title: string; html: string } | null>(null);
  const [sendTarget, setSendTarget] = useState<PreviewLinkRecord | null>(null);
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setError(null);
      try {
        const res = await fetchLeadWorkspace(leadId, signal);
        setWorkspace(res);
        setDraft(leadToDraft(res.lead));
      } catch (err: unknown) {
        if (signal?.aborted) return;
        setError(err instanceof Error ? err.message : 'Could not load lead details.');
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [leadId],
  );

  useEffect(() => {
    setLoading(true);
    const controller = new AbortController();
    void load(controller.signal);
    fetchSuggestedCategories(controller.signal)
      .then((cats) => setSuggestedCategories(cats))
      .catch(() => {});
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    if (syncTick === 0 || editing || addingFollowUp) {
      return;
    }
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [syncTick, editing, addingFollowUp, load]);

  const handleStageChange = async (nextStage: LeadStage) => {
    if (!workspace || nextStage === workspace.lead.stage) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await updateLeadStage(workspace.lead.id, nextStage);
      setNotice(`Stage changed to ${formatStageLabel(nextStage)}.`);
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not update stage.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveDetails = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!workspace || !draft) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await updateLead(workspace.lead.id, {
        ...draft,
        name: draft.name.trim(),
        category: draft.category.trim(),
      });
      setEditing(false);
      setNotice('Lead details saved.');
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not save lead.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleExcluded = async () => {
    if (!workspace) return;
    setBusy(true);
    setError(null);
    try {
      await updateLead(workspace.lead.id, { excluded: !workspace.lead.excluded });
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not update lead.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddFollowUp = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!workspace || !fuDate) return;
    setBusy(true);
    setError(null);
    try {
      await createFollowUp({
        leadId: workspace.lead.id,
        dueDate: fuDate,
        channel: fuChannel,
        reason: fuReason.trim() || 'Follow up',
      });
      setAddingFollowUp(false);
      setFuReason('');
      setNotice(`Follow-up set for ${formatDueDate(fuDate)}.`);
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not create follow-up.');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !workspace) {
    return (
      <SurfaceCard>
        <p className="leads-state-heading" role="status">Loading lead...</p>
      </SurfaceCard>
    );
  }

  if (!workspace) {
    return (
      <SurfaceCard>
        <div className="leads-state-box">
          <h2 className="leads-state-heading">Lead not available</h2>
          <p className="leads-state-copy">{error ?? 'This lead could not be found.'}</p>
          <button type="button" className="secondary-button tactile-press" onClick={onBack}>
            Back to Leads
          </button>
        </div>
      </SurfaceCard>
    );
  }

  const { lead, messages, replies, stageLog, followUps, calls, prototypes, previewLinks, proposals, suggestedFollowUp } = workspace;
  const sentMessages = messages.filter((msg) => msg.deliveryStatus === 'sent');
  const latestReply = replies[0]?.replyType ?? null;
  const websiteHref = safeHttpHref(lead.website);
  const socialEntries = listActiveSocialEntries(lead.socialLinks);
  const latestSentMsg = sentMessages[0] ?? null;
  const prioritizePrototype = lead.stage === 'interested';

  const handleOpenPrototype = async (record: PrototypeRecord) => {
    if (!isPhoneMode) {
      window.open(`/prototype-preview/${encodeURIComponent(record.id)}/index.html`, '_blank', 'noopener,noreferrer');
      return;
    }
    setProtoBusyId(record.id);
    setError(null);
    try {
      const html = await fetchSavedPrototypeHtml(record.id);
      setModalPreview({ title: `Prototype v${record.version}`, html });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not open prototype.');
    } finally {
      setProtoBusyId(null);
    }
  };

  const handleExportProtoZip = async (record: PrototypeRecord) => {
    setProtoBusyId(record.id);
    setError(null);
    try {
      const filename = await downloadPrototypeZip(record.id);
      setNotice(`Downloaded ${filename}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not export zip.');
    } finally {
      setProtoBusyId(null);
    }
  };

  const handleRevokePreview = async (link: PreviewLinkRecord) => {
    setProtoBusyId(link.id);
    setError(null);
    try {
      const updated = await revokePreviewLink(link.id);
      await load();
      if (updated.lastError) {
        setError(`Marked revoked locally, remote delete failed: ${updated.lastError}`);
      } else {
        setNotice('Preview link revoked and remote site deleted.');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not revoke preview link.');
    } finally {
      setProtoBusyId(null);
    }
  };

  return (
    <div className="lead-page">
      <div className="lead-page-nav">
        <button type="button" className="secondary-button secondary-button--compact tactile-press" onClick={onBack}>
          Back to Leads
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

      <SurfaceCard className="lead-page-header-card">
        <div className="outreach-pane-header">
          <div className="detail-title-group">
            <h2 className="leads-section-title">{lead.name}</h2>
            <div className="detail-meta-row">
              <span className="stage-badge" data-stage={lead.stage}>
                {formatStageLabel(lead.stage)}
              </span>
              <span className="status-pill" data-status={lead.websiteStatus}>
                {formatLeadWebsiteBadge(lead)}
              </span>
              <span className="meta-caption">{lead.category}</span>
              {lead.area ? <span className="meta-caption">{lead.area}</span> : null}
              {lead.excluded ? <span className="meta-tag">Excluded</span> : null}
            </div>
          </div>

          <div className="inline-actions">
            <select
              className="select-input select-input--compact"
              aria-label="Pipeline stage"
              value={lead.stage}
              disabled={busy}
              onChange={(e) => void handleStageChange(e.target.value as LeadStage)}
            >
              {PIPELINE_STAGES.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              className="secondary-button secondary-button--compact tactile-press"
              onClick={() => onPrepareCall(lead.id)}
              disabled={busy}
            >
              Prepare call
            </button>

            {!lead.excluded ? (
              <button
                type="button"
                className="secondary-button secondary-button--compact tactile-press"
                onClick={() => onNewProposal(lead.id)}
                disabled={busy}
              >
                New proposal
              </button>
            ) : null}

            <button
              type="button"
              className="secondary-button secondary-button--compact tactile-press"
              onClick={() => {
                setDraft(leadToDraft(lead));
                setEditing((curr) => !curr);
              }}
              disabled={busy}
            >
              {editing ? 'Cancel edit' : 'Edit details'}
            </button>

            <button
              type="button"
              className="ghost-button tactile-press"
              onClick={() => void handleToggleExcluded()}
              disabled={busy}
            >
              {lead.excluded ? 'Restore' : 'Exclude'}
            </button>

            {!editing && !lead.excluded ? (
              prioritizePrototype ? (
                <>
                  <button
                    type="button"
                    className="forest-button secondary-button--compact tactile-press"
                    onClick={() => onComposeOutreach(lead.id)}
                  >
                    Compose
                  </button>
                  <ActionButton
                    label="Build prototype"
                    className="action-button--compact"
                    onClick={() => onBuildPrototype(lead.id)}
                  />
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="secondary-button secondary-button--compact tactile-press"
                    onClick={() => onBuildPrototype(lead.id)}
                  >
                    Build prototype
                  </button>
                  <ActionButton
                    label="Compose"
                    className="action-button--compact"
                    onClick={() => onComposeOutreach(lead.id)}
                  />
                </>
              )
            ) : null}
          </div>
        </div>
      </SurfaceCard>

      {editing && draft ? (
        <SurfaceCard className="outreach-detail-card">
          <form className="template-editor-form" onSubmit={(e) => void handleSaveDetails(e)}>
            <h3 className="outreach-pane-title">Edit lead details</h3>
            <LeadFormFields
              value={draft}
              onChange={setDraft}
              idPrefix="page-edit-lead"
              suggestedCategories={suggestedCategories}
              disabled={busy}
            />
            <div className="template-editor-footer">
              <button
                type="button"
                className="secondary-button tactile-press"
                onClick={() => {
                  setEditing(false);
                  setDraft(leadToDraft(lead));
                }}
                disabled={busy}
              >
                Cancel
              </button>
              <ActionButton type="submit" label={busy ? 'Saving...' : 'Save changes'} disabled={busy} />
            </div>
          </form>
        </SurfaceCard>
      ) : null}

      {latestSentMsg ? (
        <SurfaceCard className="outreach-detail-card">
          <div className="outreach-pane-header">
            <div>
              <h3 className="outreach-pane-title">Client reply</h3>
              <p className="leads-section-copy">
                Record or update the response from {lead.name}. Every change is saved in the reply history log.
              </p>
            </div>
            {latestReply ? (
              <span className="meta-tag">Latest: {formatReplyLabel(latestReply)}</span>
            ) : null}
          </div>
          <ReplyControls
            leadId={lead.id}
            messageId={latestSentMsg.id}
            messageChannel={latestSentMsg.channel}
            currentReply={latestReply}
            onRecorded={async ({ replyType, createdFollowUpId }) => {
              setNotice(
                `Recorded reply "${formatReplyLabel(replyType)}"${
                  createdFollowUpId ? ' and created a follow-up.' : '.'
                }`,
              );
              await load();
            }}
          />
        </SurfaceCard>
      ) : null}

      <div className="lead-page-grid">
        <SurfaceCard className="outreach-detail-card">
          <h3 className="outreach-pane-title">Contact details</h3>
          <dl className="detail-list">
            <div className="detail-row"><dt>Owner name</dt><dd>{lead.ownerName ?? 'Not listed'}</dd></div>
            <div className="detail-row">
              <dt>Phone</dt>
              <dd className="tabular-nums">
                {lead.phone ? (
                  <>
                    <span>{lead.phoneRaw ?? lead.phone}</span>
                    {lead.phoneNormalized ? (
                      <span className="meta-caption"> ({lead.phoneNormalized})</span>
                    ) : null}
                    <div className="meta-caption">{formatPhoneTypeLabel(lead.phoneType)}</div>
                  </>
                ) : (
                  'Not listed'
                )}
              </dd>
            </div>
            <div className="detail-row">
              <dt>WhatsApp</dt>
              <dd className="tabular-nums">
                {lead.whatsapp ? (
                  <>
                    <span>{lead.whatsappRaw ?? lead.whatsapp}</span>
                    {lead.whatsappNormalized ? (
                      <span className="meta-caption"> ({lead.whatsappNormalized})</span>
                    ) : null}
                    <div className="meta-caption">
                      {lead.whatsappType === 'mobile'
                        ? 'Looks like a mobile number (Groot cannot check if it is on WhatsApp)'
                        : `${formatPhoneTypeLabel(lead.whatsappType)}. WhatsApp Send disabled; call or email instead.`}
                    </div>
                  </>
                ) : (
                  'Not listed'
                )}
              </dd>
            </div>
            <div className="detail-row"><dt>Email</dt><dd>{lead.email ?? 'Not listed'}</dd></div>
            <div className="detail-row">
              <dt>Website</dt>
              <dd>
                {lead.website && websiteHref ? (
                  <a href={websiteHref} target="_blank" rel="noopener noreferrer" className="detail-link">
                    {formatDisplayHost(lead.website)}
                  </a>
                ) : isOsmOnlyWithoutWebsite(lead) ? (
                  <span>No website listed (check online before pitching)</span>
                ) : (
                  'Not listed'
                )}
              </dd>
            </div>
            <div className="detail-row"><dt>Opening hours</dt><dd>{lead.openingHours ?? 'Not listed'}</dd></div>
            <div className="detail-row">
              <dt>Rating on Google</dt>
              <dd className="tabular-nums">
                {formatGoogleRating(lead.rating, lead.reviewCount) ?? 'Not listed'}
              </dd>
            </div>
            <div className="detail-row"><dt>Address</dt><dd>{lead.address ?? 'Not listed'}</dd></div>
            <div className="detail-row"><dt>Area</dt><dd>{lead.area ?? 'Not listed'}</dd></div>
            <div className="detail-row">
              <dt>Sources</dt>
              <dd>{lead.sources && lead.sources.length > 0 ? lead.sources.join(', ') : (lead.source ?? 'Manual')}</dd>
            </div>
            <div className="detail-row"><dt>Found date</dt><dd className="tabular-nums">{formatFoundDate(lead.foundAt)}</dd></div>
          </dl>

          {socialEntries.length > 0 ? (
            <div className="detail-section">
              <h4 className="detail-section-heading">Social links</h4>
              <dl className="detail-list">
                {socialEntries.map((entry) => (
                  <div className="detail-row" key={entry.key}>
                    <dt>{entry.label}</dt>
                    <dd>
                      {entry.href ? (
                        <a href={entry.href} target="_blank" rel="noopener noreferrer" className="detail-link">
                          {formatDisplayHost(entry.value)}
                        </a>
                      ) : (
                        entry.value
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}

          <div className="detail-section">
            <h4 className="detail-section-heading">Notes</h4>
            <p className={lead.notes ? 'detail-notes' : 'detail-empty'}>
              {lead.notes ?? 'No notes yet.'}
            </p>
          </div>
        </SurfaceCard>

        <SurfaceCard className="outreach-detail-card">
          <div className="outreach-pane-header">
            <h3 className="outreach-pane-title">Follow-ups</h3>
            <button
              type="button"
              className="secondary-button secondary-button--compact tactile-press"
              onClick={() => setAddingFollowUp((curr) => !curr)}
            >
              {addingFollowUp ? 'Cancel' : 'Add follow-up'}
            </button>
          </div>

          {suggestedFollowUp ? (
            <div className="inline-banner inline-banner--warn">
              <div className="limit-warn-stack">
                <span>
                  Suggested follow-up: contacted over 3 days ago with no reply recorded.
                </span>
                <div className="inline-actions">
                  <button
                    type="button"
                    className="forest-button secondary-button--compact tactile-press"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await createFollowUp({
                          leadId: lead.id,
                          dueDate: suggestedFollowUp.suggestedDueDate,
                          channel: suggestedFollowUp.channel,
                          reason: suggestedFollowUp.reason,
                        });
                        setNotice('Suggested follow-up added.');
                        await load();
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    Add for today
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          {addingFollowUp ? (
            <form className="reply-followup-prompt" onSubmit={(e) => void handleAddFollowUp(e)}>
              <div className="reply-followup-grid">
                <div className="form-field">
                  <label className="form-label form-label--subtle">Due date</label>
                  <input
                    type="date"
                    className="text-input tabular-nums"
                    value={fuDate}
                    onChange={(e) => setFuDate(e.target.value)}
                    required
                  />
                </div>
                <div className="form-field">
                  <label className="form-label form-label--subtle">Channel</label>
                  <select
                    className="select-input"
                    value={fuChannel}
                    onChange={(e) => setFuChannel(e.target.value as FollowUpChannel)}
                  >
                    {FOLLOW_UP_CHANNELS.map((ch) => (
                      <option key={ch.id} value={ch.id}>{ch.label}</option>
                    ))}
                  </select>
                </div>
                <div className="form-field">
                  <label className="form-label form-label--subtle">Reason</label>
                  <input
                    type="text"
                    className="text-input"
                    value={fuReason}
                    onChange={(e) => setFuReason(e.target.value)}
                    placeholder="Check back"
                  />
                </div>
              </div>
              <div className="reply-prompt-actions">
                <button type="submit" className="forest-button secondary-button--compact tactile-press" disabled={busy}>
                  Save follow-up
                </button>
              </div>
            </form>
          ) : null}

          {followUps.length === 0 ? (
            <p className="detail-empty">No follow-ups recorded for this lead.</p>
          ) : (
            <div className="followup-rows">
              {followUps.map((item) => (
                <div key={item.id} className="followup-row">
                  <div className="followup-row-top">
                    <div className="followup-main">
                      <div className="history-title-line">
                        <span className="channel-badge" data-channel={item.channel}>
                          {formatFollowUpChannelLabel(item.channel)}
                        </span>
                        <span className="meta-caption tabular-nums">
                          Due {formatDueDate(item.dueAt)}
                        </span>
                        {item.status === 'done' ? <span className="meta-tag">Done</span> : null}
                      </div>
                      <span className="lead-subline">{item.reason ?? 'Follow up'}</span>
                    </div>

                    {item.status === 'pending' ? (
                      <div className="inline-actions">
                        {item.channel === 'call' ? (
                          <button
                            type="button"
                            className="secondary-button secondary-button--compact tactile-press"
                            onClick={() => onPrepareCall(lead.id, item.id)}
                          >
                            Prepare call
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="ghost-button tactile-press"
                          onClick={() => setRescheduleId((curr) => (curr === item.id ? null : item.id))}
                        >
                          Reschedule
                        </button>
                        <button
                          type="button"
                          className="forest-button secondary-button--compact tactile-press"
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            try {
                              await completeFollowUp(item.id);
                              setNotice('Follow-up marked complete.');
                              await load();
                            } finally {
                              setBusy(false);
                            }
                          }}
                        >
                          Complete
                        </button>
                      </div>
                    ) : null}
                  </div>
                  {rescheduleId === item.id ? (
                    <div className="reschedule-strip">
                      {[
                        { label: 'Tomorrow', days: 1 },
                        { label: 'In 3 days', days: 3 },
                        { label: 'Next week', days: 7 },
                      ].map((opt) => (
                        <button
                          key={opt.label}
                          type="button"
                          className="mini-chip tactile-press"
                          onClick={async () => {
                            setBusy(true);
                            try {
                              await rescheduleFollowUp(item.id, addDaysLocal(opt.days));
                              setRescheduleId(null);
                              await load();
                            } finally {
                              setBusy(false);
                            }
                          }}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </SurfaceCard>
      </div>

      <SurfaceCard className="outreach-detail-card">
        <div className="outreach-pane-header">
          <div>
            <h3 className="outreach-pane-title">Prototypes</h3>
            <p className="leads-section-copy">
              Numbered versions, unlisted preview links, and messages that carried each link.
            </p>
          </div>
          {!lead.excluded ? (
            <button
              type="button"
              className="secondary-button secondary-button--compact tactile-press"
              onClick={() => onBuildPrototype(lead.id)}
            >
              {prototypes.length > 0 ? 'Open builder' : 'Build prototype'}
            </button>
          ) : null}
        </div>

        {prototypes.length === 0 ? (
          <p className="detail-empty">No prototype versions built for this lead yet.</p>
        ) : (
          <div className="proto-versions-list">
            {prototypes.map((record) => {
              const versionLinks = previewLinks.filter((link) => link.prototypeId === record.id);
              return (
                <div key={record.id} className="proto-version-row">
                  <div className="proto-row-top">
                    <div className="detail-title-group">
                      <div className="proto-version-title tabular-nums">
                        <span>v{record.version}</span>
                        <span className="meta-tag">{record.templateId}</span>
                        <span className="meta-caption">{record.colorPreset}</span>
                      </div>
                      <span className="lead-subline tabular-nums">
                        Built {formatDateTime(record.createdAt)}
                      </span>
                    </div>
                    <div className="inline-actions">
                      <button
                        type="button"
                        className="secondary-button secondary-button--compact tactile-press"
                        disabled={protoBusyId === record.id}
                        onClick={() => void handleOpenPrototype(record)}
                      >
                        {isPhoneMode ? 'Preview' : 'Open locally'}
                      </button>
                      <button
                        type="button"
                        className="secondary-button secondary-button--compact tactile-press"
                        disabled={protoBusyId === record.id}
                        onClick={() => void handleExportProtoZip(record)}
                      >
                        Export .zip
                      </button>
                    </div>
                  </div>

                  {versionLinks.length > 0 ? (
                    <div className="proto-links-list">
                      {versionLinks.map((link) => {
                        const carriedMessages = messages.filter((msg) => msg.previewLinkId === link.id);
                        const expiredByClock =
                          link.status === 'active' && Date.parse(link.expiresAt) <= Date.now();
                        const isActive = link.status === 'active' && !expiredByClock;
                        return (
                          <div key={link.id} className="proto-publish-panel">
                            <div className="proto-row-top">
                              <div className="detail-title-group">
                                <div className="proto-version-title">
                                  <span
                                    className="proto-status-pill"
                                    data-status={expiredByClock ? 'expired' : link.status}
                                  >
                                    {expiredByClock
                                      ? 'Expired'
                                      : link.status === 'active'
                                        ? 'Active'
                                        : link.status === 'expired'
                                          ? 'Expired'
                                          : 'Revoked'}
                                  </span>
                                  <span className="meta-caption tabular-nums">
                                    Expires {formatDateTime(link.expiresAt)}
                                  </span>
                                </div>
                                <div className="proto-url-line">
                                  <code className="proto-url-code">{link.url}</code>
                                  <button
                                    type="button"
                                    className="secondary-button secondary-button--compact tactile-press"
                                    onClick={() => {
                                      void navigator.clipboard.writeText(link.url).then(() => {
                                        setCopiedLinkId(link.id);
                                        setTimeout(() => setCopiedLinkId(null), 1800);
                                      });
                                    }}
                                  >
                                    {copiedLinkId === link.id ? 'Copied' : 'Copy'}
                                  </button>
                                </div>
                              </div>
                              <div className="inline-actions">
                                {isActive ? (
                                  <button
                                    type="button"
                                    className="forest-button secondary-button--compact tactile-press"
                                    disabled={protoBusyId === link.id}
                                    onClick={() => setSendTarget(link)}
                                  >
                                    Send preview
                                  </button>
                                ) : null}
                                {link.status !== 'revoked' ? (
                                  <button
                                    type="button"
                                    className="secondary-button secondary-button--compact tactile-press"
                                    disabled={protoBusyId === link.id}
                                    onClick={() => void handleRevokePreview(link)}
                                  >
                                    Revoke now
                                  </button>
                                ) : null}
                              </div>
                            </div>
                            <span className="meta-caption">
                              Unlisted, not password protected. Anyone with this link can open it while active.
                            </span>
                            {carriedMessages.length > 0 ? (
                              <div className="proto-linked-messages">
                                {carriedMessages.map((msg) => (
                                  <div key={msg.id} className="proto-linked-msg-item">
                                    <span className="channel-badge" data-channel={msg.channel}>
                                      {formatChannelLabel(msg.channel)}
                                    </span>
                                    <span className="msg-state-pill" data-state={getMessageStateKey(msg)}>
                                      {formatMessageStateLabel(msg)}
                                    </span>
                                    <span className="tabular-nums">
                                      {msg.sentAt
                                        ? `Sent ${formatDateTime(msg.sentAt)}`
                                        : `Drafted ${formatDateTime(msg.createdAt)}`}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </SurfaceCard>

      <SurfaceCard className="outreach-detail-card">
        <div className="outreach-pane-header">
          <div>
            <h3 className="outreach-pane-title">Proposals</h3>
            <p className="leads-section-copy">
              Quotes, versions, statuses, and validity dates for {lead.name}.
            </p>
          </div>
          {!lead.excluded ? (
            <button
              type="button"
              className="secondary-button secondary-button--compact tactile-press"
              onClick={() => onNewProposal(lead.id)}
            >
              New proposal
            </button>
          ) : null}
        </div>
        {proposals.length === 0 ? (
          <p className="detail-empty">No proposals created for this lead yet.</p>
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
                    {prop.sentVersion ? (
                      <span className="meta-caption tabular-nums">Sent v{prop.sentVersion}</span>
                    ) : null}
                    {prop.expired ? (
                      <span className="proposal-warn-tag">Expired</span>
                    ) : prop.expiringSoon ? (
                      <span className="proposal-warn-tag">Expiring soon</span>
                    ) : null}
                  </div>
                  <span className="lead-subline tabular-nums">
                    Valid until {formatProposalDate(prop.validUntil)}
                  </span>
                </div>
                <div className="proposal-row-right">
                  <span className="proposal-row-amount tabular-nums">
                    {formatMinorCurrency(prop.totalMinor, prop.currency)}
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </SurfaceCard>

      <SurfaceCard className="outreach-detail-card">
        <h3 className="outreach-pane-title">Call history</h3>
        {calls.length === 0 ? (
          <p className="detail-empty">No calls recorded for this lead yet.</p>
        ) : (
          <div className="lead-history-list">
            {calls.map((call) => (
              <div key={call.id} className="lead-history-item">
                <div className="detail-meta-row">
                  <span className="meta-tag">{formatCallOutcomeLabel(call.outcome)}</span>
                  <span className="meta-caption tabular-nums">
                    {formatCallDuration(call.durationSeconds)}
                  </span>
                  <span className="meta-caption tabular-nums">
                    {formatDateTime(call.calledAt)}
                  </span>
                </div>
                {call.notes ? (
                  <p className="lead-history-body">{call.notes}</p>
                ) : (
                  <p className="detail-empty">No call notes recorded.</p>
                )}
              </div>
            ))}
          </div>
        )}
      </SurfaceCard>

      <SurfaceCard className="outreach-detail-card">
        <h3 className="outreach-pane-title">Message history</h3>
        {messages.length === 0 ? (
          <p className="detail-empty">No outreach messages recorded for this lead yet.</p>
        ) : (
          <div className="lead-history-list">
            {messages.map((msg) => (
              <div key={msg.id} className="lead-history-item">
                <div className="detail-meta-row">
                  <span className="channel-badge" data-channel={msg.channel}>
                    {formatChannelLabel(msg.channel)}
                  </span>
                  <span className="msg-state-pill" data-state={getMessageStateKey(msg)}>
                    {formatMessageStateLabel(msg)}
                  </span>
                  {msg.latestReply ? (
                    <span className="meta-tag">{formatReplyLabel(msg.latestReply)}</span>
                  ) : null}
                  <span className="meta-caption tabular-nums">{msg.recipient}</span>
                  <span className="meta-caption tabular-nums">
                    {msg.sentAt
                      ? `Sent ${formatDateTime(msg.sentAt)}`
                      : msg.approvedAt
                        ? `Approved ${formatDateTime(msg.approvedAt)}`
                        : `Drafted ${formatDateTime(msg.createdAt)}`}
                  </span>
                </div>
                {msg.subject ? (
                  <p className="preview-subject">
                    <strong>Subject:</strong> {msg.subject}
                  </p>
                ) : null}
                <p className="lead-history-body">{msg.body}</p>

                {msg.deliveryStatus === 'sent' ? (
                  <ReplyControls
                    leadId={lead.id}
                    messageId={msg.id}
                    messageChannel={msg.channel}
                    currentReply={msg.latestReply}
                    compact
                    onRecorded={async ({ replyType, createdFollowUpId }) => {
                      setNotice(
                        `Recorded reply "${formatReplyLabel(replyType)}"${
                          createdFollowUpId ? ' and created a follow-up.' : '.'
                        }`,
                      );
                      await load();
                    }}
                  />
                ) : null}
              </div>
            ))}
          </div>
        )}
      </SurfaceCard>

      <div className="lead-page-grid">
        <SurfaceCard className="outreach-detail-card">
          <h3 className="outreach-pane-title">Reply history</h3>
          {replies.length === 0 ? (
            <p className="detail-empty">No replies recorded yet.</p>
          ) : (
            <ul className="audit-log-list">
              {replies.map((entry) => (
                <li key={entry.id} className="audit-log-item">
                  <span className="audit-log-main">
                    {entry.previousReplyType ? (
                      <>
                        {formatReplyLabel(entry.previousReplyType)} to{' '}
                        <strong>{formatReplyLabel(entry.replyType)}</strong>
                      </>
                    ) : (
                      <strong>{formatReplyLabel(entry.replyType)}</strong>
                    )}
                  </span>
                  <span className="audit-log-time tabular-nums">
                    {formatDateTime(entry.recordedAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </SurfaceCard>

        <SurfaceCard className="outreach-detail-card">
          <h3 className="outreach-pane-title">Stage log</h3>
          {stageLog.length === 0 ? (
            <p className="detail-empty">No stage changes logged yet.</p>
          ) : (
            <ul className="audit-log-list">
              {stageLog.map((entry) => (
                <li key={entry.id} className="audit-log-item">
                  <span className="audit-log-main">
                    {entry.fromStage ? (
                      <>
                        {formatStageLabel(entry.fromStage)} to{' '}
                        <strong>{formatStageLabel(entry.toStage)}</strong>
                      </>
                    ) : (
                      <strong>{formatStageLabel(entry.toStage)}</strong>
                    )}
                    <span className="audit-reason-tag">
                      {formatStageReasonLabel(entry.reason)}
                    </span>
                  </span>
                  <span className="audit-log-time tabular-nums">
                    {formatDateTime(entry.changedAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </SurfaceCard>
      </div>

      {modalPreview ? (
        <PrototypePreviewModal
          title={modalPreview.title}
          html={modalPreview.html}
          onClose={() => setModalPreview(null)}
        />
      ) : null}

      {sendTarget ? (
        <SendPreviewModal
          lead={lead}
          previewLink={sendTarget}
          onClose={() => setSendTarget(null)}
          onDraftCreated={() => {
            setSendTarget(null);
            onOpenOutreachReview();
          }}
        />
      ) : null}
    </div>
  );
}
