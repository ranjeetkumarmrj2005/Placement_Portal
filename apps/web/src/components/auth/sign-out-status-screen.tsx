import { AlertTriangle, CheckCircle2, Loader2, LogOut } from 'lucide-react';
import { Button } from '../ui/button.js';
import type { SignOutState } from './use-sign-out.js';

/**
 * Full-page Civic Clarity sign-out state displayed while logout is pending,
 * confirmed, or failed. Keeps all sensitive student/admin content unmounted (`PM-11`).
 */
export function SignOutStatusScreen({
  state,
  onRetry,
}: {
  state: SignOutState;
  onRetry?: () => void;
}) {
  const isFailed = state.phase === 'failed';
  const isSignedOut = state.phase === 'signed_out';

  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-civic-canvas px-4 py-10">
      <div
        role={isFailed ? 'alert' : 'status'}
        aria-live={isFailed ? 'assertive' : 'polite'}
        className="w-full max-w-md rounded-lg border border-civic-border-soft bg-white p-6 text-center shadow-[0_1px_4px_rgb(9_13_22/0.05)] sm:p-8"
      >
        <div className="mx-auto mb-4 inline-flex h-12 w-12 items-center justify-center rounded-md border border-civic-border-soft bg-white p-1.5">
          <img
            src="/assets/nitd-logo.png"
            alt="National Institute of Technology Delhi crest"
            className="h-full w-full object-contain"
          />
        </div>

        <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full border border-civic-border-soft bg-civic-surface-subtle">
          {isFailed ? (
            <AlertTriangle className="h-5 w-5 text-red-700" aria-hidden="true" />
          ) : isSignedOut ? (
            <CheckCircle2 className="h-5 w-5 text-emerald-700" aria-hidden="true" />
          ) : (
            <Loader2 className="h-5 w-5 animate-spin text-civic-teal" aria-hidden="true" />
          )}
        </div>

        <h1 className="text-lg font-bold tracking-tight text-civic-ink">
          {isFailed
            ? 'Could not confirm sign-out'
            : isSignedOut
              ? 'Signed out'
              : 'Signing you out…'}
        </h1>

        <p className="mt-2 text-sm leading-relaxed text-civic-muted">
          {state.message ??
            (isFailed
              ? 'We could not confirm that your session ended.'
              : 'Ending your session securely…')}
        </p>

        {isFailed ? (
          <div className="mt-4 space-y-4">
            <div className="rounded-md border border-status-warning-border bg-status-warning-bg px-3.5 py-2.5 text-left text-xs leading-relaxed text-status-warning-fg">
              <strong className="font-bold">Shared computer notice:</strong> Your session may still
              be active. Private information is hidden on this screen. Reconnect and retry sign-out
              before leaving this computer. If you cannot reconnect, contact the administrator for
              assistance.
            </div>
            {onRetry ? (
              <Button
                variant="primary"
                className="w-full justify-center"
                onClick={onRetry}
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>Retry Sign-Out</span>
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
