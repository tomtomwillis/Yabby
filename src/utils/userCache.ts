/**
 * The one way to read a profile. Every read goes through
 * src/api/areas/profiles.ts, which follows the profiles flag. This file only
 * reads and caches; profile writes are in that module.
 *
 * Which read to use:
 *   - loadUserProfile throws when the read fails. Use it wherever an empty
 *     profile would be acted on: a save, a post, "set a username first".
 *   - getUserProfile never throws, and shows the empty profile instead. Use it
 *     for drawing names and avatars.
 */

import type { DocumentData } from 'firebase/firestore';
import { readAllProfiles, readProfile } from '../api/areas/profiles';
import { readSocials, type Socials } from './socials';

const CACHE_DURATION = 30 * 60 * 1000; // 30 minutes

/** The profile fields worth keeping — all of them come from the one users/{uid}
    read, so carrying bio and location costs nothing beyond what the username
    lookup already paid for. */
export interface UserProfile {
  username: string;
  /** False where the profile carries no name of its own and username above is
      standing in for one. Posts are rejected by the rules in that state, since
      the name on the post would not be the name on the profile. */
  hasUsername: boolean;
  avatar: string;
  /** The avatar builder's choices; '' when never chosen. */
  color: string;
  shape: string;
  bio: string;
  pronouns: string;
  siteUrl: string;
  locationFlag: string;
  locationText: string;
  socials: Socials;
  /** The account's creation time in Firebase Auth. Null for anyone with no
      profile document to carry it, and for bots, which were never created. */
  joinedAt: Date | null;
  postCount: number;
  stickerCount: number;
  /** Kept by the travel API as recs are added and removed. */
  travelCount: number;
  nekoEnabled: boolean;
  designToolEnabled: boolean;
  /** Others may pick this member in the calendar's "calendar:" filter. */
  calendarPublic: boolean;
  /** This member's calendar feed link is offered on their profile. */
  calendarFeedPublic: boolean;
}

const EMPTY: UserProfile = {
  username: 'Anonymous',
  hasUsername: false,
  avatar: '',
  color: '',
  shape: '',
  bio: '',
  pronouns: '',
  siteUrl: '',
  locationFlag: '',
  locationText: '',
  socials: {},
  joinedAt: null,
  postCount: 0,
  stickerCount: 0,
  travelCount: 0,
  nekoEnabled: false,
  designToolEnabled: false,
  calendarPublic: false,
  calendarFeedPublic: false,
};

function toProfile(data: DocumentData): UserProfile {
  return {
    username: data.username || 'Anonymous',
    hasUsername: typeof data.username === 'string' && data.username.trim().length > 0,
    avatar: data.avatar || '',
    color: typeof data.color === 'string' ? data.color : '',
    shape: typeof data.shape === 'string' ? data.shape : '',
    bio: data.bio || '',
    pronouns: typeof data.pronouns === 'string' ? data.pronouns : '',
    siteUrl: data.siteUrl || '',
    locationFlag: data.locationFlag || '',
    locationText: data.locationText || '',
    socials: readSocials(data.socials),
    joinedAt: data.joinedAt?.toDate?.() ?? null,
    postCount: typeof data.postCount === 'number' ? data.postCount : 0,
    stickerCount: typeof data.stickerCount === 'number' ? data.stickerCount : 0,
    travelCount: typeof data.travelCount === 'number' ? data.travelCount : 0,
    nekoEnabled: data.nekoEnabled === true,
    designToolEnabled: data.designToolEnabled === true,
    calendarPublic: data.calendarPublic === true,
    calendarFeedPublic: data.calendarFeedPublic === true,
  };
}

type CacheEntry = UserProfile & { timestamp: number };

const cache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<UserProfile>>();

const STORAGE_KEY = 'yabbyville.userCache.v6';
const FLUSH_DELAY = 200;

/* Session storage rather than local: a profile that outlived the browser could
   show a stale username for days, where a tab's lifetime is a natural ceiling
   on how wrong it can get. CACHE_DURATION still applies on top, so the worst
   case is unchanged — this only stops a refresh re-reading every author on the
   page from Firestore.

   joinedAt is a Date, so it survives the round trip as an ISO string and is
   revived on the way back in. */
function hydrate(): void {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const stored = JSON.parse(raw) as Record<string, Omit<CacheEntry, 'joinedAt'> & { joinedAt: string | null }>;
    const now = Date.now();
    for (const [userId, entry] of Object.entries(stored)) {
      if (!entry || typeof entry.timestamp !== 'number') continue;
      if (now - entry.timestamp >= CACHE_DURATION) continue;
      cache.set(userId, { ...entry, joinedAt: entry.joinedAt ? new Date(entry.joinedAt) : null });
    }
  } catch {
    // Storage unavailable (private browsing), or a shape an older build wrote.
    // Either way the cache starts empty and refills itself.
  }
}

let flushTimer: ReturnType<typeof setTimeout> | null = null;

function flush(): void {
  flushTimer = null;
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(cache)));
  } catch {
    // Out of quota or no storage at all. Drop whatever is there rather than
    // leave a half-written entry behind; the in-memory cache is unaffected.
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // Nothing further to try.
    }
  }
}

/* Coalesced, because a board page resolves one profile per author and each
   would otherwise be its own synchronous write. Flushed on pagehide too — a
   refresh landing inside the debounce window is exactly the case this exists
   to serve. */
function persist(): void {
  if (flushTimer !== null) return;
  flushTimer = setTimeout(flush, FLUSH_DELAY);
}

if (typeof window !== 'undefined') {
  hydrate();
  window.addEventListener('pagehide', () => {
    if (flushTimer !== null) clearTimeout(flushTimer);
    flush();
  });
}

/** Clear a specific user from the cache (e.g. after profile update) */
export function clearUserCache(userId: string): void {
  cache.delete(userId);
  persist();
}

/** One member's profile, throwing if it could not be read. A member with no
    profile document is not a failure and comes back empty. Use this wherever an
    empty profile would be acted on rather than just drawn, or a failed read
    turns into "set a username" or "user not found". */
export async function loadUserProfile(userId: string): Promise<UserProfile> {
  const now = Date.now();
  const cached = cache.get(userId);

  if (cached && now - cached.timestamp < CACHE_DURATION) {
    return cached;
  }

  // Deduplicate concurrent fetches for the same userId
  const pending = inFlight.get(userId);
  if (pending) return pending;

  const promise = (async () => {
    try {
      const data = await readProfile(userId);
      const userData = data ? toProfile(data) : EMPTY;

      cache.set(userId, { ...userData, timestamp: Date.now() });
      persist();
      return userData;
    } finally {
      inFlight.delete(userId);
    }
  })();

  inFlight.set(userId, promise);
  return promise;
}

/** For drawing: never throws. A failed read shows as the empty profile for this
    render and is not cached, so the next one tries again. */
export async function getUserProfile(userId: string): Promise<UserProfile> {
  try {
    return await loadUserProfile(userId);
  } catch {
    return EMPTY;
  }
}

export type DirectoryEntry = UserProfile & { userId: string };

let directory: { entries: Promise<DirectoryEntry[]>; timestamp: number } | null = null;

/** Every member with a name of their own, alphabetised. One read per member, so
    it is held for as long as a single profile is, and each result primes the
    per-user cache — anyone opening a profile or hovering a name from the
    directory costs nothing further. */
export function getAllUserProfiles(): Promise<DirectoryEntry[]> {
  if (directory && Date.now() - directory.timestamp < CACHE_DURATION) {
    return directory.entries;
  }

  const entries = readAllProfiles().then((docs) => {
    const now = Date.now();
    const list: DirectoryEntry[] = [];
    docs.forEach((userDoc) => {
      const profile = toProfile(userDoc.data);
      cache.set(userDoc.id, { ...profile, timestamp: now });
      if (profile.hasUsername) list.push({ ...profile, userId: userDoc.id });
    });
    persist();
    return list.sort((a, b) => a.username.localeCompare(b.username, undefined, { sensitivity: 'base' }));
  });

  directory = { entries, timestamp: Date.now() };
  entries.catch(() => {
    directory = null;
  });
  return entries;
}

/** Forget every profile, after a change that touches many of them. */
export function clearAllUserCache(): void {
  cache.clear();
  directory = null;
  persist();
}
