/**
 * Client-side Cloud Sync controller for two-way synchronization with `/api/sync`
 * (and thus Telegram / Hermes Agent / Mobile / Desktop).
 */

import { getLocalSyncSnapshot, applySyncedState } from './db.js';
import { validateBackupPayload } from './backup.js';

const SYNC_TOKEN_KEY = 'kardo_sync_token';
const LAST_SYNC_KEY = 'kardo_last_sync_at';

let syncTimer = null;
let inflightSync = null;
let pendingFollowUpCallback = null;
let followUpRequested = false;

export function getSyncToken() {
  try {
    return localStorage.getItem(SYNC_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setSyncToken(token) {
  try {
    const clean = String(token || '').trim();
    if (clean) localStorage.setItem(SYNC_TOKEN_KEY, clean);
    else localStorage.removeItem(SYNC_TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export function getLastSyncAt() {
  try {
    return localStorage.getItem(LAST_SYNC_KEY);
  } catch {
    return null;
  }
}

function setLastSyncAt(iso = new Date().toISOString()) {
  try {
    localStorage.setItem(LAST_SYNC_KEY, iso);
  } catch {
    // ignore
  }
}

export function isSyncEnabled() {
  return Boolean(getSyncToken());
}

/**
 * Performs an immediate two-way sync against `/api/sync`.
 * Coalesces concurrent calls so rapid mutations never race.
 * @returns {Promise<{ ok: boolean, skipped?: boolean, error?: string }>}
 */
export async function syncWithCloud() {
  const token = getSyncToken();
  if (!token) return { ok: false, skipped: true };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, error: 'OFFLINE' };
  }

  if (inflightSync) return inflightSync;

  inflightSync = (async () => {
    try {
      const localPayload = await getLocalSyncSnapshot();
      const resp = await fetch('/api/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(localPayload)
      });

      if (!resp.ok) {
        if (resp.status === 401) return { ok: false, error: 'UNAUTHORIZED' };
        return { ok: false, error: `HTTP_${resp.status}` };
      }

      const raw = await resp.json();
      const merged = validateBackupPayload(raw);
      await applySyncedState(merged);
      setLastSyncAt();
      return { ok: true };
    } catch {
      return { ok: false, error: 'NETWORK' };
    } finally {
      inflightSync = null;
      if (followUpRequested) {
        followUpRequested = false;
        const cb = pendingFollowUpCallback;
        pendingFollowUpCallback = null;
        scheduleCloudSync(cb, 250);
      }
    }
  })();

  return inflightSync;
}

/**
 * Schedules a debounced background sync after local mutations.
 * @param {() => Promise<void>} [onSynced]
 * @param {number} [delayMs]
 */
export function scheduleCloudSync(onSynced, delayMs = 1500) {
  if (!isSyncEnabled()) return;
  if (inflightSync) {
    followUpRequested = true;
    if (typeof onSynced === 'function') pendingFollowUpCallback = onSynced;
    return;
  }
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(async () => {
    syncTimer = null;
    const res = await syncWithCloud();
    if (res.ok && typeof onSynced === 'function') {
      await onSynced();
    }
  }, delayMs);
}
