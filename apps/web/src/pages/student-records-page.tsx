import {
  CORRECTION_FIELD_META,
  formatAcademicFieldValue,
  validateCorrectionFieldValue,
  validateEvidenceReference,
  type CorrectionFieldName,
  type CorrectionRequestItem,
  type SessionResponse,
  type StudentRecordsView,
  type StudentSeasonSummary,
} from '@placemd/contracts';
import {
  Award,
  ExternalLink,
  FileEdit,
  Lock,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSignOut } from '../components/auth/use-sign-out.js';
import { PortalShell } from '../components/layout/portal-shell.js';
import { resolveStudentNavRoute, STUDENT_NAV } from '../components/layout/student-nav.js';
import { Badge } from '../components/ui/badge.js';
import { Button } from '../components/ui/button.js';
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
import { Input, Textarea } from '../components/ui/input.js';
import { Separator } from '../components/ui/separator.js';
import { EmptyState, LoadingState, UnavailableState } from '../components/ui/states.js';
import { ApiClientError, portalApi, StaleAuthResponseError } from '../lib/api.js';
import { getClientAuthEpoch } from '../lib/auth-sync.js';
import { formatRoleCompensation } from '../lib/compensation.js';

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

function formatScore(value: string | null, scale: string | null): string {
  if (!value) return 'Not recorded';
  if (scale === 'PERCENTAGE') return `${value}%`;
  if (scale === 'CGPA_10') return `${value} / 10`;
  if (scale === 'CGPA_4') return `${value} / 4`;
  return value;
}

function formatFieldDisplay(
  fieldName: CorrectionFieldName,
  value: string | null,
  scale: 'PERCENTAGE' | 'CGPA_10' | 'CGPA_4' | null,
): string {
  return formatAcademicFieldValue(fieldName, value, scale);
}

function correctionStatusMeta(status: CorrectionRequestItem['status']): {
  label: string;
  tone: 'neutral' | 'info' | 'warning' | 'success' | 'danger';
} {
  switch (status) {
    case 'SUBMITTED':
      return { label: 'Submitted — Pending Review', tone: 'info' };
    case 'APPROVED_PENDING_REGISTER_SYNC':
      return { label: 'Approved — Awaiting Update', tone: 'warning' };
    case 'RECONCILED_WITH_REGISTER':
      return { label: 'Updated in Register', tone: 'success' };
    case 'REJECTED':
      return { label: 'Not Approved', tone: 'danger' };
    case 'SUPERSEDED_STALE':
      return { label: 'Closed — Record Changed', tone: 'neutral' };
  }
}

function syncStatusMeta(status: CorrectionRequestItem['writebackStatus']): {
  label: string;
  tone: 'neutral' | 'info' | 'warning' | 'success' | 'danger';
} {
  switch (status) {
    case 'PENDING_WRITEBACK':
      return { label: 'Queued for Register', tone: 'warning' };
    case 'DISPATCHED_UNACKNOWLEDGED':
      return { label: 'Awaiting Confirmation', tone: 'warning' };
    case 'RECONCILED_ACKNOWLEDGED':
      return { label: 'Confirmed', tone: 'success' };
    case 'CONFLICT_REJECTED':
      return { label: 'Conflict — Needs Review', tone: 'danger' };
    case 'RECONCILE_REQUIRED':
      return { label: 'Needs Verification', tone: 'danger' };
    default:
      return { label: 'Not Queued', tone: 'neutral' };
  }
}

function jobTypeLabel(type: string): string {
  switch (type) {
    case 'INTERNSHIP':
      return 'Internship';
    case 'INTERNSHIP_PLUS_PPO':
      return 'Internship + PPO';
    case 'INTERNSHIP_PLUS_FTE':
      return 'Internship + Full-Time';
    default:
      return 'Full-Time';
  }
}

function createCorrectionRef(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `corr_${crypto.randomUUID().replaceAll('-', '')}`;
  }
  return `corr_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

function safeHttpsLink(raw: string | null): string | null {
  if (!raw) return null;
  return /^https:\/\//i.test(raw) ? raw : null;
}

export function StudentRecordsPage() {
  const [session, setSession] = useState<SessionResponse | null>(null);
  const [seasons, setSeasons] = useState<StudentSeasonSummary[]>([]);
  const [selectedSeasonId, setSelectedSeasonId] = useState('');
  const [view, setView] = useState<StudentRecordsView | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<{ code: string; message: string } | null>(null);
  const [banner, setBanner] = useState<{
    tone: 'success' | 'info' | 'warning' | 'danger';
    title: string;
    message: string;
  } | null>(null);

  // Dialog state
  const [dialogOpen, setDialogOpen] = useState(false);
  const [fieldName, setFieldName] = useState<CorrectionFieldName>('semester_cgpa');
  const [semesterNumber, setSemesterNumber] = useState('6');
  const [scoreScale, setScoreScale] = useState<'PERCENTAGE' | 'CGPA_10' | 'CGPA_4'>('PERCENTAGE');
  const [proposedValue, setProposedValue] = useState('');
  const [reason, setReason] = useState('');
  const [evidenceRef, setEvidenceRef] = useState('');
  const [formErrors, setFormErrors] = useState<{
    proposedValue?: string;
    semesterNumber?: string;
    reason?: string;
    evidenceRef?: string;
    submit?: string;
  }>({});
  const [submitting, setSubmitting] = useState(false);
  const idemRef = useRef<string | null>(null);
  const triggerBtnRef = useRef<HTMLButtonElement>(null);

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
          message: 'Switch to your Student role context to view your academic record.',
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
      const rec = await portalApi.getStudentRecords(targetId);
      if (getClientAuthEpoch() !== startEpoch) return;
      setView(rec);
    } catch (err) {
      if (err instanceof StaleAuthResponseError || getClientAuthEpoch() !== startEpoch) return;
      if (err instanceof ApiClientError) {
        setLoadError({ code: err.code, message: err.message });
      } else {
        setLoadError({
          code: 'LOAD_FAILED',
          message: 'Unable to load your academic record right now. Please try again.',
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
            message: 'Switch to your Student role context to view your academic record.',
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
        const rec = await portalApi.getStudentRecords(targetId);
        if (!active || getClientAuthEpoch() !== startEpoch) return;
        setView(rec);
      } catch (err) {
        if (!active || err instanceof StaleAuthResponseError || getClientAuthEpoch() !== startEpoch) {
          return;
        }
        if (err instanceof ApiClientError) setLoadError({ code: err.code, message: err.message });
        else {
          setLoadError({
            code: 'LOAD_FAILED',
            message: 'Unable to load your academic record right now. Please try again.',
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

  const availableFields = useMemo(() => {
    const prog = view?.academic?.programmeType ?? 'B_TECH';
    return (Object.keys(CORRECTION_FIELD_META) as CorrectionFieldName[]).filter(
      (key) => !CORRECTION_FIELD_META[key].mtechOnly || prog === 'M_TECH',
    );
  }, [view]);

  const currentFieldValue = useMemo(() => {
    const ac = view?.academic;
    if (!ac) return null;
    switch (fieldName) {
      case 'full_name':
        return ac.fullName;
      case 'programme_branch':
        return ac.programmeBranch;
      case 'semester_cgpa': {
        const sem = Number(semesterNumber);
        const match = ac.semesterHistory.find((r) => r.semesterNumber === sem);
        return match ? match.cgpaValue : null;
      }
      case 'has_active_backlog':
        return ac.hasActiveBacklog === null ? null : ac.hasActiveBacklog ? 'Yes' : 'No';
      case 'tenth_score':
        return formatScore(ac.tenthScore, ac.tenthScoreScale);
      case 'twelfth_score':
        return formatScore(ac.twelfthScore, ac.twelfthScoreScale);
      case 'ug_cgpa':
        return formatScore(ac.ugCgpa, ac.ugScoreScale);
      case 'personal_email':
        return ac.personalEmail;
      case 'contact_number':
        return ac.contactNumber;
    }
  }, [fieldName, semesterNumber, view]);

  function openNewCorrectionDialog() {
    const ac = view?.academic;
    setFieldName('semester_cgpa');
    setSemesterNumber(String(ac?.latestSemesterNumber ?? (ac?.programmeType === 'M_TECH' ? 2 : 6)));
    setScoreScale('PERCENTAGE');
    setProposedValue('');
    setReason('');
    setEvidenceRef('');
    setFormErrors({});
    idemRef.current = createCorrectionRef();
    setDialogOpen(true);
  }

  async function handleSubmitCorrection() {
    if (!session || !view?.academic || submitting) return;

    const meta = CORRECTION_FIELD_META[fieldName];
    const semNum = meta.requiresSemester ? Number(semesterNumber) : null;
    const scaleVal = meta.requiresScoreScale ? scoreScale : null;
    const errs: typeof formErrors = {};

    const fieldCheck = validateCorrectionFieldValue({
      fieldName,
      proposedValue,
      programmeType: view.academic.programmeType,
      semesterNumber: semNum,
      scoreScale: scaleVal,
    });
    if (!fieldCheck.ok) errs.proposedValue = fieldCheck.message;

    if (reason.trim().length < 10) {
      errs.reason = 'Provide a brief reason (at least 10 characters).';
    } else if (reason.trim().length > 1000) {
      errs.reason = 'Reason must be 1,000 characters or fewer.';
    }

    const evCheck = validateEvidenceReference(evidenceRef);
    if (!evCheck.ok) errs.evidenceRef = evCheck.message;

    if (Object.keys(errs).length > 0) {
      setFormErrors(errs);
      return;
    }

    const key = idemRef.current ?? createCorrectionRef();
    idemRef.current = key;

    setSubmitting(true);
    setFormErrors({});
    try {
      const res = await portalApi.submitCorrection(
        view.season.id,
        {
          idempotencyKey: key,
          fieldName,
          semesterNumber: fieldCheck.ok ? fieldCheck.normalizedSemesterNumber : null,
          scoreScale: fieldCheck.ok ? fieldCheck.normalizedScoreScale : null,
          proposedValue: fieldCheck.ok ? fieldCheck.normalizedValue : proposedValue.trim(),
          reason: reason.trim(),
          evidenceRef: evCheck.ok ? evCheck.value : null,
        },
        session.csrfToken,
      );
      setDialogOpen(false);
      setBanner({
        tone: 'info',
        title: res.idempotentReplay
          ? 'Correction request already submitted'
          : 'Correction request submitted for review',
        message:
          'Your current official record remains unchanged until an authorized reviewer approves the request and it is confirmed in the official academic register.',
      });
      await loadData(view.season.id);
      triggerBtnRef.current?.focus();
    } catch (err) {
      setFormErrors({
        submit:
          err instanceof ApiClientError
            ? err.message
            : 'Unable to submit your request due to a connection issue. Try again safely.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  function handleNav(navId: string) {
    const dest = resolveStudentNavRoute(navId);
    if (dest) window.location.assign(dest);
  }

  const { signOutState, startSignOut, retrySignOut } = useSignOut({
    csrfToken: session?.csrfToken,
    activeSession: session
      ? { userId: session.user.id, activeRoleContext: session.activeRoleContext }
      : null,
    onSessionCleared: () => {
      setSession(null);
      setSeasons([]);
      setView(null);
      setDialogOpen(false);
      setBanner(null);
      setProposedValue('');
      setReason('');
      setEvidenceRef('');
      setFormErrors({});
    },
  });

  const ac = view?.academic ?? null;
  const userSubtitle = ac
    ? `${ac.rollNumber} · ${formatProgramme(ac.programmeType)} ${ac.programmeBranch}`
    : (session?.user.institutionalEmail ?? 'Student account');

  return (
    <PortalShell
      role="student"
      roleLabel="Student"
      userName={session?.user.fullName ?? 'Student'}
      userSubtitle={userSubtitle}
      navItems={STUDENT_NAV}
      activeNavId="records"
      onSelectNav={handleNav}
      onSignOut={session ? () => void startSignOut() : undefined}
      signOutState={signOutState}
      onRetrySignOut={() => void retrySignOut()}
      pageTitle="Academic & Offer Record"
      pageSubtitle={
        view
          ? `${view.season.name.replace(' (Synthetic Demo)', '')} · Read-only official record`
          : 'Review your verified academics, offers, and correction requests'
      }
      headerActions={
        ac ? (
          <div className="flex flex-wrap items-center gap-2">
            {seasons.length > 1 ? (
              <select
                aria-label="Placement season"
                value={selectedSeasonId}
                onChange={(e) => void loadData(e.target.value)}
                className="h-9 rounded-md border border-civic-border-soft bg-white px-2.5 text-sm font-medium text-civic-ink"
              >
                {seasons.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code}
                  </option>
                ))}
              </select>
            ) : null}
            <Button ref={triggerBtnRef} variant="primary" size="sm" onClick={openNewCorrectionDialog}>
              <FileEdit className="h-4 w-4" aria-hidden="true" />
              Request Correction
            </Button>
          </div>
        ) : null
      }
    >
      {loading ? (
        <div className="rounded-lg border border-civic-border-soft bg-white p-8">
          <LoadingState label="Loading your academic record..." />
        </div>
      ) : loadError ? (
        <div className="rounded-lg border border-civic-border-soft bg-white p-8">
          <UnavailableState
            title={
              loadError.code === 'AUTHENTICATION_REQUIRED'
                ? 'Sign in required'
                : 'Unable to load academic record'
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
      ) : !view || view.cohortStatus === 'NOT_IN_COHORT' || !ac ? (
        <div className="rounded-lg border border-civic-border-soft bg-white p-8">
          <EmptyState
            title="No academic record found for this season"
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

          <div className="grid gap-5 lg:grid-cols-12">
            {/* Read-only Authoritative Academic Profile */}
            <section
              aria-labelledby="acad-summary-heading"
              className="rounded-lg border border-civic-border-soft bg-white p-5 lg:col-span-7"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Lock className="h-4 w-4 text-civic-muted" aria-hidden="true" />
                  <h2 id="acad-summary-heading" className="text-base font-bold text-civic-ink">
                    Official Academic Record
                  </h2>
                </div>
                <Badge
                  tone={
                    ac.bonafideStatus === 'VERIFIED' && ac.registerRevision >= 1
                      ? 'teal'
                      : 'neutral'
                  }
                >
                  {ac.bonafideStatus === 'VERIFIED' && ac.registerRevision >= 1
                    ? 'Verified · Read-only'
                    : 'Read-only'}
                </Badge>
              </div>
              <p className="mt-1 text-xs text-civic-muted">
                These records cannot be edited directly. Submit a correction request if you spot a
                discrepancy.
              </p>

              <dl className="mt-4 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-civic-subtle-text">
                    Full Name
                  </dt>
                  <dd className="mt-0.5 font-medium text-civic-ink">{ac.fullName}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-civic-subtle-text">
                    Roll Number
                  </dt>
                  <dd className="mt-0.5 font-mono text-[13px] font-semibold text-civic-ink">
                    {ac.rollNumber}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-civic-subtle-text">
                    Programme &amp; Branch
                  </dt>
                  <dd className="mt-0.5 font-medium text-civic-ink">
                    {formatProgramme(ac.programmeType)} · {ac.programmeBranch}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-civic-subtle-text">
                    {ac.latestSemesterNumber
                      ? `Latest CGPA (Sem ${ac.latestSemesterNumber})`
                      : 'Latest CGPA'}
                  </dt>
                  <dd className="mt-0.5 text-base font-bold text-civic-ink tabular-nums">
                    {ac.latestCgpa ?? 'Not recorded'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-civic-subtle-text">
                    Active Backlog
                  </dt>
                  <dd className="mt-0.5 font-medium text-civic-ink">
                    {ac.hasActiveBacklog === null
                      ? 'Not recorded'
                      : ac.hasActiveBacklog
                        ? 'Yes'
                        : 'No'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-civic-subtle-text">
                    Register Revision
                  </dt>
                  <dd className="mt-0.5 font-mono text-[13px] font-medium text-civic-ink tabular-nums">
                    Rev {ac.registerRevision}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-civic-subtle-text">
                    Class 10th
                  </dt>
                  <dd className="mt-0.5 text-civic-ink tabular-nums">
                    {formatScore(ac.tenthScore, ac.tenthScoreScale)}
                    {ac.tenthPassingYear ? ` (${ac.tenthPassingYear})` : ''}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-civic-subtle-text">
                    Class 12th
                  </dt>
                  <dd className="mt-0.5 text-civic-ink tabular-nums">
                    {formatScore(ac.twelfthScore, ac.twelfthScoreScale)}
                    {ac.twelfthPassingYear ? ` (${ac.twelfthPassingYear})` : ''}
                  </dd>
                </div>
                {ac.programmeType === 'M_TECH' ? (
                  <>
                    <div>
                      <dt className="text-xs font-semibold uppercase tracking-wide text-civic-subtle-text">
                        Prior B.Tech Score
                      </dt>
                      <dd className="mt-0.5 text-civic-ink tabular-nums">
                        {formatScore(ac.ugCgpa, ac.ugScoreScale)}
                        {ac.ugBranch ? ` · ${ac.ugBranch}` : ''}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-semibold uppercase tracking-wide text-civic-subtle-text">
                        Academic Gaps
                      </dt>
                      <dd className="mt-0.5 text-civic-ink tabular-nums">
                        {ac.academicGaps === null
                          ? 'Not recorded'
                          : `${ac.academicGaps} ${ac.academicGaps === 1 ? 'year' : 'years'}`}
                      </dd>
                    </div>
                  </>
                ) : null}
              </dl>

              <Separator className="my-4" />
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-civic-muted">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-civic-teal" aria-hidden="true" />
                  Bonafide Certificate:
                  <Badge
                    tone={
                      ac.bonafideStatus === 'VERIFIED'
                        ? 'success'
                        : ac.bonafideStatus === 'PENDING_REVIEW'
                          ? 'warning'
                          : ac.bonafideStatus === 'REJECTED'
                            ? 'danger'
                            : 'neutral'
                    }
                  >
                    {ac.bonafideStatus === 'VERIFIED'
                      ? 'Verified'
                      : ac.bonafideStatus === 'PENDING_REVIEW'
                        ? 'Pending Review'
                        : ac.bonafideStatus === 'REJECTED'
                          ? 'Needs Resubmission'
                          : 'Not Submitted'}
                  </Badge>
                </span>
                <span className="font-mono text-[11.5px] tabular-nums">
                  Last updated: {formatIst(ac.lastSyncedAt)}
                </span>
              </div>
            </section>

            {/* Verified Offers (Read-only, LPA / INR per month) */}
            <section
              aria-labelledby="offers-heading"
              className="rounded-lg border border-civic-border-soft bg-white p-5 lg:col-span-5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Award className="h-4 w-4 text-civic-teal" aria-hidden="true" />
                  <h2 id="offers-heading" className="text-base font-bold text-civic-ink">
                    Verified Offers
                  </h2>
                </div>
                <Badge tone="neutral">Read-only</Badge>
              </div>
              {view.verifiedOffers.length === 0 ? (
                <div className="mt-4 rounded-md border border-dashed border-civic-border-soft bg-civic-surface-subtle p-4 text-sm text-civic-muted">
                  No verified offers are recorded for your account in this season yet.
                </div>
              ) : (
                <ul className="mt-4 space-y-3">
                  {view.verifiedOffers.map((offer) => (
                    <li
                      key={offer.id}
                      className="rounded-md border border-civic-border-soft bg-civic-surface-subtle p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-civic-ink">{offer.companyName}</p>
                          <p className="text-xs text-civic-muted">
                            {jobTypeLabel(offer.jobType)}
                            {offer.isPrefinalPpo ? ' · Pre-final-year PPO' : ''}
                          </p>
                        </div>
                        <Badge
                          tone={
                            offer.verificationStatus === 'RECONCILED_ACKNOWLEDGED'
                              ? 'success'
                              : offer.verificationStatus === 'REVOKED_WITH_REASON'
                                ? 'danger'
                                : 'warning'
                          }
                        >
                          {offer.verificationStatus === 'RECONCILED_ACKNOWLEDGED'
                            ? 'Confirmed'
                            : offer.verificationStatus === 'REVOKED_WITH_REASON'
                              ? 'Revoked'
                              : 'Awaiting Update'}
                        </Badge>
                      </div>
                      <p className="mt-2 text-sm font-bold text-civic-ink tabular-nums">
                        {formatRoleCompensation({
                          annualCtcInr: offer.annualCtcInr,
                          monthlyStipendInr: offer.monthlyStipendInr,
                        })}
                      </p>
                      <p className="mt-1 font-mono text-[11px] text-civic-subtle-text tabular-nums">
                        {offer.offerCode} · Verified {formatIst(offer.verifiedAt)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {/* Semester CGPA History (preserving earlier revisions) */}
          <section
            aria-labelledby="sem-history-heading"
            className="rounded-lg border border-civic-border-soft bg-white p-5"
          >
            <h2 id="sem-history-heading" className="text-base font-bold text-civic-ink">
              Semester CGPA History
            </h2>
            <p className="mt-0.5 text-xs text-civic-muted">
              Earlier verified semester records remain preserved whenever a newer official register
              revision is confirmed.
            </p>
            {ac.semesterHistory.length === 0 ? (
              <p className="mt-3 text-sm text-civic-muted">No semester CGPA records available yet.</p>
            ) : (
              (() => {
                const latestRevBySem = new Map<number, number>();
                for (const sr of ac.semesterHistory) {
                  const prev = latestRevBySem.get(sr.semesterNumber) ?? 0;
                  if (sr.registerRevision > prev) latestRevBySem.set(sr.semesterNumber, sr.registerRevision);
                }
                return (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full min-w-[440px] border-collapse text-left text-sm">
                      <thead>
                        <tr className="border-b border-civic-border-soft text-[11.5px] font-bold uppercase tracking-wide text-civic-subtle-text">
                          <th className="py-2 pr-4">Semester</th>
                          <th className="py-2 pr-4">CGPA</th>
                          <th className="py-2 pr-4">Revision</th>
                          <th className="py-2 pr-4">Verified On</th>
                          <th className="py-2">Record State</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-civic-border-hairline">
                        {ac.semesterHistory.map((row) => {
                          const isCurrentForSem =
                            row.registerRevision === latestRevBySem.get(row.semesterNumber);
                          return (
                            <tr key={`${row.semesterNumber}-${row.registerRevision}`}>
                              <td className="py-2.5 pr-4 font-medium text-civic-ink">
                                Semester {row.semesterNumber}
                              </td>
                              <td className="py-2.5 pr-4 font-semibold text-civic-ink tabular-nums">
                                {row.cgpaValue}
                              </td>
                              <td className="py-2.5 pr-4 font-mono text-[12.5px] text-civic-muted tabular-nums">
                                Rev {row.registerRevision}
                              </td>
                              <td className="py-2.5 pr-4 font-mono text-[12px] text-civic-muted tabular-nums">
                                {formatIst(row.verifiedAt)}
                              </td>
                              <td className="py-2.5">
                                <Badge tone={row.isLatest ? 'teal' : 'neutral'}>
                                  {row.isLatest
                                    ? 'Latest Overall'
                                    : isCurrentForSem
                                      ? `Current (Sem ${row.semesterNumber})`
                                      : 'Earlier Revision'}
                                </Badge>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                );
              })()
            )}
          </section>

          {/* Student Correction Requests */}
          <section
            aria-labelledby="my-corrections-heading"
            className="rounded-lg border border-civic-border-soft bg-white p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 id="my-corrections-heading" className="text-base font-bold text-civic-ink">
                  My Correction Requests
                </h2>
                <p className="mt-0.5 text-xs text-civic-muted">
                  Review decisions and official register confirmation are tracked separately.
                </p>
              </div>
              <Badge tone="neutral">{view.corrections.length} total</Badge>
            </div>

            {view.corrections.length === 0 ? (
              <div className="mt-4">
                <EmptyState
                  title="No correction requests submitted"
                  description="If an official academic field is inaccurate, submit a correction request with a brief reason and optional supporting reference."
                />
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {view.corrections.map((item) => {
                  const statusMeta = correctionStatusMeta(item.status);
                  const syncMeta = syncStatusMeta(item.writebackStatus);
                  const safeEvidenceUrl = safeHttpsLink(item.evidenceRef);
                  return (
                    <article
                      key={item.id}
                      className="rounded-md border border-civic-border-soft bg-civic-surface-subtle p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-bold text-civic-ink">
                            {CORRECTION_FIELD_META[item.fieldName]?.label ?? item.fieldName}
                            {item.semesterNumber ? ` (Sem ${item.semesterNumber})` : ''}
                          </h3>
                          <p className="font-mono text-[11.5px] text-civic-subtle-text tabular-nums">
                            Requested {formatIst(item.createdAt)} · Record Rev{' '}
                            {item.sourceRegisterRevision}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
                          {item.writebackStatus ? (
                            <Badge tone={item.status === 'SUPERSEDED_STALE' ? 'neutral' : syncMeta.tone}>
                              Register:{' '}
                              {item.status === 'SUPERSEDED_STALE'
                                ? 'Closed — Superseded'
                                : syncMeta.label}
                            </Badge>
                          ) : null}
                        </div>
                      </div>

                      <div className="mt-3 grid gap-3 rounded border border-civic-border-hairline bg-white p-3 text-sm sm:grid-cols-2">
                        <div>
                          <p className="text-[11px] font-bold uppercase tracking-wide text-civic-subtle-text">
                            Recorded at Request
                          </p>
                          <p className="mt-0.5 font-medium text-civic-muted tabular-nums">
                            {formatFieldDisplay(
                              item.fieldName,
                              item.currentValueSnapshot,
                              item.currentValueScaleSnapshot,
                            )}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] font-bold uppercase tracking-wide text-civic-subtle-text">
                            Requested Value
                          </p>
                          <p className="mt-0.5 font-bold text-civic-ink tabular-nums">
                            {formatFieldDisplay(
                              item.fieldName,
                              item.proposedValue,
                              item.scoreScale,
                            )}
                          </p>
                        </div>
                      </div>

                      <p className="mt-2.5 text-sm text-civic-ink-secondary">
                        <strong className="font-semibold text-civic-ink">Reason:</strong>{' '}
                        {item.reason}
                      </p>

                      {item.evidenceRef ? (
                        <p className="mt-1 text-xs text-civic-muted">
                          <strong className="font-semibold text-civic-ink">Evidence ref:</strong>{' '}
                          {safeEvidenceUrl ? (
                            <a
                              href={safeEvidenceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-medium text-civic-sapphire-dark underline underline-offset-2"
                            >
                              <span>Open supporting link</span>
                              <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            </a>
                          ) : (
                            <span className="font-mono">{item.evidenceRef}</span>
                          )}
                        </p>
                      ) : null}

                      {item.status === 'SUPERSEDED_STALE' ? (
                        <div className="mt-3 rounded border border-civic-border-soft bg-white p-3 text-xs text-civic-ink-secondary">
                          <p className="font-semibold text-civic-ink">
                            Closed because the official record changed
                            {item.supersededAt ? ` · ${formatIst(item.supersededAt)}` : ''}
                          </p>
                          <p className="mt-1">
                            {item.supersededReason ??
                              'Another verified update changed your record before confirmation.'}
                          </p>
                          <p className="mt-1.5 font-medium text-civic-ink">
                            {item.supersededByCorrectionId &&
                            (item.supersededByCorrectionStatus === 'SUBMITTED' ||
                              item.supersededByCorrectionStatus === 'APPROVED_PENDING_REGISTER_SYNC')
                              ? `A replacement request has already been created and is currently ${correctionStatusMeta(item.supersededByCorrectionStatus).label}. Do not submit a duplicate request.`
                              : item.supersededByCorrectionId &&
                                  item.supersededByCorrectionStatus === 'RECONCILED_WITH_REGISTER'
                                ? 'A replacement request for this change has already been confirmed in the official register.'
                                : item.supersededByCorrectionId &&
                                    item.supersededByCorrectionStatus
                                  ? `A linked replacement request is currently ${correctionStatusMeta(item.supersededByCorrectionStatus).label}. Review your current official record above before submitting another request.`
                                  : 'Check your current official record above and submit a new request only if a correction is still needed.'}
                          </p>
                        </div>
                      ) : null}

                      {item.reviewReason ? (
                        <div className="mt-3 rounded border border-civic-border-soft bg-white p-3 text-xs text-civic-ink-secondary">
                          <p className="font-semibold text-civic-ink">
                            Reviewer feedback ({item.reviewedByLabel ?? 'T&P Reviewer'} ·{' '}
                            {formatIst(item.reviewedAt)})
                          </p>
                          <p className="mt-1">{item.reviewReason}</p>
                          {item.acknowledgedRegisterRev ? (
                            <p className="mt-1.5 font-mono text-[11px] text-status-success-fg tabular-nums">
                              Confirmed in official register revision {item.acknowledgedRegisterRev}
                              {item.ackId ? ` · Ref ${item.ackId}` : ''}
                            </p>
                          ) : null}
                        </div>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* Request Correction Dialog */}
          <Dialog
            open={dialogOpen}
            onOpenChange={(open) => {
              if (!submitting) setDialogOpen(open);
            }}
          >
            <DialogContent className="flex max-h-[calc(100dvh-2rem)] max-w-lg flex-col overflow-hidden p-5 sm:p-6">
              <DialogHeader>
                <DialogTitle>Request Academic Record Correction</DialogTitle>
                <DialogDescription>
                  Submitting a request does not alter your official record. An authorized reviewer
                  will verify the change before it is confirmed in the official academic register.
                </DialogDescription>
              </DialogHeader>

              <div className="mt-2 min-h-0 flex-1 space-y-4 overflow-y-auto py-1 pr-1">
                {formErrors.submit ? (
                  <AlertBanner tone="danger" title="Could not submit request">
                    {formErrors.submit}
                  </AlertBanner>
                ) : null}

                <FormField id="corr-field" label="Field to Correct" required>
                  <select
                    id="corr-field"
                    value={fieldName}
                    onChange={(e) => {
                      const next = e.target.value as CorrectionFieldName;
                      setFieldName(next);
                      setProposedValue(next === 'has_active_backlog' ? 'false' : '');
                      setFormErrors({});
                      idemRef.current = createCorrectionRef();
                    }}
                    className="h-9.5 w-full rounded-md border border-civic-border bg-white px-3 text-sm text-civic-ink"
                  >
                    {availableFields.map((key) => (
                      <option key={key} value={key}>
                        {CORRECTION_FIELD_META[key].label}
                      </option>
                    ))}
                  </select>
                </FormField>

                <div className="rounded-md border border-civic-border-soft bg-civic-surface-subtle px-3 py-2 text-xs">
                  <span className="font-semibold text-civic-subtle-text">Current recorded value:</span>{' '}
                  <span className="font-mono font-semibold text-civic-ink">
                    {currentFieldValue ?? 'Not recorded'}
                  </span>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  {CORRECTION_FIELD_META[fieldName].requiresSemester ? (
                    <FormField id="corr-sem" label="Semester" required error={formErrors.semesterNumber}>
                      <select
                        id="corr-sem"
                        value={semesterNumber}
                        onChange={(e) => {
                          setSemesterNumber(e.target.value);
                          idemRef.current = createCorrectionRef();
                        }}
                        className="h-9.5 w-full rounded-md border border-civic-border bg-white px-3 text-sm text-civic-ink"
                      >
                        {Array.from(
                          { length: ac.programmeType === 'M_TECH' ? 4 : 8 },
                          (_, i) => String(i + 1),
                        ).map((s) => (
                          <option key={s} value={s}>
                            Semester {s}
                          </option>
                        ))}
                      </select>
                    </FormField>
                  ) : null}

                  {CORRECTION_FIELD_META[fieldName].requiresScoreScale ? (
                    <FormField id="corr-scale" label="Score Scale" required>
                      <select
                        id="corr-scale"
                        value={scoreScale}
                        onChange={(e) => {
                          setScoreScale(e.target.value as 'PERCENTAGE' | 'CGPA_10' | 'CGPA_4');
                          idemRef.current = createCorrectionRef();
                        }}
                        className="h-9.5 w-full rounded-md border border-civic-border bg-white px-3 text-sm text-civic-ink"
                      >
                        <option value="PERCENTAGE">Percentage (%)</option>
                        <option value="CGPA_10">CGPA (10-point scale)</option>
                        <option value="CGPA_4">CGPA (4-point scale)</option>
                      </select>
                    </FormField>
                  ) : null}

                  <FormField
                    id="corr-value"
                    label="Requested Value"
                    required
                    hint={CORRECTION_FIELD_META[fieldName].hint}
                    error={formErrors.proposedValue}
                    className={
                      CORRECTION_FIELD_META[fieldName].requiresSemester ||
                      CORRECTION_FIELD_META[fieldName].requiresScoreScale
                        ? ''
                        : 'sm:col-span-2'
                    }
                  >
                    {fieldName === 'has_active_backlog' ? (
                      <select
                        id="corr-value"
                        value={proposedValue || 'false'}
                        onChange={(e) => {
                          setProposedValue(e.target.value);
                          idemRef.current = createCorrectionRef();
                        }}
                        className="h-9.5 w-full rounded-md border border-civic-border bg-white px-3 text-sm text-civic-ink"
                      >
                        <option value="false">No</option>
                        <option value="true">Yes</option>
                      </select>
                    ) : (
                      <Input
                        value={proposedValue}
                        placeholder={CORRECTION_FIELD_META[fieldName].placeholder}
                        onChange={(e) => {
                          setProposedValue(e.target.value);
                          setFormErrors((prev) => ({ ...prev, proposedValue: undefined }));
                          idemRef.current = createCorrectionRef();
                        }}
                      />
                    )}
                  </FormField>
                </div>

                <FormField
                  id="corr-reason"
                  label="Reason for Correction"
                  required
                  hint={`${reason.length}/1,000 characters`}
                  error={formErrors.reason}
                >
                  <Textarea
                    rows={3}
                    maxLength={1000}
                    placeholder="Briefly describe the discrepancy (e.g. re-evaluation result published)."
                    value={reason}
                    onChange={(e) => {
                      setReason(e.target.value);
                      setFormErrors((prev) => ({ ...prev, reason: undefined }));
                      idemRef.current = createCorrectionRef();
                    }}
                  />
                </FormField>

                <FormField
                  id="corr-evidence"
                  label="Supporting Document Reference or Link (Optional)"
                  hint="Enter a document reference ID or a secure https:// link."
                  error={formErrors.evidenceRef}
                >
                  <Input
                    value={evidenceRef}
                    placeholder="e.g. EXAM-2026-REF-104 or https://example.com/marksheet.pdf"
                    onChange={(e) => {
                      setEvidenceRef(e.target.value);
                      setFormErrors((prev) => ({ ...prev, evidenceRef: undefined }));
                      idemRef.current = createCorrectionRef();
                    }}
                  />
                </FormField>
              </div>

              <DialogFooter className="mt-4 shrink-0 flex-col-reverse gap-2 sm:mt-6 sm:flex-row">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={submitting}
                  onClick={() => setDialogOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  loading={submitting}
                  disabled={submitting}
                  onClick={() => void handleSubmitCorrection()}
                >
                  Submit Request
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      )}
    </PortalShell>
  );
}
