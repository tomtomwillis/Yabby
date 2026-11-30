import React, { useState } from 'react';
import { normalizeSiteUrl, sanitizeText } from '../../utils/sanitise';
import type { Named } from '../basic/tagging/tagSources';
import HostPicker from './HostPicker';
import {
  LENGTHS,
  MAX_DESCRIPTION_CHARS,
  MAX_DESCRIPTION_WORDS,
  ROOMS,
  START_TIMES,
  countWords,
  fits,
  lengthLabel,
  loadTimetable,
  saveTimetable,
  type EventRoom,
  type TimetableEvent,
} from './timetableData';

/** What the editor opens with: an event being changed (it has an id), or a
 *  new one — blank, at a slot, or filled from a pitch being accepted. */
export type EventDraft = Partial<TimetableEvent> & { start: string; room: EventRoom };

interface EventEditorProps {
  draft: EventDraft;
  onCancel: () => void;
  onSaved: (events: TimetableEvent[]) => void;
}

/** Admin: add an event to the day or change one already on it. The timetable
 *  is read fresh before the write, so a slot another admin has just filled is
 *  caught rather than overwritten. */
const EventEditor: React.FC<EventEditorProps> = ({ draft, onCancel, onSaved }) => {
  const [title, setTitle] = useState(draft.title ?? '');
  const [start, setStart] = useState(draft.start);
  const [room, setRoom] = useState<EventRoom>(draft.room);
  const [minutes, setMinutes] = useState(draft.minutes ?? 60);
  const [description, setDescription] = useState(draft.description ?? '');
  const [docUrl, setDocUrl] = useState(draft.docUrl ?? '');
  const [hosts, setHosts] = useState<Named[]>(draft.hosts ?? []);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const words = countWords(description);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const cleanTitle = sanitizeText(title).trim();
    if (!cleanTitle) return setError('The event needs a title.');
    if (words > MAX_DESCRIPTION_WORDS) return setError(`Keep the description to ${MAX_DESCRIPTION_WORDS} words.`);

    let link: string | undefined;
    if (docUrl.trim()) {
      link = normalizeSiteUrl(docUrl.trim());
      if (!link.startsWith('https://')) return setError('The document link needs to be an https:// address.');
    }

    setSaving(true);
    try {
      const fresh = await loadTimetable();
      if (!fits(fresh, room, start, minutes, draft.id)) {
        setSaving(false);
        return setError('That overlaps another event or runs past 16:00.');
      }
      const event: TimetableEvent = {
        id: draft.id ?? crypto.randomUUID(),
        title: cleanTitle,
        start,
        minutes,
        room,
        hosts: hosts.map((h) => ({ id: h.id, name: sanitizeText(h.name) })),
      };
      const cleanDescription = sanitizeText(description).trim();
      if (cleanDescription) event.description = cleanDescription;
      if (link) event.docUrl = link;
      if (draft.postId) event.postId = draft.postId;

      const next = draft.id && fresh.some((x) => x.id === draft.id)
        ? fresh.map((x) => (x.id === draft.id ? event : x))
        : [...fresh, event];
      await saveTimetable(next);
      window.umami?.track(draft.id ? 'yas27-event-edit' : 'yas27-event-add', { room, minutes, fromPitch: !!draft.postId });
      onSaved(next);
    } catch (err) {
      console.error('Saving the event failed:', err);
      setError("Couldn't save the timetable. Please try again.");
      setSaving(false);
    }
  };

  return (
    <form className="yas-form" onSubmit={submit}>
      <label htmlFor="yas-ev-title">Event title</label>
      <input id="yas-ev-title" type="text" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required />

      <div className="yas-form-row">
        <label htmlFor="yas-ev-start">Start</label>
        <select id="yas-ev-start" value={start} onChange={(e) => setStart(e.target.value)}>
          {START_TIMES.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>

        <label htmlFor="yas-ev-room">Room</label>
        <select id="yas-ev-room" value={room} onChange={(e) => setRoom(e.target.value as EventRoom)}>
          {ROOMS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          <option value="both">Both rooms</option>
        </select>

        <label htmlFor="yas-ev-length">Length</label>
        <select id="yas-ev-length" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
          {LENGTHS.map((m) => <option key={m} value={m}>{lengthLabel(m)}</option>)}
        </select>
      </div>

      <label htmlFor="yas-ev-description">
        Description{' '}
        <span className={`yas-form-count${words > MAX_DESCRIPTION_WORDS ? ' is-warn' : ''}`}>
          {words}/{MAX_DESCRIPTION_WORDS} words
        </span>
      </label>
      <textarea
        id="yas-ev-description"
        className="yas-form-textarea"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        maxLength={MAX_DESCRIPTION_CHARS}
      />

      <label htmlFor="yas-ev-doc">Link to a longer document <span className="yas-form-optional">optional</span></label>
      <input
        id="yas-ev-doc"
        type="url"
        inputMode="url"
        value={docUrl}
        onChange={(e) => setDocUrl(e.target.value)}
        placeholder="https://docs.google.com/…"
        maxLength={500}
      />

      <label htmlFor="yas-ev-hosts">Hosts <span className="yas-form-optional">optional</span></label>
      <HostPicker id="yas-ev-hosts" value={hosts} onChange={setHosts} />

      {error && <p className="yas-form-note is-warn" role="alert">{error}</p>}

      <div className="yas-form-actions">
        <button type="button" className="yas-btn" onClick={onCancel} disabled={saving}>cancel</button>
        <button type="submit" className="yas-btn is-primary" disabled={saving}>
          {saving ? 'saving…' : draft.id ? 'save changes' : 'add to timetable'}
        </button>
      </div>
    </form>
  );
};

export default EventEditor;
