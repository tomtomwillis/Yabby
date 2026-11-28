import { useEffect, useState } from 'react';
import { apiRequest } from '../api/http';
import { ApiError } from '../api/areaClient';
import { useAdmin } from '../utils/useAdmin';
import './WritebackBanner.css';

// Admins only: a loud bar when the write-back to Firestore is stuck or the data
// store is down, so nobody finds out a week later. Delete this component, its
// CSS and its line in App.tsx at the migration's exit, with the write-back.

const CHECK_EVERY_MS = 5 * 60 * 1000;

type Health = { writeback: { pending: number; oldestAgeMs: number | null; stuck: boolean } };

async function problem(): Promise<string | null> {
  try {
    const { writeback } = await apiRequest<Health>('GET', '/health');
    if (!writeback.stuck) return null;
    const minutes = writeback.oldestAgeMs ? Math.round(writeback.oldestAgeMs / 60000) : 0;
    return `Write-back to Firestore is stuck: ${writeback.pending} change(s) waiting, oldest ${minutes} min. Check journald for WRITEBACK-FAILED.`;
  } catch (error) {
    // Offline or a timeout is this browser's problem, not the server's.
    if (error instanceof ApiError && error.status >= 500) {
      return `The data store health check failed (${error.status}). Moved areas may be down.`;
    }
    return null;
  }
}

export default function WritebackBanner() {
  const { isAdmin } = useAdmin();
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    const check = () => problem().then((next) => { if (!cancelled) setMessage(next); });
    void check();
    const timer = setInterval(check, CHECK_EVERY_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [isAdmin]);

  if (!isAdmin || !message) return null;
  return <div className="writeback-banner" role="alert">{message}</div>;
}
