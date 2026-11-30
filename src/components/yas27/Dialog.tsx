import React, { useEffect, useId } from 'react';
import './SlotDialog.css';

interface DialogProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  onClose: () => void;
  wide?: boolean;
  children: React.ReactNode;
}

/** The page's modal: closes on Escape, the × and a click outside it. */
const Dialog: React.FC<DialogProps> = ({ title, subtitle, onClose, wide = false, children }) => {
  const titleId = useId();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="yas-dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`yas-dialog${wide ? ' is-wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="yas-dialog-head">
          <h2 id={titleId}>
            {title}
            {subtitle && <span className="yas-dialog-slot">{subtitle}</span>}
          </h2>
          <button type="button" className="yas-dialog-close" onClick={onClose} aria-label="Close">×</button>
        </div>
        {children}
      </div>
    </div>
  );
};

export default Dialog;
