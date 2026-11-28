/**
 * List reads and writes. Reads go to the API when the flag says lists read
 * from SQLite, and to Firestore otherwise or on fallback. Writes always go to
 * the API: the rules refuse browser writes to lists, so a failed API write is
 * an error, never retried on Firestore.
 *
 * The API routes are backend_server/routes/areas/lists.js. Each read pair
 * below must return the same documents in the same order
 * (backend_server/scripts/compare-lists.js checks this on a dump).
 */

import { collection, doc, limit, orderBy, query, where } from 'firebase/firestore';

import { db } from '../../firebaseConfig';
import { trackedGetDoc, trackedGetDocsFromServer } from '../../utils/firestoreMetrics';
import { apiRequest, ApiError, readArea, writeArea } from '../client';
import { docsFromSnapshot, docsFromWire, fromWire, type AreaDoc } from '../wire';
import type { SaveRequest } from '../../components/listDraft';

const AREA = 'lists';
const lists = () => collection(db, 'lists');
const itemsOf = (listId: string) => collection(db, 'lists', listId, 'items');

// ---------------------------------------------------------------------------
// Reads. The list rule grants reads on isPublic == true or your own lists, and
// Firestore rejects a query the rule cannot verify from its filters, so public
// and own lists are separate queries.
// ---------------------------------------------------------------------------

/** Public lists, most recently updated first; all of them, or the newest `count`. */
export function publicListsByUpdate(count?: number): Promise<AreaDoc[]> {
  const suffix = count === undefined ? '' : `&limit=${count}`;
  return readArea(
    AREA,
    async () => docsFromWire(await apiRequest('GET', `/lists?scope=public&order=updated${suffix}`)),
    async () => {
      const ordered = query(lists(), where('isPublic', '==', true), orderBy('lastUpdated', 'desc'));
      return docsFromSnapshot(await trackedGetDocsFromServer(count === undefined ? ordered : query(ordered, limit(count))));
    },
  );
}

/** Every public list, in document id order. */
export function publicLists(): Promise<AreaDoc[]> {
  return readArea(
    AREA,
    async () => docsFromWire(await apiRequest('GET', '/lists?scope=public')),
    async () => docsFromSnapshot(await trackedGetDocsFromServer(query(lists(), where('isPublic', '==', true)))),
  );
}

/** The caller's own lists, private ones too, in document id order. No orderBy:
 *  ordering by a field leaves out documents that lack it. */
export function myLists(uid: string): Promise<AreaDoc[]> {
  return readArea(
    AREA,
    async () => docsFromWire(await apiRequest('GET', '/lists?scope=mine')),
    async () => docsFromSnapshot(await trackedGetDocsFromServer(query(lists(), where('userId', '==', uid)))),
  );
}

export interface ListWithItems {
  list: AreaDoc;
  items: AreaDoc[];
}

/** One list and its items in order, or null when it does not exist or the
 *  caller may not read it. */
export function getList(listId: string): Promise<ListWithItems | null> {
  return readArea(
    AREA,
    async () => {
      try {
        const body = await apiRequest<{ doc: { id: string; data: unknown }; items: unknown[] }>(
          'GET',
          `/lists/${encodeURIComponent(listId)}`,
        );
        return {
          list: { id: String(body.doc.id), data: fromWire(body.doc.data) as AreaDoc['data'] },
          items: docsFromWire({ docs: body.items }),
        };
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },
    async () => {
      const snap = await trackedGetDoc(doc(db, 'lists', listId));
      if (!snap.exists()) return null;
      const items = docsFromSnapshot(await trackedGetDocsFromServer(query(itemsOf(listId), orderBy('order', 'asc'))));
      return { list: { id: snap.id, data: snap.data() }, items };
    },
  );
}

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

/** Create a list. The server takes the owner and their name from the profile.
 *  Returns the new list's id. */
export function createList(request: SaveRequest): Promise<string> {
  return writeArea(AREA, async () => {
    const body = await apiRequest<{ id: string }>('POST', '/lists', { body: request });
    return body.id;
  });
}

/** Save an existing list, replacing its items. */
export async function saveList(listId: string, request: SaveRequest): Promise<void> {
  await writeArea(AREA, () => apiRequest('PUT', `/lists/${encodeURIComponent(listId)}`, { body: request }));
}

/** Delete a list and its items. Owner only. */
export async function deleteList(listId: string): Promise<void> {
  await writeArea(AREA, () => apiRequest('DELETE', `/lists/${encodeURIComponent(listId)}`));
}
