import { ArrowRight, ShieldCheck, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { InstitutionalCrest } from '../components/layout/portal-shell.js';
import { Button } from '../components/ui/button.js';
import { AlertBanner } from '../components/ui/feedback.js';

/**
 * Approved Signature Login — Variation A: Civic Crest Hero
 * Framed 55fr / 45fr split centered on a soft cool-slate (#E2E8F0) canvas with
 * balanced responsive outer padding, subtle rounding, minimal border, full-bleed
 * NIT Delhi Administrative Building photograph, restrained dark teal scrim,
 * light-backed institute crest, zero promotional cards, zero technical jargon,
 * and a single institutional sign-in action.
 *
 * Sign-in assistance anchors below its trigger on desktop (`lg:absolute`) so
 * toggling help causes zero vertical shift of the heading, description, or CTA.
 *
 * Authentication wiring belongs to Stage 4.1 / 9.2 (no fake auth implemented here).
 */
export function LoginPage() {
  const [noticeVisible, setNoticeVisible] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [signOutReason] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('signedOut');
  });
  const helpPanelId = useId();
  const helpWrapRef = useRef<HTMLDivElement | null>(null);
  const helpTriggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!helpOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        setHelpOpen(false);
        helpTriggerRef.current?.focus();
      }
    }
    function onPointerDown(event: PointerEvent) {
      if (
        helpWrapRef.current &&
        !helpWrapRef.current.contains(event.target as Node)
      ) {
        setHelpOpen(false);
      }
    }
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [helpOpen]);

  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-[#E2E8F0] p-3 sm:p-6 lg:p-12 xl:p-14">
      <div className="flex w-full max-w-[1328px] flex-col overflow-hidden rounded-[10px] border border-civic-border-soft bg-white shadow-[0_1px_4px_rgb(9_13_22/0.05)] lg:grid lg:h-[calc(100vh-6rem)] lg:min-h-[540px] lg:max-h-[788px] lg:grid-cols-[55fr_45fr] xl:h-[calc(100vh-7rem)]">
        {/* Left: Full-Bleed Institutional Photography Hero */}
        <section
          aria-label="National Institute of Technology Delhi"
          className="relative flex min-h-[240px] flex-col justify-between overflow-hidden bg-civic-teal sm:min-h-[300px] lg:min-h-0"
        >
          <img
            src="/assets/admin_block_building.jpg"
            alt="Administrative Building at National Institute of Technology Delhi"
            className="absolute inset-0 h-full w-full object-cover object-[center_44%] lg:object-[56%_48%]"
          />
          <div className="civic-login-scrim absolute inset-0" aria-hidden="true" />

          {/* Crest & Institute Lockup */}
          <div className="relative z-10 p-5 sm:p-8 lg:p-10">
            <div className="flex items-center gap-4 lg:gap-5">
              <InstitutionalCrest size="hero" />
              <div className="min-w-0 text-white">
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-white/90 sm:text-xs">
                  Training &amp; Placement Cell
                </p>
                <p className="mt-1 text-lg font-bold leading-snug tracking-tight sm:text-xl lg:text-[26px]">
                  National Institute of
                  <br className="hidden sm:inline" /> Technology Delhi
                </p>
              </div>
            </div>
          </div>

          {/* Restrained Bottom Architectural Caption */}
          <div className="relative z-10 px-5 pb-4 pt-8 text-white/95 sm:px-8 lg:px-10 lg:pb-8">
            <p className="text-xs font-medium tracking-wide drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)] sm:text-[13px]">
              Administrative Building · NIT Delhi, New Delhi
            </p>
          </div>
        </section>

        {/* Right: Calm, Focused Institutional Sign-In Surface */}
        <main className="flex flex-1 flex-col justify-between px-6 py-8 sm:px-12 sm:py-9 lg:px-14 lg:py-7 xl:py-8">
          <div className="mx-auto my-auto w-full max-w-[390px]">
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-civic-teal">
              Campus Recruitment
            </p>
            <h1 className="mt-2 text-[28px] font-bold tracking-tight text-civic-ink sm:text-[32px]">
              Placement Portal
            </h1>
            <p className="mt-2.5 text-[15px] leading-relaxed text-civic-muted">
              Sign in with your verified institute account to view placement
              opportunities, manage applications, or coordinate recruitment drives.
            </p>

            <div className="mt-8 space-y-4">
              <Button
                size="lg"
                variant="primary"
                className="w-full justify-center"
                onClick={() => setNoticeVisible(true)}
              >
                <span>Sign in with NIT Delhi Account</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>

              {signOutReason === 'expired' && !noticeVisible ? (
                <AlertBanner tone="info" title="Previous session ended">
                  Your previous session had already expired. Sign in again to continue.
                </AlertBanner>
              ) : null}

              {signOutReason === 'other_tab' && !noticeVisible ? (
                <AlertBanner tone="info" title="Signed out in another tab">
                  Your session was ended in another browser tab or window. Sign in again to
                  continue.
                </AlertBanner>
              ) : null}

              {signOutReason === 'account_changed' && !noticeVisible ? (
                <AlertBanner tone="info" title="Account or role changed">
                  Your active account or role changed in another browser tab. Private information
                  was cleared. Sign in again if needed.
                </AlertBanner>
              ) : null}

              {signOutReason === 'access_revoked' && !noticeVisible ? (
                <AlertBanner tone="warning" title="Access role revoked">
                  Your active role is no longer authorized. Private information was cleared. Sign in
                  again if needed.
                </AlertBanner>
              ) : null}

              {noticeVisible ? (
                <AlertBanner tone="info" title="Sign-in not yet connected">
                  Institutional single sign-on is configured during deployment. No
                  account session has been created.
                </AlertBanner>
              ) : null}
            </div>

            <div
              ref={helpWrapRef}
              className="relative mt-7 border-t border-civic-border-hairline pt-4 text-xs leading-relaxed text-civic-subtle-text"
            >
              <div className="flex items-start gap-2.5">
                <ShieldCheck
                  className="mt-0.5 h-4 w-4 shrink-0 text-civic-teal"
                  aria-hidden="true"
                />
                <p>
                  Access is restricted to verified graduating students, assigned
                  coordinators, and authorized Training &amp; Placement staff.
                </p>
              </div>
              <div className="mt-2.5 pl-6">
                <button
                  ref={helpTriggerRef}
                  type="button"
                  aria-expanded={helpOpen}
                  aria-controls={helpPanelId}
                  onClick={() => setHelpOpen((prev) => !prev)}
                  className="cursor-pointer font-medium text-civic-sapphire-dark underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-civic-sapphire"
                >
                  Need help signing in?
                </button>
              </div>

              {helpOpen ? (
                <div
                  id={helpPanelId}
                  role="region"
                  aria-label="Sign-in assistance"
                  className="mt-2 rounded-md border border-civic-border-soft bg-white p-2.5 text-[11.5px] leading-snug text-civic-muted shadow-[var(--shadow-popover)] lg:absolute lg:left-0 lg:right-0 lg:top-full lg:z-20 lg:mt-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p>
                      Use your official NIT Delhi institute account. If your account
                      is not yet activated or you cannot sign in, contact the Training
                      &amp; Placement Office through your official institute channel.
                    </p>
                    <button
                      type="button"
                      aria-label="Close sign-in assistance"
                      onClick={() => {
                        setHelpOpen(false);
                        helpTriggerRef.current?.focus();
                      }}
                      className="shrink-0 rounded p-0.5 text-civic-subtle-text hover:bg-slate-200/70 hover:text-civic-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-civic-sapphire"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          <footer className="mx-auto mt-8 w-full max-w-[390px] pt-4 text-xs text-civic-subtle-text lg:mt-0">
            Training &amp; Placement Cell · National Institute of Technology Delhi
          </footer>
        </main>
      </div>
    </div>
  );
}
