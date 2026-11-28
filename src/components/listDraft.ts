// A list as it is being edited, the checks it must pass before a save, and the
// body the save sends. No Firestore, React or DOM here, so it runs under node;
// the .ts extension is for node, which does not resolve bare paths.
import { normalizeSiteUrl } from '../utils/sanitise.ts';
import type { AlbumListItem, CustomListItem } from '../types/firestore';

/** An entry as the editor holds it. `id` is set on an entry loaded from the
 *  list, so a save keeps who added it. */
export type DraftItem = (AlbumListItem | CustomListItem) & { id?: string };

export interface ListDraft {
  title: string;
  isPublic: boolean;
  isCollaborative: boolean;
  items: DraftItem[];
}

/** Who is saving: a collaborator may not change who sees or edits the list. */
export type ListRole = 'owner' | 'collaborator';

export interface ListFlags {
  title?: string;
  isPublic?: boolean;
  isCollaborative?: boolean;
}

export interface AlbumEntry {
  type: 'album';
  albumId: string;
  albumTitle: string;
  albumArtist: string;
  userText: string;
}

export interface CustomEntry {
  type: 'custom';
  title: string;
  imageUrl?: string;
  linkUrl?: string;
  userText: string;
}

export interface EntryEdit {
  userText: string;
  imageUrl?: string;
  linkUrl?: string;
}

export type ListDraftAction =
  | { type: 'load'; list: ListFlags; items: DraftItem[] }
  | { type: 'setTitle'; title: string }
  | { type: 'setPublic'; isPublic: boolean }
  | { type: 'setCollaborative'; isCollaborative: boolean }
  | { type: 'addItem'; item: AlbumEntry | CustomEntry }
  | { type: 'editItem'; index: number; edit: EntryEdit }
  | { type: 'removeItem'; index: number }
  | { type: 'moveItem'; from: number; to: number }
  | { type: 'clear' };

/** The rules' isWebLink: http(s), then at least one character, on one line. */
export function isListLink(url: string): boolean {
  return /^https?:\/\/[^\n]+$/.test(url);
}

/** A link as a member typed it, as the web link the rules accept, or '' when it
 *  is not one. A bare address ("www.youtube.com/...") gets https://, which is
 *  also how a list saved before links were checked is shown and re-saved. */
export function toListLink(raw: string | undefined): string {
  const link = normalizeSiteUrl(raw ?? '');
  return link && isListLink(link) ? link : '';
}

/** True when a typed link is there but is not a web address. */
export function isBadLink(raw: string | undefined): boolean {
  return Boolean(raw?.trim()) && !toListLink(raw);
}

// A link that is not a web address is kept as typed, so problems() names it
// rather than the save quietly dropping it.
function storedLink(raw: string | undefined): string | undefined {
  const typed = raw?.trim();
  if (!typed) return undefined;
  return toListLink(typed) || typed;
}

function storedImage(raw: string | undefined): string | undefined {
  return raw?.trim() || undefined;
}

const numbered = (items: DraftItem[]): DraftItem[] => items.map((item, order) => ({ ...item, order }));

// Collaborative lists are always public: anyone may add to one, so anyone must
// be able to read it.
function withFlags(draft: ListDraft, flags: ListFlags): ListDraft {
  const isCollaborative = flags.isCollaborative ?? draft.isCollaborative;
  const isPublic = isCollaborative || (flags.isPublic ?? draft.isPublic);
  return { ...draft, title: flags.title ?? draft.title, isPublic, isCollaborative };
}

/** A new list, or one opened for editing before its entries arrive. */
export function initialDraft(list: ListFlags = {}): ListDraft {
  return withFlags({ title: '', isPublic: true, isCollaborative: false, items: [] }, list);
}

export function listDraft(draft: ListDraft, action: ListDraftAction): ListDraft {
  switch (action.type) {
    case 'load':
      return { ...withFlags(draft, action.list), items: numbered(action.items) };
    case 'setTitle':
      return { ...draft, title: action.title };
    case 'setPublic':
      return withFlags(draft, { isPublic: action.isPublic });
    case 'setCollaborative':
      return withFlags(draft, { isCollaborative: action.isCollaborative });
    case 'addItem': {
      const entry = action.item;
      const order = draft.items.length;
      let item: DraftItem;
      if (entry.type === 'album') {
        item = { ...entry, order };
      } else {
        item = { type: 'custom', title: entry.title.trim(), userText: entry.userText, order };
        const imageUrl = storedImage(entry.imageUrl);
        const linkUrl = storedLink(entry.linkUrl);
        if (imageUrl) item.imageUrl = imageUrl;
        if (linkUrl) item.linkUrl = linkUrl;
      }
      return { ...draft, items: [...draft.items, item] };
    }
    case 'editItem': {
      const current = draft.items[action.index];
      if (!current) return draft;
      const { edit } = action;
      const changed: DraftItem = current.type === 'custom'
        ? { ...current, userText: edit.userText.trim(), imageUrl: storedImage(edit.imageUrl), linkUrl: storedLink(edit.linkUrl) }
        : { ...current, userText: edit.userText.trim() };
      return { ...draft, items: draft.items.map((item, i) => (i === action.index ? changed : item)) };
    }
    case 'removeItem':
      if (!draft.items[action.index]) return draft;
      return { ...draft, items: numbered(draft.items.filter((_, i) => i !== action.index)) };
    case 'moveItem': {
      const { from, to } = action;
      const count = draft.items.length;
      if (from === to || from < 0 || to < 0 || from >= count || to >= count) return draft;
      const items = [...draft.items];
      const [moved] = items.splice(from, 1);
      items.splice(to, 0, moved);
      return { ...draft, items: numbered(items) };
    }
    case 'clear':
      return { ...draft, title: '', items: [] };
  }
}

/** What stops the draft being saved, in the order the form shows them. */
export function problems(draft: ListDraft): string[] {
  const found: string[] = [];
  if (!draft.title.trim()) found.push('give the list a title.');
  if (draft.items.length === 0) found.push('add at least one entry.');
  draft.items.forEach((item, index) => {
    if (item.type === 'custom' && isBadLink(item.linkUrl)) {
      found.push(`entry ${index + 1}: that link is not a web address.`);
    }
  });
  return found;
}

export interface SaveItem {
  id?: string;
  type: 'album' | 'custom';
  userText: string;
  albumId?: string;
  albumTitle?: string;
  albumArtist?: string;
  title?: string;
  imageUrl?: string;
  linkUrl?: string;
}

export interface SaveRequest {
  title: string;
  isPublic?: boolean;
  isCollaborative?: boolean;
  items: SaveItem[];
}

/** The entry fields the API takes. The server sets order, time and adder. */
function saveItem(item: DraftItem): SaveItem {
  const out: SaveItem = { type: item.type, userText: item.userText };
  if (item.id) out.id = item.id;
  if (item.type === 'album') {
    out.albumId = item.albumId;
    out.albumTitle = item.albumTitle;
    out.albumArtist = item.albumArtist;
  } else {
    out.title = item.title;
    const imageUrl = storedImage(item.imageUrl);
    const linkUrl = toListLink(item.linkUrl);
    if (imageUrl) out.imageUrl = imageUrl;
    if (linkUrl) out.linkUrl = linkUrl;
  }
  return out;
}

/** The body of a create or save. The server works out the list's preview. */
export function toSaveRequest(draft: ListDraft, role: ListRole): SaveRequest {
  const request: SaveRequest = { title: draft.title.trim(), items: draft.items.map(saveItem) };
  if (role === 'owner') {
    request.isPublic = draft.isPublic;
    request.isCollaborative = draft.isCollaborative;
  }
  return request;
}
