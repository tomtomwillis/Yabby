/**
 * Event reads and writes (`events`, `eventCities`, `eventInterests`). Reads go
 * to the API when the flag says events read from SQLite, and to Firestore
 * otherwise or on fallback. Writes follow the flag: the API, or the old
 * Firestore path until the rules deny it.
 *
 * Components reach this through utils/eventsApi.ts and utils/eventInterests.ts,
 * which keep the caches. The API routes are backend_server/routes/areas/events.js;
 * each read pair below must return the same documents in the same order.
 */

import {
  collection,
  doc,
  documentId,
  limit,
  orderBy,
  query,
  startAfter,
  where,
  type DocumentData,
} from 'firebase/firestore';

import { db } from '../../firebaseConfig';
import { trackedGetDoc, trackedGetDocs } from '../../utils/firestoreMetrics';
import { apiRequest, ApiError, readArea, writeArea } from '../client';
import { sourceFor } from '../dataSource';
import { docsFromSnapshot, docsFromWire, fromWire, type AreaDoc } from '../wire';

const AREA = 'events';
const EVENTS = 'events';

/** Whether writes go to the API: the flag says events read from SQLite. */
export const eventsOnApi = async () => (await sourceFor(AREA)) === 'sqlite';

function oneFromWire(body: unknown): AreaDoc | null {
  const one = (body as { doc?: { id: string; data: unknown } | null })?.doc;
  return one ? { id: String(one.id), data: fromWire(one.data) as DocumentData } : null;
}

// ---------------------------------------------------------------------------
// Reads. Rules: events and cities, any signed-in member; interests, the owner.
// ---------------------------------------------------------------------------

/** Events dated `start`..`end`, date then id order, at most `max`. */
export function eventsInRange(start: string, end: string, max: number): Promise<AreaDoc[]> {
  return readArea(
    AREA,
    async () => docsFromWire(await apiRequest('GET', `/events?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`)),
    async () =>
      docsFromSnapshot(
        await trackedGetDocs(
          query(collection(db, EVENTS), where('date', '>=', start), where('date', '<=', end), orderBy('date'), limit(max)),
        ),
      ),
  );
}

/** A page of events dated `from` onwards, after the cursor, date then id order. */
export function eventsFrom(from: string, after: { date: string; id: string } | null, size: number): Promise<AreaDoc[]> {
  const cursor = after ? `&afterDate=${encodeURIComponent(after.date)}&afterId=${encodeURIComponent(after.id)}` : '';
  return readArea(
    AREA,
    async () => docsFromWire(await apiRequest('GET', `/events?from=${encodeURIComponent(from)}${cursor}`)),
    async () =>
      docsFromSnapshot(
        await trackedGetDocs(
          query(
            collection(db, EVENTS),
            where('date', '>=', from),
            orderBy('date'),
            orderBy(documentId()),
            ...(after ? [startAfter(after.date, after.id)] : []),
            limit(size),
          ),
        ),
      ),
  );
}

/** One event, or null when it does not exist. */
export function readEvent(id: string): Promise<AreaDoc | null> {
  return readArea(
    AREA,
    async () => {
      try {
        return oneFromWire(await apiRequest('GET', `/events/${encodeURIComponent(id)}`));
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },
    async () => {
      const snap = await trackedGetDoc(doc(db, EVENTS, id));
      return snap.exists() ? { id: snap.id, data: snap.data() } : null;
    },
  );
}

/** Every city on the form's list, document id order. */
export function readEventCities(): Promise<AreaDoc[]> {
  return readArea(
    AREA,
    async () => docsFromWire(await apiRequest('GET', '/events/cities')),
    async () => docsFromSnapshot(await trackedGetDocs(collection(db, 'eventCities'))),
  );
}

/** The signed-in member's own interests document, or null before the first tick. */
export function readMyInterests(uid: string): Promise<DocumentData | null> {
  return readArea(
    AREA,
    async () => oneFromWire(await apiRequest('GET', '/events/interests/me'))?.data ?? null,
    async () => {
      const snap = await trackedGetDoc(doc(db, 'eventInterests', uid));
      return snap.exists() ? snap.data() : null;
    },
  );
}

// ---------------------------------------------------------------------------
// API writes. The callers keep the Firestore branch until lockdown.
// ---------------------------------------------------------------------------

/** Adds an event; the server sets the author, name and time, and adds a new
 *  city to the list. Returns the new id. */
export function apiCreateEvent(fields: Record<string, unknown>): Promise<string> {
  return writeArea(AREA, async () => (await apiRequest<{ id: string }>('POST', '/events', { body: fields })).id);
}

/** Rewrites the form's fields; any left out are removed. */
export async function apiUpdateEvent(id: string, fields: Record<string, unknown>): Promise<void> {
  await writeArea(AREA, () => apiRequest('PUT', `/events/${encodeURIComponent(id)}`, { body: fields }));
}

export async function apiDeleteEvent(id: string): Promise<void> {
  await writeArea(AREA, () => apiRequest('DELETE', `/events/${encodeURIComponent(id)}`));
}

export interface StatusResult {
  event: AreaDoc;
  interests: { eventIds: string[]; goingIds: string[]; feedVersion: number };
}

/** Interested, going or neither: the member's own list and the event's public
 *  lists and counts change together. */
export function apiSetEventStatus(id: string, status: 'interested' | 'going' | null): Promise<StatusResult> {
  return writeArea(AREA, async () => {
    const body = await apiRequest<{ id: string; data: unknown; interests: StatusResult['interests'] }>(
      'PUT',
      `/events/${encodeURIComponent(id)}/status`,
      { body: { status } },
    );
    return { event: { id: body.id, data: fromWire(body.data) as DocumentData }, interests: body.interests };
  });
}

/** Retires the member's calendar feed link. Returns the new version. */
export function apiNextFeedVersion(): Promise<number> {
  return writeArea(AREA, async () => (await apiRequest<{ feedVersion: number }>('POST', '/events/interests/me/feed-version')).feedVersion);
}
