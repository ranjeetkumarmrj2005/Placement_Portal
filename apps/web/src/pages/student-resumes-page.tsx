import {
  classifyResumeLink,
  validateSafeHttpsResumeUrl,
  type ResumeChangeSource,
  type SessionResponse,
  type StudentResumesView,
  type StudentSeasonSummary,
} from '@placemd/contracts';
import {
  AlertTriangle,
  ExternalLink,
  FileText,
  FolderOpen,
  History,
  Info,
  Link2,
  Lock,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSignOut } from '../components/auth/use-sign-out.js';
import { PortalShell } from '../components/layout/portal-shell.js';
import { resolveStudentNavRoute, STUDENT_NAV } from '../components/layout/student-nav.js';
import { Badge } from '../components/ui/badge.js';
import { Button } from '../components/ui/button.js';
import { ConfirmDialog } from '../components/ui/confirm-dialog.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog.js';
import { AlertBanner } from '../components/ui/feedback.js';
import { FormField } from '../components/ui/form-field.js';
import { Input } from '../components/ui/input.js';
import { Separator } from '../components/ui/separator.js';
import { EmptyState, LoadingState, UnavailableState } from '../components/ui/states.js';
import { ApiClientError, portalApi, StaleAuthResponseError } from '../lib/api.js';
import { getClientAuthEpoch } from '../lib/auth-sync.js';

const IST_DATE_TIME = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
});

function formatIst(iso: string | null): string {
  if (!iso) return '—';
  try {
    return `${IST_DATE_TIME.format(new Date(iso))} IST`;
  } catch {
    return iso;
  }
}

function formatProgramme(type: 'B_TECH' | 'M_TECH'): string {
  return type === 'M_TECH' ? 'M.Tech' : 'B.Tech';
}

function changeSourceLabel(source: ResumeChangeSource): string {
  switch (source) {
    case 'REGISTRATION_DRAFT':
      return 'Registration Draft';
    case 'REGISTRATION_SUBMIT':
      return 'Season Registration';
    case 'PROFILE_UPDATE':
      return 'Profile Update';
    case 'PROFILE_CLEARED':
      return 'Removed';
    case 'SEED_BACKFILL':
      return 'Backfilled Record';
  }
}

function safeHttpsHref(raw: string | null): string | null {
  if (!raw) return null;
  return /^https:\/\//i.test(raw) ? raw : null;
}

function createResumeRef(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `res_${crypto.randomUUID().replaceAll('-', '')}`;
  }
  return `res_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

function badgeToneForLink(
  tone: 'teal' | 'info' | 'warning' | 'neutral',
): 'teal' | 'info' | 'warning' | 'neutral' {
  return tone;
}

export function StudentResumesPage() {
  const [session, setSession] = useState<SessionResponse | null>(null);
  const [seasons, setSeasons] = useState<StudentSeasonSummary[]>([]);
  const [selectedSeasonId, setSelectedSeasonId] = useState('');
  const [view, setView] = useState<StudentResumesView | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<{ code: string; message: string } | null>(null);
  const [banner, setBanner] = useState<{
    tone: 'success' | 'info' | 'warning' | 'danger';
    title: string;
    message: string;
  } | null>(null);

  // Update dialog state
  const [editOpen, setEditOpen] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [labelInput, setLabelInput] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ url?: string; label?: string; submit?: string }>({});
  const [saving, setSaving] = useState(false);
  const idemRef = useRef<string | null>(null);
  const updateBtnRef = useRef<HTMLButtonElement>(null);

  // Remove confirmation dialog
  const [removeOpen, setRemoveOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const removeBtnRef = useRef<HTMLButtonElement>(null);

  const loadData = useCallback(async (seasonId?: string) => {
    const startEpoch = getClientAuthEpoch();
    setLoading(true);
    setLoadError(null);
    try {
      const s = await portalApi.getSession();
      if (getClientAuthEpoch() !== startEpoch) return;
      setSession(s);
      if (s.activeRoleContext !== 'STUDENT') {
        setLoadError({
          code: 'ROLE_CONTEXT',
          message: 'Switch to your Student role context to manage your resume links.',
        });
        return;
      }
      const seasonList = await portalApi.listStudentSeasons();
      if (getClientAuthEpoch() !== startEpoch) return;
      setSeasons(seasonList);
      const targetId = seasonId || seasonList.find((x) => x.status === 'OPEN')?.id || seasonList[0]?.id;
      if (!targetId) {
        setView(null);
        return;
      }
      setSelectedSeasonId(targetId);
      const resView = await portalApi.getStudentResumes(targetId);
      if (getClientAuthEpoch() !== startEpoch) return;
      setView(resView);
    } catch (err) {
      if (err instanceof StaleAuthResponseError || getClientAuthEpoch() !== startEpoch) return;
      if (err instanceof ApiClientError) setLoadError({ code: err.code, message: err.message });
      else {
        setLoadError({
          code: 'LOAD_FAILED',
          message: 'Unable to load your resume settings right now. Please try again.',
        });
      }
    } finally {
      if (getClientAuthEpoch() === startEpoch) setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const startEpoch = getClientAuthEpoch();
    async function init() {
      try {
        const s = await portalApi.getSession();
        if (!active || getClientAuthEpoch() !== startEpoch) return;
        setSession(s);
        if (s.activeRoleContext !== 'STUDENT') {
          setLoadError({
            code: 'ROLE_CONTEXT',
            message: 'Switch to your Student role context to manage your resume links.',
          });
          setLoading(false);
          return;
        }
        const seasonList = await portalApi.listStudentSeasons();
        if (!active || getClientAuthEpoch() !== startEpoch) return;
        setSeasons(seasonList);
        const targetId = seasonList.find((x) => x.status === 'OPEN')?.id || seasonList[0]?.id;
        if (!targetId) {
          setView(null);
          setLoading(false);
          return;
        }
        setSelectedSeasonId(targetId);
        const resView = await portalApi.getStudentResumes(targetId);
        if (!active || getClientAuthEpoch() !== startEpoch) return;
        setView(resView);
      } catch (err) {
        if (!active || err instanceof StaleAuthResponseError || getClientAuthEpoch() !== startEpoch) {
          return;
        }
        if (err instanceof ApiClientError) setLoadError({ code: err.code, message: err.message });
        else {
          setLoadError({
            code: 'LOAD_FAILED',
            message: 'Unable to load your resume settings right now. Please try again.',
          });
        }
      } finally {
        if (active && getClientAuthEpoch() === startEpoch) setLoading(false);
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, []);

  const livePreview = useMemo(() => {
    const trimmed = urlInput.trim();
    if (!trimmed) return null;
    const validation = validateSafeHttpsResumeUrl(trimmed);
    if (!validation.ok) return { ok: false as const, message: validation.message };
    return { ok: true as const, info: classifyResumeLink(validation.value), url: validation.value };
  }, [urlInput]);

  function openEditDialog() {
    setUrlInput(view?.profile?.currentResumeUrl ?? '');
    setLabelInput(view?.profile?.currentDisplayLabel ?? '');
    setFieldErrors({});
    idemRef.current = createResumeRef();
    setEditOpen(true);
  }

  async function handleSaveResume() {
    if (!session || !view?.profile || saving) return;

    const trimmedUrl = urlInput.trim();
    const trimmedLabel = labelInput.trim();
    const errs: typeof fieldErrors = {};

    let normalizedUrl: string | null = null;
    if (trimmedUrl) {
      const check = validateSafeHttpsResumeUrl(trimmedUrl);
      if (!check.ok) errs.url = check.message;
      else normalizedUrl = check.value;
    } else {
      errs.url = 'Enter a secure https:// resume link (or use Remove Link to clear your saved link).';
    }

    if (trimmedLabel.length > 80) {
      errs.label = 'Label must be 80 characters or fewer.';
    }

    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }

    const key = idemRef.current ?? createResumeRef();
    idemRef.current = key;

    setSaving(true);
    setFieldErrors({});
    try {
      const res = await portalApi.updateStudentResume(
        view.season.id,
        {
          expectedVersion: view.profile.membershipVersion,
          idempotencyKey: key,
          resumeUrl: normalizedUrl,
          displayLabel: trimmedLabel || null,
        },
        session.csrfToken,
      );
      setView(res.view);
      setEditOpen(false);
      setBanner({
        tone: 'success',
        title: res.idempotentReplay ? 'Resume link already saved' : 'Current resume link updated',
        message:
          'This link applies to your profile and future applications only. Earlier registration receipts and submitted application snapshots remain unchanged.',
      });
      updateBtnRef.current?.focus();
    } catch (err) {
      setFieldErrors({
        submit:
          err instanceof ApiClientError
            ? err.message
            : 'Unable to save your resume link due to a connection issue. Please try again.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleRemoveResume() {
    if (!session || !view?.profile || removing) return;
    setRemoving(true);
    try {
      const res = await portalApi.updateStudentResume(
        view.season.id,
        {
          expectedVersion: view.profile.membershipVersion,
          idempotencyKey: createResumeRef(),
          resumeUrl: null,
          displayLabel: null,
        },
        session.csrfToken,
      );
      setView(res.view);
      setRemoveOpen(false);
      setBanner({
        tone: 'info',
        title: 'Current resume link removed',
        message:
          'Your earlier version history, registration receipt snapshot, and submitted application resume links remain preserved.',
      });
      updateBtnRef.current?.focus();
    } catch (err) {
      setRemoveOpen(false);
      setBanner({
        tone: 'danger',
        title: 'Could not remove resume link',
        message:
          err instanceof ApiClientError ? err.message : 'Unable to update your resume link right now.',
      });
    } finally {
      setRemoving(false);
    }
  }

  const profile = view?.profile ?? null;
  const userSubtitle = profile
    ? `${profile.rollNumber} · ${formatProgramme(profile.programmeType)} ${profile.programmeBranch}`
    : (session?.user.institutionalEmail ?? 'Student account');

  const isSeasonArchived =
    view?.season.status === 'ARCHIVED' || view?.season.status === 'ARCHIVING';

  const currentHref = safeHttpsHref(profile?.currentResumeUrl ?? null);
  const regSnapHref = safeHttpsHref(profile?.registrationSnapshotResumeUrl ?? null);
  const matchesRegSnap =
    Boolean(profile?.currentResumeUrl) &&
    profile?.currentResumeUrl === profile?.registrationSnapshotResumeUrl;

  const { signOutState, startSignOut, retrySignOut } = useSignOut({
    csrfToken: session?.csrfToken,
    activeSession: session
      ? { userId: session.user.id, activeRoleContext: session.activeRoleContext }
      : null,
    onSessionCleared: () => {
      setSession(null);
      setSeasons([]);
      setView(null);
      setEditOpen(false);
      setRemoveOpen(false);
      setBanner(null);
      setUrlInput('');
      setLabelInput('');
      setFieldErrors({});
    },
  });

  return (
    <PortalShell
      role="student"
      roleLabel="Student"
      userName={session?.user.fullName ?? 'Student'}
      userSubtitle={userSubtitle}
      navItems={STUDENT_NAV}
      activeNavId="resumes"
      onSelectNav={(navId) => {
        const dest = resolveStudentNavRoute(navId);
        if (dest) window.location.assign(dest);
      }}
      onSignOut={session ? () => void startSignOut() : undefined}
      signOutState={signOutState}
      onRetrySignOut={() => void retrySignOut()}
      pageTitle="Resume Links"
      pageSubtitle={
        view
          ? `${view.season.name.replace(' (Synthetic Demo)', '')} · Manage your active profile link and review version history`
          : 'Manage the external resume link used for future placement applications'
      }
      headerActions={
        profile ? (
          <div className="flex flex-wrap items-center gap-2">
            {seasons.length > 1 ? (
              <select
                aria-label="Placement season"
                value={selectedSeasonId}
                onChange={(e) => {
                  setBanner(null);
                  void loadData(e.target.value);
                }}
                className="h-9 rounded-md border border-civic-border-soft bg-white px-2.5 text-sm font-medium text-civic-ink"
              >
                {seasons.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code}
                  </option>
                ))}
              </select>
            ) : null}
            <Button
              ref={updateBtnRef}
              variant="primary"
              size="sm"
              disabled={isSeasonArchived}
              onClick={openEditDialog}
            >
              <Link2 className="h-4 w-4" aria-hidden="true" />
              {profile.currentResumeUrl ? 'Update Resume Link' : 'Add Resume Link'}
            </Button>
          </div>
        ) : null
      }
    >
      {loading ? (
        <div className="rounded-lg border border-civic-border-soft bg-white p-8">
          <LoadingState label="Loading your resume links..." />
        </div>
      ) : loadError ? (
        <div className="rounded-lg border border-civic-border-soft bg-white p-8">
          <UnavailableState
            title={
              loadError.code === 'AUTHENTICATION_REQUIRED'
                ? 'Sign in required'
                : 'Unable to load resume links'
            }
            description={loadError.message}
            action={
              loadError.code === 'AUTHENTICATION_REQUIRED' ? (
                <Button variant="primary" onClick={() => window.location.assign('/')}>
                  Go to Sign In
                </Button>
              ) : (
                <Button variant="secondary" onClick={() => void loadData(selectedSeasonId)}>
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  Try Again
                </Button>
              )
            }
          />
        </div>
      ) : !view || view.cohortStatus === 'NOT_IN_COHORT' || !profile ? (
        <div className="rounded-lg border border-civic-border-soft bg-white p-8">
          <EmptyState
            title="No season record available"
            description="Your account is not listed on the graduating cohort for this placement season."
          />
        </div>
      ) : (
        <div className="space-y-5">
          {banner ? (
            <AlertBanner tone={banner.tone} title={banner.title}>
              {banner.message}
            </AlertBanner>
          ) : null}

          <AlertBanner tone="info" title="External links do not freeze file contents">
            Saving a resume URL records only the web address in this portal. It cannot lock the
            contents of an external file, verify PDF formatting, or guarantee that recruiters have
            viewing access. Open your link in a private window to double-check permissions before
            applying to a drive.
          </AlertBanner>

          <div className="grid gap-5 lg:grid-cols-12">
            {/* Current Active Resume Link */}
            <section
              aria-labelledby="current-resume-heading"
              className="rounded-lg border border-civic-border-soft bg-white p-5 lg:col-span-7"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {profile.currentLinkInfo.isFolder ? (
                    <FolderOpen className="h-4 w-4 text-amber-700" aria-hidden="true" />
                  ) : (
                    <FileText className="h-4 w-4 text-civic-teal" aria-hidden="true" />
                  )}
                  <h2 id="current-resume-heading" className="text-base font-bold text-civic-ink">
                    Current Profile Resume Link
                  </h2>
                </div>
                <Badge tone={badgeToneForLink(profile.currentLinkInfo.tone)}>
                  {profile.currentLinkInfo.label}
                </Badge>
              </div>
              <p className="mt-1 text-xs text-civic-muted">
                Shared with Season Registration as your current default link for future drive
                applications.
              </p>

              {!profile.currentResumeUrl ? (
                <div className="mt-4">
                  <EmptyState
                    title="No resume link saved yet"
                    description="Add a secure https:// link (for example a Google Drive file or direct PDF URL) so it is ready when you apply to placement drives."
                    action={
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={isSeasonArchived}
                        onClick={openEditDialog}
                      >
                        <Link2 className="h-4 w-4" aria-hidden="true" />
                        Add Resume Link
                      </Button>
                    }
                  />
                </div>
              ) : (
                <div className="mt-4 space-y-3.5">
                  <div className="rounded-md border border-civic-border-soft bg-civic-surface-subtle p-3.5">
                    {profile.currentDisplayLabel ? (
                      <p className="text-sm font-semibold text-civic-ink">
                        {profile.currentDisplayLabel}
                      </p>
                    ) : null}
                    <p className="mt-0.5 text-xs font-medium text-civic-subtle-text">
                      Destination host:{' '}
                      <span className="font-mono font-semibold text-civic-ink">
                        {profile.currentLinkInfo.hostname ?? 'External site'}
                      </span>
                    </p>
                    <p className="mt-1.5 break-all font-mono text-[12px] text-civic-ink-secondary">
                      {profile.currentResumeUrl}
                    </p>
                  </div>

                  <div
                    className={
                      profile.currentLinkInfo.tone === 'warning'
                        ? 'flex items-start gap-2 rounded-md border border-status-warning-border bg-status-warning-bg/60 px-3 py-2.5 text-xs text-status-warning-fg'
                        : 'flex items-start gap-2 rounded-md border border-civic-border-soft bg-slate-50 px-3 py-2.5 text-xs text-civic-muted'
                    }
                  >
                    {profile.currentLinkInfo.tone === 'warning' ? (
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>{profile.currentLinkInfo.advisory}</span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {currentHref ? (
                        <a
                          href={currentHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex h-8.5 items-center gap-1.5 rounded-md border border-civic-border bg-white px-3 text-xs font-semibold text-civic-ink transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-civic-sapphire"
                        >
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          Open Link
                        </a>
                      ) : null}
                      <Button
                        ref={removeBtnRef}
                        variant="ghost"
                        size="sm"
                        disabled={isSeasonArchived}
                        className="text-red-800 hover:bg-red-50 hover:text-red-900"
                        onClick={() => setRemoveOpen(true)}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Remove Link
                      </Button>
                    </div>
                    <span className="font-mono text-[11.5px] text-civic-subtle-text tabular-nums">
                      {(() => {
                        const latest = view.versions[0] ?? null;
                        if (latest && latest.resumeUrl === profile.currentResumeUrl) {
                          return `${latest.changeSource === 'SEED_BACKFILL' ? 'Backfilled on' : 'Current link recorded'}: ${formatIst(latest.createdAt)}`;
                        }
                        return `Profile updated: ${formatIst(profile.updatedAt)}`;
                      })()}
                    </span>
                  </div>
                </div>
              )}
            </section>

            {/* Frozen Registration Snapshot Comparison */}
            <section
              aria-labelledby="snapshot-compare-heading"
              className="rounded-lg border border-civic-border-soft bg-white p-5 lg:col-span-5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Lock className="h-4 w-4 text-civic-muted" aria-hidden="true" />
                  <h2 id="snapshot-compare-heading" className="text-base font-bold text-civic-ink">
                    Registration Receipt Snapshot
                  </h2>
                </div>
                <Badge tone="neutral">Frozen</Badge>
              </div>
              <p className="mt-1 text-xs text-civic-muted">
                Updating your current profile link never changes what was recorded on your season
                registration receipt.
              </p>

              <div className="mt-4 rounded-md border border-civic-border-soft bg-civic-surface-subtle p-3.5 text-sm">
                {profile.registrationSnapshotResumeUrl ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wide text-civic-subtle-text">
                        Link at Registration
                      </span>
                      <Badge tone={matchesRegSnap ? 'teal' : 'info'}>
                        {matchesRegSnap ? 'Matches Current' : 'Historical Copy'}
                      </Badge>
                    </div>
                    <p className="mt-1.5 break-all font-mono text-[12px] text-civic-ink">
                      {profile.registrationSnapshotResumeUrl}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-civic-subtle-text">
                      <span className="font-mono tabular-nums">
                        {formatIst(profile.registrationSnapshotCapturedAt)}
                      </span>
                      {regSnapHref ? (
                        <a
                          href={regSnapHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-civic-sapphire-dark underline underline-offset-2"
                        >
                          Open <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                      ) : null}
                    </div>
                  </>
                ) : (
                  <p className="text-xs leading-relaxed text-civic-muted">
                    No immutable resume URL was captured on an earlier registration receipt for this
                    season.
                  </p>
                )}
              </div>

              <Separator className="my-4" />
              <div className="space-y-1 text-xs text-civic-muted">
                <p className="font-semibold text-civic-ink">Need to update your registration?</p>
                <p>
                  Visit{' '}
                  <a
                    href="/student/registration"
                    className="font-medium text-civic-sapphire-dark underline underline-offset-2"
                  >
                    Season Registration
                  </a>{' '}
                  to view your receipt and current profile details.
                </p>
              </div>
            </section>
          </div>

          {/* Read-only Application Resume Snapshots */}
          <section
            aria-labelledby="app-snapshots-heading"
            className="rounded-lg border border-civic-border-soft bg-white p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 id="app-snapshots-heading" className="text-base font-bold text-civic-ink">
                  Captured in Applications
                </h2>
                <p className="mt-0.5 text-xs text-civic-muted">
                  Each submitted drive application stores its own immutable resume URL snapshot.
                  Application versions (App v1, App v2) are separate from your profile resume history
                  versions, and updating your profile link never alters an earlier application.
                </p>
              </div>
              <Badge tone="neutral">
                {view.applicationReferences.length}{' '}
                {view.applicationReferences.length === 1 ? 'snapshot' : 'snapshots'}
              </Badge>
            </div>

            {view.applicationReferences.length === 0 ? (
              <p className="mt-3 rounded-md border border-dashed border-civic-border-soft bg-civic-surface-subtle p-4 text-sm text-civic-muted">
                No drive applications have been submitted in this season yet. When you apply to a
                drive role, you will be able to confirm which resume link is captured for that role
                without changing other applications.
              </p>
            ) : (
              <>
                <div className="mt-3 hidden overflow-x-auto lg:block">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-civic-border-soft text-[11.5px] font-bold uppercase tracking-wide text-civic-subtle-text">
                        <th className="py-2 pr-4">Drive &amp; Role</th>
                        <th className="py-2 pr-4">App Version</th>
                        <th className="py-2 pr-4">Captured Link</th>
                        <th className="py-2 pr-4">Submitted On</th>
                        <th className="py-2 text-right">State</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-civic-border-hairline">
                      {view.applicationReferences.map((ref) => {
                        const href = safeHttpsHref(ref.submittedResumeUrl);
                        return (
                          <tr key={`${ref.applicationId}-${ref.versionNumber}`}>
                            <td className="py-2.5 pr-4">
                              <p className="font-semibold text-civic-ink">{ref.companyName}</p>
                              <p className="text-xs text-civic-muted">
                                {ref.roleTitle} ·{' '}
                                <span className="font-mono">{ref.receiptCode}</span>
                              </p>
                            </td>
                            <td className="py-2.5 pr-4 font-mono text-xs text-civic-muted">
                              App v{ref.versionNumber}
                            </td>
                            <td className="py-2.5 pr-4">
                              <p className="text-xs font-medium text-civic-ink">{ref.linkLabel}</p>
                              {href ? (
                                <a
                                  href={href}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 break-all font-mono text-[11.5px] text-civic-sapphire-dark underline underline-offset-2"
                                >
                                  <span>{ref.hostname ?? 'Open link'}</span>
                                  <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                                </a>
                              ) : null}
                            </td>
                            <td className="py-2.5 pr-4 font-mono text-[12px] text-civic-muted tabular-nums">
                              {formatIst(ref.submittedAt)}
                            </td>
                            <td className="py-2.5 text-right">
                              <Badge tone="teal">Frozen Snapshot</Badge>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="mt-3 space-y-2.5 lg:hidden">
                  {view.applicationReferences.map((ref) => {
                    const href = safeHttpsHref(ref.submittedResumeUrl);
                    return (
                      <div
                        key={`${ref.applicationId}-${ref.versionNumber}`}
                        className="rounded-md border border-civic-border-soft bg-civic-surface-subtle p-3.5 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-semibold text-civic-ink">{ref.companyName}</p>
                            <p className="text-civic-muted">
                              {ref.roleTitle} · App v{ref.versionNumber}
                            </p>
                          </div>
                          <Badge tone="teal">Frozen</Badge>
                        </div>
                        <p className="mt-2 font-mono text-[11px] text-civic-subtle-text">
                          {ref.receiptCode} · {formatIst(ref.submittedAt)}
                        </p>
                        {href ? (
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-1.5 inline-flex items-center gap-1 font-medium text-civic-sapphire-dark underline underline-offset-2"
                          >
                            {ref.linkLabel} ({ref.hostname})
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </a>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </section>

          {/* Resume Version History */}
          <section
            aria-labelledby="resume-history-heading"
            className="rounded-lg border border-civic-border-soft bg-white p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-civic-muted" aria-hidden="true" />
                <h2 id="resume-history-heading" className="text-base font-bold text-civic-ink">
                  Resume Link Version History
                </h2>
              </div>
              <Badge tone="neutral">
                {view.versions.length} {view.versions.length === 1 ? 'version' : 'versions'}
              </Badge>
            </div>
            <p className="mt-0.5 text-xs text-civic-muted">
              Every resume link saved from registration or profile settings is preserved as an
              immutable history record. Backfilled records show when history tracking began, not the
              original upload date.
            </p>

            {view.versions.length === 0 ? (
              <p className="mt-3 text-sm text-civic-muted">
                No resume link history recorded yet for this season.
              </p>
            ) : (
              <>
                <div className="mt-3 hidden overflow-x-auto lg:block">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-civic-border-soft text-[11.5px] font-bold uppercase tracking-wide text-civic-subtle-text">
                        <th className="py-2 pr-4">Version</th>
                        <th className="py-2 pr-4">Link Type</th>
                        <th className="py-2 pr-4">Destination &amp; Label</th>
                        <th className="py-2 pr-4">Source</th>
                        <th className="py-2 text-right">Recorded On</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-civic-border-hairline">
                      {view.versions.map((ver, idx) => {
                        const href = safeHttpsHref(ver.resumeUrl);
                        const isLatest = idx === 0;
                        return (
                          <tr key={ver.id}>
                            <td className="py-2.5 pr-4 font-mono text-xs font-semibold text-civic-ink tabular-nums">
                              v{ver.versionNumber}{' '}
                              {isLatest ? (
                                <Badge tone="teal" className="ml-1">
                                  Current
                                </Badge>
                              ) : null}
                            </td>
                            <td className="py-2.5 pr-4">
                              <Badge
                                tone={
                                  ver.linkType === 'CLEARED'
                                    ? 'neutral'
                                    : ver.linkType === 'GOOGLE_DRIVE_FOLDER' ||
                                        ver.linkType === 'GOOGLE_DOCS'
                                      ? 'warning'
                                      : 'info'
                                }
                              >
                                {ver.linkLabel}
                              </Badge>
                            </td>
                            <td className="py-2.5 pr-4">
                              {ver.displayLabel ? (
                                <p className="text-xs font-semibold text-civic-ink">
                                  {ver.displayLabel}
                                </p>
                              ) : null}
                              {href ? (
                                <a
                                  href={href}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 font-mono text-[11.5px] text-civic-sapphire-dark underline underline-offset-2"
                                >
                                  <span>
                                    {ver.hostname}
                                    {ver.pathPreview ?? ''}
                                  </span>
                                  <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                                </a>
                              ) : (
                                <span className="text-xs text-civic-subtle-text">
                                  Link removed
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 pr-4 text-xs text-civic-muted">
                              {changeSourceLabel(ver.changeSource)}
                            </td>
                            <td className="py-2.5 text-right font-mono text-[12px] text-civic-muted tabular-nums">
                              <div>{formatIst(ver.createdAt)}</div>
                              {ver.changeSource === 'SEED_BACKFILL' ? (
                                <div className="font-sans text-[10.5px] text-civic-subtle-text">
                                  Backfill date
                                </div>
                              ) : null}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="mt-3 space-y-2.5 lg:hidden">
                  {view.versions.map((ver, idx) => {
                    const href = safeHttpsHref(ver.resumeUrl);
                    const isLatest = idx === 0;
                    return (
                      <article
                        key={ver.id}
                        className="rounded-md border border-civic-border-soft bg-civic-surface-subtle p-3.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono font-bold text-civic-ink">
                            v{ver.versionNumber}
                            {isLatest ? ' · Current' : ''}
                          </span>
                          <Badge
                            tone={
                              ver.linkType === 'CLEARED'
                                ? 'neutral'
                                : ver.linkType === 'GOOGLE_DRIVE_FOLDER' ||
                                    ver.linkType === 'GOOGLE_DOCS'
                                  ? 'warning'
                                  : 'info'
                            }
                          >
                            {ver.linkLabel}
                          </Badge>
                        </div>
                        {ver.displayLabel ? (
                          <p className="mt-1.5 font-semibold text-civic-ink">{ver.displayLabel}</p>
                        ) : null}
                        {href ? (
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-1 inline-flex items-center gap-1 break-all font-mono text-[11px] text-civic-sapphire-dark underline underline-offset-2"
                          >
                            <span>
                              {ver.hostname}
                              {ver.pathPreview ?? ''}
                            </span>
                            <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                          </a>
                        ) : (
                          <p className="mt-1 text-civic-subtle-text">Link removed</p>
                        )}
                        <p className="mt-1.5 text-[11px] text-civic-subtle-text">
                          {changeSourceLabel(ver.changeSource)} ·{' '}
                          <span className="font-mono tabular-nums">{formatIst(ver.createdAt)}</span>
                          {ver.changeSource === 'SEED_BACKFILL' ? ' (backfill date)' : ''}
                        </p>
                      </article>
                    );
                  })}
                </div>
              </>
            )}
          </section>

          {/* Update Resume Link Dialog */}
          <Dialog open={editOpen} onOpenChange={(o) => !saving && setEditOpen(o)}>
            <DialogContent className="flex max-h-[calc(100dvh-2rem)] max-w-lg flex-col overflow-hidden p-5 sm:p-6">
              <DialogHeader>
                <DialogTitle>
                  {profile.currentResumeUrl ? 'Update Resume Link' : 'Add Resume Link'}
                </DialogTitle>
                <DialogDescription>
                  Enter a secure https:// web link. Updating here does not modify earlier
                  registration receipts or submitted applications.
                </DialogDescription>
              </DialogHeader>

              <div className="mt-2 min-h-0 flex-1 space-y-4 overflow-y-auto py-1 pr-1">
                {fieldErrors.submit ? (
                  <AlertBanner tone="danger" title="Could not save resume link">
                    {fieldErrors.submit}
                  </AlertBanner>
                ) : null}

                <FormField
                  id="resume-url-input"
                  label="Resume URL (https:// only)"
                  required
                  hint="Supports Google Drive file links, Google Docs, Drive folders, or direct PDF web links."
                  error={fieldErrors.url}
                >
                  <Input
                    type="url"
                    placeholder="https://drive.google.com/file/d/.../view"
                    value={urlInput}
                    onChange={(e) => {
                      setUrlInput(e.target.value);
                      setFieldErrors((prev) => ({ ...prev, url: undefined, submit: undefined }));
                      idemRef.current = createResumeRef();
                    }}
                  />
                </FormField>

                {livePreview ? (
                  livePreview.ok ? (
                    <div className="space-y-1.5 rounded-md border border-civic-border-soft bg-civic-surface-subtle p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-civic-ink">Link preview</span>
                        <Badge tone={badgeToneForLink(livePreview.info.tone)}>
                          {livePreview.info.label}
                        </Badge>
                      </div>
                      <p className="font-mono text-[11.5px] text-civic-ink">
                        Destination: {livePreview.info.hostname}
                      </p>
                      <p className="text-civic-muted">{livePreview.info.previewAdvisory}</p>
                    </div>
                  ) : !fieldErrors.url ? (
                    <p className="text-xs font-medium text-status-danger-fg" role="status">
                      {livePreview.message}
                    </p>
                  ) : null
                ) : null}

                <FormField
                  id="resume-label-input"
                  label="Optional Label"
                  hint={`${labelInput.length}/80 characters — helps distinguish versions in your history`}
                  error={fieldErrors.label}
                >
                  <Input
                    maxLength={80}
                    placeholder="e.g. Core ECE Resume v2"
                    value={labelInput}
                    onChange={(e) => {
                      setLabelInput(e.target.value);
                      setFieldErrors((prev) => ({ ...prev, label: undefined, submit: undefined }));
                      idemRef.current = createResumeRef();
                    }}
                  />
                </FormField>
              </div>

              <DialogFooter className="mt-4 shrink-0 flex-col-reverse gap-2 sm:mt-6 sm:flex-row">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={saving}
                  onClick={() => setEditOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  loading={saving}
                  disabled={saving}
                  onClick={() => void handleSaveResume()}
                >
                  Save Resume Link
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          {/* Remove Resume Confirmation */}
          <ConfirmDialog
            open={removeOpen}
            onOpenChange={setRemoveOpen}
            title="Remove current resume link?"
            description="Your active profile resume link will be cleared. Your version history, frozen registration receipt, and earlier application snapshots will remain preserved."
            summary={
              <dl className="space-y-1.5 text-xs">
                <div className="flex justify-between gap-3">
                  <dt className="text-civic-muted">Current destination</dt>
                  <dd className="font-mono font-semibold text-civic-ink">
                    {profile.currentLinkInfo.hostname ?? 'External link'}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-civic-muted">Historical records</dt>
                  <dd className="font-medium text-civic-ink">
                    {view.versions.length} {view.versions.length === 1 ? 'version' : 'versions'} preserved
                  </dd>
                </div>
              </dl>
            }
            confirmLabel={removing ? 'Removing...' : 'Remove Link'}
            destructive
            busy={removing}
            returnFocusRef={removeBtnRef}
            onConfirm={() => void handleRemoveResume()}
          />
        </div>
      )}
    </PortalShell>
  );
}
