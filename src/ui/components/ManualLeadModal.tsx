import { useEffect, useState, type FormEvent } from 'react';
import { createManualLead } from '../../data/apiClient';
import type { Lead, LeadDraftInput } from '../../data/types';
import { CloseGlyph } from '../icons/Icons';
import { createEmptyLeadDraft, LeadFormFields } from './LeadFormFields';

export interface ManualLeadModalProps {
  open: boolean;
  suggestedCategories: string[];
  onClose: () => void;
  onCreated: (lead: Lead) => void;
}

export function ManualLeadModal({
  open,
  suggestedCategories,
  onClose,
  onCreated,
}: ManualLeadModalProps) {
  const [draft, setDraft] = useState<LeadDraftInput>(() => createEmptyLeadDraft());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setDraft(createEmptyLeadDraft());
      setError(null);
    }
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saving) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, saving]);

  if (!open) {
    return null;
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    if (!draft.name.trim() || !draft.category.trim()) {
      setError('Business name and category are required.');
      return;
    }

    setSaving(true);
    try {
      const created = await createManualLead({
        ...draft,
        name: draft.name.trim(),
        category: draft.category.trim(),
      });
      onCreated(created);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not save lead.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="overlay-backdrop" role="presentation" onMouseDown={(e) => {
      if (e.target === e.currentTarget && !saving) {
        onClose();
      }
    }}>
      <div
        className="modal-sheet page-enter"
        role="dialog"
        aria-modal="true"
        aria-labelledby="manual-lead-title"
      >
        <div className="sheet-header">
          <div>
            <h2 id="manual-lead-title" className="sheet-title">Add lead manually</h2>
            <p className="sheet-subtitle">Saved directly to your local SQLite database.</p>
          </div>
          <button
            type="button"
            className="icon-button tactile-press"
            aria-label="Close modal"
            onClick={onClose}
            disabled={saving}
          >
            <CloseGlyph size={17} />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="sheet-body-form">
          <div className="sheet-scroll">
            {error ? (
              <div className="inline-banner inline-banner--error" role="alert">
                {error}
              </div>
            ) : null}

            <LeadFormFields
              value={draft}
              onChange={setDraft}
              idPrefix="manual-lead"
              suggestedCategories={suggestedCategories}
              disabled={saving}
            />
          </div>

          <div className="sheet-footer">
            <button
              type="button"
              className="secondary-button tactile-press"
              onClick={onClose}
              disabled={saving}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="forest-button tactile-press"
              disabled={saving}
            >
              {saving ? 'Saving...' : 'Save lead'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
