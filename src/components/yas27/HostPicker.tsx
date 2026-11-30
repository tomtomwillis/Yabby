import React, { useMemo, useState } from 'react';
import { loadMembers, type Named } from '../basic/tagging/tagSources';

export const MAX_HOSTS = 10;

interface HostPickerProps {
  id: string;
  value: Named[];
  onChange: (hosts: Named[]) => void;
  /** Left out of the suggestions: the member filling the form in. */
  excludeId?: string;
}

/** Members to run the event with. The member list is the one the @ tagging
 *  shares, loaded the first time the field is focused rather than on open. */
const HostPicker: React.FC<HostPickerProps> = ({ id, value, onChange, excludeId }) => {
  const [members, setMembers] = useState<Named[] | null>(null);
  const [query, setQuery] = useState('');
  const [failed, setFailed] = useState(false);

  const load = () => {
    if (members || failed) return;
    loadMembers()
      .then(setMembers)
      .catch(() => setFailed(true));
  };

  const suggestions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!members || !q) return [];
    const chosen = new Set(value.map((h) => h.id));
    return members
      .filter((m) => m.id !== excludeId && !chosen.has(m.id) && m.name.toLowerCase().includes(q))
      .slice(0, 6);
  }, [members, query, value, excludeId]);

  const add = (member: Named) => {
    if (value.length >= MAX_HOSTS) return;
    onChange([...value, member]);
    setQuery('');
  };

  return (
    <div className="yas-hosts">
      {value.length > 0 && (
        <ul className="yas-hosts-chosen">
          {value.map((h) => (
            <li key={h.id}>
              @{h.name}
              <button
                type="button"
                onClick={() => onChange(value.filter((x) => x.id !== h.id))}
                aria-label={`Remove ${h.name}`}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      {value.length < MAX_HOSTS && (
        <input
          id={id}
          type="text"
          value={query}
          onFocus={load}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (suggestions[0]) add(suggestions[0]);
            }
          }}
          placeholder="search members"
          autoComplete="off"
        />
      )}
      {failed && <p className="yas-form-note">Couldn't load members.</p>}
      {suggestions.length > 0 && (
        <ul className="yas-hosts-suggest">
          {suggestions.map((m) => (
            <li key={m.id}>
              <button type="button" onClick={() => add(m)}>@{m.name}</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default HostPicker;
