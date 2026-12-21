import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiClientError, portalApi } from '../../lib/api.js';

export type SignOutPhase = 'idle' | 'signing_out' | 'signed_out' | 'failed';

export interface SignOutState {
  phase: SignOutPhase;
  message: string | null;
}

const IDLE_STATE: SignOutState = { phase: 'idle', message: null };

let clientAuthEpoch = 0;

export function getClientAuthEpoch(): number {
  return clientAuthEpoch;
}

/**
 * Clears any transient client-side auth storage keys and bumps the epoch so
 * in-flight authenticated requests cannot restore previous-user data (`PM-11`).
 */
export function clearClientAuthState(): void {
  clientAuthEpoch += 1;
  try {
    window.sessionStorage.clear();
  } catch {
    // Storage may be disabled in strict privacy contexts
  }
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (key.startsWith('placemd.')) {
        window.localStorage.removeItem(key);
      }
    }
  } catch {
    // Ignore storage access errors
  }
}

export interface UseSignOutOptions {
  csrfToken: string | null | undefined;
  onSessionCleared?: () => void;
  onSignedOutRedirect?: (targetUrl: string) => void;
}

/**
 * Centralized, single-flight sign-out hook shared across all authenticated views (`PM-11`).
 * - Immediately hides private content (`phase: 'signing_out'`) before network completion.
 * - Prevents duplicate submissions during rapid repeated clicks.
 * - Distinguishes confirmed revocation (`200`), already-expired sessions (`401`),
 *   and unconfirmed failures (network / `5xx` / `403`).
 * - Never navigates to `/` as if sign-out succeeded when revocation was not confirmed.
 * - Forces reload on bfcache `pageshow` restore so Back navigation re-verifies auth state.
 */
export function useSignOut({
  csrfToken,
  onSessionCleared,
  onSignedOutRedirect,
}: UseSignOutOptions) {
  const [signOutState, setSignOutState] = useState<SignOutState>(IDLE_STATE);
  const inFlightRef = useRef(false);
  const csrfRef = useRef<string | null>(csrfToken ?? null);

  useEffect(() => {
    csrfRef.current = csrfToken ?? null;
  }, [csrfToken]);

  useEffect(() => {
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        clearClientAuthState();
        window.location.reload();
      }
    };
    window.addEventListener('pageshow', handlePageShow);
    return () => window.removeEventListener('pageshow', handlePageShow);
  }, []);

  const redirect = useCallback(
    (targetUrl: string) => {
      if (onSignedOutRedirect) {
        onSignedOutRedirect(targetUrl);
      } else {
        window.location.replace(targetUrl);
      }
    },
    [onSignedOutRedirect],
  );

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
      onSessionCleared?.();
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
      onSessionCleared?.();
      setSignOutState({
        phase: 'signed_out',
        message: 'You have been signed out safely.',
      });
      redirect('/');
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        clearClientAuthState();
        onSessionCleared?.();
        setSignOutState({
          phase: 'signed_out',
          message: 'Your session had already expired. Redirecting to sign-in…',
        });
        redirect('/?signedOut=expired');
        return;
      }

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
  }, [onSessionCleared, redirect]);

  return {
    signOutState,
    startSignOut: performSignOut,
    retrySignOut: performSignOut,
    isSigningOut: signOutState.phase === 'signing_out',
  };
}
