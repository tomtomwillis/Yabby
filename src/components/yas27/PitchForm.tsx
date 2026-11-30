import React, { useState } from 'react';
import { auth } from '../../firebaseConfig';
import { createPost, type Pitch, type PitchRoom } from '../../api/areas/boards';

type PitchRoomChoice = Pitch['room'];
import { loadUserProfile } from '../../utils/userCache';
import { normalizeSiteUrl, sanitizeHtml, sanitizeText } from '../../utils/sanitise';
import { SITE_ORIGIN } from '../../utils/tagCommands';
import TagTextarea from '../basic/tagging/TagTextarea';
import type { Named } from '../basic/tagging/tagSources';
import HostPicker from './HostPicker';
import {
  DAY_END,
  LENGTHS,
  MAX_DESCRIPTION_CHARS,
  MAX_DESCRIPTION_WORDS as MAX_PITCH_WORDS,
  ROOMS,
  START_TIMES,
  countWords,
  fits,
  lengthLabel,
  roomLabel,
  toMinutes,
  type TimetableEvent,
} from './timetableData';

const MAX_TITLE = 120;

/** The post a pitch becomes. Markdown links and <b> are what the board's
 *  renderer turns into links and bold; the whole thing is sanitised after. */
function pitchText(pitch: Pitch, hosts: Named[], description: string): string {
  const when = pitch.start === 'any' ? 'Any time' : `Starts ${pitch.start}`;
  const lines = [`<b>${pitch.title}</b>`, `${when} · ${lengthLabel(pitch.minutes)} · ${roomLabel(pitch.room)}`];
  if (hosts.length) {
    const names = hosts.map((h) => `[@${h.name.replace(/[[\]]/g, '')}](${SITE_ORIGIN}/user/${h.id})`);
    lines.push(`With ${names.join(', ')}`);
  }
  let text = lines.join('\n');
  if (description.trim()) text += `\n\n${description.trim()}`;
  if (pitch.docUrl) text += `\n\nMore detail: [${new URL(pitch.docUrl).hostname}](${pitch.docUrl})`;
  return text;
}

interface PitchFormProps {
  initialStart: string;
  initialRoom: PitchRoom | 'any';
  events: TimetableEvent[];
  onCancel: () => void;
  onSent: () => void;
}

const PitchForm: React.FC<PitchFormProps> = ({ initialStart, initialRoom, events, onCancel, onSent }) => {
  const [start, setStart] = useState(initialStart);
  const [room, setRoom] = useState<PitchRoomChoice>(initialRoom);
  const [minutes, setMinutes] = useState(60);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [docUrl, setDocUrl] = useState('');
  const [hosts, setHosts] = useState<Named[]>([]);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);

  const words = countWords(description);
  const runsLate = start !== 'any' && toMinutes(start) + minutes > DAY_END;
  const clashes = start !== 'any' && !runsLate && (
    room === 'any'
      ? ROOMS.every((r) => !fits(events, r.id, start, minutes))
      : !fits(events, room, start, minutes)
  );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const user = auth.currentUser;
    if (!user) return setError('Sign in to pitch an event.');

    const cleanTitle = sanitizeText(title).trim();
    if (!cleanTitle) return setError('Give your event a title.');
    if (words > MAX_PITCH_WORDS) return setError(`Keep the description to ${MAX_PITCH_WORDS} words.`);
    if (runsLate) return setError('That would run past 16:00 — pick an earlier start or a shorter length.');

    let link: string | undefined;
    if (docUrl.trim()) {
      link = normalizeSiteUrl(docUrl.trim());
      if (!link.startsWith('https://')) return setError('The document link needs to be an https:// address.');
      link = link.replace(/\(/g, '%28').replace(/\)/g, '%29');
    }

    setSending(true);
    try {
      const profile = await loadUserProfile(user.uid);
      if (!profile.hasUsername) {
        setSending(false);
        return setError('Set a username on your profile before pitching.');
      }
      const pitch: Pitch = { title: cleanTitle, start, room, minutes, hosts: hosts.map((h) => h.id) };
      if (link) pitch.docUrl = link;
      await createPost(
        'yas27Messages',
        { text: sanitizeHtml(pitchText(pitch, hosts, description)), pitch },
        { uid: user.uid, username: profile.username, avatar: profile.avatar },
      );
      window.umami?.track('yas27-pitch', { start, room, minutes, hosts: hosts.length });
      onSent();
    } catch (err) {
      console.error('Pitch failed:', err);
      setError("Couldn't send your pitch. Please try again.");
      setSending(false);
    }
  };

  return (
    <form className="yas-form" onSubmit={submit}>
      <div className="yas-form-row">
        <label htmlFor="yas-start">Start</label>
        <select id="yas-start" value={start} onChange={(e) => setStart(e.target.value)}>
          <option value="any">Don't mind</option>
          {START_TIMES.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>

        <label htmlFor="yas-room">Room</label>
        <select id="yas-room" value={room} onChange={(e) => setRoom(e.target.value as PitchRoomChoice)}>
          {ROOMS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          <option value="both">Both rooms</option>
          <option value="any">Don't mind</option>
        </select>

        <label htmlFor="yas-length">Length</label>
        <select id="yas-length" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
          {LENGTHS.map((m) => <option key={m} value={m}>{lengthLabel(m)}</option>)}
        </select>
      </div>
      {runsLate && <p className="yas-form-note is-warn">That runs past 16:00, when the day ends.</p>}
      {clashes && (
        <p className="yas-form-note">
          That overlaps something already on the timetable — you can still pitch it, and the organisers will find it a slot.
        </p>
      )}

      <label htmlFor="yas-title">Event title</label>
      <input
        id="yas-title"
        type="text"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        maxLength={MAX_TITLE}
        required
      />

      <label htmlFor="yas-description">
        What will it include? <span className={`yas-form-count${words > MAX_PITCH_WORDS ? ' is-warn' : ''}`}>{words}/{MAX_PITCH_WORDS} words</span>
      </label>
      <TagTextarea
        id="yas-description"
        className="yas-form-textarea"
        value={description}
        onChange={setDescription}
        maxLength={MAX_DESCRIPTION_CHARS}
        placeholder="Tell everyone what you've got planned"
      />

      <label htmlFor="yas-doc">Link to a longer document <span className="yas-form-optional">optional</span></label>
      <input
        id="yas-doc"
        type="url"
        inputMode="url"
        value={docUrl}
        onChange={(e) => setDocUrl(e.target.value)}
        placeholder="https://docs.google.com/…"
        maxLength={500}
      />

      <label htmlFor="yas-hosts">Running it with <span className="yas-form-optional">optional</span></label>
      <HostPicker id="yas-hosts" value={hosts} onChange={setHosts} excludeId={auth.currentUser?.uid} />

      {error && <p className="yas-form-note is-warn" role="alert">{error}</p>}

      <div className="yas-form-actions">
        <button type="button" className="yas-btn" onClick={onCancel} disabled={sending}>cancel</button>
        <button type="submit" className="yas-btn is-primary" disabled={sending}>
          {sending ? 'sending…' : 'send pitch'}
        </button>
      </div>
    </form>
  );
};

export default PitchForm;
