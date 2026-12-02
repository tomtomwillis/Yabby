/**
 * Board reads and writes, for the boards in the boards area: messages,
 * filmClubMessages, yas27Messages, news and issues, and for the /test sandbox board
 * (testMessages), which is not in the area and always uses Firestore. Reads go to the API when the flag says
 * boards read from SQLite, and to Firestore otherwise or on fallback. Writes to
 * the four boards go to the API only: the rules refuse a browser's write to
 * them. The sandbox board writes Firestore, through the shadowed wrappers.
 *
 * The API routes are backend_server/routes/areas/boards.js. Each read pair
 * below must return the same documents in the same order
 * (backend_server/scripts/compare-boards.js checks this on a dump).
 */

import {
  collection,
  doc,
  getCountFromServer,
  limit as limitTo,
  orderBy,
  query,
  startAfter,
  Timestamp,
  where,
  type DocumentData,
  type DocumentSnapshot,
} from 'firebase/firestore';

import { db } from '../../firebaseConfig';
import { trackedGetDoc, trackedGetDocsFromServer } from '../../utils/firestoreMetrics';
import { clearUserCache } from '../../utils/userCache';
import { apiRequest, ApiError, readArea, writeArea } from '../client';
import {
  addDocShadowed,
  deleteDocShadowed,
  updateDocShadowed,
  writeBatchShadowed,
  SERVER_TIME,
  arrayRemoveOf,
  arrayUnionOf,
  incrementBy,
  type WriteData,
} from '../shadow';
import { docsFromSnapshot, docsFromWire, fromWire, type AreaDoc } from '../wire';

const AREA = 'boards';

export type Board = 'messages' | 'filmClubMessages' | 'yas27Messages' | 'news' | 'issues' | 'testMessages';
export type IssueStatus = 'inprogress' | 'complete';

const SANDBOX: Board = 'testMessages';

const path = (board: Board, ...rest: string[]) => `/boards/${board}/${rest.map(encodeURIComponent).join('/')}`;
/** Every board but the sandbox writes through the API, whatever the read flag says. */
const onApi = (board: Board) => Promise.resolve(board !== SANDBOX);

/** Boards that live in SQLite only: no Firestore copy to fall back to. */
const SQLITE_ONLY: Board[] = ['yas27Messages'];

/** readArea for a board in the area; the sandbox reads Firestore, and a
 *  SQLite-only board reads the API whatever the flag says. */
function read<T>(board: Board, fromApi: () => Promise<T>, fromFirestore: () => Promise<T>): Promise<T> {
  if (board === SANDBOX) return fromFirestore();
  if (SQLITE_ONLY.includes(board)) return fromApi();
  return readArea(AREA, fromApi, fromFirestore);
}
const nowStamp = () => Timestamp.fromMillis(Date.now());

// ---------------------------------------------------------------------------
// Reads. Every board's rule: allow read: if isSignedIn().
// ---------------------------------------------------------------------------

/** Where the next page starts: the last post's sort value and id. A page read
 *  from Firestore also keeps its snapshot, for startAfter. */
export interface BoardCursor {
  at: number;
  id: string;
  snapshot?: DocumentSnapshot<DocumentData>;
}

export interface PageQuery {
  /** where('status', '==', status): the issues tabs. */
  status?: IssueStatus;
  /** where('showOnMain', '==', true): the main board's cross-posts. */
  crossPosted?: boolean;
  orderField?: 'lastActivityAt' | 'timestamp';
  limit: number;
  after?: BoardCursor | null;
}

export interface BoardPage {
  docs: AreaDoc[];
  cursor: BoardCursor | null;
}

/** One page of a board, newest first by orderField. orderBy leaves out posts
 *  without the field, on both sides. */
export function boardPage(board: Board, page: PageQuery): Promise<BoardPage> {
  const field = page.orderField ?? 'lastActivityAt';
  return read(
    board,
    async () => {
      const params = new URLSearchParams();
      if (page.status) params.set('status', page.status);
      if (page.crossPosted) params.set('main', '1');
      if (field === 'timestamp') params.set('order', 'timestamp');
      params.set('limit', String(page.limit));
      if (page.after) {
        params.set('afterAt', String(page.after.at));
        params.set('afterId', page.after.id);
      }
      const body = await apiRequest<{ docs: unknown[]; cursor: { at: number; id: string } | null }>(
        'GET',
        `${path(board, 'posts')}?${params}`,
      );
      return { docs: docsFromWire(body), cursor: body.cursor };
    },
    async () => {
      // A cursor from an API page has no snapshot: fetch the one post it names.
      let start: DocumentSnapshot<DocumentData> | undefined = page.after?.snapshot;
      if (page.after && !start) start = await trackedGetDoc(doc(db, board, page.after.id));
      const filters = [
        ...(page.crossPosted ? [where('showOnMain', '==', true)] : []),
        ...(page.status ? [where('status', '==', page.status)] : []),
      ];
      const snapshot = await trackedGetDocsFromServer(
        query(
          collection(db, board),
          ...filters,
          orderBy(field, 'desc'),
          ...(start ? [startAfter(start)] : []),
          limitTo(page.limit),
        ),
      );
      const last = snapshot.docs[snapshot.docs.length - 1];
      return {
        docs: docsFromSnapshot(snapshot),
        cursor: last ? { at: (last.get(field) as Timestamp).toMillis(), id: last.id, snapshot: last } : null,
      };
    },
  );
}

/** One post, whether or not it has lastActivityAt, or null. */
export function getPost(board: Board, postId: string): Promise<AreaDoc | null> {
  return read(
    board,
    async () => {
      try {
        const body = await apiRequest<{ doc: { id: string; data: unknown } }>('GET', path(board, 'posts', postId));
        return { id: String(body.doc.id), data: fromWire(body.doc.data) as DocumentData };
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },
    async () => {
      const snap = await trackedGetDoc(doc(db, board, postId));
      return snap.exists() ? { id: snap.id, data: snap.data() } : null;
    },
  );
}

/** A post's whole thread, oldest first. */
export function getReplies(board: Board, postId: string): Promise<AreaDoc[]> {
  return read(
    board,
    async () => docsFromWire(await apiRequest('GET', path(board, 'posts', postId, 'replies'))),
    async () =>
      docsFromSnapshot(await trackedGetDocsFromServer(query(collection(db, board, postId, 'replies'), orderBy('timestamp', 'asc')))),
  );
}

/** The newest `count` replies under each post, newest first. One request on
 *  the API; one query per post on Firestore, where a post whose read fails is
 *  left out rather than failing the rest. */
export function replyPreviews(board: Board, postIds: string[], count: number): Promise<{ id: string; docs: AreaDoc[] }[]> {
  if (postIds.length === 0) return Promise.resolve([]);
  return read(
    board,
    async () => {
      const body = await apiRequest<{ previews: { id: string; docs: unknown[] }[] }>(
        'GET',
        `${path(board, 'replies')}?posts=${postIds.map(encodeURIComponent).join(',')}&latest=${count}`,
      );
      return body.previews.map((preview) => ({ id: String(preview.id), docs: docsFromWire(preview) }));
    },
    async () => {
      const previews = await Promise.all(
        postIds.map(async (id) => {
          try {
            const snapshot = await trackedGetDocsFromServer(
              query(collection(db, board, id, 'replies'), orderBy('timestamp', 'desc'), limitTo(count)),
            );
            return { id, docs: docsFromSnapshot(snapshot) };
          } catch (error) {
            console.error('Error fetching reply preview:', error);
            return null;
          }
        }),
      );
      return previews.filter((preview): preview is { id: string; docs: AreaDoc[] } => preview !== null);
    },
  );
}

/** Every YAS27 pitch, by title: the posts carrying a pitch, which orderBy on
 *  one of its fields picks out without an index of its own. Admin only in
 *  practice — it is read when an admin places an event on the timetable. */
export async function listPitches(): Promise<AreaDoc[]> {
  return docsFromWire(await apiRequest('GET', path('yas27Messages', 'pitches')));
}

/** Issues still in progress, for the admin's nav badge. Counts issues without
 *  lastActivityAt too: there is no orderBy. */
export function openIssueCount(): Promise<number> {
  return read(
    'issues',
    async () => (await apiRequest<{ count: number }>('GET', `${path('issues', 'count')}?status=inprogress`)).count,
    async () =>
      (await getCountFromServer(query(collection(db, 'issues'), where('status', '==', 'inprogress')))).data().count,
  );
}

// ---------------------------------------------------------------------------
// Writes. On the API the server sets the author, name, avatar, times, counts
// and every other derived field; only what the member chose is sent.
// ---------------------------------------------------------------------------

/** Who is writing, for the sandbox's Firestore branch, which still writes the
 *  derived fields itself. */
export interface Author {
  uid: string;
  username: string;
  avatar: string;
}

export interface NewPost {
  text: string;
  imageId?: string;
  poll?: { question: string; options: string[]; multiple: boolean };
  /** Film club, YAS27 and news: also list the post on the message board. */
  showOnMain?: boolean;
  /** YAS27 only: the event this post proposes. */
  pitch?: Pitch;
}

export type PitchRoom = 'main' | 'function';

/** A YAS27 pitch. start ('HH:MM') and room are preferences, 'any' when the
 *  member does not mind and 'both' for the two rooms together; hosts are the
 *  uids of the members running it. */
export interface Pitch {
  title: string;
  start: string;
  room: PitchRoom | 'both' | 'any';
  minutes: number;
  hosts: string[];
  docUrl?: string;
}

/** The poster's profile tally, on the sandbox's Firestore branch. The API moves it in
 *  the same commit as the post. Fire-and-forget: a post that succeeded should
 *  not be reported as failed because its counter did not move. */
async function bumpPostCountOnFirestore(uid: string): Promise<void> {
  try {
    await updateDocShadowed(doc(db, 'users', uid), { postCount: incrementBy(1) });
    clearUserCache(uid);
  } catch (error) {
    console.error('Failed to update post count:', error);
  }
}

/** Post to a board. Returns the post as stored (on the sandbox, as written,
 *  with this device's clock standing in for the server's). */
export async function createPost(board: Board, input: NewPost, author: Author): Promise<AreaDoc> {
  const chosen: WriteData = { text: input.text };
  if (input.imageId) chosen.imageId = input.imageId;
  if (input.poll) {
    chosen.pollQuestion = input.poll.question;
    chosen.pollOptions = input.poll.options;
    chosen.pollMultiple = input.poll.multiple;
  }
  if (input.showOnMain) chosen.showOnMain = true;
  if (input.pitch) chosen.pitch = { ...input.pitch, hosts: [...input.pitch.hosts] };

  if (await onApi(board)) {
    return writeArea(AREA, async () => {
      const body = await apiRequest<{ id: string; data: unknown }>('POST', path(board, 'posts'), { body: chosen });
      return { id: String(body.id), data: fromWire(body.data) as DocumentData };
    });
  }

  const derived: WriteData = {
    userId: author.uid,
    username: author.username,
    avatar: author.avatar,
    reactedBy: [],
    reactionCount: 0,
    ...(input.poll && { pollVotes: {} }),
    ...(board === 'issues' && { status: 'inprogress' }),
  };
  const ref = await addDocShadowed(collection(db, board), {
    ...chosen,
    ...derived,
    timestamp: SERVER_TIME,
    lastActivityAt: SERVER_TIME,
  });
  void bumpPostCountOnFirestore(author.uid);
  return { id: ref.id, data: { ...chosen, ...derived, timestamp: nowStamp(), lastActivityAt: nowStamp() } };
}

/** Replace your selection on a poll. */
export async function votePoll(board: Board, postId: string, uid: string, selection: number[]): Promise<void> {
  if (await onApi(board)) {
    await writeArea(AREA, () => apiRequest('PUT', path(board, 'posts', postId, 'vote'), { body: { selection } }));
    return;
  }
  await updateDocShadowed(doc(db, board, postId), { [`pollVotes.${uid}`]: selection });
}

/** reactedBy in or out by the caller's uid, the count with it. `at` is the
 *  post, or the post and reply, ids. */
async function setReaction(board: Board, at: [string] | [string, string], uid: string, reacted: boolean): Promise<void> {
  const [postId, replyId] = at;
  if (await onApi(board)) {
    const segments = replyId ? ['posts', postId, 'replies', replyId] : ['posts', postId];
    await writeArea(AREA, () => apiRequest('PUT', path(board, ...segments, 'reaction'), { body: { reacted } }));
    return;
  }
  const ref = replyId ? doc(db, board, postId, 'replies', replyId) : doc(db, board, postId);
  await updateDocShadowed(ref, {
    reactedBy: reacted ? arrayUnionOf(uid) : arrayRemoveOf(uid),
    reactionCount: incrementBy(reacted ? 1 : -1),
  });
}

/** Like or unlike a post. */
export function setPostReaction(board: Board, postId: string, uid: string, reacted: boolean): Promise<void> {
  return setReaction(board, [postId], uid, reacted);
}

/** Like or unlike a reply. */
export function setReplyReaction(board: Board, postId: string, replyId: string, uid: string, reacted: boolean): Promise<void> {
  return setReaction(board, [postId, replyId], uid, reacted);
}

/** Change a post's text. The owner only (news: an admin who is the owner). */
export async function editPost(board: Board, postId: string, text: string): Promise<void> {
  if (await onApi(board)) {
    await writeArea(AREA, () => apiRequest('PATCH', path(board, 'posts', postId), { body: { text } }));
    return;
  }
  await updateDocShadowed(doc(db, board, postId), { text, editedAt: SERVER_TIME });
}

/** Move an issue between in progress and complete. */
export async function setIssueStatus(postId: string, status: IssueStatus): Promise<void> {
  if (await onApi('issues')) {
    await writeArea(AREA, () => apiRequest('PUT', path('issues', 'posts', postId, 'status'), { body: { status } }));
    return;
  }
  await updateDocShadowed(doc(db, 'issues', postId), { status });
}

/** Delete a post. On the API its replies go with it. */
export async function deletePost(board: Board, postId: string): Promise<void> {
  if (await onApi(board)) {
    await writeArea(AREA, () => apiRequest('DELETE', path(board, 'posts', postId)));
    return;
  }
  await deleteDocShadowed(doc(db, board, postId));
}

export interface NewReply {
  text: string;
  imageId?: string;
}

/** Reply to a post. Returns the reply's id. The server bumps the post and
 *  sets its count; on the sandbox the batch does. */
export async function createReply(board: Board, postId: string, input: NewReply, author: Author): Promise<string> {
  const chosen: WriteData = { text: input.text };
  if (input.imageId) chosen.imageId = input.imageId;

  if (await onApi(board)) {
    return writeArea(AREA, async () => {
      const body = await apiRequest<{ id: string }>('POST', path(board, 'posts', postId, 'replies'), { body: chosen });
      return String(body.id);
    });
  }

  // One batch so the reply and the parent's count can never drift apart.
  const replyRef = doc(collection(db, board, postId, 'replies'));
  await writeBatchShadowed(db)
    .set(replyRef, {
      ...chosen,
      userId: author.uid,
      timestamp: SERVER_TIME,
      username: author.username,
      avatar: author.avatar,
      reactedBy: [],
      reactionCount: 0,
    })
    .update(doc(db, board, postId), { lastActivityAt: SERVER_TIME, replyCount: incrementBy(1) })
    .commit();
  void bumpPostCountOnFirestore(author.uid);
  return replyRef.id;
}

/** Change a reply's text. The owner only. */
export async function editReply(board: Board, postId: string, replyId: string, text: string): Promise<void> {
  if (await onApi(board)) {
    await writeArea(AREA, () => apiRequest('PATCH', path(board, 'posts', postId, 'replies', replyId), { body: { text } }));
    return;
  }
  await updateDocShadowed(doc(db, board, postId, 'replies', replyId), { text, editedAt: SERVER_TIME });
}

/** Delete a reply. `shownCount` is the post's count as the page has it: on
 *  the sandbox a count already at zero is left alone, since the rules refuse a
 *  negative one. The API works the count out itself. */
export async function deleteReply(board: Board, postId: string, replyId: string, shownCount: number): Promise<void> {
  if (await onApi(board)) {
    await writeArea(AREA, () => apiRequest('DELETE', path(board, 'posts', postId, 'replies', replyId)));
    return;
  }
  const batch = writeBatchShadowed(db).delete(doc(db, board, postId, 'replies', replyId));
  if (shownCount > 0) batch.update(doc(db, board, postId), { replyCount: incrementBy(-1) });
  await batch.commit();
}

// ---------------------------------------------------------------------------
// Film Club Bot
// ---------------------------------------------------------------------------

/** Whether this board's writes go to the API, for a caller that builds a
 *  write of its own for the sandbox (the Film Club Bot's announcements). */
export const boardsOnApi = (board: Board) => onApi(board);

/** Admin: the server builds and posts the announcement. */
export function postFilmAnnouncementViaApi(board: Board, variant: 1 | 2 | 3): Promise<AreaDoc> {
  return writeArea(AREA, async () => {
    const body = await apiRequest<{ id: string; data: unknown }>('POST', path(board, 'film-announcement'), { body: { variant } });
    return { id: String(body.id), data: fromWire(body.data) as DocumentData };
  });
}

/** Admin, sandbox only: a bot post built in the browser. */
export async function createBotPostOnFirestore(board: Board, data: WriteData): Promise<string> {
  const ref = await addDocShadowed(collection(db, board), { ...data, timestamp: SERVER_TIME, lastActivityAt: SERVER_TIME });
  return ref.id;
}
