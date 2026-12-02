/**
 * Profile reads and writes (`users` and `usernames`). Reads go to the API when
 * the flag says profiles read from SQLite, and to Firestore otherwise or on
 * fallback. Writes follow the flag: the API, or the old Firestore path.
 *
 * Components read profiles through utils/userCache.ts, never from here, so
 * there is one cache. The writes are here, and each caller clears the cache
 * entry it changed.
 *
 * The API routes are backend_server/routes/areas/profiles.js. Each read pair
 * below must return the same documents in the same order
 * (backend_server/scripts/compare-profiles.js checks this on a dump).
 */

import type { User } from 'firebase/auth';
import { collection, doc, Timestamp, type DocumentData } from 'firebase/firestore';

import { db } from '../../firebaseConfig';
import { trackedGetDoc, trackedGetDocs } from '../../utils/firestoreMetrics';
import type { Socials } from '../../utils/socials';
import { sameSocials } from '../../components/profile/profileDraft';
import { apiRequest, ApiError, readArea, writeArea } from '../client';
import { sourceFor } from '../dataSource';
import { updateDocShadowed, writeBatchShadowed } from '../shadow';
import { docsFromSnapshot, docsFromWire, fromWire, type AreaDoc } from '../wire';

const AREA = 'profiles';
const onApi = async () => (await sourceFor(AREA)) === 'sqlite';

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

/** A refusal worth showing the member as it is. */
export class ProfileSaveError extends Error {}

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
 * Create or save the caller's profile, renaming if the name changed.
 * `previous` is the profile as the page last read it. Throws ProfileSaveError
 * or ApiError with a message for the member, or another error.
 */
export async function saveProfile(uid: string, save: ProfileSave, previous: { username: string; socials: Socials }): Promise<void> {
  if (await onApi()) {
    await writeArea(AREA, () => apiRequest('PUT', '/profiles/me', { body: save }));
    return;
  }

  // A username is only the writer's while the reservation under its lowercased
  // form is theirs, so a rename has to release the old name and claim the new
  // one alongside the profile write. One batch: if the name is already taken
  // the create fails and the profile keeps its old name.
  const userDoc = doc(db, 'users', uid);
  const oldKey = previous.username ? previous.username.toLowerCase() : null;
  const newKey = save.username.toLowerCase();
  const batch = writeBatchShadowed(db);

  if (newKey !== oldKey) {
    // The batch would fail on its own if the name were taken, but only with a
    // permission error that reads like any other write failure.
    const held = await trackedGetDoc(doc(db, 'usernames', newKey));
    if (held.exists() && held.data().uid !== uid) throw new ProfileSaveError('That username is already taken.');
    if (oldKey) batch.delete(doc(db, 'usernames', oldKey));
    // Reservations are create-or-delete only, so a name this user already
    // holds is left as it stands rather than rewritten.
    if (!held.exists()) batch.set(doc(db, 'usernames', newKey), { uid, username: save.username });
  }

  const { socials, ...fields } = save;
  batch.set(userDoc, fields, { merge: true });
  await batch.commit();

  // Apart from the batch because a merging set merges nested maps key by key,
  // so a removed account would survive it. An update replaces the field whole.
  if (!sameSocials(socials, previous.socials)) await updateDocShadowed(userDoc, { socials });
}

export type ProfileSettings = Partial<Record<'nekoEnabled' | 'designToolEnabled' | 'calendarPublic' | 'calendarFeedPublic', boolean>>;

/** The caller's site toggles and calendar sharing. */
export async function saveProfileSettings(uid: string, patch: ProfileSettings): Promise<void> {
  if (await onApi()) {
    await writeArea(AREA, () => apiRequest('PATCH', '/profiles/me/settings', { body: patch }));
    return;
  }
  await updateDocShadowed(doc(db, 'users', uid), patch);
}

/** Puts the account's join date on a profile that lacks one. On the API the
 *  server takes it from Auth; on Firestore the client copies it across. */
export async function setJoinedAt(user: User): Promise<void> {
  if (await onApi()) {
    await writeArea(AREA, () => apiRequest('POST', '/profiles/me/joined'));
    return;
  }
  const creationTime = user.metadata.creationTime;
  if (!creationTime) return;
  await updateDocShadowed(doc(db, 'users', user.uid), { joinedAt: Timestamp.fromDate(new Date(creationTime)) });
}

/** Admin only: sets every member's stickerCount from the stickers that exist,
 *  on the server. Returns how many stickers there are and how many counts
 *  were wrong. */
export function recountStickers(): Promise<{ stickers: number; changed: number }> {
  return writeArea(AREA, () => apiRequest<{ stickers: number; changed: number }>('POST', '/profiles/recount-stickers'));
}
