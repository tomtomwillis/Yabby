/**
 * The wiki page, one document `wiki/content`. Reads go to the API when the flag
 * says the wiki reads from SQLite, and to Firestore otherwise or on fallback.
 * Saves follow the flag: the API, or the old Firestore path until the rules
 * deny it. The API routes are backend_server/routes/areas/wiki.js.
 */

import { doc } from 'firebase/firestore';

import { db } from '../../firebaseConfig';
import { trackedGetDoc } from '../../utils/firestoreMetrics';
import { apiRequest, readArea, writeArea } from '../client';
import { sourceFor } from '../dataSource';
import { setDocShadowed, SERVER_TIME } from '../shadow';

const AREA = 'wiki';

/** The page's markdown; empty before the first save. Rule: any signed-in member. */
export function readWikiText(): Promise<string> {
  return readArea(
    AREA,
    async () => {
      const body = await apiRequest<{ doc: { data: { text?: unknown } } | null }>('GET', '/wiki');
      return typeof body?.doc?.data.text === 'string' ? body.doc.data.text : '';
    },
    async () => {
      const snap = await trackedGetDoc(doc(db, 'wiki', 'content'));
      const text = snap.exists() ? snap.data().text : '';
      return typeof text === 'string' ? text : '';
    },
  );
}

/** Saves the page. Admins only; the server (or the rules) checks. */
export async function saveWikiText(text: string, uid: string): Promise<void> {
  if ((await sourceFor(AREA)) === 'sqlite') {
    await writeArea(AREA, () => apiRequest('PUT', '/wiki', { body: { text } }));
    return;
  }
  await setDocShadowed(doc(db, 'wiki', 'content'), { text, updatedAt: SERVER_TIME, updatedBy: uid });
}
