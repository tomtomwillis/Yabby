import React, { useState, useEffect, useReducer } from 'react';
import { auth } from '../firebaseConfig';
import { createList, getList, saveList } from '../api/areas/lists';
import { ApiError } from '../api/client';
import AlbumSearchBox from './basic/AlbumSearchBox';
import { albumCoverUrl, displayImageUrl, fetchAlbumSummary } from '../utils/navidrome';
import { loadUserProfile } from '../utils/userCache';
import TagTextarea from './basic/tagging/TagTextarea';
import ListImageField from './ListImageField';
import { useListImageUpload } from './useListImageUpload';
import { initialDraft, isBadLink, listDraft, problems, toListLink, toSaveRequest, type DraftItem, type ListRole } from './listDraft';
import './CreateList.css';
import type { List } from '../types/firestore';

interface AlbumInfo {
  id: string;
  artist: string;
  title: string;
  cover: string;
}

interface CreateListProps {
  onListCreated?: (listId: string) => void;
  onCancel?: () => void;
  editMode?: boolean;
  existingListId?: string;
  existingList?: List;
  role?: ListRole;
}

const CreateList: React.FC<CreateListProps> = ({
  onListCreated,
  onCancel,
  editMode = false,
  existingListId,
  existingList,
  role = 'owner'
}) => {
  const [draft, dispatch] = useReducer(listDraft, existingList, initialDraft);
  const { title: listTitle, isPublic, isCollaborative, items } = draft;
  const [currentItemText, setCurrentItemText] = useState('');
  const [selectedAlbum, setSelectedAlbum] = useState<AlbumInfo | null>(null);
  const [loading, setLoading] = useState(false);
  // Said on the slip itself rather than in a dialog — nothing on these pages
  // interrupts you to tell you something.
  const [error, setError] = useState<string | null>(null);
  const [addMode, setAddMode] = useState<'album' | 'custom'>('album');

  // Custom item form state
  const [customTitle, setCustomTitle] = useState('');
  const [customImageUrl, setCustomImageUrl] = useState('');
  const [customLinkUrl, setCustomLinkUrl] = useState('');
  
  // Drag and drop state
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  
  // Inline editing state
  const [editingItemIndex, setEditingItemIndex] = useState<number | null>(null);
  const [editingText, setEditingText] = useState('');
  const [editingImageUrl, setEditingImageUrl] = useState('');
  const [editingLinkUrl, setEditingLinkUrl] = useState('');

  const customImage = useListImageUpload(setCustomImageUrl);
  const editingImage = useListImageUpload(setEditingImageUrl);
  const imageUploading = customImage.uploading || editingImage.uploading;

  // Load existing items when in edit mode
  useEffect(() => {
    if (editMode && existingListId) {
      loadExistingItems();
    }
  }, [editMode, existingListId]);

  const loadExistingItems = async () => {
    if (!existingListId) return;
    
    try {
      const found = await getList(existingListId);
      if (!found) return;
      dispatch({
        type: 'load',
        list: found.list.data as Pick<List, 'title' | 'isPublic' | 'isCollaborative'>,
        items: found.items.map(({ id, data }) => ({ ...data, id }) as unknown as DraftItem),
      });
    } catch (error) {
      console.error('Error loading existing items:', error);
    }
  };

  // Extract album ID from Navidrome URL
  const extractAlbumId = (url: string): string | null => {
    const match = url.match(/album\/(.*?)\/show/);
    return match ? match[1] : null;
  };

  // Fetch album info from Navidrome API
  const fetchAlbumInfoById = async (albumId: string): Promise<AlbumInfo | null> => {
    try {
      return await fetchAlbumSummary(albumId);
    } catch (error) {
      console.error('Failed to fetch album info:', error);
      return null;
    }
  };

  // Handle album selection from search
  const handleAlbumSelect = async (albumId: string) => {
    const albumInfo = await fetchAlbumInfoById(albumId);
    if (albumInfo) {
      setError(null);
      setSelectedAlbum(albumInfo);
    } else {
      setError('could not fetch that album.');
    }
  };

  // Handle URL submission
  const handleUrlSubmit = async (url: string) => {
    const albumId = extractAlbumId(url);
    if (!albumId) {
      setError('that is not a navidrome album url.');
      return;
    }
    await handleAlbumSelect(albumId);
  };

  const handleAddAlbum = () => {
    if (!selectedAlbum) {
      setError('pick an album first.');
      return;
    }
    setError(null);
    dispatch({
      type: 'addItem',
      item: {
        type: 'album',
        albumId: selectedAlbum.id,
        albumTitle: selectedAlbum.title,
        albumArtist: selectedAlbum.artist,
        userText: currentItemText,
      },
    });
    setSelectedAlbum(null);
    setCurrentItemText('');
  };

  const handleAddCustomItem = () => {
    if (!customTitle.trim()) {
      setError('a custom item needs a title.');
      return;
    }
    if (isBadLink(customLinkUrl)) {
      setError('that link is not a web address.');
      return;
    }
    setError(null);
    dispatch({
      type: 'addItem',
      item: { type: 'custom', title: customTitle, imageUrl: customImageUrl, linkUrl: customLinkUrl, userText: currentItemText },
    });
    setCustomTitle('');
    setCustomImageUrl('');
    setCustomLinkUrl('');
    setCurrentItemText('');
  };

  const handleRemoveItem = (index: number) => {
    dispatch({ type: 'removeItem', index });
  };

  // Drag and drop handlers
  const handleDragStart = (e: React.DragEvent, index: number) => {
    setDraggedIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/html', '');
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDragOverIndex(index);
  };

  const handleDragLeave = () => {
    setDragOverIndex(null);
  };

  const handleDrop = (e: React.DragEvent, dropIndex: number) => {
    e.preventDefault();
    if (draggedIndex !== null) dispatch({ type: 'moveItem', from: draggedIndex, to: dropIndex });
    setDraggedIndex(null);
    setDragOverIndex(null);
  };

  const handleDragEnd = () => {
    setDraggedIndex(null);
    setDragOverIndex(null);
  };

  // Inline editing handlers
  const startEditingItem = (index: number, currentText: string) => {
    setEditingItemIndex(index);
    setEditingText(currentText || '');
    editingImage.clearNote();
    
    // If it's a custom item, also set the image and link URLs for editing
    const item = items[index];
    if (item.type === 'custom') {
      setEditingImageUrl(item.imageUrl || '');
      setEditingLinkUrl(item.linkUrl || '');
    }
  };

  const saveEditedText = () => {
    if (editingItemIndex !== null) {
      if (items[editingItemIndex]?.type === 'custom' && isBadLink(editingLinkUrl)) {
        setError('that link is not a web address.');
        return;
      }
      setError(null);
      dispatch({
        type: 'editItem',
        index: editingItemIndex,
        edit: { userText: editingText, imageUrl: editingImageUrl, linkUrl: editingLinkUrl },
      });
    }
    setEditingItemIndex(null);
    setEditingText('');
    setEditingImageUrl('');
  };

  const cancelEditing = () => {
    setEditingItemIndex(null);
    setEditingText('');
    setEditingImageUrl('');
    setEditingLinkUrl('');
  };

  // Add keyboard event listener for editing
  useEffect(() => {
    const handleKeyPress = (e: KeyboardEvent) => {
      if (editingItemIndex !== null) {
        if (e.key === 'Escape') {
          e.preventDefault();
          cancelEditing();
        }
        // Enter is left to the note's textarea for line breaks
      }
    };

    if (editingItemIndex !== null) {
      document.addEventListener('keydown', handleKeyPress);
      return () => document.removeEventListener('keydown', handleKeyPress);
    }
  }, [editingItemIndex]);

  const handleSaveList = async () => {
    if (!auth.currentUser) {
      setError('log in to make a list.');
      return;
    }

    const [problem] = problems(draft);
    if (problem) {
      setError(problem);
      return;
    }

    setError(null);
    setLoading(true);

    try {
      if (editMode && existingListId) {
        await saveList(existingListId, toSaveRequest(draft, role));
      } else {
        let hasUsername: boolean;
        try {
          ({ hasUsername } = await loadUserProfile(auth.currentUser.uid));
        } catch (error) {
          console.error('Error fetching user profile:', error);
          setError('could not check your profile. try again.');
          return;
        }

        // The list carries its owner's name, so a profile with no name cannot
        // create one.
        if (!hasUsername) {
          setError('set a username on your profile before making a list.');
          return;
        }

        const newListId = await createList(toSaveRequest(draft, 'owner'));

        // Reset form
        dispatch({ type: 'clear' });
        setSelectedAlbum(null);
        setCurrentItemText('');
        setCustomTitle('');
        setCustomImageUrl('');
        setCustomLinkUrl('');

        // Notify parent component
        if (onListCreated) {
          onListCreated(newListId);
        }
      }
      
      // Reset form for edit mode
      if (editMode) {
        setSelectedAlbum(null);
        setCurrentItemText('');
        setCustomTitle('');
        setCustomImageUrl('');
        setCustomLinkUrl('');
        
        // Notify parent component (edit complete)
        if (onListCreated) {
          onListCreated(existingListId || '');
        }
      }

    } catch (error) {
      console.error('Error creating list:', error);
      setError(error instanceof ApiError ? error.message.toLowerCase() : editMode ? 'could not update the list. try again.' : 'could not save the list. try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="ls-form">
      {/* No cancel on this line: the page's own bar already carries one, and the
          slip repeats it beside the save. */}
      <h2 className="ls-form-h">
        <span className="ls-form-h-label">{editMode ? 'edit list' : 'new list'}</span>
        <span className="ls-form-h-rule" aria-hidden="true" />
      </h2>

      <div className="ls-form-field">
        <label className="ls-form-label" htmlFor="ls-form-title">title</label>
        <input
          id="ls-form-title"
          className="ls-form-input"
          type="text"
          value={listTitle}
          maxLength={120}
          placeholder="what is this a list of?"
          onChange={(e) => dispatch({ type: 'setTitle', title: e.target.value })}
        />
      </div>

      {/* Public/Private and Collaborative toggles - hidden for a collaborator */}
      {role === 'owner' && (
        <>
          <div className="ls-form-flags">
            <label className="ls-form-check">
              <input
                type="checkbox"
                checked={isPublic}
                onChange={(e) => dispatch({ type: 'setPublic', isPublic: e.target.checked })}
                disabled={isCollaborative}
              />
              public
            </label>
            <label className="ls-form-check">
              <input
                type="checkbox"
                checked={isCollaborative}
                onChange={(e) => dispatch({ type: 'setCollaborative', isCollaborative: e.target.checked })}
              />
              collaborative — anyone can add or edit entries
            </label>
          </div>
          {isCollaborative && (
            <p className="ls-form-note">collaborative lists are always public.</p>
          )}
        </>
      )}

      <h3 className="ls-form-h">
        <span className="ls-form-h-label">add</span>
        <span className="ls-form-h-rule" aria-hidden="true" />
      </h3>

      <div className="ls-form-modes">
        <span className="ls-form-modes-key">kind:</span>
        <button
          type="button"
          className={`ls-form-mode${addMode === 'album' ? ' is-sel' : ''}`}
          aria-pressed={addMode === 'album'}
          onClick={() => setAddMode('album')}
        >
          album
        </button>
        <span className="ls-form-mode-sep" aria-hidden="true">/</span>
        <button
          type="button"
          className={`ls-form-mode${addMode === 'custom' ? ' is-sel' : ''}`}
          aria-pressed={addMode === 'custom'}
          onClick={() => setAddMode('custom')}
        >
          anything else
        </button>
      </div>

      {addMode === 'album' && (
        <>
          <AlbumSearchBox
            placeholder="search an album, or paste a navidrome url…"
            onAlbumSelect={handleAlbumSelect}
            onUrlSubmit={handleUrlSubmit}
          />

          {selectedAlbum && (
            <div className="ls-form-pick">
              <img
                className="ls-form-pick-thumb"
                src={selectedAlbum.cover}
                alt={`${selectedAlbum.title} by ${selectedAlbum.artist}`}
              />
              <div>
                <div className="ls-form-pick-name">{selectedAlbum.title}</div>
                <div className="ls-form-pick-artist">by {selectedAlbum.artist}</div>
                <TagTextarea
                  className="ls-form-textarea"
                  value={currentItemText}
                  maxLength={1000}
                  placeholder="what do you make of it?"
                  onChange={setCurrentItemText}
                />
                <div className="ls-form-actions">
                  <button type="button" className="ls-form-btn" onClick={handleAddAlbum}>
                    add entry
                  </button>
                  <button
                    type="button"
                    className="ls-form-quiet"
                    onClick={() => setSelectedAlbum(null)}
                  >
                    discard
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {addMode === 'custom' && (
        <div onPaste={customImage.onPaste}>
          <div className="ls-form-field">
            <label className="ls-form-label" htmlFor="ls-form-custom-title">title</label>
            <input
              id="ls-form-custom-title"
              className="ls-form-input"
              type="text"
              value={customTitle}
              maxLength={200}
              placeholder="required"
              onChange={(e) => setCustomTitle(e.target.value)}
            />
          </div>

          <div className="ls-form-field">
            <label className="ls-form-label" htmlFor="ls-form-custom-image">image</label>
            <ListImageField
              id="ls-form-custom-image"
              value={customImageUrl}
              onChange={setCustomImageUrl}
              upload={customImage}
            />
          </div>

          <div className="ls-form-field">
            <label className="ls-form-label" htmlFor="ls-form-custom-link">link url</label>
            <input
              id="ls-form-custom-link"
              className="ls-form-input"
              type="url"
              value={customLinkUrl}
              placeholder="optional"
              onChange={(e) => setCustomLinkUrl(e.target.value)}
            />
          </div>

          <div className="ls-form-field">
            <label className="ls-form-label" htmlFor="ls-form-custom-note">note</label>
            <TagTextarea
              id="ls-form-custom-note"
              className="ls-form-textarea"
              value={currentItemText}
              maxLength={1000}
              placeholder="what do you make of it?"
              onChange={setCurrentItemText}
            />
          </div>

          <div className="ls-form-actions">
            <button type="button" className="ls-form-btn" onClick={handleAddCustomItem} disabled={imageUploading}>
              add entry
            </button>
          </div>
        </div>
      )}

      {items.length > 0 && (
        <>
          <h3 className="ls-form-h">
            <span className="ls-form-h-label">entries</span>
            <span className="ls-form-h-rule" aria-hidden="true" />
            <span className="ls-form-h-note">{items.length} · drag to reorder</span>
          </h3>

          <ol className="ls-form-entries">
            {items.map((item, index) => {
              const isDragging = draggedIndex === index;
              const isDragOver = dragOverIndex === index;
              const image = item.type === 'album' ? albumCoverUrl(item.albumId, 300) : item.imageUrl && displayImageUrl(item.imageUrl);
              const title = item.type === 'album' ? item.albumTitle : item.title;

              return (
                <li
                  key={index}
                  className={`ls-form-entry${isDragging ? ' is-dragging' : ''}${isDragOver ? ' is-dragover' : ''}`}
                  onDragOver={(e) => handleDragOver(e, index)}
                  onDragLeave={handleDragLeave}
                  onDrop={(e) => handleDrop(e, index)}
                >
                  <span
                    className="ls-form-grip"
                    draggable
                    onDragStart={(e) => handleDragStart(e, index)}
                    onDragEnd={handleDragEnd}
                    aria-hidden="true"
                  >
                    ⋮⋮
                  </span>

                  <span className="ls-form-entry-n">{String(index + 1).padStart(2, '0')}</span>

                  <div className="ls-form-entry-body">
                    <div className="ls-form-entry-media">
                      {image && (
                        <img
                          className="ls-form-entry-thumb"
                          src={image}
                          alt={title}
                          onError={(e) => { e.currentTarget.style.display = 'none'; }}
                        />
                      )}

                      <div className="ls-form-entry-main">
                        <div className="ls-form-entry-head">
                          {item.type === 'custom' && toListLink(item.linkUrl) ? (
                            <a
                              className="ls-form-entry-title"
                              href={toListLink(item.linkUrl)}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              {title}
                            </a>
                          ) : (
                            <span className="ls-form-entry-title">{title}</span>
                          )}
                          {item.type === 'album' && (
                            <span className="ls-form-entry-artist">by {item.albumArtist}</span>
                          )}
                          <span className="ls-form-entry-kind">
                            {item.type === 'album' ? '[album]' : '[custom]'}
                          </span>
                        </div>

                        {editingItemIndex === index ? (
                          <div className="ls-form-entry-edit" onPaste={item.type === 'custom' ? editingImage.onPaste : undefined}>
                            {item.type === 'custom' && (
                              <>
                                <ListImageField
                                  id={`ls-form-entry-image-${index}`}
                                  value={editingImageUrl}
                                  onChange={setEditingImageUrl}
                                  upload={editingImage}
                                  compact
                                />
                                <input
                                  className="ls-form-input"
                                  type="url"
                                  value={editingLinkUrl}
                                  placeholder="link url — empty to remove"
                                  onChange={(e) => setEditingLinkUrl(e.target.value)}
                                />
                              </>
                            )}
                            <TagTextarea
                              className="ls-form-textarea"
                              value={editingText}
                              maxLength={1000}
                              placeholder="what do you make of it?"
                              onChange={setEditingText}
                            />
                            <div className="ls-form-actions">
                              <button type="button" className="ls-form-btn" onClick={saveEditedText} disabled={imageUploading}>
                                save entry
                              </button>
                              <button type="button" className="ls-form-quiet" onClick={cancelEditing}>
                                cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className={`ls-form-entry-text${item.userText ? '' : ' ls-form-entry-text--none'}`}
                            onClick={() => startEditingItem(index, item.userText)}
                            title="Click to edit the note"
                          >
                            {item.userText || 'add a note…'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="ls-form-entry-acts">
                    <button
                      type="button"
                      className="ls-form-del"
                      onClick={() => handleRemoveItem(index)}
                      aria-label={`Remove ${title}`}
                    >
                      del
                    </button>
                  </div>
                </li>
              );
            })}
          </ol>
        </>
      )}

      <div className="ls-form-actions">
        <button
          type="button"
          className="ls-form-btn ls-form-btn--primary"
          onClick={handleSaveList}
          disabled={loading || imageUploading || !listTitle.trim() || items.length === 0}
        >
          {loading
            ? (editMode ? 'updating…' : 'saving…')
            : (editMode ? 'update list' : 'save list')}
        </button>
        {onCancel && (
          <button type="button" className="ls-form-quiet" onClick={onCancel} disabled={loading}>
            cancel
          </button>
        )}
      </div>

      {error && <p className="ls-form-error" role="alert">{error}</p>}
    </div>
  );
};

export default CreateList;
