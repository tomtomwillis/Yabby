import React from 'react';
import { Link } from 'react-router-dom';
import UsernameLink from '../basic/UsernameLink';
import Dialog from './Dialog';
import { lengthLabel, roomLabel, timeRange, type TimetableEvent } from './timetableData';

interface EventPopupProps {
  event: TimetableEvent;
  onClose: () => void;
  /** Admins only. */
  onEdit?: () => void;
  onRemove?: () => void;
}

/** What an event on the timetable is, opened by clicking it. Everything here
 *  is already in the timetable document, so opening it costs no read. */
const EventPopup: React.FC<EventPopupProps> = ({ event, onClose, onEdit, onRemove }) => (
  <Dialog
    title={event.title}
    subtitle={`${timeRange(event)} · ${lengthLabel(event.minutes)} · ${roomLabel(event.room)}`}
    onClose={onClose}
  >
    <div className="yas-event-info">
      {event.hosts.length > 0 && (
        <p className="yas-event-hosts">
          Hosted by{' '}
          {event.hosts.map((h, i) => (
            <React.Fragment key={h.id}>
              {i > 0 && (i === event.hosts.length - 1 ? ' & ' : ', ')}
              <UsernameLink userId={h.id} username={h.name} />
            </React.Fragment>
          ))}
        </p>
      )}

      {event.description ? (
        <p className="yas-event-description">{event.description}</p>
      ) : (
        <p className="yas-form-note">More details soon.</p>
      )}

      {event.docUrl && (
        <p>
          <a href={event.docUrl} target="_blank" rel="noopener noreferrer">
            Read more ↗
          </a>
        </p>
      )}

      {event.postId && (
        <p className="yas-form-note">
          <Link to="/yas27?tab=board" onClick={onClose}>Discuss it on the YAS27 board</Link>
        </p>
      )}
    </div>

    {(onEdit || onRemove) && (
      <div className="yas-form-actions">
        {onRemove && <button type="button" className="yas-btn" onClick={onRemove}>remove</button>}
        {onEdit && <button type="button" className="yas-btn is-primary" onClick={onEdit}>edit details</button>}
      </div>
    )}
  </Dialog>
);

export default EventPopup;
