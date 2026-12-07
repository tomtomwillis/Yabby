/**
 * Profile reads and writes (`users` and `usernames`). Reads go to the API when
 * the flag says profiles read from SQLite, and to Firestore otherwise or on
 * fallback. Writes go to the API only: the rules refuse browser writes.
 *
 * Components read profiles through utils/userCache.ts, never from here, so
 * there is one cache. The writes are here, and each caller clears the cache
 * entry it changed.
 *
 * The API routes are backend_server/routes/areas/profiles.js. Each read pair
 * below must return the same documents in the same order
 * (backend_server/scripts/compare-profiles.js checks this on a dump).
 */

import { collection, doc, type DocumentData } from 'firebase/firestore';

import { db } from '../../firebaseConfig';
import { trackedGetDoc, trackedGetDocs } from '../../utils/firestoreMetrics';
import type { Socials } from '../../utils/socials';
import { apiRequest, ApiError, readArea, writeArea } from '../client';
import { docsFromSnapshot, docsFromWire, fromWire, type AreaDoc } from '../wire';

const AREA = 'profiles';

// ---------------------------------------------------------------------------
// Reads. Rule: any signed-in member reads any profile.
// ---------------------------------------------------------------------------

/** One member's profile document, or null when they have none. */
export function readProfile(uid: string): Promise<DocumentData | null> {
  return readArea(
    AREA,
    async () => {
      try {
        const body = await apiRequest<{ doc: { data: unknown } }>('GET', `/profiles/${encodeURIComponent(uid)}`);
        return fromWire(body.doc.data) as DocumentData;
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },
    async () => {
      const snap = await trackedGetDoc(doc(db, 'users', uid));
      return snap.exists() ? snap.data() : null;
    },
  );
}

/** Every profile, in document id order. */
export function readAllProfiles(): Promise<AreaDoc[]> {
  return readArea(
    AREA,
    async () => docsFromWire(await apiRequest('GET', '/profiles')),
    async () => docsFromSnapshot(await trackedGetDocs(collection(db, 'users'))),
  );
}

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

export interface ProfileSave {
  username: string;
  color: string;
  shape: string;
  avatar: string;
  bio: string;
  pronouns: string;
  siteUrl: string;
  locationFlag: string;
  locationText: string;
  socials: Socials;
}

/**
 * Create or save the caller's profile, renaming if the name changed. Throws
 * ApiError with a message for the member, or another error.
 */
export async function saveProfile(save: ProfileSave): Promise<void> {
  await writeArea(AREA, () => apiRequest('PUT', '/profiles/me', { body: save }));
}

export type ProfileSettings = Partial<Record<'nekoEnabled' | 'designToolEnabled' | 'calendarPublic' | 'calendarFeedPublic', boolean>>;

/** The caller's site toggles and calendar sharing. */
export async function saveProfileSettings(patch: ProfileSettings): Promise<void> {
  await writeArea(AREA, () => apiRequest('PATCH', '/profiles/me/settings', { body: patch }));
}

/** Puts the account's join date on a profile that lacks one; the server takes
 *  it from Auth. */
export async function setJoinedAt(): Promise<void> {
  await writeArea(AREA, () => apiRequest('POST', '/profiles/me/joined'));
}

/** Admin only: sets every member's stickerCount from the stickers that exist,
 *  on the server. Returns how many stickers there are and how many counts
 *  were wrong. */
export function recountStickers(): Promise<{ stickers: number; changed: number }> {
  return writeArea(AREA, () => apiRequest<{ stickers: number; changed: number }>('POST', '/profiles/recount-stickers'));
}
