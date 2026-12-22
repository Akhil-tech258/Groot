import { useCallback, useEffect, useState } from 'react';
import { fetchPipeline, updateLeadStage } from '../../data/apiClient';
import type { LeadStage, PipelineOverview } from '../../data/types';
import {
  formatDueDate,
  formatReplyLabel,
  formatStageLabel,
  PIPELINE_STAGES,
} from '../../logic/pipelineFormatters';
import { ActionButton } from './ActionButton';
import { SurfaceCard } from './SurfaceCard';

export interface PipelineViewProps {
  onOpenLead: (leadId: string) => void;
  onSwitchToList: () => void;
}

export function PipelineView({ onOpenLead, onSwitchToList }: PipelineViewProps) {
  const [stageFilter, setStageFilter] = useState<LeadStage | ''>('');
  const [data, setData] = useState<PipelineOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetchPipeline(stageFilter, signal);
        setData(res);
      } catch (err: unknown) {
        if (signal?.aborted) return;
        setError(err instanceof Error ? err.message : 'Could not load pipeline.');
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [stageFilter],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const handleStageChange = async (leadId: string, nextStage: LeadStage) => {
    setBusyId(leadId);
    setError(null);
    try {
      await updateLeadStage(leadId, nextStage);
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not update stage.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="pipeline-view">
      <div className="pipeline-header-bar">
        <div className="pipeline-filter-row" role="group" aria-label="Filter pipeline by stage">
          <button
            type="button"
            className="filter-chip tactile-press"
            aria-pressed={stageFilter === ''}
            onClick={() => setStageFilter('')}
          >
            <span>All</span>
            <span className="filter-chip-count tabular-nums">{data?.total ?? 0}</span>
          </button>

          {PIPELINE_STAGES.map((stage) => (
            <button
              key={stage.id}
              type="button"
              className="filter-chip tactile-press"
              data-stage-chip={stage.id}
              aria-pressed={stageFilter === stage.id}
              onClick={() =>
                setStageFilter((curr) => (curr === stage.id ? '' : stage.id))
              }
            >
              <span>{stage.label}</span>
              <span className="filter-chip-count tabular-nums">
                {data?.counts[stage.id] ?? 0}
              </span>
            </button>
          ))}
        </div>

        <ActionButton
          label="Find leads"
          onClick={onSwitchToList}
          className="action-button--compact"
        />
      </div>

      {error ? (
        <div className="inline-banner inline-banner--error" role="alert">
          <span>{error}</span>
          <button type="button" className="inline-link-button" onClick={() => void load()}>
            Try again
          </button>
        </div>
      ) : null}

      {loading && !data ? (
        <SurfaceCard>
          <p className="leads-state-heading" role="status">Loading pipeline...</p>
        </SurfaceCard>
      ) : !data || data.total === 0 ? (
        <SurfaceCard>
          <div className="leads-state-box">
            <h2 className="leads-state-heading">No leads in pipeline yet</h2>
            <p className="leads-state-copy">
              Add or search for local businesses on the List tab to start tracking stages.
            </p>
          </div>
        </SurfaceCard>
      ) : (
        <div className="pipeline-groups">
          {data.groups.map((group) => {
            const isInterested = group.stage === 'interested';
            if (group.count === 0 && !stageFilter) {
              return null;
            }
            return (
              <SurfaceCard
                key={group.stage}
                className={
                  isInterested
                    ? 'pipeline-group-card pipeline-group-card--interested'
                    : 'pipeline-group-card'
                }
              >
                <div className="pipeline-group-header">
                  <div className="pipeline-group-title-row">
                    <span className="stage-badge" data-stage={group.stage}>
                      {formatStageLabel(group.stage)}
                    </span>
                    <span className="pipeline-group-count tabular-nums">
                      {group.count} {group.count === 1 ? 'lead' : 'leads'}
                    </span>
                  </div>
                </div>

                {group.leads.length === 0 ? (
                  <p className="pipeline-group-empty">No leads in {formatStageLabel(group.stage)}.</p>
                ) : (
                  <div className="pipeline-rows">
                    {group.leads.map((lead) => (
                      <div key={lead.id} className="pipeline-lead-row">
                        <div className="lead-primary">
                          <button
                            type="button"
                            className="lead-name-button"
                            onClick={() => onOpenLead(lead.id)}
                          >
                            {lead.name}
                          </button>
                          <div className="lead-subline">
                            <span>{lead.category}</span>
                            {lead.area ? <span>{lead.area}</span> : null}
                            {lead.latestReply ? (
                              <span className="meta-tag">{formatReplyLabel(lead.latestReply)}</span>
                            ) : null}
                            {lead.nextFollowUpDate ? (
                              <span className="tabular-nums">
                                Next: {formatDueDate(lead.nextFollowUpDate)}
                              </span>
                            ) : null}
                          </div>
                        </div>

                        <div className="pipeline-row-actions">
                          <select
                            className="select-input select-input--compact"
                            aria-label={`Change stage for ${lead.name}`}
                            value={lead.stage}
                            disabled={busyId === lead.id}
                            onChange={(e) =>
                              void handleStageChange(lead.id, e.target.value as LeadStage)
                            }
                          >
                            {PIPELINE_STAGES.map((stage) => (
                              <option key={stage.id} value={stage.id}>
                                {stage.label}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="ghost-button tactile-press"
                            onClick={() => onOpenLead(lead.id)}
                          >
                            Open
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </SurfaceCard>
            );
          })}
        </div>
      )}
    </div>
  );
}
