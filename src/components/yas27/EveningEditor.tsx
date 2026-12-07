import React, { useState } from 'react';
import { normalizeSiteUrl, sanitizeText } from '../../utils/sanitise';
import {
  MAX_DESCRIPTION_CHARS,
  MAX_DESCRIPTION_WORDS,
  countWords,
  type EveningItem,
} from './timetableData';

interface EveningEditorProps {
  item: EveningItem;
  /** Lunch's time is where it sits on the grid, so it has no time field. */
  showTime?: boolean;
  /** Writes the changed item; its errors are shown here. */
  save: (item: EveningItem) => Promise<void>;
  onCancel: () => void;
}

/** Admin: change one part of the evening, or lunch. */
const EveningEditor: React.FC<EveningEditorProps> = ({ item, showTime = true, save, onCancel }) => {
  const [title, setTitle] = useState(item.title);
  const [time, setTime] = useState(item.time ?? '');
  const [place, setPlace] = useState(item.place ?? '');
  const [placeUrl, setPlaceUrl] = useState(item.placeUrl ?? '');
  const [description, setDescription] = useState(item.description ?? '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const words = countWords(description);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const cleanTitle = sanitizeText(title).trim();
    if (!cleanTitle) return setError('It needs a title.');
    if (words > MAX_DESCRIPTION_WORDS) return setError(`Keep the details to ${MAX_DESCRIPTION_WORDS} words.`);

    let link: string | undefined;
    if (placeUrl.trim()) {
      link = normalizeSiteUrl(placeUrl.trim());
      if (!link.startsWith('https://')) return setError('The location link needs to be an https:// address.');
    }

    const next: EveningItem = {
      id: item.id,
      title: cleanTitle,
      time: sanitizeText(time).trim() || undefined,
      place: sanitizeText(place).trim() || undefined,
      placeUrl: link,
      description: sanitizeText(description).trim() || undefined,
    };

    setSaving(true);
    try {
      await save(next);
      window.umami?.track('yas27-evening-edit', { item: item.id });
    } catch (err) {
      console.error('Saving failed:', err);
      setError("Couldn't save. Please try again.");
      setSaving(false);
    }
  };

  return (
    <form className="yas-form" onSubmit={submit}>
      <label htmlFor="yas-eve-title">Title</label>
      <input id="yas-eve-title" type="text" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required />

      {showTime && (
        <>
          <label htmlFor="yas-eve-time">Time <span className="yas-form-optional">blank shows TBC</span></label>
          <input id="yas-eve-time" type="text" value={time} onChange={(e) => setTime(e.target.value)} maxLength={30} placeholder="18:00" />
        </>
      )}

      <label htmlFor="yas-eve-place">Location <span className="yas-form-optional">optional</span></label>
      <input id="yas-eve-place" type="text" value={place} onChange={(e) => setPlace(e.target.value)} maxLength={120} placeholder="Exit" />

      <label htmlFor="yas-eve-url">Link to the location <span className="yas-form-optional">optional</span></label>
      <input
        id="yas-eve-url"
        type="url"
        inputMode="url"
        value={placeUrl}
        onChange={(e) => setPlaceUrl(e.target.value)}
        placeholder="https://maps.google.com/…"
        maxLength={500}
      />

      <label htmlFor="yas-eve-description">
        Details{' '}
        <span className={`yas-form-count${words > MAX_DESCRIPTION_WORDS ? ' is-warn' : ''}`}>
          {words}/{MAX_DESCRIPTION_WORDS} words
        </span>
      </label>
      <textarea
        id="yas-eve-description"
        className="yas-form-textarea"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        maxLength={MAX_DESCRIPTION_CHARS}
      />

      {error && <p className="yas-form-note is-warn" role="alert">{error}</p>}

      <div className="yas-form-actions">
        <button type="button" className="yas-btn" onClick={onCancel} disabled={saving}>cancel</button>
        <button type="submit" className="yas-btn is-primary" disabled={saving}>{saving ? 'saving…' : 'save'}</button>
      </div>
    </form>
  );
};

export default EveningEditor;
