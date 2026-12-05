/**
 * The signed-in member's roles (`admins`, `mediaManagers`). Read from the API
 * when the flag says roles read from SQLite, and from Firestore otherwise or
 * on fallback. Nothing here writes: roles are granted by a backend script
 * (backend_server/scripts/roles.js).
 *
 * Components ask through utils/roleFlag.ts (useAdmin, useMediaManager), which
 * caches the answer, never from here.
 */

import { doc } from 'firebase/firestore';

import { db } from '../../firebaseConfig';
import { trackedGetDoc } from '../../utils/firestoreMetrics';
import { apiRequest, readArea } from '../client';

export type Role = 'admin' | 'mediaManager';

const COLLECTION: Record<Role, string> = { admin: 'admins', mediaManager: 'mediaManagers' };

/**
 * What is known of one member's roles after asking about `role`. The API
 * answers both in one request; Firestore is asked only about `role`, so a
 * fallback costs one read, as before the move. Rule: a signed-in member may
 * read either collection.
 */
export function readRole(uid: string, role: Role): Promise<Partial<Record<Role, boolean>>> {
  return readArea(
    'roles',
    async () => {
      const body = await apiRequest<{ roles: Record<Role, unknown> }>('GET', '/roles/me');
      return { admin: body.roles.admin === true, mediaManager: body.roles.mediaManager === true };
    },
    async () => ({ [role]: (await trackedGetDoc(doc(db, COLLECTION[role], uid))).exists() }),
  );
}
