import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiClientError, portalApi, StaleAuthResponseError } from '../../lib/api.js';
import {
  broadcastAuthEvent,
  clearClientAuthState,
  getClientAuthEpoch,
  subscribeAuthEvents,
  type AuthSyncEvent,
} from '../../lib/auth-sync.js';

export { clearClientAuthState, getClientAuthEpoch };

export type SignOutPhase = 'idle' | 'signing_out' | 'signed_out' | 'failed';

export interface SignOutState {
  phase: SignOutPhase;
  message: string | null;
}

const IDLE_STATE: SignOutState = { phase: 'idle', message: null };

export interface UseSignOutOptions {
  csrfToken: string | null | undefined;
  activeSession?: { userId: string; activeRoleContext: string } | null;
  onSessionCleared?: () => void;
  onSignedOutRedirect?: (targetUrl: string) => void;
}

function redirectTargetForEvent(type: AuthSyncEvent['type']): string {
  if (type === 'SIGNED_OUT') return '/?signedOut=other_tab';
  if (type === 'SESSION_EXPIRED') return '/?signedOut=expired';
  if (type === 'ACCESS_REVOKED') return '/?signedOut=access_revoked';
  return '/?signedOut=account_changed';
}

function messageForEvent(type: AuthSyncEvent['type']): string {
  if (type === 'SIGNED_OUT') {
    return 'You were signed out in another browser tab. Private portal information has been cleared.';
  }
  if (type === 'SESSION_EXPIRED') {
    return 'Your session expired. Private portal information has been cleared.';
  }
  if (type === 'ACCESS_REVOKED') {
    return 'Your active role is no longer authorized. Private portal information has been cleared.';
  }
  return 'Your active account or role changed in another browser tab. Private portal information has been cleared.';
}

/**
 * Centralized, single-flight sign-out and cross-tab auth-sync hook shared
 * across all authenticated views (`PM-11` & `RA-04`).
 * - Immediately hides private content (`phase: 'signing_out'`) before network completion.
 * - Broadcasts zero-PII auth events across same-origin tabs ONLY after server-confirmed
 *   revocation (`200`), confirmed expiry (`401`), or detected account/role change.
 * - Never broadcasts or fakes logout success on offline/`5xx`/`403` failures.
 * - Clears caches, sessionStorage, and bumps `clientAuthEpoch` so delayed responses
 *   can never repopulate previous-account state.
 * - Revalidates session on `visibilitychange`, `focus`, and bfcache `pageshow` restore.
 */
export function useSignOut({
  csrfToken,
  activeSession,
  onSessionCleared,
  onSignedOutRedirect,
}: UseSignOutOptions) {
  const [signOutState, setSignOutState] = useState<SignOutState>(IDLE_STATE);
  const inFlightRef = useRef(false);
  const revalidatingRef = useRef(false);
  const csrfRef = useRef<string | null>(csrfToken ?? null);
  const phaseRef = useRef<SignOutPhase>('idle');
  const activeSessionRef = useRef(activeSession ?? null);
  const onClearedRef = useRef(onSessionCleared);
  const redirectRef = useRef(onSignedOutRedirect);

  useEffect(() => {
    csrfRef.current = csrfToken ?? null;
  }, [csrfToken]);
  useEffect(() => {
    phaseRef.current = signOutState.phase;
  }, [signOutState.phase]);
  useEffect(() => {
    activeSessionRef.current = activeSession ?? null;
  }, [activeSession]);
  useEffect(() => {
    onClearedRef.current = onSessionCleared;
  }, [onSessionCleared]);
  useEffect(() => {
    redirectRef.current = onSignedOutRedirect;
  }, [onSignedOutRedirect]);

  const redirect = useCallback((targetUrl: string) => {
    if (redirectRef.current) {
      redirectRef.current(targetUrl);
    } else {
      window.location.replace(targetUrl);
    }
  }, []);

  const clearAndRedirect = useCallback(
    (type: AuthSyncEvent['type']) => {
      if (phaseRef.current === 'signed_out') return;
      phaseRef.current = 'signed_out';
      clearClientAuthState();
      onClearedRef.current?.();
      setSignOutState({
        phase: 'signed_out',
        message: messageForEvent(type),
      });
      redirect(redirectTargetForEvent(type));
    },
    [redirect],
  );

  // Cross-tab & same-tab auth state listener (BroadcastChannel + storage fallback)
  useEffect(() => {
    return subscribeAuthEvents((event) => {
      if (inFlightRef.current) return;
      // Only react if this view had an active session or hasn't already redirected
      if (phaseRef.current === 'signed_out') return;
      clearAndRedirect(event.type);
    });
  }, [clearAndRedirect]);

  // Revalidate authoritative server session on bfcache restore, tab focus, or visibility restore
  useEffect(() => {
    const revalidate = async () => {
      const expected = activeSessionRef.current;
      if (!expected || inFlightRef.current || revalidatingRef.current) return;
      if (phaseRef.current !== 'idle') return;
      revalidatingRef.current = true;
      try {
        const fresh = await portalApi.getSession();
        if (inFlightRef.current || phaseRef.current !== 'idle') return;
        if (
          fresh.user.id !== expected.userId ||
          fresh.activeRoleContext !== expected.activeRoleContext
        ) {
          const evType: AuthSyncEvent['type'] =
            fresh.user.id !== expected.userId ? 'ACCOUNT_CHANGED' : 'ROLE_CONTEXT_CHANGED';
          clearAndRedirect(evType);
          broadcastAuthEvent(evType);
        }
      } catch (err) {
        if (err instanceof StaleAuthResponseError) return;
        if (err instanceof ApiClientError && err.status === 401) {
          clearAndRedirect('SESSION_EXPIRED');
          broadcastAuthEvent('SESSION_EXPIRED');
        } else if (
          err instanceof ApiClientError &&
          err.status === 403 &&
          err.code === 'ROLE_GRANT_REVOKED'
        ) {
          // Authoritative loss of active role grant clears private state immediately;
          // ordinary resource-specific 403s, 5xx errors, and network failures do NOT.
          clearAndRedirect('ACCESS_REVOKED');
          broadcastAuthEvent('ACCESS_REVOKED');
        }
        // Ignore ordinary 403s, 5xx availability failures, and transient network errors
      } finally {
        revalidatingRef.current = false;
      }
    };

    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        clearClientAuthState();
        onClearedRef.current?.();
        window.location.reload();
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') void revalidate();
    };
    const handleFocus = () => {
      void revalidate();
    };

    window.addEventListener('pageshow', handlePageShow);
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);
    return () => {
      window.removeEventListener('pageshow', handlePageShow);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
    };
  }, [clearAndRedirect]);

  const performSignOut = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    const token = csrfRef.current;

    // Immediately hide private UI before awaiting the server response
    setSignOutState({
      phase: 'signing_out',
      message: 'Ending your session securely…',
    });

    if (!token) {
      clearClientAuthState();
      onClearedRef.current?.();
      broadcastAuthEvent('SESSION_EXPIRED');
      setSignOutState({
        phase: 'signed_out',
        message: 'No active session token remained on this page. Redirecting to sign-in…',
      });
      inFlightRef.current = false;
      redirect('/?signedOut=expired');
      return;
    }

    try {
      await portalApi.logout(token);
      clearClientAuthState();
      onClearedRef.current?.();
      broadcastAuthEvent('SIGNED_OUT');
      setSignOutState({
        phase: 'signed_out',
        message: 'You have been signed out safely.',
      });
      redirect('/');
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        clearClientAuthState();
        onClearedRef.current?.();
        broadcastAuthEvent('SESSION_EXPIRED');
        setSignOutState({
          phase: 'signed_out',
          message: 'Your session had already expired. Redirecting to sign-in…',
        });
        redirect('/?signedOut=expired');
        return;
      }

      // Server did NOT confirm revocation -> keep private UI hidden and do NOT broadcast SIGNED_OUT.
      const isServerError = err instanceof ApiClientError && err.status >= 500;
      const isForbidden = err instanceof ApiClientError && err.status === 403;
      setSignOutState({
        phase: 'failed',
        message: isServerError
          ? 'The portal server returned an error before confirming sign-out.'
          : isForbidden
            ? 'The server could not verify this sign-out request.'
            : 'We could not reach the portal server to confirm sign-out.',
      });
    } finally {
      inFlightRef.current = false;
    }
  }, [redirect]);

  return {
    signOutState,
    startSignOut: performSignOut,
    retrySignOut: performSignOut,
    isSigningOut: signOutState.phase === 'signing_out',
  };
}
