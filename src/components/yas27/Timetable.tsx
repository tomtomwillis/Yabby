import React from 'react';
import type { PitchRoom } from '../../api/areas/boards';
import {
  DAY_END,
  DAY_START,
  QUARTER,
  QUARTERS,
  ROOMS,
  eventAt,
  roomLabel,
  timeRange,
  toMinutes,
  toTime,
  type TimetableEvent,
} from './timetableData';
import './Timetable.css';

interface TimetableProps {
  events: TimetableEvent[];
  loading: boolean;
  /** A free quarter hour was picked. */
  onPick: (start: string, room: PitchRoom) => void;
  /** An event was clicked, to show what it is. */
  onSelect: (event: TimetableEvent) => void;
}

/* Rows are labelled every half hour, but the grid underneath runs in quarter
   hours, since a pitch may be any multiple of fifteen minutes long. Each free
   quarter is its own button; the one on the half hour carries the rule. */
const Timetable: React.FC<TimetableProps> = ({ events, loading, onPick, onSelect }) => {
  const quarterRow = (minute: number) => 2 + (minute - DAY_START) / QUARTER;

  const cells: React.ReactNode[] = [];

  for (let q = 0; q < QUARTERS; q += 2) {
    const minute = DAY_START + q * QUARTER;
    cells.push(
      <div key={`t${q}`} className="yas-tt-time" style={{ gridRow: `${quarterRow(minute)} / span 2` }}>
        {toTime(minute)}
      </div>,
    );
  }

  ROOMS.forEach((room, ri) => {
    const column = ri + 2;
    for (let q = 0; q < QUARTERS; q += 1) {
      const minute = DAY_START + q * QUARTER;
      if (eventAt(events, room.id, minute)) continue;
      const time = toTime(minute);
      cells.push(
        <button
          key={`${room.id}${q}`}
          type="button"
          className={`yas-tt-free${q % 2 ? ' is-quarter' : ''}`}
          style={{ gridRow: quarterRow(minute), gridColumn: column }}
          onClick={() => onPick(time, room.id)}
          disabled={loading}
          aria-label={`Pitch an event in the ${room.label.toLowerCase()} at ${time}`}
        >
          <span className="yas-tt-free-hint" aria-hidden="true">+ pitch {time}</span>
        </button>,
      );
    }
  });

  for (const event of events) {
    const column = event.room === 'both' ? '2 / 4' : ROOMS.findIndex((r) => r.id === event.room) + 2;
    cells.push(
      <button
        key={event.id}
        type="button"
        className={`yas-tt-event${event.room === 'both' ? ' is-both' : ''}`}
        style={{ gridRow: `${quarterRow(toMinutes(event.start))} / span ${event.minutes / QUARTER}`, gridColumn: column }}
        onClick={() => onSelect(event)}
        aria-label={`${event.title}, ${timeRange(event)}, ${roomLabel(event.room).toLowerCase()}. Show details`}
      >
        <span className="yas-tt-event-time">{timeRange(event)}{event.room === 'both' ? ' · both rooms' : ''}</span>
        <span className="yas-tt-event-title">{event.title}</span>
        {event.hosts.length > 0 && (
          <span className="yas-tt-event-hosts">{event.hosts.map((h) => h.name).join(', ')}</span>
        )}
      </button>,
    );
  }

  return (
    <div className="yas-tt" aria-busy={loading}>
      <div className="yas-tt-head yas-tt-head--time">time</div>
      {ROOMS.map((room, ri) => (
        <div key={room.id} className="yas-tt-head" style={{ gridColumn: ri + 2 }}>
          {room.label}
        </div>
      ))}
      {cells}
      <div className="yas-tt-end" style={{ gridRow: QUARTERS + 2 }}>
        <span>{toTime(DAY_END)}</span>
        <span>end</span>
      </div>
    </div>
  );
};

export default Timetable;
