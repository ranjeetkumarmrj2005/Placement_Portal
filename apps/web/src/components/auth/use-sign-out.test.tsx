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
});
