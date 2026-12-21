import type { QueryClient } from '@tanstack/react-query';

export type AuthSyncEventType =
  | 'SIGNED_OUT'
  | 'SESSION_EXPIRED'
  | 'ACCOUNT_CHANGED'
  | 'ROLE_CONTEXT_CHANGED'
  | 'ACCESS_REVOKED';

export interface AuthSyncEvent {
  type: AuthSyncEventType;
  nonce: string;
  ts: number;
}

const CHANNEL_NAME = 'placemd.auth';
const STORAGE_SIGNAL_KEY = 'placemd.auth.event';

let clientAuthEpoch = 0;
let registeredQueryClient: QueryClient | null = null;
const sameTabListeners = new Set<(event: AuthSyncEvent) => void>();
const seenNonces = new Set<string>();

function createNonce(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function recordNonceOnce(nonce: string): boolean {
  if (seenNonces.has(nonce)) return false;
  seenNonces.add(nonce);
  if (seenNonces.size > 100) {
    const first = seenNonces.values().next().value;
    if (first) seenNonces.delete(first);
  }
  return true;
}

/**
 * Thrown when an authenticated response resolves after the client auth epoch
 * changed (e.g., sign-out, expiry, or account switch in another tab).
 * Callers ignore this error so stale data never repopulates the UI (`RA-04`).
 */
export class StaleAuthResponseError extends Error {
  constructor() {
    super('Response discarded because the authentication state changed.');
    this.name = 'StaleAuthResponseError';
  }
}

export function getClientAuthEpoch(): number {
  return clientAuthEpoch;
}

export function registerAppQueryClient(client: QueryClient | null): void {
  registeredQueryClient = client;
}

/**
 * Clears transient client storage, cancels/clears any React Query cache,
 * and increments the auth epoch so delayed in-flight requests are ignored.
 * Never touches server cookies — server-side session state remains authoritative.
 */
export function clearClientAuthState(): void {
  clientAuthEpoch += 1;
  if (registeredQueryClient) {
    try {
      void registeredQueryClient.cancelQueries();
      registeredQueryClient.clear();
    } catch {
      // Best-effort cache clear
    }
  }
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.clear();
    } catch {
      // Storage may be disabled in strict privacy contexts
    }
    try {
      for (const key of Object.keys(window.localStorage)) {
        if (key.startsWith('placemd.') && key !== STORAGE_SIGNAL_KEY) {
          window.localStorage.removeItem(key);
        }
      }
    } catch {
      // Ignore storage access errors
    }
  }
}

/**
 * Broadcasts a minimal, zero-PII authentication state signal across same-origin
 * tabs (`BroadcastChannel` + `localStorage` fallback) and same-tab listeners.
 * NEVER include tokens, cookies, credentials, emails, roll numbers, or records.
 */
export function broadcastAuthEvent(type: AuthSyncEventType): void {
  const event: AuthSyncEvent = {
    type,
    nonce: createNonce(),
    ts: Date.now(),
  };
  recordNonceOnce(event.nonce);

  for (const listener of sameTabListeners) {
    try {
      listener(event);
    } catch {
      // Keep notifying remaining listeners
    }
  }

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const ch = new BroadcastChannel(CHANNEL_NAME);
      ch.postMessage(event);
      ch.close();
    } catch {
      // Fall through to storage signal
    }
  }

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_SIGNAL_KEY, JSON.stringify(event));
    } catch {
      // Ignore storage quota/access errors
    }
  }
}

function parseSignal(raw: unknown): AuthSyncEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<AuthSyncEvent>;
  if (
    (candidate.type === 'SIGNED_OUT' ||
      candidate.type === 'SESSION_EXPIRED' ||
      candidate.type === 'ACCOUNT_CHANGED' ||
      candidate.type === 'ROLE_CONTEXT_CHANGED' ||
      candidate.type === 'ACCESS_REVOKED') &&
    typeof candidate.nonce === 'string' &&
    candidate.nonce.length > 0 &&
    typeof candidate.ts === 'number'
  ) {
    return { type: candidate.type, nonce: candidate.nonce, ts: candidate.ts };
  }
  return null;
}

/**
 * Subscribes to same-tab and cross-tab auth state events, deduplicating by nonce.
 * Returns an unsubscribe cleanup callback.
 */
export function subscribeAuthEvents(handler: (event: AuthSyncEvent) => void): () => void {
  const dispatch = (raw: unknown) => {
    const parsed = parseSignal(raw);
    if (!parsed || !recordNonceOnce(parsed.nonce)) return;
    handler(parsed);
  };

  sameTabListeners.add(handler);

  let channel: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel(CHANNEL_NAME);
      channel.addEventListener('message', (msg) => dispatch(msg.data));
    } catch {
      channel = null;
    }
  }

  const onStorage = (ev: StorageEvent) => {
    if (ev.key !== STORAGE_SIGNAL_KEY || !ev.newValue) return;
    try {
      dispatch(JSON.parse(ev.newValue));
    } catch {
      // Ignore malformed signal payloads
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }

  return () => {
    sameTabListeners.delete(handler);
    if (channel) {
      try {
        channel.close();
      } catch {
        // Ignore close errors
      }
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}
