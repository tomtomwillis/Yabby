import React, { useRef, useState } from 'react';
import { displayImageUrl } from '../utils/navidrome';
import type { ListImageUpload } from './useListImageUpload';
import './ListImageField.css';

interface ListImageFieldProps {
  id: string;
  value: string;
  onChange: (url: string) => void;
  upload: ListImageUpload;
  compact?: boolean;
}

/** An entry's picture: a plate to click, drop a file on, or paste into the entry. */
const ListImageField: React.FC<ListImageFieldProps> = ({ id, value, onChange, upload, compact = false }) => {
  const fileInput = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [broken, setBroken] = useState(false);
  const { uploading, note, attach, clearNote } = upload;
  const shown = value ? displayImageUrl(value) : '';
  const pick = () => fileInput.current?.click();

  const handleDragOver = (e: React.DragEvent) => {
    if (uploading || !e.dataTransfer.types.includes('Files')) return;
    // Without this the browser opens the file and no drop event fires.
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    setDragOver(true);
  };

  const handleDrop = (e: React.DragEvent) => {
    setDragOver(false);
    // Dragging an image out of another web page gives a URL, not a File.
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    e.preventDefault();
    setBroken(false);
    attach(file, 'drop');
  };

  const remove = () => {
    clearNote();
    setBroken(false);
    onChange('');
  };

  return (
    <div
      className={`ls-img${compact ? ' ls-img--compact' : ''}${dragOver ? ' is-dragover' : ''}`}
      onDragOver={handleDragOver}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
    >
      {shown && !uploading ? (
        <div className="ls-img-plate ls-img-plate--set">
          {broken ? (
            <span className="ls-img-broken">image not found</span>
          ) : (
            <img src={shown} alt="" onError={() => setBroken(true)} />
          )}
          <button type="button" className="ls-img-remove" onClick={remove} aria-label="Remove image">
            ×
          </button>
        </div>
      ) : (
        <button
          id={id}
          type="button"
          className="ls-img-plate ls-img-plate--empty"
          onClick={pick}
          disabled={uploading}
          aria-label="Add an image"
        >
          {uploading ? (
            <span className="ls-img-busy">uploading…</span>
          ) : (
            <>
              <span className="ls-img-plus" aria-hidden="true">+</span>
              <span>{dragOver ? 'drop it' : 'image'}</span>
            </>
          )}
        </button>
      )}

      <div className="ls-img-side">
        <p className="ls-img-hint">
          {shown ? (
            <button type="button" className="ls-img-link" onClick={pick} disabled={uploading}>
              replace
            </button>
          ) : (
            <>
              <button type="button" className="ls-img-link" onClick={pick} disabled={uploading}>
                upload
              </button>
              , drop one here, or paste one in.
            </>
          )}
        </p>
        {note && <p className="ls-img-note" role="alert">{note}</p>}
      </div>

      {/* accept="image/*" rather than the server's exact list, as on the boards:
          it is what makes phones offer the photo library. */}
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) {
            setBroken(false);
            attach(file, 'picker');
          }
        }}
      />
    </div>
  );
};

export default ListImageField;
