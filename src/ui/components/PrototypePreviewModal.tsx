import { useEffect } from 'react';

export interface PrototypePreviewModalProps {
  title: string;
  html: string;
  onClose: () => void;
}

export function PrototypePreviewModal({
  title,
  html,
  onClose,
}: PrototypePreviewModalProps) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className="proto-modal-scrim"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="proto-modal-card proto-modal-card--wide"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="outreach-pane-header">
          <div>
            <h2 className="outreach-pane-title">{title}</h2>
            <p className="leads-section-copy">
              Saved snapshot rendered locally inside an isolated preview frame.
            </p>
          </div>
          <button
            type="button"
            className="secondary-button secondary-button--compact tactile-press"
            onClick={onClose}
          >
            Close
          </button>
        </div>
        <iframe
          className="proto-modal-iframe"
          title={title}
          srcDoc={html}
          sandbox="allow-scripts"
        />
      </div>
    </div>
  );
}
