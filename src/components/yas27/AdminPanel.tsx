import React, { useEffect, useState } from 'react';
import { deletePost, listPitches, type Pitch } from '../../api/areas/boards';
import { loadMembers, type Named } from '../basic/tagging/tagSources';
import { sanitizeText } from '../../utils/sanitise';
import UsernameLink from '../basic/UsernameLink';
import Dialog from './Dialog';
import type { EventDraft } from './EventEditor';
import {
  LUNCH_START,
  ROOMS,
  START_TIMES,
  firstFit,
  lengthLabel,
  loadTimetable,
  pitchDescription,
  roomLabel,
  saveTimetable,
  timeRange,
  toMinutes,
  toTime,
  type EveningItem,
  type TimetableEvent,
} from './timetableData';

interface PitchRow {
  postId: string;
  pitch: Pitch;
  author: Named;
  text: string;
}

interface AdminPanelProps {
  events: TimetableEvent[];
  evening: EveningItem[];
  lunch: EveningItem;
  onEditEvening: (item: EveningItem) => void;
  onClose: () => void;
  onEdit: (draft: EventDraft, note?: string) => void;
  onRemove: (event: TimetableEvent) => void;
  /** A pitch went straight onto the timetable. */
  onAccepted: (events: TimetableEvent[]) => void;
  /** A pitch's thread was deleted, so the board should reload. */
  onDeleted: () => void;
}

/** Admin: every pitch, accepted or not, and everything on the day. Accept
 *  places a pitch as it was asked for; edit opens the editor filled from it
 *  first. Nothing is written to the pitch itself, so whether it is on the day
 *  is read off the timetable. */
const AdminPanel: React.FC<AdminPanelProps> = ({ events, evening, lunch, onEditEvening, onClose, onEdit, onRemove, onAccepted, onDeleted }) => {
  const [pitches, setPitches] = useState<PitchRow[] | null>(null);
  const [members, setMembers] = useState<Named[]>([]);
  const [failed, setFailed] = useState('');
  const [accepting, setAccepting] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    Promise.all([listPitches(), loadMembers().catch(() => [] as Named[])])
      .then(([docs, people]) => {
        if (!live) return;
        setMembers(people);
        setPitches(
          docs
            .filter((d) => d.data.pitch)
            .map((d) => ({
              postId: d.id,
              pitch: d.data.pitch as Pitch,
              author: { id: String(d.data.userId), name: String(d.data.username || 'someone') },
              text: String(d.data.text ?? ''),
            })),
        );
      })
      .catch((err) => {
        console.error('Loading pitches failed:', err);
        if (live) setFailed((err as { code?: string }).code ?? 'unknown error');
      });
    return () => {
      live = false;
    };
  }, []);

  const placed = new Map(events.filter((e) => e.postId).map((e) => [e.postId, e]));

  const draftFor = ({ postId, pitch, author, text }: PitchRow): EventDraft => {
    const named = new Map(members.map((m) => [m.id, m]));
    return {
      title: pitch.title,
      start: START_TIMES.includes(pitch.start) ? pitch.start : START_TIMES[0],
      room: pitch.room === 'any' ? ROOMS[0].id : pitch.room,
      minutes: pitch.minutes,
      hosts: [author, ...pitch.hosts.filter((h) => h !== author.id).map((h) => named.get(h) ?? { id: h, name: 'member' })],
      description: pitchDescription(text),
      docUrl: pitch.docUrl?.replace(/%28/g, '(').replace(/%29/g, ')'),
      postId,
    };
  };

  /** Straight onto the day at the time and room asked for, or the earliest
   *  that fits where it said 'any'. Read fresh, so a slot just taken by
   *  another admin is noticed; with no slot free, the editor opens instead. */
  const accept = async (row: PitchRow) => {
    setError('');
    setAccepting(row.postId);
    try {
      const fresh = await loadTimetable();
      const slot = firstFit(fresh, row.pitch.start, row.pitch.room, row.pitch.minutes);
      const draft = draftFor(row);
      if (!slot) {
        setAccepting(null);
        onEdit(draft, 'Its requested slot is taken — pick another.');
        return;
      }
      const event: TimetableEvent = {
        id: crypto.randomUUID(),
        title: sanitizeText(draft.title ?? '').trim() || 'Untitled',
        start: slot.start,
        room: slot.room,
        minutes: row.pitch.minutes,
        hosts: (draft.hosts ?? []).map((h) => ({ id: h.id, name: sanitizeText(h.name) })),
        postId: row.postId,
      };
      if (draft.description) event.description = sanitizeText(draft.description);
      if (draft.docUrl?.startsWith('https://')) event.docUrl = draft.docUrl;
      const next = [...fresh, event];
      await saveTimetable(next);
      window.umami?.track('yas27-pitch-accept', { room: slot.room, minutes: event.minutes });
      onAccepted(next);
    } catch (err) {
      console.error('Accepting the pitch failed:', err);
      setError("Couldn't accept that pitch. Please try again.");
    } finally {
      setAccepting(null);
    }
  };

  /** Removes the pitch's board thread, replies included. Only offered for
   *  pitches not on the timetable, so no event is left pointing at a dead post. */
  const deletePitch = async (row: PitchRow) => {
    if (!window.confirm(`Delete the pitch "${row.pitch.title}" and its replies? This cannot be undone.`)) return;
    setError('');
    setDeleting(row.postId);
    try {
      await deletePost('yas27Messages', row.postId);
      setPitches((rows) => rows?.filter((r) => r.postId !== row.postId) ?? null);
      onDeleted();
      window.umami?.track('yas27-pitch-delete');
    } catch (err) {
      console.error('Deleting the pitch failed:', err);
      setError("Couldn't delete that pitch. Please try again.");
    } finally {
      setDeleting(null);
    }
  };

  const sorted = [...events].sort((a, b) => toMinutes(a.start) - toMinutes(b.start) || a.room.localeCompare(b.room));

  return (
    <Dialog title="Admin panel" subtitle="pitches & the timetable" onClose={onClose} wide>
      <div className="yas-admin">
        <div className="yas-admin-top">
          <button type="button" className="yas-btn is-primary" onClick={() => onEdit({ start: START_TIMES[0], room: ROOMS[0].id })}>
            + add an event
          </button>
        </div>

        <h3 className="yas-admin-heading">Pitches</h3>
        {failed && (
          <p className="yas-form-note is-warn">
            Couldn't load the pitches ({failed}).
            {failed === 'permission-denied' && ' The YAS27 rules may not be deployed to this Firebase project yet.'}
          </p>
        )}
        {error && <p className="yas-form-note is-warn" role="alert">{error}</p>}
        {!failed && !pitches && <p className="yas-form-note">Loading pitches…</p>}
        {pitches?.length === 0 && <p className="yas-form-note">No pitches yet.</p>}
        {pitches && pitches.length > 0 && (
          <ul className="yas-admin-list">
            {pitches.map((row) => {
              const event = placed.get(row.postId);
              return (
                <li key={row.postId}>
                  <div className="yas-admin-item">
                    <span className="yas-admin-title">{row.pitch.title}</span>
                    <span className="yas-admin-meta">
                      <UsernameLink userId={row.author.id} username={row.author.name} /> · {row.pitch.start === 'any' ? 'any time' : row.pitch.start} · {roomLabel(row.pitch.room)} · {lengthLabel(row.pitch.minutes)}
                    </span>
                  </div>
                  {event ? (
                    <button type="button" className="yas-btn" onClick={() => onEdit(event)}>
                      on timetable · edit
                    </button>
                  ) : (
                    <div className="yas-admin-actions">
                      <button type="button" className="yas-btn" onClick={() => void deletePitch(row)} disabled={!!accepting || deleting === row.postId}>
                        {deleting === row.postId ? 'deleting…' : 'delete'}
                      </button>
                      <button type="button" className="yas-btn" onClick={() => onEdit(draftFor(row))} disabled={!!accepting}>
                        edit
                      </button>
                      <button type="button" className="yas-btn is-primary" onClick={() => void accept(row)} disabled={!!accepting}>
                        {accepting === row.postId ? 'accepting…' : 'accept'}
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        <h3 className="yas-admin-heading">On the timetable</h3>
        {sorted.length === 0 ? (
          <p className="yas-form-note">Nothing placed yet.</p>
        ) : (
          <ul className="yas-admin-list">
            {sorted.map((event) => (
              <li key={event.id}>
                <div className="yas-admin-item">
                  <span className="yas-admin-title">{event.title}</span>
                  <span className="yas-admin-meta">{timeRange(event)} · {roomLabel(event.room)}</span>
                </div>
                <div className="yas-admin-actions">
                  <button type="button" className="yas-btn" onClick={() => onRemove(event)}>remove</button>
                  <button type="button" className="yas-btn" onClick={() => onEdit(event)}>edit</button>
                </div>
              </li>
            ))}
          </ul>
        )}

        <h3 className="yas-admin-heading">Lunch & after the day</h3>
        <ul className="yas-admin-list">
          <li>
            <div className="yas-admin-item">
              <span className="yas-admin-title">{lunch.title}</span>
              <span className="yas-admin-meta">
                {toTime(LUNCH_START)} · {lunch.place || 'no location'}{lunch.placeUrl ? ' (linked)' : ''}
              </span>
            </div>
            <button type="button" className="yas-btn" onClick={() => onEditEvening(lunch)}>edit</button>
          </li>
          {evening.map((item) => (
            <li key={item.id}>
              <div className="yas-admin-item">
                <span className="yas-admin-title">{item.title}</span>
                <span className="yas-admin-meta">
                  {item.time || 'time TBC'} · {item.place || 'no location'}{item.placeUrl ? ' (linked)' : ''}
                </span>
              </div>
              <button type="button" className="yas-btn" onClick={() => onEditEvening(item)}>edit</button>
            </li>
          ))}
        </ul>
      </div>
    </Dialog>
  );
};

export default AdminPanel;
