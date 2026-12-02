import { useEffect } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../firebaseConfig';
import type { User } from 'firebase/auth';
import { setJoinedAt } from '../api/areas/profiles';
import { clearUserCache, loadUserProfile } from './userCache';

/** Copies the account's creation time onto the profile the first time someone
    signs in without one. Goes through the same cached profile read the board
    already does, so on a normal session it costs no extra reads; the write
    only ever happens once per account.
    Silent on failure: anyone who has not saved a profile with a username has
    nothing to stamp, and a failed read or write is tried at the next sign-in. */
async function ensureJoinedAt(user: User): Promise<void> {
  try {
    const profile = await loadUserProfile(user.uid);
    if (profile.joinedAt || !profile.hasUsername) return;
    await setJoinedAt(user);
    clearUserCache(user.uid);
  } catch {
    // Until then there is nothing to show in the gutter.
  }
}

/** Stamps a join date on the signed-in user's profile the first time they log
    in without one. Mount this once, at the app root — it listens for the auth
    state rather than hanging off a route, so it fires on sign-in and on a
    restored session, but not again on every navigation. */
export function useJoinDate(): void {
  useEffect(() => onAuthStateChanged(auth, (user) => {
    if (user) void ensureJoinedAt(user);
  }), []);
}
