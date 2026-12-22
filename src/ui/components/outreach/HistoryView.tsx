import { useMemo, useState } from 'react';
import type { MessageChannel, OutreachMessage } from '../../../data/types';
import {
  formatChannelLabel,
  formatDateTime,
  formatMessageStateLabel,
  getMessageStateKey,
} from '../../../logic/outreachFormatters';
import { formatReplyLabel } from '../../../logic/pipelineFormatters';
import { ActionButton } from '../ActionButton';
import { ReplyControls } from '../ReplyControls';
import { SurfaceCard } from '../SurfaceCard';

export interface HistoryViewProps {
  messages: OutreachMessage[];
  onOpenCompose: () => void;
  onRefresh: () => Promise<void>;
  onOpenLead: (leadId: string) => void;
  onNotice: (notice: { kind: 'info' | 'error'; text: string } | null) => void;
}

export function HistoryView({
  messages,
  onOpenCompose,
  onRefresh,
  onOpenLead,
  onNotice,
}: HistoryViewProps) {
  const [channelFilter, setChannelFilter] = useState<MessageChannel | ''>('');
  const [query, setQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return messages.filter((msg) => {
      if (channelFilter && msg.channel !== channelFilter) return false;
      if (!q) return true;
      return (
        msg.leadName.toLowerCase().includes(q) ||
        msg.recipient.toLowerCase().includes(q) ||
        msg.body.toLowerCase().includes(q) ||
        (msg.subject ?? '').toLowerCase().includes(q)
      );
    });
  }, [messages, channelFilter, query]);

  return (
    <div className="compose-layout">
      <div className="leads-filter-bar">
        <input
          type="search"
          className="text-input text-input--compact history-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter by lead, recipient, or text"
          aria-label="Filter message history"
        />
        <select
          className="select-input select-input--compact"
          value={channelFilter}
          onChange={(e) => setChannelFilter(e.target.value as MessageChannel | '')}
          aria-label="Filter history by channel"
        >
          <option value="">All channels</option>
          <option value="whatsapp">WhatsApp</option>
          <option value="email">Email</option>
        </select>
        <span className="leads-count tabular-nums">
          {filtered.length} {filtered.length === 1 ? 'message' : 'messages'}
        </span>
        <ActionButton
          label="Compose"
          onClick={onOpenCompose}
          className="action-button--compact"
        />
      </div>

      <SurfaceCard className="leads-table-card">
        {filtered.length === 0 ? (
          <div className="leads-state-box">
            <p className="leads-state-heading">No message history yet</p>
            <p className="leads-state-copy">
              Drafted, approved, and sent messages will appear here with timestamps.
            </p>
          </div>
        ) : (
          <div className="history-list">
            {filtered.map((msg) => {
              const expanded = expandedId === msg.id;
              return (
                <article key={msg.id} className="history-row">
                  <button
                    type="button"
                    className="history-summary-btn"
                    aria-expanded={expanded}
                    onClick={() => setExpandedId((prev) => (prev === msg.id ? null : msg.id))}
                  >
                    <div className="history-main">
                      <div className="history-title-line">
                        <span className="history-lead">{msg.leadName}</span>
                        <span className="channel-badge" data-channel={msg.channel}>
                          {formatChannelLabel(msg.channel)}
                        </span>
                        <span className="msg-state-pill" data-state={getMessageStateKey(msg)}>
                          {formatMessageStateLabel(msg)}
                        </span>
                        {msg.latestReply ? (
                          <span className="meta-tag">{formatReplyLabel(msg.latestReply)}</span>
                        ) : null}
                      </div>
                      <span className="history-recipient tabular-nums">{msg.recipient}</span>
                    </div>

                    <div className="history-times tabular-nums">
                      <span>Approved: {formatDateTime(msg.approvedAt)}</span>
                      <span>Sent: {formatDateTime(msg.sentAt)}</span>
                    </div>
                  </button>

                  {expanded ? (
                    <div className="history-body">
                      {msg.subject ? (
                        <p className="preview-subject">
                          <strong>Subject:</strong> {msg.subject}
                        </p>
                      ) : null}
                      <p className="review-body-text">{msg.body}</p>
                      <div className="history-meta-actions">
                        <button
                          type="button"
                          className="ghost-button tactile-press"
                          onClick={() => onOpenLead(msg.leadId)}
                        >
                          Open lead page
                        </button>
                      </div>
                      {msg.deliveryStatus === 'sent' ? (
                        <ReplyControls
                          leadId={msg.leadId}
                          messageId={msg.id}
                          messageChannel={msg.channel}
                          currentReply={msg.latestReply}
                          compact
                          onRecorded={async ({ replyType, createdFollowUpId }) => {
                            onNotice({
                              kind: 'info',
                              text: `Recorded reply "${formatReplyLabel(replyType)}" for ${msg.leadName}${
                                createdFollowUpId ? ' and created a follow-up.' : '.'
                              }`,
                            });
                            await onRefresh();
                          }}
                        />
                      ) : null}
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
      </SurfaceCard>
    </div>
  );
}
