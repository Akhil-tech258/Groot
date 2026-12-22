import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  fetchCallPrep,
  recordCallOutcome,
  resetCallOutline,
  saveCallPrepDraft,
} from '../../data/apiClient';
import type {
  CallOutcome,
  CallOutlineSection,
  CallPrepData,
  FollowUpChannel,
  LeadStage,
} from '../../data/types';
import {
  buildTelHref,
  CALL_OUTCOME_OPTIONS,
  formatCallDuration,
  formatCallOutcomeLabel,
  getDefaultCallOutcomeStage,
  getDefaultFollowUpForOutcome,
  parseDurationText,
} from '../../logic/callFormatters';
import { formatWebsiteStatus } from '../../logic/leadFormatters';
import { formatChannelLabel, formatDateTime, formatMessageStateLabel, getMessageStateKey } from '../../logic/outreachFormatters';
import {
  addDaysLocal,
  FOLLOW_UP_CHANNELS,
  formatReplyLabel,
  formatStageLabel,
  PIPELINE_STAGES,
} from '../../logic/pipelineFormatters';
import { ActionButton } from '../components/ActionButton';
import { SurfaceCard } from '../components/SurfaceCard';

export interface CallPrepPageProps {
  leadId: string;
  linkedFollowUpId?: string | null;
  onBackToLead: (leadId: string) => void;
}

export function CallPrepPage({
  leadId,
  linkedFollowUpId = null,
  onBackToLead,
}: CallPrepPageProps) {
  const [data, setData] = useState<CallPrepData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [prepNotes, setPrepNotes] = useState('');
  const [liveNotes, setLiveNotes] = useState('');
  const [outline, setOutline] = useState<CallOutlineSection[]>([]);
  const [hasCustomOutline, setHasCustomOutline] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const hydratedRef = useRef(false);

  const [copiedPhone, setCopiedPhone] = useState(false);

  // Simple optional call timer
  const [timerRunning, setTimerRunning] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  // Record outcome state
  const [outcome, setOutcome] = useState<CallOutcome>('no_answer');
  const [durationInput, setDurationInput] = useState('');
  const [outcomeNotes, setOutcomeNotes] = useState('');
  const outcomeNotesTouchedRef = useRef(false);
  const [stageOverride, setStageOverride] = useState<LeadStage | ''>('');
  const [includeFollowUp, setIncludeFollowUp] = useState(true);
  const [fuDate, setFuDate] = useState(() => addDaysLocal(1));
  const [fuChannel, setFuChannel] = useState<FollowUpChannel>('call');
  const [fuReason, setFuReason] = useState('Try calling again');
  const [completeLinked, setCompleteLinked] = useState(Boolean(linkedFollowUpId));
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setError(null);
      try {
        const res = await fetchCallPrep(leadId, signal);
        setData(res);
        setPrepNotes(res.draft.prepNotes);
        setLiveNotes(res.draft.liveNotes);
        if (!outcomeNotesTouchedRef.current && res.draft.liveNotes) {
          setOutcomeNotes(res.draft.liveNotes);
        }
        setOutline(res.activeOutline);
        setHasCustomOutline(res.hasCustomOutline);
        hydratedRef.current = true;
      } catch (err: unknown) {
        if (signal?.aborted) return;
        setError(err instanceof Error ? err.message : 'Could not load call preparation.');
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [leadId],
  );

  useEffect(() => {
    hydratedRef.current = false;
    setLoading(true);
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  // Timer interval
  useEffect(() => {
    if (!timerRunning) {
      return;
    }
    const timer = setInterval(() => {
      setElapsedSeconds((prev) => {
        const next = prev + 1;
        setDurationInput(formatCallDuration(next));
        return next;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [timerRunning]);

  // Auto-save prep notes, live notes, and edited outline
  useEffect(() => {
    if (!hydratedRef.current) {
      return;
    }
    if (!prepNotes && !liveNotes && !hasCustomOutline) {
      return;
    }
    const timer = setTimeout(() => {
      setSaveState('saving');
      saveCallPrepDraft(leadId, {
        prepNotes,
        liveNotes,
        customOutline: hasCustomOutline ? outline : undefined,
      })
        .then(() => setSaveState('saved'))
        .catch(() => setSaveState('error'));
    }, 450);

    return () => clearTimeout(timer);
  }, [leadId, prepNotes, liveNotes, outline, hasCustomOutline]);

  const handleSelectOutcome = (nextOutcome: CallOutcome) => {
    setOutcome(nextOutcome);
    const defaults = getDefaultFollowUpForOutcome(nextOutcome);
    setIncludeFollowUp(defaults.include);
    setFuDate(defaults.dueDate);
    setFuChannel(defaults.channel);
    setFuReason(defaults.reason);
  };

  const handleLiveNotesChange = (value: string) => {
    setLiveNotes(value);
    if (!outcomeNotesTouchedRef.current) {
      setOutcomeNotes(value);
    }
  };

  const handleCopyPhone = async (phone: string) => {
    try {
      await navigator.clipboard.writeText(phone);
      setCopiedPhone(true);
      setTimeout(() => setCopiedPhone(false), 1800);
    } catch {
      setError('Could not copy phone number to clipboard.');
    }
  };

  const handleOutlineEdit = (id: string, body: string) => {
    setHasCustomOutline(true);
    setOutline((prev) =>
      prev.map((section) => (section.id === id ? { ...section, body } : section)),
    );
  };

  const handleResetOutline = async () => {
    setError(null);
    setNotice(null);
    try {
      const res = await resetCallOutline(leadId);
      setOutline(res.activeOutline);
      setHasCustomOutline(false);
      setNotice('Outline reset to the rule-based suggestion.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not reset outline.');
    }
  };

  const handleSaveOutcome = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setNotice(null);

    if (includeFollowUp && !fuDate) {
      setError('Pick a due date for the next action, or uncheck Create follow-up.');
      return;
    }

    const parsedDuration =
      durationInput.trim().length > 0
        ? parseDurationText(durationInput)
        : elapsedSeconds > 0
          ? elapsedSeconds
          : null;

    if (durationInput.trim().length > 0 && parsedDuration === null) {
      setError('Enter duration as MM:SS (for example 03:25) or whole seconds.');
      return;
    }

    setTimerRunning(false);
    setSubmitting(true);
    try {
      const res = await recordCallOutcome(leadId, {
        outcome,
        durationSeconds: parsedDuration,
        notes: outcomeNotes.trim() || null,
        prepNotes: prepNotes.trim() || null,
        followUpId: linkedFollowUpId,
        completeLinkedFollowUp: Boolean(linkedFollowUpId && completeLinked),
        stageOverride: stageOverride || null,
        nextFollowUp: includeFollowUp
          ? {
              dueDate: fuDate,
              channel: fuChannel,
              reason: fuReason.trim() || 'Follow up',
            }
          : null,
      });
      setElapsedSeconds(0);
      setDurationInput('');
      setOutcomeNotes('');
      outcomeNotesTouchedRef.current = false;
      setLiveNotes('');
      setPrepNotes('');
      setStageOverride('');
      setSaveState('idle');
      setNotice(
        `Saved call outcome "${formatCallOutcomeLabel(res.call.outcome)}". Stage is now ${formatStageLabel(res.newStage)}${
          res.createdFollowUpId ? ' and a follow-up was created.' : '.'
        }`,
      );
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not save call outcome.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !data) {
    return (
      <SurfaceCard>
        <p className="leads-state-heading" role="status">Loading call preparation...</p>
      </SurfaceCard>
    );
  }

  if (!data) {
    return (
      <SurfaceCard>
        <div className="leads-state-box">
          <h2 className="leads-state-heading">Call preparation unavailable</h2>
          <p className="leads-state-copy">{error ?? 'Lead not found.'}</p>
          <button
            type="button"
            className="secondary-button tactile-press"
            onClick={() => onBackToLead(leadId)}
          >
            Back to lead
          </button>
        </div>
      </SurfaceCard>
    );
  }

  const { lead, messages, replies, calls } = data;
  const phoneForCall = lead.phone?.trim() || null;
  const telHref = buildTelHref(phoneForCall);
  const defaultRuleStage = getDefaultCallOutcomeStage(outcome);
  const latestReply = replies[0]?.replyType ?? null;

  return (
    <div className="callprep-page">
      <div className="callprep-top-nav">
        <button
          type="button"
          className="secondary-button secondary-button--compact tactile-press"
          onClick={() => onBackToLead(lead.id)}
        >
          Back to lead
        </button>
        <span className="autosave-status tabular-nums" role="status">
          {saveState === 'saving'
            ? 'Saving notes...'
            : saveState === 'saved'
              ? 'Notes saved automatically'
              : saveState === 'error'
                ? 'Could not auto-save'
                : 'Auto-save ready'}
        </span>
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

      <SurfaceCard className="callprep-header-card">
        <div className="outreach-pane-header">
          <div className="detail-title-group">
            <h2 className="leads-section-title">{lead.name}</h2>
            <div className="detail-meta-row">
              <span className="stage-badge" data-stage={lead.stage}>
                {formatStageLabel(lead.stage)}
              </span>
              <span className="status-pill" data-status={lead.websiteStatus}>
                {formatWebsiteStatus(lead.websiteStatus)}
              </span>
              <span className="meta-caption">{lead.category}</span>
              {lead.area ? <span className="meta-caption">{lead.area}</span> : null}
              {latestReply ? (
                <span className="meta-tag">Last reply: {formatReplyLabel(latestReply)}</span>
              ) : null}
            </div>
          </div>

          <div className="call-phone-block">
            {phoneForCall && telHref ? (
              <>
                <a href={telHref} className="forest-button link-button tactile-press tabular-nums">
                  {phoneForCall}
                </a>
                <button
                  type="button"
                  className="secondary-button secondary-button--compact tactile-press"
                  onClick={() => void handleCopyPhone(phoneForCall)}
                >
                  {copiedPhone ? 'Copied' : 'Copy number'}
                </button>
              </>
            ) : (
              <span className="meta-caption">
                No phone number saved
                {lead.whatsapp ? ` (WhatsApp: ${lead.whatsapp})` : ''}
              </span>
            )}
          </div>
        </div>
      </SurfaceCard>

      <div className="callprep-grid">
        <div className="callprep-column">
          <SurfaceCard className="outreach-detail-card">
            <div className="outreach-pane-header">
              <div>
                <h3 className="outreach-pane-title">Suggested talking outline</h3>
                <p className="leads-section-copy">
                  Built locally from lead details, stage, and latest reply. Edit freely for this call.
                </p>
              </div>
              <button
                type="button"
                className="secondary-button secondary-button--compact tactile-press"
                onClick={() => void handleResetOutline()}
              >
                Reset outline
              </button>
            </div>

            <div className="outline-sections">
              {outline.map((section, index) => (
                <div key={section.id} className="outline-section">
                  <label htmlFor={`outline-${section.id}`} className="outline-label">
                    <span className="outline-index tabular-nums">{index + 1}</span>
                    <span>{section.title}</span>
                    {section.id === 'price' && latestReply === 'asking_for_price' ? (
                      <span className="meta-tag">Priority</span>
                    ) : null}
                  </label>
                  <textarea
                    id={`outline-${section.id}`}
                    className="textarea-input outline-textarea"
                    rows={3}
                    value={section.body}
                    onChange={(e) => handleOutlineEdit(section.id, e.target.value)}
                  />
                </div>
              ))}
            </div>
          </SurfaceCard>

          <SurfaceCard className="outreach-detail-card">
            <h3 className="outreach-pane-title">Message & reply history</h3>
            {messages.length === 0 && replies.length === 0 ? (
              <p className="detail-empty">No messages or replies recorded for this lead yet.</p>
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
                      <span className="meta-caption tabular-nums">
                        {msg.sentAt
                          ? `Sent ${formatDateTime(msg.sentAt)}`
                          : formatDateTime(msg.createdAt)}
                      </span>
                    </div>
                    <p className="lead-history-body">{msg.body}</p>
                  </div>
                ))}

                {replies.length > 0 ? (
                  <div className="detail-section">
                    <h4 className="detail-section-heading">Replies (newest first)</h4>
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
                  </div>
                ) : null}
              </div>
            )}
          </SurfaceCard>
        </div>

        <div className="callprep-column">
          <SurfaceCard className="outreach-detail-card">
            <h3 className="outreach-pane-title">Quick prep notes</h3>
            <textarea
              className="textarea-input"
              rows={3}
              value={prepNotes}
              onChange={(e) => setPrepNotes(e.target.value)}
              placeholder="Write anything to check before dialing. Saves automatically."
              aria-label="Quick preparation notes"
            />
          </SurfaceCard>

          <SurfaceCard className="outreach-detail-card">
            <div className="outreach-pane-header">
              <h3 className="outreach-pane-title">During the call</h3>
              <div className="timer-bar">
                <span className="timer-display tabular-nums" aria-label="Call timer">
                  {formatCallDuration(elapsedSeconds)}
                </span>
                <button
                  type="button"
                  className={
                    timerRunning
                      ? 'secondary-button secondary-button--compact tactile-press'
                      : 'forest-button secondary-button--compact tactile-press'
                  }
                  onClick={() => setTimerRunning((curr) => !curr)}
                >
                  {timerRunning ? 'Stop' : elapsedSeconds > 0 ? 'Resume' : 'Start'}
                </button>
                <button
                  type="button"
                  className="ghost-button tactile-press"
                  onClick={() => {
                    setTimerRunning(false);
                    setElapsedSeconds(0);
                    setDurationInput('');
                  }}
                >
                  Reset
                </button>
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="live-call-notes" className="form-label form-label--subtle">
                Live call notes (auto-saved)
              </label>
              <textarea
                id="live-call-notes"
                className="textarea-input"
                rows={4}
                value={liveNotes}
                onChange={(e) => handleLiveNotesChange(e.target.value)}
                placeholder="Jot down key points while talking..."
              />
            </div>
          </SurfaceCard>

          <SurfaceCard className="outreach-detail-card">
            <form className="template-editor-form" onSubmit={(e) => void handleSaveOutcome(e)}>
              <h3 className="outreach-pane-title">Record outcome</h3>

              <div className="reply-buttons-row" role="group" aria-label="Call outcome">
                {CALL_OUTCOME_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className="reply-btn tactile-press"
                    aria-pressed={outcome === opt.id}
                    onClick={() => handleSelectOutcome(opt.id)}
                    disabled={submitting}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="lead-form-grid">
                <div className="form-field">
                  <label htmlFor="call-duration" className="form-label">
                    Duration (MM:SS or seconds)
                  </label>
                  <input
                    id="call-duration"
                    type="text"
                    className="text-input tabular-nums"
                    value={durationInput}
                    onChange={(e) => setDurationInput(e.target.value)}
                    placeholder="02:30"
                    disabled={submitting}
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="call-stage-override" className="form-label">
                    Pipeline stage
                  </label>
                  <select
                    id="call-stage-override"
                    className="select-input"
                    value={stageOverride}
                    onChange={(e) => setStageOverride(e.target.value as LeadStage | '')}
                    disabled={submitting}
                  >
                    <option value="">
                      {defaultRuleStage
                        ? `Rule: ${formatStageLabel(defaultRuleStage)}`
                        : `Keep: ${formatStageLabel(lead.stage)}`}
                    </option>
                    {PIPELINE_STAGES.map((st) => (
                      <option key={st.id} value={st.id}>
                        Override: {st.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="form-field">
                <label htmlFor="call-outcome-notes" className="form-label">
                  Outcome notes
                </label>
                <textarea
                  id="call-outcome-notes"
                  className="textarea-input"
                  rows={3}
                  value={outcomeNotes}
                  onChange={(e) => {
                    outcomeNotesTouchedRef.current = true;
                    setOutcomeNotes(e.target.value);
                  }}
                  placeholder="Summary of the call..."
                  disabled={submitting}
                />
              </div>

              <div className="reply-followup-prompt">
                <div className="reply-prompt-header">
                  <label className="override-check">
                    <input
                      type="checkbox"
                      checked={includeFollowUp}
                      onChange={(e) => setIncludeFollowUp(e.target.checked)}
                      disabled={submitting}
                    />
                    <span>Create follow-up for next action</span>
                  </label>
                  {linkedFollowUpId ? (
                    <label className="override-check">
                      <input
                        type="checkbox"
                        checked={completeLinked}
                        onChange={(e) => setCompleteLinked(e.target.checked)}
                        disabled={submitting}
                      />
                      <span>Mark linked call follow-up done</span>
                    </label>
                  ) : null}
                </div>

                {includeFollowUp ? (
                  <div className="lead-form-grid">
                    <div className="form-field">
                      <label className="form-label form-label--subtle">Due date</label>
                      <div className="quick-date-row">
                        <input
                          type="date"
                          className="text-input text-input--date tabular-nums"
                          value={fuDate}
                          onChange={(e) => setFuDate(e.target.value)}
                          required
                          disabled={submitting}
                        />
                        <button
                          type="button"
                          className="mini-chip tactile-press"
                          onClick={() => setFuDate(addDaysLocal(1))}
                        >
                          Tomorrow
                        </button>
                        <button
                          type="button"
                          className="mini-chip tactile-press"
                          onClick={() => setFuDate(addDaysLocal(3))}
                        >
                          3 days
                        </button>
                      </div>
                    </div>
                    <div className="form-field">
                      <label className="form-label form-label--subtle">Channel</label>
                      <select
                        className="select-input"
                        value={fuChannel}
                        onChange={(e) => setFuChannel(e.target.value as FollowUpChannel)}
                        disabled={submitting}
                      >
                        {FOLLOW_UP_CHANNELS.map((ch) => (
                          <option key={ch.id} value={ch.id}>{ch.label}</option>
                        ))}
                      </select>
                    </div>
                    <div className="form-field form-field--span-2">
                      <label className="form-label form-label--subtle">Reason</label>
                      <input
                        type="text"
                        className="text-input"
                        value={fuReason}
                        onChange={(e) => setFuReason(e.target.value)}
                        placeholder="Next step"
                        disabled={submitting}
                      />
                    </div>
                  </div>
                ) : (
                  <p className="detail-empty">No follow-up will be created for this call.</p>
                )}
              </div>

              <div className="template-editor-footer">
                <ActionButton
                  type="submit"
                  label={submitting ? 'Saving...' : 'Save outcome'}
                  disabled={submitting}
                />
              </div>
            </form>
          </SurfaceCard>

          <SurfaceCard className="outreach-detail-card">
            <h3 className="outreach-pane-title">Earlier call notes</h3>
            {calls.length === 0 ? (
              <p className="detail-empty">No earlier calls logged for this lead.</p>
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
                    {call.prepNotes ? (
                      <p className="lead-prep-note">Prep: {call.prepNotes}</p>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </SurfaceCard>
        </div>
      </div>
    </div>
  );
}
