import { useState, useEffect } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../firebaseConfig';
import { readRole, type Role } from '../api/areas/roles';

const ROLE_CACHE_TTL = 30 * 60 * 1000; // 30 minutes

const cache = new Map<string, { granted: boolean; timestamp: number }>();
/** Concurrent mounts must share one read — the nav renders in both the header
    and the home index, so without this every shell mount pays twice. */
const inFlight = new Map<string, Promise<boolean>>();

async function hasRole(role: Role, uid: string): Promise<boolean> {
  const key = `${role}:${uid}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.timestamp < ROLE_CACHE_TTL) return cached.granted;

  const pending = inFlight.get(key);
  if (pending) return pending;

  const promise = (async () => {
    try {
      const known = await readRole(uid, role);
      const timestamp = Date.now();
      // The API answers every role at once; keep them all.
      for (const [name, granted] of Object.entries(known)) {
        cache.set(`${name}:${uid}`, { granted: granted === true, timestamp });
      }
      return known[role] === true;
    } catch (error) {
      console.error(`Error checking ${role} status:`, error);
      return false;
    } finally {
      inFlight.delete(key);
    }
  })();

  inFlight.set(key, promise);
  return promise;
}

/** Whether the signed-in member holds `role`. Cached across component
 *  instances and deduplicated across simultaneous mounts. */
export function useRoleFlag(role: Role): { granted: boolean; loading: boolean } {
  const [granted, setGranted] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        if (!cancelled) {
          setGranted(false);
          setLoading(false);
        }
        return;
      }
      const result = await hasRole(role, user.uid);
      if (cancelled) return;
      setGranted(result);
      setLoading(false);
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [role]);

  return { granted, loading };
}
