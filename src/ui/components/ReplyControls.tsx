import { useState, type FormEvent } from 'react';
import { recordLeadReply } from '../../data/apiClient';
import type { FollowUpChannel, MessageChannel, ReplyType } from '../../data/types';
import {
  addDaysLocal,
  FOLLOW_UP_CHANNELS,
  formatReplyLabel,
  getDefaultFollowUpDraft,
  REPLY_OPTIONS,
} from '../../logic/pipelineFormatters';

export interface ReplyControlsProps {
  leadId: string;
  messageId?: string | null;
  messageChannel?: MessageChannel | null;
  currentReply?: ReplyType | null;
  compact?: boolean;
  onRecorded: (summary: {
    replyType: ReplyType;
    createdFollowUpId: string | null;
  }) => void | Promise<void>;
}

// One-tap reply group (exact 4 options) with editable automatic follow-up before saving.
export function ReplyControls({
  leadId,
  messageId = null,
  messageChannel = null,
  currentReply = null,
  compact = false,
  onRecorded,
}: ReplyControlsProps) {
  const [pendingReply, setPendingReply] = useState<ReplyType | null>(null);
  const [includeFollowUp, setIncludeFollowUp] = useState(true);
  const [dueDate, setDueDate] = useState('');
  const [channel, setChannel] = useState<FollowUpChannel>('whatsapp');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handlePickReply = async (replyType: ReplyType) => {
    setError(null);
    const defaultFollowUp = getDefaultFollowUpDraft(replyType, messageChannel);

    // Not interested creates no follow-up, so save immediately with one tap.
    if (!defaultFollowUp) {
      setSaving(true);
      try {
        const res = await recordLeadReply(leadId, {
          replyType,
          messageId,
          followUp: null,
        });
        setPendingReply(null);
        await onRecorded({ replyType, createdFollowUpId: res.createdFollowUpId });
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Could not save reply.');
      } finally {
        setSaving(false);
      }
      return;
    }

    setPendingReply(replyType);
    setIncludeFollowUp(true);
    setDueDate(defaultFollowUp.dueDate);
    setChannel(defaultFollowUp.channel);
    setReason(defaultFollowUp.reason);
  };

  const handleSavePending = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!pendingReply) return;

    setError(null);
    if (includeFollowUp && !dueDate) {
      setError('Pick a follow-up date, or remove the follow-up before saving.');
      return;
    }
    if (includeFollowUp && !reason.trim()) {
      setError('Enter a reason for the follow-up, or remove it before saving.');
      return;
    }

    setSaving(true);
    try {
      const res = await recordLeadReply(leadId, {
        replyType: pendingReply,
        messageId,
        followUp: includeFollowUp
          ? {
              dueDate,
              channel,
              reason: reason.trim(),
            }
          : null,
      });
      const savedType = pendingReply;
      setPendingReply(null);
      await onRecorded({ replyType: savedType, createdFollowUpId: res.createdFollowUpId });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not save reply.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={compact ? 'reply-controls reply-controls--compact' : 'reply-controls'}>
      <div className="reply-buttons-row" role="group" aria-label="Record client reply">
        {REPLY_OPTIONS.map((opt) => {
          const isActive = pendingReply ? pendingReply === opt.id : currentReply === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              className="reply-btn tactile-press"
              data-reply={opt.id}
              aria-pressed={isActive}
              disabled={saving}
              onClick={() => void handlePickReply(opt.id)}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {error ? (
        <div className="inline-banner inline-banner--error" role="alert">
          {error}
        </div>
      ) : null}

      {pendingReply ? (
        <form className="reply-followup-prompt" onSubmit={(e) => void handleSavePending(e)}>
          <div className="reply-prompt-header">
            <span className="reply-prompt-title">
              Reply: <strong>{formatReplyLabel(pendingReply)}</strong>
            </span>
            <label className="override-check">
              <input
                type="checkbox"
                checked={includeFollowUp}
                onChange={(e) => setIncludeFollowUp(e.target.checked)}
                disabled={saving}
              />
              <span>Create follow-up</span>
            </label>
          </div>

          {includeFollowUp ? (
            <div className="reply-followup-grid">
              <div className="form-field">
                <label className="form-label form-label--subtle">Due date</label>
                <div className="quick-date-row">
                  <input
                    type="date"
                    className="text-input text-input--date tabular-nums"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    required
                    disabled={saving}
                  />
                  <button
                    type="button"
                    className="mini-chip tactile-press"
                    onClick={() => setDueDate(addDaysLocal(1))}
                    disabled={saving}
                  >
                    Tomorrow
                  </button>
                  <button
                    type="button"
                    className="mini-chip tactile-press"
                    onClick={() => setDueDate(addDaysLocal(3))}
                    disabled={saving}
                  >
                    3 days
                  </button>
                  <button
                    type="button"
                    className="mini-chip tactile-press"
                    onClick={() => setDueDate(addDaysLocal(7))}
                    disabled={saving}
                  >
                    Next week
                  </button>
                </div>
              </div>

              <div className="form-field">
                <label className="form-label form-label--subtle">Channel</label>
                <select
                  className="select-input"
                  value={channel}
                  onChange={(e) => setChannel(e.target.value as FollowUpChannel)}
                  disabled={saving}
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
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Follow-up reason"
                  disabled={saving}
                />
              </div>
            </div>
          ) : (
            <p className="detail-empty">No follow-up will be created for this reply.</p>
          )}

          <div className="reply-prompt-actions">
            <button
              type="button"
              className="secondary-button secondary-button--compact tactile-press"
              onClick={() => {
                setPendingReply(null);
                setError(null);
              }}
              disabled={saving}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="forest-button secondary-button--compact tactile-press"
              disabled={saving}
            >
              {saving ? 'Saving...' : includeFollowUp ? 'Save reply & follow-up' : 'Save reply only'}
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
