import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PortalShell } from '../layout/portal-shell.js';
import { useSignOut } from './use-sign-out.js';

describe('PM-11 centralized reliable sign-out', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.sessionStorage.clear();
  });

  it('redirects to login only after server-confirmed 200 logout and clears transient storage', async () => {
    window.sessionStorage.setItem('placemd.draft', 'sensitive');
    const redirect = vi.fn();
    const onCleared = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ loggedOut: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    const { result } = renderHook(() =>
      useSignOut({
        csrfToken: 'c'.repeat(48),
        onSessionCleared: onCleared,
        onSignedOutRedirect: redirect,
      }),
    );

    await act(async () => {
      await result.current.startSignOut();
    });

    expect(onCleared).toHaveBeenCalledTimes(1);
    expect(window.sessionStorage.length).toBe(0);
    expect(redirect).toHaveBeenCalledWith('/');
    expect(result.current.signOutState.phase).toBe('signed_out');
  });

  it('treats already-expired 401 session distinctly and redirects with expired flag', async () => {
    const redirect = vi.fn();
    const onCleared = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ code: 'SESSION_INVALID', message: 'Expired' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    const { result } = renderHook(() =>
      useSignOut({
        csrfToken: 'c'.repeat(48),
        onSessionCleared: onCleared,
        onSignedOutRedirect: redirect,
      }),
    );

    await act(async () => {
      await result.current.startSignOut();
    });

    expect(onCleared).toHaveBeenCalledTimes(1);
    expect(redirect).toHaveBeenCalledWith('/?signedOut=expired');
  });

  it('prevents duplicate POSTs on rapid repeated clicks (single-flight)', async () => {
    let resolveLogout!: (r: Response) => void;
    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((res) => {
          resolveLogout = res;
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const redirect = vi.fn();

    const { result } = renderHook(() =>
      useSignOut({
        csrfToken: 'c'.repeat(48),
        onSignedOutRedirect: redirect,
      }),
    );

    act(() => {
      void result.current.startSignOut();
      void result.current.startSignOut();
      void result.current.startSignOut();
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.signOutState.phase).toBe('signing_out');

    await act(async () => {
      resolveLogout(
        new Response(JSON.stringify({ loggedOut: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    });

    await waitFor(() => expect(redirect).toHaveBeenCalledWith('/'));
  });

  it('hides private content on network failure and 500 error, does not fake success, and supports retry', async () => {
    const user = userEvent.setup({ delay: null });
    const redirect = vi.fn();
    let attempt = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        attempt += 1;
        if (attempt === 1) throw new TypeError('Failed to fetch');
        if (attempt === 2) {
          return new Response(JSON.stringify({ code: 'INTERNAL_ERROR' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ loggedOut: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );

    function Harness() {
      const { signOutState, startSignOut, retrySignOut } = useSignOut({
        csrfToken: 'c'.repeat(48),
        onSignedOutRedirect: redirect,
      });
      return (
        <PortalShell
          role="student"
          roleLabel="Student"
          userName="S01 Demo Student"
          userSubtitle="26DEMO001"
          navItems={[]}
          activeNavId="records"
          onSelectNav={() => undefined}
          pageTitle="Academic Record"
          onSignOut={() => void startSignOut()}
          signOutState={signOutState}
          onRetrySignOut={() => void retrySignOut()}
        >
          <p>Confidential CGPA 9.10</p>
        </PortalShell>
      );
    }

    render(<Harness />);
    expect(screen.getByText('Confidential CGPA 9.10')).toBeInTheDocument();

    // Trigger sign-out via desktop profile dropdown
    await user.click(screen.getByRole('button', { name: /S01 Demo Student/i }));
    await user.click(await screen.findByRole('menuitem', { name: /Sign out/i }));

    // Attempt 1 (network error): private content hidden, clear warning, NO redirect!
    expect(await screen.findByRole('alert')).toHaveTextContent(/Could not confirm sign-out/i);
    expect(screen.queryByText('Confidential CGPA 9.10')).not.toBeInTheDocument();
    expect(screen.getByText(/Shared computer notice/i)).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(/Reconnect and retry sign-out before leaving this computer/i);
    expect(screen.getByRole('alert')).not.toHaveTextContent(/close all browser/i);
    expect(redirect).not.toHaveBeenCalled();

    // Attempt 2 (500 server error): still hidden, clear server error message, NO redirect!
    await user.click(screen.getByRole('button', { name: /Retry Sign-Out/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/server returned an error/i);
    });
    expect(redirect).not.toHaveBeenCalled();

    // Attempt 3 (200 OK): succeeds and redirects cleanly
    await user.click(screen.getByRole('button', { name: /Retry Sign-Out/i }));
    await waitFor(() => expect(redirect).toHaveBeenCalledWith('/'));
  });

  it('clears private UI on cross-tab SIGNED_OUT, discards delayed responses, and does not broadcast on failed logout (RA-04)', async () => {
    const { broadcastAuthEvent, clearClientAuthState, getClientAuthEpoch } = await import(
      '../../lib/auth-sync.js'
    );
    const { portalApi, StaleAuthResponseError } = await import('../../lib/api.js');

    const redirect = vi.fn();
    const onCleared = vi.fn();

    // 1. Offline logout failure must NOT broadcast SIGNED_OUT
    const received: string[] = [];
    const { subscribeAuthEvents } = await import('../../lib/auth-sync.js');
    const unsub = subscribeAuthEvents((ev) => received.push(ev.type));
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new TypeError('offline')));

    const { result, unmount } = renderHook(() =>
      useSignOut({
        csrfToken: 'c'.repeat(48),
        activeSession: { userId: 'usr-s01', activeRoleContext: 'STUDENT' },
        onSessionCleared: onCleared,
        onSignedOutRedirect: redirect,
      }),
    );

    await act(async () => {
      await result.current.startSignOut();
    });
    expect(result.current.signOutState.phase).toBe('failed');
    expect(received).toEqual([]);
    expect(redirect).not.toHaveBeenCalled();

    // 2. Receiving SIGNED_OUT from another tab clears state & redirects immediately
    act(() => {
      broadcastAuthEvent('SIGNED_OUT');
    });
    expect(onCleared).toHaveBeenCalled();
    expect(redirect).toHaveBeenCalledWith('/?signedOut=other_tab');
    expect(result.current.signOutState.phase).toBe('signed_out');

    // 3. Delayed authenticated response resolving after clearClientAuthState() is discarded!
    let resolveDelayed!: (r: Response) => void;
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>((res) => {
            resolveDelayed = res;
          }),
      ),
    );
    const epochBefore = getClientAuthEpoch();
    const pendingReq = portalApi.getStudentRecords('season-1');
    clearClientAuthState();
    expect(getClientAuthEpoch()).toBeGreaterThan(epochBefore);
    resolveDelayed(
      new Response(JSON.stringify({ leaked: 'S01_CGPA_8.62' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    await expect(pendingReq).rejects.toBeInstanceOf(StaleAuthResponseError);

    unmount();
    unsub();
  });

  it('revalidates on tab focus/visibility and clears state on 401 expiry or account switch (RA-04)', async () => {
    const redirect = vi.fn();
    const onCleared = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            user: { id: 'usr-s02', canonicalCode: 'USR-S02', fullName: 'S02', institutionalEmail: 's02@demo.invalid', isSyntheticDemo: true },
            activeRoleContext: 'STUDENT',
            availableRoles: [],
            csrfToken: 'd'.repeat(48),
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
            mode: 'demo',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    renderHook(() =>
      useSignOut({
        csrfToken: 'c'.repeat(48),
        activeSession: { userId: 'usr-s01', activeRoleContext: 'STUDENT' },
        onSessionCleared: onCleared,
        onSignedOutRedirect: redirect,
      }),
    );

    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(onCleared).toHaveBeenCalledTimes(1);
    expect(redirect).toHaveBeenCalledWith('/?signedOut=account_changed');
  });

  it('clears private state and discards delayed responses on 403 ROLE_GRANT_REVOKED during focus or visibility restore (RA-04)', async () => {
    const { portalApi, StaleAuthResponseError } = await import('../../lib/api.js');
    const { subscribeAuthEvents } = await import('../../lib/auth-sync.js');

    const received: string[] = [];
    const unsub = subscribeAuthEvents((ev) => received.push(ev.type));
    const redirect = vi.fn();
    const onCleared = vi.fn();

    // 1. Focus revalidation receives authoritative 403 ROLE_GRANT_REVOKED
    let resolveDelayed!: (r: Response) => void;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/auth/session') {
          return new Response(
            JSON.stringify({
              code: 'ROLE_GRANT_REVOKED',
              message: 'The active role for this session has been revoked.',
            }),
            { status: 403, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Promise<Response>((res) => {
          resolveDelayed = res;
        });
      }),
    );

    const { unmount } = renderHook(() =>
      useSignOut({
        csrfToken: 'c'.repeat(48),
        activeSession: { userId: 'usr-s01', activeRoleContext: 'STUDENT' },
        onSessionCleared: onCleared,
        onSignedOutRedirect: redirect,
      }),
    );

    const delayedReq = portalApi.getStudentRecords('season-1');
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      await new Promise((r) => setTimeout(r, 25));
    });

    expect(onCleared).toHaveBeenCalledTimes(1);
    expect(redirect).toHaveBeenCalledWith('/?signedOut=access_revoked');
    expect(received).toContain('ACCESS_REVOKED');

    resolveDelayed(
      new Response(JSON.stringify({ leaked: 'S01_AFTER_ROLE_REVOKE' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    await expect(delayedReq).rejects.toBeInstanceOf(StaleAuthResponseError);
    unmount();

    // 2. Visibility restore receives 403 ROLE_GRANT_REVOKED
    const redirect2 = vi.fn();
    const onCleared2 = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            code: 'ROLE_GRANT_REVOKED',
            message: 'The active role for this session has been revoked.',
          }),
          { status: 403, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );
    const { unmount: unmount2 } = renderHook(() =>
      useSignOut({
        csrfToken: 'c'.repeat(48),
        activeSession: { userId: 'usr-s01', activeRoleContext: 'STUDENT' },
        onSessionCleared: onCleared2,
        onSignedOutRedirect: redirect2,
      }),
    );
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await new Promise((r) => setTimeout(r, 25));
    });
    expect(onCleared2).toHaveBeenCalledTimes(1);
    expect(redirect2).toHaveBeenCalledWith('/?signedOut=access_revoked');
    unmount2();
    unsub();
  });

  it('does NOT invalidate session on ordinary 403, 503 availability error, or transient network failure (RA-04)', async () => {
    const redirect = vi.fn();
    const onCleared = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ code: 'SELF_ACTION_FORBIDDEN', message: 'Forbidden.' }), {
            status: 403,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ code: 'INSUFFICIENT_ROLE', message: 'Forbidden.' }), {
            status: 403,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ code: 'SERVICE_UNAVAILABLE', message: 'Down.' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
        .mockRejectedValueOnce(new TypeError('network down')),
    );

    const { unmount } = renderHook(() =>
      useSignOut({
        csrfToken: 'c'.repeat(48),
        activeSession: { userId: 'usr-s01', activeRoleContext: 'STUDENT' },
        onSessionCleared: onCleared,
        onSignedOutRedirect: redirect,
      }),
    );

    for (let i = 0; i < 4; i++) {
      await act(async () => {
        window.dispatchEvent(new Event('focus'));
        await new Promise((r) => setTimeout(r, 20));
      });
    }
    expect(onCleared).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
    unmount();
  });

  it('emits SESSION_EXPIRED locally without calling /logout when CSRF token is absent (RA-04 defensive edge)', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const redirect = vi.fn();
    const onCleared = vi.fn();

    const { result, unmount } = renderHook(() =>
      useSignOut({
        csrfToken: null,
        activeSession: { userId: 'usr-s01', activeRoleContext: 'STUDENT' },
        onSessionCleared: onCleared,
        onSignedOutRedirect: redirect,
      }),
    );

    await act(async () => {
      await result.current.startSignOut();
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(onCleared).toHaveBeenCalledTimes(1);
    expect(redirect).toHaveBeenCalledWith('/?signedOut=expired');
    unmount();
  });
});
