import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ApiError,
  approveMessage,
  clearMessageApproval,
  confirmMessageSent,
  deleteMessageDraft,
  openProposalPdfFolder,
  prepareMessageSend,
  updateMessageDraft,
} from '../../../data/apiClient';
import type { DailySendStatus, OutreachMessage } from '../../../data/types';
import {
  formatChannelLabel,
  formatDateTime,
  formatMessageStateLabel,
  getMessageStateKey,
} from '../../../logic/outreachFormatters';
import { ActionButton } from '../ActionButton';
import { SurfaceCard } from '../SurfaceCard';

export interface ReviewViewProps {
  messages: OutreachMessage[];
  dailyStatus: DailySendStatus;
  isPhoneMode?: boolean;
  onRefresh: () => Promise<void>;
  onOpenCompose: () => void;
  onNotice: (notice: { kind: 'info' | 'error'; text: string } | null) => void;
}

export function ReviewView({
  messages,
  dailyStatus,
  isPhoneMode = false,
  onRefresh,
  onOpenCompose,
  onNotice,
}: ReviewViewProps) {
  const queue = useMemo(
    () => messages.filter((msg) => msg.deliveryStatus !== 'sent'),
    [messages],
  );

  const [selectedId, setSelectedId] = useState<string | null>(() => queue[0]?.id ?? null);
  const [editing, setEditing] = useState(false);
  const [editRecipient, setEditRecipient] = useState('');
  const [editSubject, setEditSubject] = useState('');
  const [editBody, setEditBody] = useState('');
  const [awaitingConfirmId, setAwaitingConfirmId] = useState<string | null>(null);
  const [lastPreparedUrl, setLastPreparedUrl] = useState<string | null>(null);
  const [limitOverrideChecked, setLimitOverrideChecked] = useState(false);
  const [confirmDiscardId, setConfirmDiscardId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [delaySecondsLeft, setDelaySecondsLeft] = useState(dailyStatus.recommendedDelaySeconds);

  useEffect(() => {
    setDelaySecondsLeft(dailyStatus.recommendedDelaySeconds);
  }, [dailyStatus.recommendedDelaySeconds, dailyStatus.lastSentAt]);

  useEffect(() => {
    if (delaySecondsLeft <= 0) {
      return;
    }
    const timer = setInterval(() => {
      setDelaySecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [delaySecondsLeft]);

  useEffect(() => {
    if (queue.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !queue.some((item) => item.id === selectedId)) {
      setSelectedId(queue[0].id);
    }
  }, [queue, selectedId]);

  const activeMessage = queue.find((item) => item.id === selectedId) ?? null;

  useEffect(() => {
    setEditing(false);
    setLocalError(null);
    setLimitOverrideChecked(false);
    setConfirmDiscardId(null);
    if (activeMessage) {
      setEditRecipient(activeMessage.recipient);
      setEditSubject(activeMessage.subject ?? '');
      setEditBody(activeMessage.body);
    }
    if (awaitingConfirmId && activeMessage?.id !== awaitingConfirmId) {
      setAwaitingConfirmId(null);
      setLastPreparedUrl(null);
    }
  }, [activeMessage?.id]);

  const handleSaveEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!activeMessage) return;

    setBusy(true);
    setLocalError(null);
    onNotice(null);
    try {
      const result = await updateMessageDraft(activeMessage.id, {
        recipient: editRecipient,
        subject: activeMessage.channel === 'email' ? editSubject : null,
        body: editBody,
      });
      await onRefresh();
      setEditing(false);
      setAwaitingConfirmId(null);
      setLastPreparedUrl(null);
      if (result.approvalCleared) {
        onNotice({
          kind: 'info',
          text: 'Text updated after approval. Approval was cleared, so please approve the updated message before sending.',
        });
      } else {
        onNotice({ kind: 'info', text: 'Draft updated.' });
      }
    } catch (err: unknown) {
      setLocalError(err instanceof Error ? err.message : 'Could not update draft.');
    } finally {
      setBusy(false);
    }
  };

  const handleApprove = async () => {
    if (!activeMessage) return;
    setBusy(true);
    setLocalError(null);
    onNotice(null);
    try {
      await approveMessage(activeMessage.id);
      await onRefresh();
      onNotice({ kind: 'info', text: `Approved message for ${activeMessage.leadName}.` });
    } catch (err: unknown) {
      setLocalError(err instanceof Error ? err.message : 'Could not approve message.');
    } finally {
      setBusy(false);
    }
  };

  const handleClearApproval = async () => {
    if (!activeMessage) return;
    setBusy(true);
    setLocalError(null);
    onNotice(null);
    try {
      await clearMessageApproval(activeMessage.id);
      setAwaitingConfirmId(null);
      setLastPreparedUrl(null);
      await onRefresh();
    } catch (err: unknown) {
      setLocalError(err instanceof Error ? err.message : 'Could not clear approval.');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenSendLink = async () => {
    if (!activeMessage) return;
    setBusy(true);
    setLocalError(null);
    onNotice(null);
    try {
      const prepared = await prepareMessageSend(activeMessage.id, limitOverrideChecked);
      setLastPreparedUrl(prepared.url);
      setAwaitingConfirmId(activeMessage.id);
      window.open(prepared.url, '_blank', 'noopener,noreferrer');
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === 'DAILY_LIMIT_REACHED') {
        setLocalError(err.message);
      } else {
        setLocalError(err instanceof Error ? err.message : 'Could not open send link.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmSent = async () => {
    if (!activeMessage) return;
    setBusy(true);
    setLocalError(null);
    onNotice(null);
    try {
      await confirmMessageSent(activeMessage.id, limitOverrideChecked);
      setAwaitingConfirmId(null);
      setLastPreparedUrl(null);
      setLimitOverrideChecked(false);
      await onRefresh();
      onNotice({
        kind: 'info',
        text: `Marked message to ${activeMessage.leadName} as sent and saved it to history.`,
      });
    } catch (err: unknown) {
      setLocalError(err instanceof Error ? err.message : 'Could not mark message as sent.');
    } finally {
      setBusy(false);
    }
  };

  const handleDiscard = async (id: string) => {
    setBusy(true);
    setLocalError(null);
    onNotice(null);
    try {
      await deleteMessageDraft(id);
      setConfirmDiscardId(null);
      setAwaitingConfirmId(null);
      setLastPreparedUrl(null);
      await onRefresh();
      onNotice({ kind: 'info', text: 'Draft discarded.' });
    } catch (err: unknown) {
      setLocalError(err instanceof Error ? err.message : 'Could not discard draft.');
    } finally {
      setBusy(false);
    }
  };

  if (queue.length === 0) {
    return (
      <SurfaceCard>
        <div className="outreach-empty-compact">
          <h2 className="leads-state-heading">No drafts waiting for review</h2>
          <p className="leads-state-copy">
            Pick one or more leads in Compose to create personalized drafts for your explicit approval.
          </p>
          <ActionButton label="Compose outreach" onClick={onOpenCompose} />
        </div>
      </SurfaceCard>
    );
  }

  const isApproved = activeMessage?.approvalStatus === 'approved';
  const hasMissingPlaceholders =
    activeMessage !== null && (activeMessage.missingPlaceholders?.length ?? 0) > 0;
  const isConfirming = activeMessage !== null && awaitingConfirmId === activeMessage.id;

  return (
    <div className="outreach-split">
      <SurfaceCard className="outreach-list-card">
        <div className="outreach-pane-header">
          <h2 className="outreach-pane-title tabular-nums">Review queue ({queue.length})</h2>
        </div>

        <div className="template-items">
          {queue.map((msg) => {
            const isActive = msg.id === selectedId;
            return (
              <button
                key={msg.id}
                type="button"
                className="template-list-item tactile-press"
                data-active={isActive ? 'true' : 'false'}
                onClick={() => setSelectedId(msg.id)}
              >
                <span className="template-item-name">{msg.leadName}</span>
                <span className="template-item-meta">
                  <span className="channel-badge" data-channel={msg.channel}>
                    {formatChannelLabel(msg.channel)}
                  </span>
                  <span className="msg-state-pill" data-state={getMessageStateKey(msg)}>
                    {formatMessageStateLabel(msg)}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </SurfaceCard>

      <SurfaceCard className="outreach-detail-card">
        {!activeMessage ? null : editing ? (
          <form className="template-editor-form" onSubmit={(e) => void handleSaveEdit(e)}>
            <div className="outreach-pane-header">
              <div>
                <h2 className="outreach-pane-title">Edit message for {activeMessage.leadName}</h2>
                <p className="leads-section-copy">
                  {activeMessage.approvalStatus === 'approved'
                    ? 'Saving changes will clear your current approval.'
                    : 'Review the exact text before approving.'}
                </p>
              </div>
            </div>

            {localError ? (
              <div className="inline-banner inline-banner--error" role="alert">
                {localError}
              </div>
            ) : null}

            <div className="form-field">
              <label htmlFor="review-recipient" className="form-label">Recipient</label>
              <input
                id="review-recipient"
                type="text"
                className="text-input tabular-nums"
                value={editRecipient}
                onChange={(e) => setEditRecipient(e.target.value)}
                disabled={busy}
                required
              />
            </div>

            {activeMessage.channel === 'email' ? (
              <div className="form-field">
                <label htmlFor="review-subject" className="form-label">Subject</label>
                <input
                  id="review-subject"
                  type="text"
                  className="text-input"
                  value={editSubject}
                  onChange={(e) => setEditSubject(e.target.value)}
                  disabled={busy}
                />
              </div>
            ) : null}

            <div className="form-field">
              <label htmlFor="review-body" className="form-label">Message body</label>
              <textarea
                id="review-body"
                className="textarea-input"
                rows={7}
                value={editBody}
                onChange={(e) => setEditBody(e.target.value)}
                disabled={busy}
                required
              />
            </div>

            <div className="template-editor-footer">
              <button
                type="button"
                className="secondary-button tactile-press"
                onClick={() => {
                  setEditing(false);
                  setEditRecipient(activeMessage.recipient);
                  setEditSubject(activeMessage.subject ?? '');
                  setEditBody(activeMessage.body);
                  setLocalError(null);
                }}
                disabled={busy}
              >
                Cancel
              </button>
              <ActionButton type="submit" label={busy ? 'Saving...' : 'Save draft'} disabled={busy} />
            </div>
          </form>
        ) : (
          <div className="review-pane">
            <div className="outreach-pane-header">
              <div className="detail-title-group">
                <h2 className="outreach-pane-title">{activeMessage.leadName}</h2>
                <div className="detail-meta-row">
                  <span className="channel-badge" data-channel={activeMessage.channel}>
                    {formatChannelLabel(activeMessage.channel)}
                  </span>
                  <span className="msg-state-pill" data-state={getMessageStateKey(activeMessage)}>
                    {formatMessageStateLabel(activeMessage)}
                  </span>
                  <span className="meta-caption tabular-nums">{activeMessage.recipient}</span>
                </div>
              </div>

              <div className="inline-actions">
                <button
                  type="button"
                  className="secondary-button secondary-button--compact tactile-press"
                  onClick={() => setEditing(true)}
                  disabled={busy}
                >
                  Edit text
                </button>
                {isApproved ? (
                  <button
                    type="button"
                    className="ghost-button tactile-press"
                    onClick={() => void handleClearApproval()}
                    disabled={busy}
                  >
                    Clear approval
                  </button>
                ) : null}
                {confirmDiscardId === activeMessage.id ? (
                  <>
                    <button
                      type="button"
                      className="danger-button secondary-button--compact tactile-press"
                      onClick={() => void handleDiscard(activeMessage.id)}
                      disabled={busy}
                    >
                      Confirm discard
                    </button>
                    <button
                      type="button"
                      className="ghost-button tactile-press"
                      onClick={() => setConfirmDiscardId(null)}
                      disabled={busy}
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="ghost-button tactile-press"
                    onClick={() => setConfirmDiscardId(activeMessage.id)}
                    disabled={busy}
                  >
                    Discard
                  </button>
                )}
              </div>
            </div>

            {hasMissingPlaceholders && activeMessage ? (
              <div className="inline-banner inline-banner--error" role="alert">
                Missing real value for {activeMessage.missingPlaceholders.join(', ')}. Groot never fills ratings or reviews with made-up numbers. Edit this draft to remove or replace {activeMessage.missingPlaceholders.length === 1 ? 'it' : 'them'} before approving.
              </div>
            ) : null}

            {activeMessage.proposalId ? (
              <div className="inline-banner inline-banner--warn" role="status">
                <div className="limit-warn-stack">
                  <span>
                    {isPhoneMode
                      ? 'WhatsApp and email links cannot attach files. Export and attach the proposal PDF from your laptop before sending.'
                      : 'Click-to-chat and mailto links cannot attach files. Open the folder with the exported PDF selected and attach it manually before sending.'}
                  </span>
                  {!isPhoneMode && isApproved ? (
                    <div className="inline-actions">
                      <button
                        type="button"
                        className="secondary-button secondary-button--compact tactile-press"
                        disabled={busy}
                        onClick={async () => {
                          if (!activeMessage.proposalId) return;
                          setBusy(true);
                          setLocalError(null);
                          try {
                            const res = await openProposalPdfFolder(
                              activeMessage.proposalId,
                              activeMessage.proposalVersion ?? undefined,
                            );
                            onNotice({
                              kind: 'info',
                              text: `Opened folder with ${res.filename} selected. Attach it in ${formatChannelLabel(activeMessage.channel)} before tapping Send.`,
                            });
                          } catch (err: unknown) {
                            setLocalError(
                              err instanceof Error ? err.message : 'Could not open PDF folder.',
                            );
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        Open PDF folder
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}

            {activeMessage.leadPreviouslySentAt ? (
              <div className="inline-banner inline-banner--warn" role="alert">
                Already contacted on {formatDateTime(activeMessage.leadPreviouslySentAt)}. Confirm you want to send another message to this lead.
              </div>
            ) : null}

            {isApproved && dailyStatus.limitReached ? (
              <div className="inline-banner inline-banner--warn" role="alert">
                <div className="limit-warn-stack">
                  <span>
                    Daily limit reached ({dailyStatus.sentToday} of {dailyStatus.dailySendLimit} sent today).
                  </span>
                  <label className="override-check">
                    <input
                      type="checkbox"
                      checked={limitOverrideChecked}
                      onChange={(e) => setLimitOverrideChecked(e.target.checked)}
                    />
                    <span>I confirm sending one extra message past my daily limit</span>
                  </label>
                </div>
              </div>
            ) : null}

            {isApproved && delaySecondsLeft > 0 ? (
              <div className="inline-banner inline-banner--info" role="status">
                Delay suggestion: wait about {delaySecondsLeft}s before your next message so sending stays personal.
              </div>
            ) : null}

            {localError ? (
              <div className="inline-banner inline-banner--error" role="alert">
                {localError}
              </div>
            ) : null}

            <div className="review-message-box">
              {activeMessage.channel === 'email' && activeMessage.subject ? (
                <div className="review-subject">
                  <span className="review-meta-label">Subject</span>
                  <span>{activeMessage.subject}</span>
                </div>
              ) : null}
              <div className="review-body-text">{activeMessage.body}</div>
              {activeMessage.approvedAt ? (
                <div className="review-hash-note tabular-nums">
                  Approved on {formatDateTime(activeMessage.approvedAt)}
                </div>
              ) : null}
            </div>

            {isConfirming ? (
              <div className="confirm-sent-panel" role="region" aria-label="Confirm send">
                <div className="confirm-sent-copy">
                  <strong>Did you send it?</strong>
                  <span>
                    Confirm only after tapping Send in your own {formatChannelLabel(activeMessage.channel)}.
                  </span>
                </div>
                <div className="inline-actions">
                  {lastPreparedUrl ? (
                    <a
                      href={lastPreparedUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="secondary-button tactile-press link-button"
                    >
                      Open again
                    </a>
                  ) : null}
                  <button
                    type="button"
                    className="secondary-button tactile-press"
                    onClick={() => {
                      setAwaitingConfirmId(null);
                      setLastPreparedUrl(null);
                    }}
                    disabled={busy}
                  >
                    Not yet
                  </button>
                  <ActionButton
                    label={busy ? 'Saving...' : 'Yes, mark as sent'}
                    onClick={() => void handleConfirmSent()}
                    disabled={busy || (dailyStatus.limitReached && !limitOverrideChecked)}
                  />
                </div>
              </div>
            ) : (
              <div className="review-action-footer">
                <span className="leads-section-copy">
                  {isApproved
                    ? activeMessage.channel === 'whatsapp'
                      ? 'Opens wa.me in WhatsApp with this exact approved text.'
                      : 'Opens your email client with this exact approved subject and body.'
                    : 'Approve this exact text before sending can be unlocked.'}
                </span>

                {isApproved ? (
                  <ActionButton
                    label={
                      busy
                        ? 'Opening...'
                        : activeMessage.channel === 'whatsapp'
                          ? 'Open WhatsApp'
                          : 'Open email'
                    }
                    onClick={() => void handleOpenSendLink()}
                    disabled={
                      busy ||
                      hasMissingPlaceholders ||
                      (dailyStatus.limitReached && !limitOverrideChecked)
                    }
                  />
                ) : (
                  <ActionButton
                    label={busy ? 'Approving...' : 'Approve'}
                    onClick={() => void handleApprove()}
                    disabled={busy || hasMissingPlaceholders}
                  />
                )}
              </div>
            )}
          </div>
        )}
      </SurfaceCard>
    </div>
  );
}
