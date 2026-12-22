import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  completeFollowUp,
  createFollowUp,
  fetchFollowUpBoard,
  fetchLeads,
  rescheduleFollowUp,
} from '../../data/apiClient';
import type {
  FollowUpBoard,
  FollowUpChannel,
  FollowUpItem,
  Lead,
  SuggestedFollowUp,
} from '../../data/types';
import {
  addDaysLocal,
  FOLLOW_UP_CHANNELS,
  formatDueDate,
  formatFollowUpChannelLabel,
  formatReplyLabel,
} from '../../logic/pipelineFormatters';
import { ActionButton } from '../components/ActionButton';
import { ReplyControls } from '../components/ReplyControls';
import { SurfaceCard } from '../components/SurfaceCard';
import { CloseGlyph } from '../icons/Icons';

export interface FollowUpsPageProps {
  syncTick: number;
  onOpenLead: (leadId: string) => void;
  onPrepareCall: (leadId: string, followUpId: string) => void;
  onOpenProposal: (proposalId: string) => void;
}

export function FollowUpsPage({ syncTick, onOpenLead, onPrepareCall, onOpenProposal }: FollowUpsPageProps) {
  const [board, setBoard] = useState<FollowUpBoard | null>(null);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [completedFollowUp, setCompletedFollowUp] = useState<FollowUpItem | null>(null);
  const [afterMode, setAfterMode] = useState<'choose' | 'reply' | 'followup'>('choose');
  const [nextDueDate, setNextDueDate] = useState(() => addDaysLocal(3));
  const [nextChannel, setNextChannel] = useState<FollowUpChannel>('whatsapp');
  const [nextReason, setNextReason] = useState('');

  const [addOpen, setAddOpen] = useState(false);
  const [newLeadId, setNewLeadId] = useState('');
  const [newDueDate, setNewDueDate] = useState(() => addDaysLocal(1));
  const [newChannel, setNewChannel] = useState<FollowUpChannel>('whatsapp');
  const [newReason, setNewReason] = useState('');
  const [addError, setAddError] = useState<string | null>(null);

  const [rescheduleOpenId, setRescheduleOpenId] = useState<string | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    setError(null);
    try {
      const [boardRes, leadsRes] = await Promise.all([
        fetchFollowUpBoard(signal),
        fetchLeads({ includeExcluded: false }, signal),
      ]);
      setBoard(boardRes);
      setLeads(leadsRes.leads);
      if (!newLeadId && leadsRes.leads.length > 0) {
        setNewLeadId(leadsRes.leads[0].id);
      }
    } catch (err: unknown) {
      if (signal?.aborted) return;
      setError(err instanceof Error ? err.message : 'Could not load follow-ups.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [newLeadId]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    if (syncTick === 0 || addOpen || completedFollowUp) {
      return;
    }
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [syncTick, addOpen, completedFollowUp, load]);

  const handleComplete = async (item: FollowUpItem) => {
    setBusyId(item.id);
    setError(null);
    setNotice(null);
    try {
      await completeFollowUp(item.id);
      setCompletedFollowUp(item);
      setAfterMode('choose');
      setNextDueDate(addDaysLocal(3));
      setNextChannel(item.channel);
      setNextReason('');
      setRescheduleOpenId(null);
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not complete follow-up.');
    } finally {
      setBusyId(null);
    }
  };

  const handleReschedule = async (id: string, dueDate: string) => {
    setBusyId(id);
    setError(null);
    setNotice(null);
    try {
      await rescheduleFollowUp(id, dueDate);
      setRescheduleOpenId(null);
      setNotice(`Rescheduled follow-up to ${formatDueDate(dueDate)}.`);
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not reschedule follow-up.');
    } finally {
      setBusyId(null);
    }
  };

  const handleAcceptSuggestion = async (suggestion: SuggestedFollowUp, dueDate: string) => {
    setBusyId(`suggest-${suggestion.leadId}`);
    setError(null);
    setNotice(null);
    try {
      await createFollowUp({
        leadId: suggestion.leadId,
        dueDate,
        channel: suggestion.channel,
        reason: suggestion.reason,
      });
      setNotice(`Added follow-up for ${suggestion.leadName} on ${formatDueDate(dueDate)}.`);
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not add suggested follow-up.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveNewFollowUp = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAddError(null);
    if (!newLeadId || !newDueDate) {
      setAddError('Choose a lead and a due date.');
      return;
    }
    setBusyId('add-modal');
    try {
      await createFollowUp({
        leadId: newLeadId,
        dueDate: newDueDate,
        channel: newChannel,
        reason: newReason.trim() || 'Follow up',
      });
      setAddOpen(false);
      setNewReason('');
      setNotice(`Follow-up scheduled for ${formatDueDate(newDueDate)}.`);
      await load();
    } catch (err: unknown) {
      setAddError(err instanceof Error ? err.message : 'Could not create follow-up.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveAfterFollowUp = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!completedFollowUp) return;
    setBusyId('after-followup');
    setError(null);
    try {
      await createFollowUp({
        leadId: completedFollowUp.leadId,
        messageId: completedFollowUp.messageId,
        dueDate: nextDueDate,
        channel: nextChannel,
        reason: nextReason.trim() || 'Follow up',
      });
      setNotice(`Set new follow-up for ${completedFollowUp.leadName} on ${formatDueDate(nextDueDate)}.`);
      setCompletedFollowUp(null);
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not create follow-up.');
    } finally {
      setBusyId(null);
    }
  };

  const renderSection = (
    title: string,
    items: FollowUpItem[],
    variant: 'overdue' | 'today' | 'upcoming',
  ) => (
    <SurfaceCard className="followup-section-card">
      <div className="followup-section-header">
        <h2 className="followup-section-title" data-variant={variant}>
          {title}
        </h2>
        <span className="filter-chip-count tabular-nums">{items.length}</span>
      </div>

      {items.length === 0 ? (
        <p className="detail-empty">No follow-ups here.</p>
      ) : (
        <div className="followup-rows">
          {items.map((item) => {
            const isBusy = busyId === item.id;
            const rescheduleOpen = rescheduleOpenId === item.id;
            return (
              <div key={item.id} className="followup-row">
                <div className="followup-row-top">
                  <div className="followup-main">
                    <div className="history-title-line">
                      <button
                        type="button"
                        className="lead-name-button"
                        onClick={() => onOpenLead(item.leadId)}
                      >
                        {item.leadName}
                      </button>
                      <span className="channel-badge" data-channel={item.channel}>
                        {formatFollowUpChannelLabel(item.channel)}
                      </span>
                    </div>
                    <div className="lead-subline">
                      <span>{item.reason ?? 'Follow up'}</span>
                      <span className="tabular-nums">Due {formatDueDate(item.dueAt)}</span>
                    </div>
                  </div>

                  <div className="inline-actions">
                    {item.channel === 'call' ? (
                      <button
                        type="button"
                        className="secondary-button secondary-button--compact tactile-press"
                        disabled={isBusy}
                        onClick={() => onPrepareCall(item.leadId, item.id)}
                      >
                        Prepare call
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="secondary-button secondary-button--compact tactile-press"
                      disabled={isBusy}
                      onClick={() =>
                        setRescheduleOpenId((curr) => (curr === item.id ? null : item.id))
                      }
                    >
                      Reschedule
                    </button>
                    <button
                      type="button"
                      className="forest-button secondary-button--compact tactile-press"
                      disabled={isBusy}
                      onClick={() => void handleComplete(item)}
                    >
                      Complete
                    </button>
                  </div>
                </div>

                {rescheduleOpen ? (
                  <div className="reschedule-strip">
                    <button
                      type="button"
                      className="mini-chip tactile-press"
                      disabled={isBusy}
                      onClick={() => void handleReschedule(item.id, addDaysLocal(1))}
                    >
                      Tomorrow
                    </button>
                    <button
                      type="button"
                      className="mini-chip tactile-press"
                      disabled={isBusy}
                      onClick={() => void handleReschedule(item.id, addDaysLocal(3))}
                    >
                      In 3 days
                    </button>
                    <button
                      type="button"
                      className="mini-chip tactile-press"
                      disabled={isBusy}
                      onClick={() => void handleReschedule(item.id, addDaysLocal(7))}
                    >
                      Next week
                    </button>
                    <input
                      type="date"
                      className="text-input text-input--date tabular-nums"
                      defaultValue={item.dueAt}
                      aria-label={`Pick new due date for ${item.leadName}`}
                      disabled={isBusy}
                      onChange={(e) => {
                        if (e.target.value) {
                          void handleReschedule(item.id, e.target.value);
                        }
                      }}
                    />
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </SurfaceCard>
  );

  return (
    <div className="followups-page">
      <div className="outreach-topbar">
        <div>
          <h2 className="leads-section-title">Follow-up list</h2>
          <p className="leads-section-copy">
            Overdue, due today, and upcoming reminders. Nothing sends automatically.
          </p>
        </div>

        <ActionButton
          label="Add follow-up"
          onClick={() => {
            setAddError(null);
            setAddOpen(true);
          }}
        />
      </div>

      {notice ? (
        <div className="inline-banner inline-banner--info" role="status">
          {notice}
        </div>
      ) : null}

      {error ? (
        <div className="inline-banner inline-banner--error" role="alert">
          <span>{error}</span>
          <button type="button" className="inline-link-button" onClick={() => void load()}>
            Try again
          </button>
        </div>
      ) : null}

      {completedFollowUp ? (
        <SurfaceCard className="followup-after-card">
          <div className="outreach-pane-header">
            <div>
              <h3 className="outreach-pane-title">
                Completed follow-up for {completedFollowUp.leadName}
              </h3>
              <p className="leads-section-copy">
                Record a new reply or schedule another follow-up?
              </p>
            </div>
            <button
              type="button"
              className="ghost-button tactile-press"
              onClick={() => setCompletedFollowUp(null)}
            >
              Done for now
            </button>
          </div>

          {afterMode === 'choose' ? (
            <div className="inline-actions">
              <button
                type="button"
                className="forest-button tactile-press"
                onClick={() => setAfterMode('reply')}
              >
                Record a new reply
              </button>
              <button
                type="button"
                className="secondary-button tactile-press"
                onClick={() => setAfterMode('followup')}
              >
                Set a new follow-up
              </button>
            </div>
          ) : afterMode === 'reply' ? (
            <ReplyControls
              leadId={completedFollowUp.leadId}
              messageId={completedFollowUp.messageId}
              messageChannel={
                completedFollowUp.channel === 'email' ? 'email' : 'whatsapp'
              }
              onRecorded={async ({ replyType, createdFollowUpId }) => {
                setNotice(
                  `Recorded reply "${formatReplyLabel(replyType)}" for ${completedFollowUp.leadName}${
                    createdFollowUpId ? ' and created a follow-up.' : '.'
                  }`,
                );
                setCompletedFollowUp(null);
                await load();
              }}
            />
          ) : (
            <form className="reply-followup-prompt" onSubmit={(e) => void handleSaveAfterFollowUp(e)}>
              <div className="reply-followup-grid">
                <div className="form-field">
                  <label className="form-label form-label--subtle">Due date</label>
                  <div className="quick-date-row">
                    <input
                      type="date"
                      className="text-input text-input--date tabular-nums"
                      value={nextDueDate}
                      onChange={(e) => setNextDueDate(e.target.value)}
                      required
                    />
                    <button type="button" className="mini-chip tactile-press" onClick={() => setNextDueDate(addDaysLocal(1))}>
                      Tomorrow
                    </button>
                    <button type="button" className="mini-chip tactile-press" onClick={() => setNextDueDate(addDaysLocal(3))}>
                      In 3 days
                    </button>
                    <button type="button" className="mini-chip tactile-press" onClick={() => setNextDueDate(addDaysLocal(7))}>
                      Next week
                    </button>
                  </div>
                </div>
                <div className="form-field">
                  <label className="form-label form-label--subtle">Channel</label>
                  <select
                    className="select-input"
                    value={nextChannel}
                    onChange={(e) => setNextChannel(e.target.value as FollowUpChannel)}
                  >
                    {FOLLOW_UP_CHANNELS.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="form-field">
                  <label className="form-label form-label--subtle">Reason</label>
                  <input
                    type="text"
                    className="text-input"
                    value={nextReason}
                    onChange={(e) => setNextReason(e.target.value)}
                    placeholder="Check back on response"
                  />
                </div>
              </div>
              <div className="reply-prompt-actions">
                <button
                  type="button"
                  className="secondary-button secondary-button--compact tactile-press"
                  onClick={() => setAfterMode('choose')}
                >
                  Back
                </button>
                <button
                  type="submit"
                  className="forest-button secondary-button--compact tactile-press"
                  disabled={busyId === 'after-followup'}
                >
                  Save follow-up
                </button>
              </div>
            </form>
          )}
        </SurfaceCard>
      ) : null}

      {loading && !board ? (
        <SurfaceCard>
          <p className="leads-state-heading" role="status">Loading follow-ups...</p>
        </SurfaceCard>
      ) : board ? (
        <div className="followups-sections">
          <SurfaceCard className="followup-section-card">
            <div className="followup-section-header">
              <h2 className="followup-section-title" data-variant="today">
                Calls
              </h2>
              <span className="filter-chip-count tabular-nums">{board.calls.length}</span>
            </div>

            {board.calls.length === 0 ? (
              <p className="detail-empty">No scheduled calls right now.</p>
            ) : (
              <div className="followup-rows">
                {board.calls.map((item) => {
                  const isOverdue = item.dueAt < board.todayKey;
                  const isToday = item.dueAt === board.todayKey;
                  return (
                    <div key={`call-${item.id}`} className="followup-row">
                      <div className="followup-row-top">
                        <div className="followup-main">
                          <div className="history-title-line">
                            <button
                              type="button"
                              className="lead-name-button"
                              onClick={() => onOpenLead(item.leadId)}
                            >
                              {item.leadName}
                            </button>
                            <span className="meta-tag">
                              {isOverdue ? 'Overdue' : isToday ? 'Due today' : 'Upcoming'}
                            </span>
                          </div>
                          <div className="lead-subline">
                            <span>{item.reason ?? 'Scheduled call'}</span>
                            <span className="tabular-nums">Due {formatDueDate(item.dueAt)}</span>
                          </div>
                        </div>
                        <div className="inline-actions">
                          <button
                            type="button"
                            className="forest-button secondary-button--compact tactile-press"
                            onClick={() => onPrepareCall(item.leadId, item.id)}
                          >
                            Prepare call
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </SurfaceCard>

          {board.proposalReminders && board.proposalReminders.length > 0 ? (
            <SurfaceCard className="followup-section-card">
              <div className="followup-section-header">
                <h2 className="followup-section-title" data-variant="overdue">
                  Proposal reminders (no response after 12 days)
                </h2>
                <span className="filter-chip-count tabular-nums">
                  {board.proposalReminders.length}
                </span>
              </div>
              <div className="followup-rows">
                {board.proposalReminders.map((rem) => (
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
                        <div className="lead-subline">
                          <span>{rem.leadName}</span>
                          <span>Sent proposal has no status change yet</span>
                        </div>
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

          {renderSection('Overdue', board.overdue, 'overdue')}
          {renderSection('Due today', board.dueToday, 'today')}
          {renderSection('Upcoming', board.upcoming, 'upcoming')}

          {board.suggested.length > 0 ? (
            <SurfaceCard className="followup-section-card">
              <div className="followup-section-header">
                <h2 className="followup-section-title">Suggested (no reply after 3 days)</h2>
                <span className="filter-chip-count tabular-nums">{board.suggested.length}</span>
              </div>
              <div className="followup-rows">
                {board.suggested.map((suggestion) => {
                  const isBusy = busyId === `suggest-${suggestion.leadId}`;
                  return (
                    <div key={suggestion.leadId} className="followup-row">
                      <div className="followup-row-top">
                        <div className="followup-main">
                          <div className="history-title-line">
                            <button
                              type="button"
                              className="lead-name-button"
                              onClick={() => onOpenLead(suggestion.leadId)}
                            >
                              {suggestion.leadName}
                            </button>
                            <span className="channel-badge" data-channel={suggestion.channel}>
                              {formatFollowUpChannelLabel(suggestion.channel)}
                            </span>
                          </div>
                          <div className="lead-subline">
                            <span>{suggestion.reason}</span>
                            <span className="tabular-nums">
                              Suggested due {formatDueDate(suggestion.suggestedDueDate)}
                            </span>
                          </div>
                        </div>
                        <div className="inline-actions">
                          <button
                            type="button"
                            className="secondary-button secondary-button--compact tactile-press"
                            disabled={isBusy}
                            onClick={() =>
                              void handleAcceptSuggestion(suggestion, addDaysLocal(1))
                            }
                          >
                            Tomorrow
                          </button>
                          <button
                            type="button"
                            className="forest-button secondary-button--compact tactile-press"
                            disabled={isBusy}
                            onClick={() =>
                              void handleAcceptSuggestion(suggestion, suggestion.suggestedDueDate)
                            }
                          >
                            Add for today
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </SurfaceCard>
          ) : null}
        </div>
      ) : null}

      {addOpen ? (
        <div
          className="overlay-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && busyId !== 'add-modal') {
              setAddOpen(false);
            }
          }}
        >
          <div className="modal-sheet page-enter" role="dialog" aria-modal="true" aria-labelledby="add-fu-title">
            <div className="sheet-header">
              <div>
                <h2 id="add-fu-title" className="sheet-title">Add follow-up</h2>
                <p className="sheet-subtitle">Schedule a reminder on your local list.</p>
              </div>
              <button
                type="button"
                className="icon-button tactile-press"
                aria-label="Close modal"
                onClick={() => setAddOpen(false)}
              >
                <CloseGlyph size={17} />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveNewFollowUp(e)} className="sheet-body-form">
              <div className="sheet-scroll">
                {addError ? (
                  <div className="inline-banner inline-banner--error" role="alert">
                    {addError}
                  </div>
                ) : null}
                <div className="lead-form-grid">
                  <div className="form-field form-field--span-2">
                    <label htmlFor="fu-lead" className="form-label">Lead</label>
                    <select
                      id="fu-lead"
                      className="select-input"
                      value={newLeadId}
                      onChange={(e) => setNewLeadId(e.target.value)}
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
                    <label htmlFor="fu-date" className="form-label">Due date</label>
                    <input
                      id="fu-date"
                      type="date"
                      className="text-input tabular-nums"
                      value={newDueDate}
                      onChange={(e) => setNewDueDate(e.target.value)}
                      required
                    />
                  </div>

                  <div className="form-field">
                    <label htmlFor="fu-channel" className="form-label">Channel</label>
                    <select
                      id="fu-channel"
                      className="select-input"
                      value={newChannel}
                      onChange={(e) => setNewChannel(e.target.value as FollowUpChannel)}
                    >
                      {FOLLOW_UP_CHANNELS.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="form-field form-field--span-2">
                    <label htmlFor="fu-reason" className="form-label">Reason</label>
                    <input
                      id="fu-reason"
                      type="text"
                      className="text-input"
                      value={newReason}
                      onChange={(e) => setNewReason(e.target.value)}
                      placeholder="Send price, start prototype, check back..."
                    />
                  </div>
                </div>
              </div>
              <div className="sheet-footer">
                <button
                  type="button"
                  className="secondary-button tactile-press"
                  onClick={() => setAddOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="forest-button tactile-press"
                  disabled={leads.length === 0 || busyId === 'add-modal'}
                >
                  Save follow-up
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
