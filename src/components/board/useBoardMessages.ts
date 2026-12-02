import { useState, useEffect, useCallback, useRef } from 'react';
import { auth } from '../../firebaseConfig';
import { getUserProfile } from '../../utils/userCache';
import { boardPage, getPost, getReplies, replyPreviews, type Board, type BoardCursor } from '../../api/areas/boards';
import type { CrossPostSource, Message, Reaction } from '../../types/firestore';
import {
  CROSS_POST_CHUNK,
  MESSAGES_PER_PAGE,
  appendPage,
  applyReplyPreviews,
  asBoardDoc,
  mapMessageDoc,
  mapReplyDoc,
  moreToRead,
  newSourceCursors,
  pinMessage,
  takeMergedPage,
  type SourceCursor,
} from './boardData';

type Cursor = SourceCursor<BoardCursor>;

interface Options {
  collectionName: Board;
  statusFilter?: 'inprogress' | 'complete';
  crossPostSources: CrossPostSource[];
  replyPreviewCount: number;
  highlightMessageId?: string;
  enableReactions: boolean;
  enableReplies: boolean;
}

// Resolve reactor usernames for the hover tooltip from the reactedBy uid
// array via the shared user cache — no subcollection reads.
const resolveReactions = async (reactedBy: string[]): Promise<Reaction[]> => {
  return Promise.all(
    reactedBy.map(async (uid) => {
      const data = await getUserProfile(uid);
      return { userId: uid, username: data.username, timestamp: null };
    }),
  );
};

/** The board's list: its pages, merged with any cross-posted boards, the
 *  replies under each post, and the names behind reactions and votes. */
export function useBoardMessages({
  collectionName,
  statusFilter,
  crossPostSources,
  replyPreviewCount,
  highlightMessageId,
  enableReactions,
  enableReplies,
}: Options) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(true);
  const [expandedReplies, setExpandedReplies] = useState<Set<string>>(new Set());
  const [hasMore, setHasMore] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const sourcesRef = useRef<Cursor[]>([]);

  /* Which collection a post's writes go to. A cross-posted thread is shown here
     but belongs to the board it came from, so everything done to it — reacting,
     replying, editing, deleting — lands there and shows on both. */
  const boardOf = (message: Message): Board => (message.sourceBoard?.collection as Board | undefined) ?? collectionName;

  const highlightFetchedRef = useRef(false);
  const highlightScrolledRef = useRef(false);

  useEffect(() => {
    loadInitialMessages();
    // No listeners — nothing to clean up.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enableReactions, enableReplies]);

  // Deep link: pin the linked message if it's beyond the first page, then scroll to it once.
  useEffect(() => {
    if (!highlightMessageId || loadingMessages) return;
    const present = messages.some((m) => m.id === highlightMessageId);
    if (!present && !highlightFetchedRef.current) {
      highlightFetchedRef.current = true;
      (async () => {
        try {
          const linked = await getPost(collectionName, highlightMessageId);
          if (linked) {
            const pinned = mapMessageDoc(asBoardDoc(linked), auth.currentUser?.uid);
            setMessages((prev) => pinMessage(prev, pinned));
          }
        } catch (error) {
          console.error('Error fetching linked message:', error);
        }
      })();
      return;
    }
    if (present && !highlightScrolledRef.current) {
      highlightScrolledRef.current = true;
      setTimeout(() => {
        document.getElementById(`mb-msg-${highlightMessageId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 100);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlightMessageId, loadingMessages, messages]);

  /* The next chunk of one board, appended to whatever of it is still buffered. */
  const fillSource = async (state: Cursor) => {
    const board = (state.source ? state.source.collection : collectionName) as Board;
    const size = state.source ? CROSS_POST_CHUNK : MESSAGES_PER_PAGE;

    let page;
    try {
      page = await boardPage(board, {
        crossPosted: Boolean(state.source),
        status: state.source ? undefined : statusFilter,
        orderField: state.source ? state.source.orderField : 'lastActivityAt',
        limit: size,
        after: state.cursor,
      });
    } catch (error) {
      // A board that cannot be read is dropped rather than allowed to take the
      // list down with it: the one you are actually on still has to load.
      if (!state.source) throw error;
      console.error(`Error reading cross-posts from ${board}:`, error);
      state.exhausted = true;
      return;
    }

    if (page.docs.length < size) state.exhausted = true;
    if (page.cursor) state.cursor = page.cursor;
    const uid = auth.currentUser?.uid;
    state.buffer.push(...page.docs.map((d) => mapMessageDoc(asBoardDoc(d), uid, state.source ?? undefined)));
  };

  const loadInitialMessages = async () => {
    setLoadingMessages(true);
    setLoadError(false);
    try {
      const states = newSourceCursors<BoardCursor>(crossPostSources);
      sourcesRef.current = states;

      const loaded = await takeMergedPage(states, MESSAGES_PER_PAGE, fillSource);
      setHasMore(moreToRead(states));
      setMessages(loaded);
      fetchReplyPreviews(loaded);
    } catch (error) {
      console.error('Error fetching messages:', error);
      setLoadError(true);
    } finally {
      setLoadingMessages(false);
    }
  };

  const loadMoreMessages = async () => {
    if (!hasMore || loadingMore) return;
    setLoadingMore(true);
    try {
      const states = sourcesRef.current;
      const newMessages = await takeMergedPage(states, MESSAGES_PER_PAGE, fillSource);
      setHasMore(moreToRead(states));
      setMessages((prev) => appendPage(prev, newMessages));
      fetchReplyPreviews(newMessages);
    } catch (error) {
      console.error('Error loading more messages:', error);
    } finally {
      setLoadingMore(false);
    }
  };

  /* The newest few replies for each message that has any, so a collapsed
     thread still shows where it got to. One request per board on the page. */
  const fetchReplyPreviews = useCallback(async (loaded: Message[]) => {
    if (replyPreviewCount <= 0) return;
    const targets = loaded.filter((m) => (m.replyCount ?? 0) > 0 && !m.repliesLoaded && !m.replies);
    if (targets.length === 0) return;

    const byBoard = new Map<Board, string[]>();
    for (const m of targets) {
      const board = boardOf(m);
      byBoard.set(board, [...(byBoard.get(board) ?? []), m.id]);
    }
    const uid = auth.currentUser?.uid;
    const previews = (
      await Promise.all(
        [...byBoard].map(async ([board, postIds]) => {
          try {
            return await replyPreviews(board, postIds, replyPreviewCount);
          } catch (error) {
            console.error('Error fetching reply previews:', error);
            return [];
          }
        }),
      )
    ).flat();
    // Fetched newest-first so the limit takes the right end; the thread
    // itself reads oldest-first.
    setMessages((prev) =>
      applyReplyPreviews(
        prev,
        previews.map((p) => ({ id: p.id, replies: p.docs.map((d) => mapReplyDoc(asBoardDoc(d), uid)).reverse() })),
      ),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collectionName, replyPreviewCount]);

  // Lazy-fetch replies for a specific message on first expand. The count on
  // the post stays as the server set it.
  const fetchRepliesFor = useCallback(async (board: Board, messageId: string) => {
    try {
      const uid = auth.currentUser?.uid;
      const replies = (await getReplies(board, messageId)).map((d) => mapReplyDoc(asBoardDoc(d), uid));
      setMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, replies, repliesLoaded: true } : m)),
      );
    } catch (error) {
      console.error('Error fetching replies:', error);
    }
  }, []);

  const handleToggleReplies = (message: Message) => {
    const messageId = message.id;
    setExpandedReplies((prev) => {
      const next = new Set(prev);
      if (next.has(messageId)) {
        next.delete(messageId);
      } else {
        next.add(messageId);
      }
      return next;
    });
    if (!message.repliesLoaded && (message.replyCount ?? 0) > 0) {
      fetchRepliesFor(boardOf(message), messageId);
    }
  };

  const handleReactionHover = useCallback(async (messageId: string) => {
    const msg = messages.find((m) => m.id === messageId);
    if (!msg || msg.reactions || !msg.reactedBy?.length) return;
    try {
      const reactions = await resolveReactions(msg.reactedBy);
      setMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, reactions } : m)),
      );
    } catch (error) {
      console.error('Error resolving reactions:', error);
    }
  }, [messages]);

  const handleReplyReactionHover = useCallback(async (messageId: string, replyId: string) => {
    const reply = messages.find((m) => m.id === messageId)?.replies?.find((r) => r.id === replyId);
    if (!reply || reply.reactions || !reply.reactedBy?.length) return;
    try {
      const reactions = await resolveReactions(reply.reactedBy);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? {
                ...m,
                replies: m.replies?.map((r) => (r.id === replyId ? { ...r, reactions } : r)),
              }
            : m,
        ),
      );
    } catch (error) {
      console.error('Error resolving reply reactions:', error);
    }
  }, [messages]);

  const handlePollVoterHover = async (messageId: string, optionIndex: number) => {
    const msg = messages.find((m) => m.id === messageId);
    if (!msg?.pollVotes || msg.pollVoterNames?.[optionIndex]) return;
    const uids = Object.entries(msg.pollVotes)
      .filter(([, selection]) => selection.includes(optionIndex))
      .map(([uid]) => uid);
    if (uids.length === 0) return;
    try {
      const names = await Promise.all(uids.map(async (uid) => (await getUserProfile(uid)).username));
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? { ...m, pollVoterNames: { ...m.pollVoterNames, [optionIndex]: names } }
            : m,
        ),
      );
    } catch (error) {
      console.error('Error resolving poll voters:', error);
    }
  };

  return {
    messages,
    setMessages,
    loadingMessages,
    loadError,
    hasMore,
    loadingMore,
    expandedReplies,
    setExpandedReplies,
    boardOf,
    loadInitialMessages,
    loadMoreMessages,
    handleToggleReplies,
    handleReactionHover,
    handleReplyReactionHover,
    handlePollVoterHover,
  };
}
