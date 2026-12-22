import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  bulkSetLeadsExcluded,
  fetchLeadFinderSettings,
  fetchLeads,
  fetchSuggestedCategories,
  searchOpenStreetMapLeads,
  updateLead,
} from '../../data/apiClient';
import type {
  Lead,
  LeadFinderSettings,
  LeadSearchSummary,
  LeadSummary,
  WebsiteStatus,
} from '../../data/types';
import {
  formatFoundDate,
  formatGoogleRating,
  formatLeadWebsiteBadge,
  formatPhoneTypeLabel,
  isOsmOnlyWithoutWebsite,
  listActiveSocialEntries,
  WEBSITE_STATUS_OPTIONS,
} from '../../logic/leadFormatters';
import { formatStageLabel } from '../../logic/pipelineFormatters';
import { ActionButton } from '../components/ActionButton';
import { ManualLeadModal } from '../components/ManualLeadModal';
import { PipelineView } from '../components/PipelineView';
import { SurfaceCard } from '../components/SurfaceCard';
import {
  GlobeGlyph,
  MailGlyph,
  PhoneGlyph,
  PlusGlyph,
  SearchGlyph,
} from '../icons/Icons';

const EMPTY_SUMMARY: LeadSummary = {
  total: 0,
  excluded: 0,
  noWebsite: 0,
  notVerified: 0,
  hasWebsite: 0,
  categories: [],
};

function formatSearchMessage(summary: LeadSearchSummary): string {
  const srcLabel = summary.source || 'OpenStreetMap';
  if (summary.totalFound === 0) {
    return `${srcLabel} returned no ${summary.category.toLowerCase()} listings for ${summary.resolvedArea}. Try a nearby area or a broader category.`;
  }
  const leadWord = summary.totalFound === 1 ? 'result' : 'results';
  const sourceNote = summary.fromCache
    ? `Loaded ${summary.totalFound} cached ${srcLabel} ${leadWord}`
    : `${summary.partial ? 'Partial search: read' : 'Found'} ${summary.totalFound} ${leadWord} from ${srcLabel}`;
  const parts: string[] = [`${summary.leadsAdded} new saved`];
  if ((summary.leadsMerged ?? 0) > 0) {
    parts.push(`${summary.leadsMerged} merged`);
  }
  if ((summary.skippedHasWebsite ?? 0) > 0) {
    parts.push(`${summary.skippedHasWebsite} skipped because they have a website`);
  }
  if (summary.duplicatesSkipped > 0) {
    parts.push(
      `${summary.duplicatesSkipped} duplicate${summary.duplicatesSkipped === 1 ? '' : 's'} skipped`,
    );
  }
  const scopeNote = summary.searchScopeNote ? ` ${summary.searchScopeNote}` : '';
  const warnNote = summary.warningMessage ? ` ${summary.warningMessage}` : '';
  return `${sourceNote} (${parts.join(', ')}).${scopeNote}${warnNote}`;
}

export interface LeadsPageProps {
  syncTick: number;
  onComposeLeads: (leadIds: string[]) => void;
  onOpenLead: (leadId: string) => void;
}

export function LeadsPage({ syncTick, onComposeLeads, onOpenLead }: LeadsPageProps) {
  const [viewMode, setViewMode] = useState<'list' | 'pipeline'>('list');
  const [suggestedCategories, setSuggestedCategories] = useState<string[]>([]);
  const [searchCategory, setSearchCategory] = useState('Restaurant');
  const [searchArea, setSearchArea] = useState('');
  const [sourceId, setSourceId] = useState('openstreetmap');
  const [onlyNoWebsite, setOnlyNoWebsite] = useState(true);
  const [finderSettings, setFinderSettings] = useState<LeadFinderSettings | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchNotice, setSearchNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);

  const [leads, setLeads] = useState<Lead[]>([]);
  const [summary, setSummary] = useState<LeadSummary>(EMPTY_SUMMARY);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [filterText, setFilterText] = useState('');
  const [filterCategory, setFilterCategory] = useState('');
  const [filterStatus, setFilterStatus] = useState<WebsiteStatus | ''>('');
  const [showExcluded, setShowExcluded] = useState(false);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [manualOpen, setManualOpen] = useState(false);
  const [busyAction, setBusyAction] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetchSuggestedCategories(controller.signal)
      .then((cats) => setSuggestedCategories(cats))
      .catch(() => {
        // Optional suggestions fail silently; users can still type categories manually.
      });
    fetchLeadFinderSettings(controller.signal)
      .then((cfg) => setFinderSettings(cfg))
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const loadLeads = useCallback(
    async (signal?: AbortSignal) => {
      setLoadingList(true);
      setListError(null);
      try {
        const result = await fetchLeads(
          {
            q: filterText,
            category: filterCategory,
            websiteStatus: filterStatus,
            includeExcluded: showExcluded,
          },
          signal,
        );
        setLeads(result.leads);
        setSummary(result.summary);
        setSelectedIds((prev) => {
          const validIds = new Set(result.leads.map((item) => item.id));
          const next = new Set<string>();
          for (const id of prev) {
            if (validIds.has(id)) {
              next.add(id);
            }
          }
          return next;
        });
      } catch (err: unknown) {
        if (signal?.aborted) {
          return;
        }
        setListError(err instanceof Error ? err.message : 'Could not load saved leads.');
      } finally {
        if (!signal?.aborted) {
          setLoadingList(false);
        }
      }
    },
    [filterText, filterCategory, filterStatus, showExcluded],
  );

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void loadLeads(controller.signal);
    }, 120);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [loadLeads]);

  useEffect(() => {
    if (syncTick === 0 || searching || manualOpen) {
      return;
    }
    const controller = new AbortController();
    void loadLeads(controller.signal);
    return () => controller.abort();
  }, [syncTick, searching, manualOpen, loadLeads]);

  const allSelected = leads.length > 0 && selectedIds.size === leads.length;
  const hasFilters = Boolean(filterText.trim() || filterCategory || filterStatus || showExcluded);

  const selectedLeads = useMemo(
    () => leads.filter((lead) => selectedIds.has(lead.id)),
    [leads, selectedIds],
  );
  const allSelectedAreExcluded =
    selectedLeads.length > 0 && selectedLeads.every((lead) => lead.excluded);

  const handleSearchSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const category = searchCategory.trim();
    const area = searchArea.trim();
    if (!category || !area) {
      setSearchNotice({
        kind: 'error',
        text: 'Enter both a business category and an area name to search.',
      });
      return;
    }

    setSearching(true);
    setSearchNotice(null);
    try {
      const result = await searchOpenStreetMapLeads({
        category,
        area,
        sourceId,
        onlyNoWebsite,
      });
      setSearchNotice({
        kind: result.partial ? 'error' : 'info',
        text: formatSearchMessage(result),
      });
      await loadLeads();
    } catch (err: unknown) {
      setSearchNotice({
        kind: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Lead search failed. Try again shortly or switch to OpenStreetMap.',
      });
    } finally {
      setSearching(false);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(leads.map((lead) => lead.id)));
    }
  };

  const handleBulkExclude = async (excluded: boolean) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;

    setBusyAction(true);
    setListError(null);
    try {
      await bulkSetLeadsExcluded(ids, excluded);
      setSelectedIds(new Set());
      await loadLeads();
    } catch (err: unknown) {
      setListError(err instanceof Error ? err.message : 'Could not update selected leads.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleSingleExclude = async (lead: Lead) => {
    setBusyAction(true);
    setListError(null);
    try {
      await updateLead(lead.id, { excluded: !lead.excluded });
      await loadLeads();
    } catch (err: unknown) {
      setListError(err instanceof Error ? err.message : 'Could not update lead.');
    } finally {
      setBusyAction(false);
    }
  };

  const clearFilters = () => {
    setFilterText('');
    setFilterCategory('');
    setFilterStatus('');
    setShowExcluded(false);
  };

  return (
    <div className="leads-page">
      <div className="outreach-topbar">
        <div className="outreach-tabs" role="tablist" aria-label="Leads views">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'list'}
            className="outreach-tab tactile-press"
            onClick={() => setViewMode('list')}
          >
            List
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'pipeline'}
            className="outreach-tab tactile-press"
            onClick={() => setViewMode('pipeline')}
          >
            Pipeline
          </button>
        </div>
      </div>

      {viewMode === 'pipeline' ? (
        <PipelineView
          onOpenLead={onOpenLead}
          onSwitchToList={() => setViewMode('list')}
        />
      ) : (
        <>
          <SurfaceCard className="leads-search-card">
        <div className="leads-search-header">
          <div>
            <h2 className="leads-section-title">Find local businesses</h2>
            <p className="leads-section-copy">
              Real data only. Missing fields stay empty and are shown as Not listed. Requests run one at a time and cache locally.
            </p>
          </div>
          <button
            type="button"
            className="secondary-button tactile-press"
            onClick={() => setManualOpen(true)}
          >
            <PlusGlyph size={15} />
            <span>Add manually</span>
          </button>
        </div>

        <form className="leads-search-form" onSubmit={(e) => void handleSearchSubmit(e)}>
          <div className="form-field">
            <label htmlFor="lead-source" className="form-label">Source</label>
            <select
              id="lead-source"
              className="select-input"
              value={sourceId}
              onChange={(e) => setSourceId(e.target.value)}
              disabled={searching}
            >
              <option value="openstreetmap">OpenStreetMap (default)</option>
              <option value="google_maps">
                Google Maps (unofficial){finderSettings && !finderSettings.googleMapsEnabled ? ' [off in Settings]' : ''}
              </option>
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="osm-category" className="form-label">Category</label>
            <input
              id="osm-category"
              type="text"
              list="osm-category-suggestions"
              className="text-input"
              value={searchCategory}
              onChange={(e) => setSearchCategory(e.target.value)}
              placeholder="Restaurant, hotel, cafe, salon, clinic"
              disabled={searching}
            />
            <datalist id="osm-category-suggestions">
              {suggestedCategories.map((cat) => (
                <option key={cat} value={cat} />
              ))}
            </datalist>
          </div>

          <div className="form-field">
            <label htmlFor="osm-area" className="form-label">Area or city</label>
            <input
              id="osm-area"
              type="text"
              className="text-input"
              value={searchArea}
              onChange={(e) => setSearchArea(e.target.value)}
              placeholder="Mysuru, India"
              disabled={searching}
            />
          </div>

          <div className="leads-search-submit">
            <ActionButton
              type="submit"
              label={searching ? 'Searching...' : 'Search'}
              icon={<SearchGlyph size={16} />}
              disabled={searching}
            />
          </div>
        </form>

        <div className="leads-search-options">
          <label className="override-check">
            <input
              type="checkbox"
              checked={onlyNoWebsite}
              onChange={(e) => setOnlyNoWebsite(e.target.checked)}
              disabled={searching}
            />
            <span>Only keep leads with no website</span>
          </label>
          {sourceId === 'openstreetmap' ? (
            <span className="meta-caption">
              OpenStreetMap entries without a website are kept as Not verified and labeled No website listed. Check online before pitching.
            </span>
          ) : finderSettings && !finderSettings.googleMapsEnabled ? (
            <span className="meta-caption">
              Google Maps (unofficial) is turned off. Turn it on in Settings after reading the notice.
            </span>
          ) : (
            <span className="meta-caption">
              Reads up to 30 real listings slowly in Chrome and caches for 24 hours.
            </span>
          )}
        </div>

        {searching ? (
          <div className="inline-banner inline-banner--info" role="status">
            {sourceId === 'google_maps'
              ? 'Searching Google Maps (unofficial) in Chrome. Reading up to 30 listings slowly with pauses.'
              : 'Searching OpenStreetMap. Slow areas can take up to 30 seconds while respecting rate limits.'}
          </div>
        ) : null}

        {!searching && searchNotice ? (
          <div
            className={`inline-banner ${
              searchNotice.kind === 'error' ? 'inline-banner--error' : 'inline-banner--info'
            }`}
            role={searchNotice.kind === 'error' ? 'alert' : 'status'}
          >
            {searchNotice.text}
          </div>
        ) : null}
      </SurfaceCard>

      <section className="leads-list-section" aria-label="Saved leads">
        <div className="leads-filter-bar">
          <div className="filter-search-wrap">
            <SearchGlyph size={15} />
            <input
              type="search"
              className="filter-search-input"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Filter name, address, phone, email"
              aria-label="Filter saved leads"
            />
          </div>

          <select
            className="select-input select-input--compact"
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
            aria-label="Filter by category"
          >
            <option value="">All categories</option>
            {summary.categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="filter-chip tactile-press"
            aria-pressed={filterStatus === 'no_website'}
            onClick={() =>
              setFilterStatus((current) => (current === 'no_website' ? '' : 'no_website'))
            }
          >
            <span>No website</span>
            <span className="filter-chip-count tabular-nums">{summary.noWebsite}</span>
          </button>

          <select
            className="select-input select-input--compact"
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value as WebsiteStatus | '')}
            aria-label="Filter by website status"
          >
            <option value="">All statuses</option>
            {WEBSITE_STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          {summary.excluded > 0 || showExcluded ? (
            <button
              type="button"
              className="filter-chip tactile-press"
              aria-pressed={showExcluded}
              onClick={() => setShowExcluded((current) => !current)}
            >
              <span>Show excluded</span>
              <span className="filter-chip-count tabular-nums">{summary.excluded}</span>
            </button>
          ) : null}

          <span className="leads-count tabular-nums">
            {leads.length} {leads.length === 1 ? 'lead' : 'leads'}
          </span>
        </div>

        {selectedIds.size > 0 ? (
          <div className="leads-bulk-bar" role="region" aria-label="Selected lead actions">
            <span className="tabular-nums">{selectedIds.size} selected</span>
            <div className="leads-bulk-actions">
              {!allSelectedAreExcluded ? (
                <button
                  type="button"
                  className="forest-button secondary-button--compact tactile-press"
                  onClick={() => onComposeLeads(Array.from(selectedIds))}
                  disabled={busyAction}
                >
                  Compose outreach
                </button>
              ) : null}
              <button
                type="button"
                className="secondary-button secondary-button--compact tactile-press"
                onClick={() => void handleBulkExclude(!allSelectedAreExcluded)}
                disabled={busyAction}
              >
                {allSelectedAreExcluded ? 'Restore selected' : 'Exclude selected'}
              </button>
              <button
                type="button"
                className="ghost-button tactile-press"
                onClick={() => setSelectedIds(new Set())}
                disabled={busyAction}
              >
                Clear
              </button>
            </div>
          </div>
        ) : null}

        {listError ? (
          <div className="inline-banner inline-banner--error" role="alert">
            <span>{listError}</span>
            <button
              type="button"
              className="inline-link-button"
              onClick={() => void loadLeads()}
            >
              Try again
            </button>
          </div>
        ) : null}

        <SurfaceCard className="leads-table-card">
          {loadingList && leads.length === 0 ? (
            <div className="leads-state-box" role="status">
              <p className="leads-state-heading">Loading saved leads...</p>
            </div>
          ) : leads.length === 0 ? (
            <div className="leads-state-box">
              {filterStatus === 'no_website' && summary.notVerified > 0 ? (
                <>
                  <p className="leads-state-heading">No leads marked No website yet</p>
                  <p className="leads-state-copy">
                    {summary.notVerified} saved {summary.notVerified === 1 ? 'lead is' : 'leads are'} marked Not verified because OpenStreetMap did not list a website. Review them and update their status.
                  </p>
                  <button
                    type="button"
                    className="secondary-button tactile-press"
                    onClick={() => setFilterStatus('not_verified')}
                  >
                    View Not verified ({summary.notVerified})
                  </button>
                </>
              ) : hasFilters ? (
                <>
                  <p className="leads-state-heading">No leads match these filters</p>
                  <p className="leads-state-copy">
                    Try another search term, category, or website status.
                  </p>
                  <button
                    type="button"
                    className="secondary-button tactile-press"
                    onClick={clearFilters}
                  >
                    Clear filters
                  </button>
                </>
              ) : (
                <>
                  <p className="leads-state-heading">No leads saved yet</p>
                  <p className="leads-state-copy">
                    Search OpenStreetMap above with a category and area, or add a business by hand.
                  </p>
                </>
              )}
            </div>
          ) : (
            <div className="leads-list">
              <div className="leads-list-header">
                <label className="checkbox-wrap" aria-label="Select all visible leads">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={toggleSelectAll}
                  />
                </label>
                <span>Business</span>
                <span className="leads-col-contacts">Contacts</span>
                <span className="leads-col-status">Website</span>
                <span className="leads-col-actions">Actions</span>
              </div>

              {leads.map((lead) => {
                const isSelected = selectedIds.has(lead.id);
                const socialEntries = listActiveSocialEntries(lead.socialLinks);
                const hasPhone = Boolean(lead.phone || lead.whatsapp);
                const hasEmail = Boolean(lead.email);
                const hasWebsite = Boolean(lead.website);
                const ratingText = formatGoogleRating(lead.rating, lead.reviewCount);
                const osmNoSite = isOsmOnlyWithoutWebsite(lead);

                return (
                  <div
                    key={lead.id}
                    className="lead-row"
                    data-selected={isSelected ? 'true' : 'false'}
                    data-excluded={lead.excluded ? 'true' : 'false'}
                  >
                    <label className="checkbox-wrap" aria-label={`Select ${lead.name}`}>
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelect(lead.id)}
                      />
                    </label>

                    <div className="lead-primary">
                      <button
                        type="button"
                        className="lead-name-button"
                        onClick={() => onOpenLead(lead.id)}
                      >
                        {lead.name}
                      </button>
                      <div className="lead-subline">
                        <span className="stage-badge stage-badge--mini" data-stage={lead.stage}>
                          {formatStageLabel(lead.stage)}
                        </span>
                        <span>{lead.category}</span>
                        {lead.address || lead.area ? (
                          <span>{lead.address ?? lead.area}</span>
                        ) : null}
                        {ratingText ? (
                          <span className="tabular-nums">Rating on Google: {ratingText}</span>
                        ) : null}
                        {lead.excluded ? <span className="meta-tag">Excluded</span> : null}
                      </div>
                    </div>

                    <div className="lead-contacts">
                      {hasPhone ? (
                        <span className="contact-tag tabular-nums" title={lead.phone ?? lead.whatsapp ?? undefined}>
                          <PhoneGlyph size={12} />
                          <span>{lead.phone ?? lead.whatsapp}</span>
                          {lead.phoneType !== 'unknown' ? (
                            <span className="lead-phone-kind">
                              ({lead.phoneType === 'mobile' ? 'mobile' : 'landline'})
                            </span>
                          ) : null}
                        </span>
                      ) : null}
                      {hasEmail ? (
                        <span className="contact-tag" title={lead.email ?? undefined}>
                          <MailGlyph size={12} />
                          <span>{lead.email}</span>
                        </span>
                      ) : null}
                      {hasWebsite ? (
                        <span className="contact-tag" title={lead.website ?? undefined}>
                          <GlobeGlyph size={12} />
                          <span>Website listed</span>
                        </span>
                      ) : null}
                      {socialEntries.map((entry) => (
                        <span className="social-pill" key={entry.key} title={entry.label}>
                          {entry.short}
                        </span>
                      ))}
                      {!hasPhone && !hasEmail && !hasWebsite && socialEntries.length === 0 ? (
                        <span className="lead-no-contact">Not listed</span>
                      ) : null}
                    </div>

                    <div className="lead-status-cell">
                      <span className="status-pill" data-status={lead.websiteStatus}>
                        {formatLeadWebsiteBadge(lead)}
                      </span>
                      {osmNoSite ? (
                        <span className="lead-date" title="OpenStreetMap may omit real websites.">
                          Check online first
                        </span>
                      ) : (
                        <span className="lead-date tabular-nums">{formatFoundDate(lead.foundAt)}</span>
                      )}
                      {lead.phoneType === 'mobile' ? (
                        <span className="lead-date">{formatPhoneTypeLabel(lead.phoneType)}</span>
                      ) : null}
                    </div>

                    <div className="lead-actions">
                      <button
                        type="button"
                        className="ghost-button tactile-press"
                        onClick={() => onOpenLead(lead.id)}
                      >
                        Open
                      </button>
                      <button
                        type="button"
                        className="ghost-button tactile-press"
                        onClick={() => void handleSingleExclude(lead)}
                        disabled={busyAction}
                      >
                        {lead.excluded ? 'Restore' : 'Exclude'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </SurfaceCard>
      </section>
      </>
      )}

      <ManualLeadModal
        open={manualOpen}
        suggestedCategories={suggestedCategories}
        onClose={() => setManualOpen(false)}
        onCreated={(lead) => {
          setSearchNotice({
            kind: 'info',
            text: `Saved "${lead.name}" manually to your local database.`,
          });
          void loadLeads();
        }}
      />
    </div>
  );
}
