import React from 'react';
import Dialog from './Dialog';
import type { EveningItem } from './timetableData';

interface EveningPopupProps {
  item: EveningItem;
  /** Overrides the item's own time, for lunch. */
  time?: string;
  onClose: () => void;
  /** Admins only. */
  onEdit?: () => void;
}

/** Lunch or one part of the evening after the day: when, where, and what it is. */
const EveningPopup: React.FC<EveningPopupProps> = ({ item, time, onClose, onEdit }) => (
  <Dialog title={item.title} subtitle={time || item.time || 'time TBC'} onClose={onClose}>
    <div className="yas-event-info">
      {item.place && (
        <p>
          At{' '}
          {item.placeUrl ? (
            <a
              href={item.placeUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => window.umami?.track('yas27-evening-place', { item: item.id })}
            >
              {item.place} ↗
            </a>
          ) : (
            item.place
          )}
        </p>
      )}
      {!item.place && item.placeUrl && (
        <p>
          <a href={item.placeUrl} target="_blank" rel="noopener noreferrer">Where it is ↗</a>
        </p>
      )}

      {item.description ? (
        <p className="yas-event-description">{item.description}</p>
      ) : (
        <p className="yas-form-note">Details TBC.</p>
      )}
    </div>

    {onEdit && (
      <div className="yas-form-actions">
        <button type="button" className="yas-btn is-primary" onClick={onEdit}>edit details</button>
      </div>
    )}
  </Dialog>
);

export default EveningPopup;
