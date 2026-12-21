import {
  normalizeContactNumber,
  validateSafeHttpsResumeUrl,
  type RegistrationReceipt,
  type SeasonRegistrationView,
  type SessionResponse,
  type StudentSeasonSummary,
} from '@placemd/contracts';
import {
  Check,
  CheckCircle2,
  ExternalLink,
  Lock,
  Printer,
  RefreshCw,
  Save,
  ShieldCheck,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSignOut } from '../components/auth/use-sign-out.js';
import { PortalShell } from '../components/layout/portal-shell.js';
import { resolveStudentNavRoute, STUDENT_NAV } from '../components/layout/student-nav.js';
import { AlertBanner } from '../components/ui/feedback.js';
import { Badge } from '../components/ui/badge.js';
import { Button } from '../components/ui/button.js';
import { Checkbox } from '../components/ui/checkbox.js';
import { FormField } from '../components/ui/form-field.js';
import { Input, Textarea } from '../components/ui/input.js';
import { Separator } from '../components/ui/separator.js';
import { EmptyState, LoadingState, UnavailableState } from '../components/ui/states.js';
import { ApiClientError, portalApi, StaleAuthResponseError } from '../lib/api.js';
import { getClientAuthEpoch } from '../lib/auth-sync.js';
import { cn } from '../lib/utils.js';

type StepId = 'details' | 'review' | 'receipt';

interface DraftFormValues {
  personalEmail: string;
  contactNumber: string;
  permanentAddress: string;
  currentResumeUrl: string;
}

interface FieldErrors {
  personalEmail?: string;
  contactNumber?: string;
  permanentAddress?: string;
  currentResumeUrl?: string;
  confirmedAccurate?: string;
}

const IST_DATE_TIME = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
});

function formatIstTimestamp(iso: string | null): string {
  if (!iso) return '—';
  try {
    return `${IST_DATE_TIME.format(new Date(iso))} IST`;
  } catch {
    return iso;
  }
}

function formatScore(value: string | null, scale: string | null): string {
  if (!value) return 'Not yet recorded';
  if (scale === 'PERCENTAGE') return `${value}%`;
  if (scale === 'CGPA_10') return `${value} / 10`;
  if (scale === 'CGPA_4') return `${value} / 4`;
  return value;
}

function formatProgramme(type: 'B_TECH' | 'M_TECH'): string {
  return type === 'M_TECH' ? 'M.Tech' : 'B.Tech';
}

function formatDateOfBirth(dateStr: string | null): string {
  if (!dateStr) return 'Not yet recorded';
  try {
    const [year, month, day] = dateStr.split('-').map(Number);
    if (!year || !month || !day) return dateStr;
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(Date.UTC(year, month - 1, day)));
  } catch {
    return dateStr;
  }
}

function registrationBadgeMeta(status: string): {
  label: string;
  tone: 'success' | 'warning' | 'info' | 'neutral' | 'danger' | 'teal';
} {
  switch (status) {
    case 'VERIFIED_ACTIVE':
      return { label: 'Registered & Verified', tone: 'success' };
    case 'PENDING_VERIFY':
      return { label: 'Submitted — Pending Verification', tone: 'warning' };
    case 'DRAFT':
      return { label: 'Draft Saved', tone: 'info' };
    case 'COHORT_PRELOADED':
      return { label: 'Cohort Record Ready', tone: 'teal' };
    case 'NOT_IN_COHORT':
      return { label: 'Not Listed in Cohort', tone: 'warning' };
    default:
      return { label: 'Pending', tone: 'neutral' };
  }
}

function bonafideBadgeMeta(status: string): {
  label: string;
  tone: 'success' | 'warning' | 'info' | 'neutral' | 'danger';
} {
  switch (status) {
    case 'VERIFIED':
      return { label: 'Verified', tone: 'success' };
    case 'PENDING_REVIEW':
      return { label: 'Pending Review', tone: 'warning' };
    case 'REJECTED':
      return { label: 'Needs Resubmission', tone: 'danger' };
    default:
      return { label: 'Not Submitted', tone: 'neutral' };
  }
}

function toInitialForm(view: SeasonRegistrationView): DraftFormValues {
  return {
    personalEmail: view.studentEditable?.personalEmail ?? '',
    contactNumber: view.studentEditable?.contactNumber ?? '',
    permanentAddress: view.studentEditable?.permanentAddress ?? '',
    currentResumeUrl: view.studentEditable?.currentResumeUrl ?? '',
  };
}

function createSubmissionReference(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `reg_${crypto.randomUUID().replaceAll('-', '')}`;
  }
  return `reg_${Date.now()}_${Math.random().toString(36).slice(2, 14)}`;
}

export interface StudentRegistrationPageProps {
  onNavigateLogin?: () => void;
  /**
   * Future Task 4.3 integration point for academic/institutional correction
   * requests. Leave undefined until Task 4.3 is implemented.
   */
  correctionRequestSlot?: import('react').ReactNode;
}

export function StudentRegistrationPage({
  onNavigateLogin,
  correctionRequestSlot,
}: StudentRegistrationPageProps) {
  const [activeNav, setActiveNav] = useState('registration');
  const [session, setSession] = useState<SessionResponse | null>(null);
  const [seasons, setSeasons] = useState<StudentSeasonSummary[]>([]);
  const [selectedSeasonId, setSelectedSeasonId] = useState<string>('');
  const [view, setView] = useState<SeasonRegistrationView | null>(null);
  const [receipt, setReceipt] = useState<RegistrationReceipt | null>(null);

  const [step, setStep] = useState<StepId>('details');
  const [form, setForm] = useState<DraftFormValues>({
    personalEmail: '',
    contactNumber: '',
    permanentAddress: '',
    currentResumeUrl: '',
  });
  const [savedSnapshot, setSavedSnapshot] = useState<DraftFormValues>({
    personalEmail: '',
    contactNumber: '',
    permanentAddress: '',
    currentResumeUrl: '',
  });
  const [confirmedAccurate, setConfirmedAccurate] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<{ code: string; message: string } | null>(null);
  const [savingDraft, setSavingDraft] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [banner, setBanner] = useState<{
    tone: 'success' | 'warning' | 'danger' | 'info';
    title: string;
    message: string;
  } | null>(null);

  // Stable submission reference preserved across retries for identical form state
  const submissionRefRef = useRef<string | null>(null);

  const personalEmailRef = useRef<HTMLInputElement>(null);
  const contactNumberRef = useRef<HTMLInputElement>(null);
  const permanentAddressRef = useRef<HTMLTextAreaElement>(null);
  const currentResumeUrlRef = useRef<HTMLInputElement>(null);
  const stepHeadingRef = useRef<HTMLHeadingElement>(null);

  const isDirty = useMemo(
    () =>
      form.personalEmail !== savedSnapshot.personalEmail ||
      form.contactNumber !== savedSnapshot.contactNumber ||
      form.permanentAddress !== savedSnapshot.permanentAddress ||
      form.currentResumeUrl !== savedSnapshot.currentResumeUrl,
    [form, savedSnapshot],
  );

  const applyView = useCallback((nextView: SeasonRegistrationView) => {
    setView(nextView);
    const initial = toInitialForm(nextView);
    setForm(initial);
    setSavedSnapshot(initial);
    setFieldErrors({});
    setConfirmedAccurate(false);
    submissionRefRef.current = null;

    const status = nextView.workflow?.registrationStatus;
    if (status === 'VERIFIED_ACTIVE' || status === 'PENDING_VERIFY') {
      setStep('receipt');
      setReceipt({
        membershipId: nextView.workflow!.membershipId,
        seasonId: nextView.season.id,
        seasonCode: nextView.season.code,
        seasonName: nextView.season.name,
        registrationStatus: status,
        receiptCode: nextView.workflow!.receiptCode,
        registeredAt: nextView.workflow!.registeredAt,
        confirmedAt: nextView.workflow!.confirmedAt,
        submittedSnapshot: nextView.workflow!.submittedSnapshot,
        version: nextView.workflow!.version,
        idempotentReplay: false,
      });
    } else {
      setReceipt(null);
      setStep('details');
    }
  }, []);

  const loadSeasonData = useCallback(
    async (seasonId?: string) => {
      const startEpoch = getClientAuthEpoch();
      setLoading(true);
      setLoadError(null);
      setBanner(null);
      try {
        const activeSession = await portalApi.getSession();
        if (getClientAuthEpoch() !== startEpoch) return;
        setSession(activeSession);

        if (activeSession.activeRoleContext !== 'STUDENT') {
          setLoadError({
            code: 'ROLE_CONTEXT',
            message:
              'Switch to your Student role context to view or complete season registration.',
          });
          setLoading(false);
          return;
        }

        const seasonList = await portalApi.listStudentSeasons();
        if (getClientAuthEpoch() !== startEpoch) return;
        setSeasons(seasonList);

        const targetSeasonId =
          seasonId ||
          seasonList.find((s) => s.status === 'OPEN')?.id ||
          seasonList[0]?.id;

        if (!targetSeasonId) {
          setView(null);
          setLoading(false);
          return;
        }

        setSelectedSeasonId(targetSeasonId);
        const regView = await portalApi.getSeasonRegistration(targetSeasonId);
        if (getClientAuthEpoch() !== startEpoch) return;
        applyView(regView);
      } catch (err) {
        if (err instanceof StaleAuthResponseError || getClientAuthEpoch() !== startEpoch) return;
        if (err instanceof ApiClientError) {
          setLoadError({ code: err.code, message: err.message });
        } else {
          setLoadError({
            code: 'LOAD_FAILED',
            message: 'Unable to load your season registration right now. Please try again.',
          });
        }
      } finally {
        if (getClientAuthEpoch() === startEpoch) setLoading(false);
      }
    },
    [applyView],
  );

  useEffect(() => {
    let active = true;
    const startEpoch = getClientAuthEpoch();
    async function init() {
      try {
        const activeSession = await portalApi.getSession();
        if (!active || getClientAuthEpoch() !== startEpoch) return;
        setSession(activeSession);

        if (activeSession.activeRoleContext !== 'STUDENT') {
          setLoadError({
            code: 'ROLE_CONTEXT',
            message:
              'Switch to your Student role context to view or complete season registration.',
          });
          setLoading(false);
          return;
        }

        const seasonList = await portalApi.listStudentSeasons();
        if (!active || getClientAuthEpoch() !== startEpoch) return;
        setSeasons(seasonList);

        const targetSeasonId =
          seasonList.find((s) => s.status === 'OPEN')?.id || seasonList[0]?.id;

        if (!targetSeasonId) {
          setView(null);
          setLoading(false);
          return;
        }

        setSelectedSeasonId(targetSeasonId);
        const regView = await portalApi.getSeasonRegistration(targetSeasonId);
        if (!active || getClientAuthEpoch() !== startEpoch) return;
        applyView(regView);
      } catch (err) {
        if (!active || err instanceof StaleAuthResponseError || getClientAuthEpoch() !== startEpoch) {
          return;
        }
        if (err instanceof ApiClientError) {
          setLoadError({ code: err.code, message: err.message });
        } else {
          setLoadError({
            code: 'LOAD_FAILED',
            message: 'Unable to load your season registration right now. Please try again.',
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
  }, [applyView]);

  // Warn before accidentally leaving with unsaved edits
  useEffect(() => {
    if (!isDirty || step === 'receipt') return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [isDirty, step]);

  function updateField<K extends keyof DraftFormValues>(
    field: K,
    value: DraftFormValues[K],
  ) {
    setForm((prev) => ({ ...prev, [field]: value }));
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
    // Reset submission reference whenever details change before submitting
    submissionRefRef.current = null;
  }

  function validateForm(mode: 'draft' | 'submit'): FieldErrors {
    const errors: FieldErrors = {};

    const emailTrimmed = form.personalEmail.trim();
    if (mode === 'submit' && !emailTrimmed) {
      errors.personalEmail = 'Enter your personal email address.';
    } else if (emailTrimmed) {
      const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRe.test(emailTrimmed) || emailTrimmed.length > 254) {
        errors.personalEmail = 'Enter a valid personal email address.';
      }
    }

    const phoneTrimmed = form.contactNumber.trim();
    if (mode === 'submit' && !phoneTrimmed) {
      errors.contactNumber = 'Enter your contact mobile number.';
    } else if (phoneTrimmed) {
      const normalized = normalizeContactNumber(phoneTrimmed);
      if (!normalized.ok) errors.contactNumber = normalized.message;
    }

    if (form.permanentAddress.trim().length > 500) {
      errors.permanentAddress = 'Permanent address must be 500 characters or fewer.';
    }

    const urlTrimmed = form.currentResumeUrl.trim();
    if (urlTrimmed) {
      const validated = validateSafeHttpsResumeUrl(urlTrimmed);
      if (!validated.ok) errors.currentResumeUrl = validated.message;
    }

    return errors;
  }

  function focusFirstError(errors: FieldErrors) {
    if (errors.personalEmail) personalEmailRef.current?.focus();
    else if (errors.contactNumber) contactNumberRef.current?.focus();
    else if (errors.permanentAddress) permanentAddressRef.current?.focus();
    else if (errors.currentResumeUrl) currentResumeUrlRef.current?.focus();
  }

  async function handleSaveDraft(): Promise<boolean> {
    if (!session || !view?.workflow || savingDraft || submitting) return false;

    const errors = validateForm('draft');
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setBanner({
        tone: 'danger',
        title: 'Check the highlighted fields',
        message: 'Correct the validation error before saving your draft.',
      });
      focusFirstError(errors);
      return false;
    }

    setSavingDraft(true);
    setBanner(null);
    try {
      const updated = await portalApi.saveRegistrationDraft(
        view.season.id,
        {
          expectedVersion: view.workflow.version,
          personalEmail: form.personalEmail.trim() || null,
          contactNumber: form.contactNumber.trim() || null,
          permanentAddress: form.permanentAddress.trim() || null,
          currentResumeUrl: form.currentResumeUrl.trim() || null,
        },
        session.csrfToken,
      );
      applyView(updated);
      setBanner({
        tone: 'info',
        title: 'Draft saved',
        message: `Your progress was saved at ${formatIstTimestamp(updated.workflow?.draftSavedAt ?? null)}. You can return anytime before submitting.`,
      });
      return true;
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'VERSION_CONFLICT') {
        setBanner({
          tone: 'warning',
          title: 'Draft updated elsewhere',
          message:
            'A newer draft was saved in another tab or window. Reload the latest version before making further changes.',
        });
      } else if (err instanceof ApiClientError) {
        setBanner({
          tone: 'danger',
          title: 'Could not save draft',
          message: err.message,
        });
      } else {
        setBanner({
          tone: 'danger',
          title: 'Could not save draft',
          message: 'A network error occurred while saving your draft. Your entries remain on screen.',
        });
      }
      return false;
    } finally {
      setSavingDraft(false);
    }
  }

  function handleProceedToReview() {
    const errors = validateForm('submit');
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setBanner({
        tone: 'danger',
        title: 'Complete required fields to continue',
        message: 'Please fix the highlighted items before reviewing your submission.',
      });
      focusFirstError(errors);
      return;
    }
    setBanner(null);
    setFieldErrors({});
    if (!submissionRefRef.current) {
      submissionRefRef.current = createSubmissionReference();
    }
    setStep('review');
    setTimeout(() => stepHeadingRef.current?.focus(), 0);
  }

  async function handleSubmitRegistration() {
    if (!session || !view?.workflow || submitting) return;
    if (!confirmedAccurate) {
      setFieldErrors({
        confirmedAccurate:
          'Confirm that you reviewed your institutional record and contact details before submitting.',
      });
      return;
    }

    const errors = validateForm('submit');
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setStep('details');
      setTimeout(() => focusFirstError(errors), 0);
      return;
    }

    const normalizedPhone = normalizeContactNumber(form.contactNumber.trim());
    if (!normalizedPhone.ok) {
      setFieldErrors({ contactNumber: normalizedPhone.message });
      setStep('details');
      return;
    }

    const ref = submissionRefRef.current ?? createSubmissionReference();
    submissionRefRef.current = ref;

    setSubmitting(true);
    setBanner(null);
    try {
      const result = await portalApi.submitSeasonRegistration(
        view.season.id,
        {
          expectedVersion: view.workflow.version,
          idempotencyKey: ref,
          personalEmail: form.personalEmail.trim().toLowerCase(),
          contactNumber: normalizedPhone.value,
          permanentAddress: form.permanentAddress.trim() || null,
          currentResumeUrl: form.currentResumeUrl.trim() || null,
          confirmedAccurate: true,
        },
        session.csrfToken,
      );

      setReceipt(result);
      if (result.submittedSnapshot) {
        setSavedSnapshot((prev) => ({
          ...prev,
          personalEmail: result.submittedSnapshot!.personalEmail,
          contactNumber: result.submittedSnapshot!.contactNumber,
          currentResumeUrl: result.submittedSnapshot!.submittedResumeUrl ?? '',
        }));
      }
      setView((prev) =>
        prev && prev.workflow
          ? {
              ...prev,
              studentEditable: prev.studentEditable
                ? {
                    ...prev.studentEditable,
                    personalEmail: result.submittedSnapshot?.personalEmail ?? prev.studentEditable.personalEmail,
                    contactNumber: result.submittedSnapshot?.contactNumber ?? prev.studentEditable.contactNumber,
                    currentResumeUrl: result.submittedSnapshot?.submittedResumeUrl ?? prev.studentEditable.currentResumeUrl,
                  }
                : null,
              workflow: {
                ...prev.workflow,
                registrationStatus: result.registrationStatus,
                version: result.version,
                registeredAt: result.registeredAt,
                confirmedAt: result.confirmedAt,
                receiptCode: result.receiptCode,
                submittedSnapshot: result.submittedSnapshot,
                canEditDraft: false,
                canSubmit: false,
              },
            }
          : prev,
      );
      setStep('receipt');
      setBanner({
        tone: result.registrationStatus === 'VERIFIED_ACTIVE' ? 'success' : 'warning',
        title:
          result.registrationStatus === 'VERIFIED_ACTIVE'
            ? 'Season registration confirmed'
            : 'Submitted — Pending Verification',
        message: result.idempotentReplay
          ? 'Your earlier submission is already recorded. No duplicate registration was created.'
          : result.registrationStatus === 'VERIFIED_ACTIVE'
            ? 'Your registration receipt is shown below. Save or print a copy for your records.'
            : 'Your registration has been recorded, and verification of your institutional record is still pending.',
      });
      setTimeout(() => stepHeadingRef.current?.focus(), 0);
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'ALREADY_REGISTERED') {
        setBanner({
          tone: 'info',
          title: 'Already registered',
          message:
            'Your registration for this season is already complete. Showing the latest recorded status.',
        });
        await loadSeasonData(view.season.id);
      } else if (err instanceof ApiClientError && err.code === 'VERSION_CONFLICT') {
        setBanner({
          tone: 'warning',
          title: 'Registration updated elsewhere',
          message:
            'Your draft changed in another tab or window. Reload the latest version before submitting.',
        });
      } else if (err instanceof ApiClientError) {
        setBanner({
          tone: 'danger',
          title: 'Submission could not be completed',
          message: err.message,
        });
      } else {
        setBanner({
          tone: 'danger',
          title: 'Network interruption',
          message:
            'We could not confirm receipt due to a connection error. Click Submit Registration again to retry safely without creating a duplicate.',
        });
      }
    } finally {
      setSubmitting(false);
    }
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
      setReceipt(null);
      setBanner(null);
    },
    onSignedOutRedirect: onNavigateLogin,
  });

  const goToLogin = () => {
    if (onNavigateLogin) onNavigateLogin();
    else window.location.assign('/');
  };

  const userSubtitle = view?.authoritative
    ? `${view.authoritative.rollNumber} · ${formatProgramme(view.authoritative.programmeType)} ${view.authoritative.programmeBranch}`
    : (session?.user.institutionalEmail ?? 'Student account');

  const statusMeta = registrationBadgeMeta(
    view?.cohortStatus === 'NOT_IN_COHORT'
      ? 'NOT_IN_COHORT'
      : (view?.workflow?.registrationStatus ?? 'COHORT_PRELOADED'),
  );

  const isLocked =
    view?.workflow?.registrationStatus === 'VERIFIED_ACTIVE' ||
    view?.workflow?.registrationStatus === 'PENDING_VERIFY';
  const seasonOpen = view?.season.status === 'OPEN';

  return (
    <PortalShell
      role="student"
      roleLabel="Student"
      userName={session?.user.fullName ?? 'Student'}
      userSubtitle={userSubtitle}
      navItems={STUDENT_NAV}
      activeNavId={activeNav}
      onSelectNav={(id) => {
        const dest = resolveStudentNavRoute(id);
        if (dest && dest !== '/student/registration') {
          window.location.assign(dest);
          return;
        }
        setActiveNav(id);
      }}
      onOpenInbox={() => setActiveNav('inbox')}
      onSignOut={session ? () => void startSignOut() : undefined}
      signOutState={signOutState}
      onRetrySignOut={() => void retrySignOut()}
      pageTitle="Season Registration"
      pageSubtitle={
        view
          ? `${view.season.name.replace(' (Synthetic Demo)', '')}`
          : 'Confirm your placement season membership and contact details'
      }
      headerActions={
        view ? (
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            {seasons.length > 1 ? (
              <label className="sr-only" htmlFor="season-selector">
                Placement season
              </label>
            ) : null}
            {seasons.length > 1 ? (
              <select
                id="season-selector"
                value={selectedSeasonId}
                onChange={(e) => void loadSeasonData(e.target.value)}
                className="h-9 rounded-md border border-civic-border-soft bg-white px-2.5 text-sm font-medium text-civic-ink"
              >
                {seasons.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} ({s.status === 'OPEN' ? 'Open' : 'Closed'})
                  </option>
                ))}
              </select>
            ) : null}
            <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
          </div>
        ) : null
      }
    >
      {activeNav !== 'registration' ? (
        <div className="rounded-lg border border-civic-border-soft bg-white p-6">
          <EmptyState
            title="Section coming in an upcoming update"
            description="Season registration is available now. Opportunities, applications, profile records, and inbox notifications will appear here as each stage is enabled."
            action={
              <Button variant="primary" size="sm" onClick={() => setActiveNav('registration')}>
                Return to Season Registration
              </Button>
            }
          />
        </div>
      ) : loading ? (
        <div className="rounded-lg border border-civic-border-soft bg-white p-8">
          <LoadingState label="Loading your season registration..." />
        </div>
      ) : loadError ? (
        <div className="rounded-lg border border-civic-border-soft bg-white p-8">
          <UnavailableState
            title={
              loadError.code === 'AUTHENTICATION_REQUIRED'
                ? 'Sign in required'
                : 'Unable to open Season Registration'
            }
            description={loadError.message}
            action={
              loadError.code === 'AUTHENTICATION_REQUIRED' ? (
                <Button variant="primary" onClick={goToLogin}>
                  Go to Sign In
                </Button>
              ) : (
                <Button variant="secondary" onClick={() => void loadSeasonData(selectedSeasonId)}>
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  Try Again
                </Button>
              )
            }
          />
        </div>
      ) : !view ? (
        <div className="rounded-lg border border-civic-border-soft bg-white p-8">
          <EmptyState
            title="No active placement season assigned"
            description="There are no placement seasons currently linked to your student account."
          />
        </div>
      ) : view.cohortStatus === 'NOT_IN_COHORT' ? (
        <div className="space-y-4">
          <AlertBanner tone="warning" title="Your account is not listed in this season's graduating cohort">
            Your institute sign-in is active, but no preloaded cohort record matches your account for{' '}
            <strong>{view.season.code}</strong>. Please contact the Training &amp; Placement Cell
            through your official institute channel if you believe you should be included.
          </AlertBanner>
          <div className="rounded-lg border border-civic-border-soft bg-white p-6">
            <h2 className="text-base font-bold text-civic-ink">Account details verified on sign-in</h2>
            <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-civic-subtle-text">
                  Full Name
                </dt>
                <dd className="mt-1 font-medium text-civic-ink">{session?.user.fullName}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-civic-subtle-text">
                  Institute Email
                </dt>
                <dd className="mt-1 font-mono text-[13px] text-civic-ink">
                  {session?.user.institutionalEmail}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {banner ? (
            <div className="print:hidden">
              <AlertBanner
                tone={banner.tone}
                title={banner.title}
                action={
                  banner.title.includes('updated elsewhere') ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void loadSeasonData(view.season.id)}
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      Reload Latest
                    </Button>
                  ) : undefined
                }
              >
                {banner.message}
              </AlertBanner>
            </div>
          ) : null}

          {!seasonOpen && !isLocked ? (
            <AlertBanner tone="warning" title="Registration is closed for this season">
              Season <strong>{view.season.code}</strong> is not currently accepting registration
              submissions. Your preloaded institutional record is shown below for reference.
            </AlertBanner>
          ) : null}

          {/* Clean 3-Step Indicator (only for active pre-submission flow) */}
          {!isLocked && seasonOpen ? (
            <nav aria-label="Registration steps" className="print:hidden">
              <ol className="grid grid-cols-3 gap-2 rounded-lg border border-civic-border-soft bg-white p-2 sm:gap-3 sm:p-2.5">
                {[
                  { id: 'details' as const, num: '1', label: 'Details' },
                  { id: 'review' as const, num: '2', label: 'Review' },
                  { id: 'receipt' as const, num: '3', label: 'Receipt' },
                ].map((item, idx) => {
                  const isCurrent = step === item.id;
                  const isDone =
                    (item.id === 'details' && (step === 'review' || step === 'receipt')) ||
                    (item.id === 'review' && step === 'receipt');
                  return (
                    <li key={item.id}>
                      <div
                        aria-current={isCurrent ? 'step' : undefined}
                        className={cn(
                          'flex items-center justify-center gap-2 rounded-md px-2 py-2 text-xs font-semibold sm:justify-start sm:px-3 sm:text-[13px]',
                          isCurrent
                            ? 'bg-civic-teal-soft text-civic-teal-dark ring-1 ring-inset ring-civic-teal/30'
                            : isDone
                              ? 'bg-status-success-bg/60 text-status-success-fg'
                              : 'text-civic-subtle-text',
                        )}
                      >
                        <span
                          className={cn(
                            'inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold tabular-nums',
                            isCurrent
                              ? 'bg-civic-teal text-white'
                              : isDone
                                ? 'bg-status-success-fg text-white'
                                : 'border border-civic-border bg-white text-civic-muted',
                          )}
                        >
                          {isDone ? <Check className="h-3 w-3" aria-hidden="true" /> : idx + 1}
                        </span>
                        <span className="truncate">{item.label}</span>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </nav>
          ) : null}

          {/* STEP 3 / SUBMITTED RECEIPT */}
          {step === 'receipt' && receipt ? (
            (() => {
              const snap = receipt.submittedSnapshot;
              const hasLaterRecordUpdate = Boolean(
                snap &&
                  view.authoritative &&
                  (view.authoritative.registerRevision !== snap.registerRevisionAtSubmit ||
                    view.authoritative.latestCgpa !== snap.latestCgpa ||
                    view.authoritative.rollNumber !== snap.rollNumber ||
                    view.authoritative.programmeBranch !== snap.programmeBranch ||
                    (view.studentEditable?.currentResumeUrl ?? null) !== snap.submittedResumeUrl),
              );
              return (
                <div className="space-y-5">
                  <section
                    aria-labelledby="receipt-heading"
                    className="rounded-lg border border-civic-border-soft bg-white print:rounded-none print:border-slate-300"
                  >
                    {/* Dedicated print-only institutional header */}
                    <div className="hidden items-center gap-3 border-b border-slate-300 px-5 py-4 print:flex">
                      <img
                        src="/assets/nitd-logo.png"
                        alt="NIT Delhi crest"
                        className="h-12 w-12 object-contain"
                      />
                      <div>
                        <p className="text-sm font-bold text-black">
                          National Institute of Technology Delhi
                        </p>
                        <p className="text-xs text-slate-700">
                          Training &amp; Placement Cell · Season Registration Receipt ({receipt.seasonCode})
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-col gap-3 border-b border-civic-border-soft px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-start gap-3">
                        <div
                          className={cn(
                            'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border print:hidden',
                            receipt.registrationStatus === 'VERIFIED_ACTIVE'
                              ? 'border-status-success-border bg-status-success-bg text-status-success-fg'
                              : 'border-status-warning-border bg-status-warning-bg text-status-warning-fg',
                          )}
                        >
                          <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                        </div>
                        <div>
                          <h2
                            id="receipt-heading"
                            ref={stepHeadingRef}
                            tabIndex={-1}
                            className="text-lg font-bold text-civic-ink focus:outline-none"
                          >
                            {receipt.registrationStatus === 'VERIFIED_ACTIVE'
                              ? 'Registration Receipt'
                              : 'Registration Receipt — Pending Verification'}
                          </h2>
                          <p className="text-sm text-civic-muted">
                            Season {receipt.seasonCode} · One active membership per student per season
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 print:hidden">
                        <Button variant="secondary" size="sm" onClick={() => window.print()}>
                          <Printer className="h-4 w-4" aria-hidden="true" />
                          Print Receipt
                        </Button>
                      </div>
                    </div>

                    <div className="grid gap-5 p-5 sm:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-civic-subtle-text">
                          Receipt Number
                        </p>
                        <p className="mt-1 font-mono text-sm font-semibold text-civic-ink tabular-nums">
                          {receipt.receiptCode ?? 'Legacy pre-receipt record'}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-civic-subtle-text">
                          Submitted On
                        </p>
                        <p className="mt-1 font-mono text-[13px] text-civic-ink tabular-nums">
                          {formatIstTimestamp(receipt.registeredAt)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-civic-subtle-text">
                          Roll Number (at Submission)
                        </p>
                        <p className="mt-1 font-mono text-sm font-semibold text-civic-ink">
                          {snap ? snap.rollNumber : 'No snapshot captured'}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-civic-subtle-text">
                          Current Status
                        </p>
                        <div className="mt-1">
                          <Badge tone={registrationBadgeMeta(receipt.registrationStatus).tone}>
                            {registrationBadgeMeta(receipt.registrationStatus).label}
                          </Badge>
                        </div>
                      </div>
                    </div>

                    <Separator />

                    {/* Immutable submission snapshot — never silently altered by later updates */}
                    <div className="p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-civic-subtle-text">
                          Submitted at Registration (Immutable Record)
                        </h3>
                        <Badge tone="neutral">Captured Snapshot</Badge>
                      </div>

                      {!snap ? (
                        <p className="mt-3 rounded-md border border-civic-border-soft bg-civic-surface-subtle p-3.5 text-sm text-civic-muted">
                          No immutable submission snapshot was recorded for this earlier entry.
                          Current institutional details are shown separately below.
                        </p>
                      ) : (
                        <div className="mt-3 grid gap-6 lg:grid-cols-2">
                          <dl className="space-y-2.5 text-sm">
                            <div className="flex flex-col justify-between gap-0.5 sm:flex-row sm:gap-4">
                              <dt className="text-civic-muted">Full Name</dt>
                              <dd className="font-medium text-civic-ink sm:text-right">
                                {snap.fullName}
                              </dd>
                            </div>
                            <div className="flex flex-col justify-between gap-0.5 sm:flex-row sm:gap-4">
                              <dt className="text-civic-muted">Programme &amp; Branch</dt>
                              <dd className="font-medium text-civic-ink sm:text-right">
                                {formatProgramme(snap.programmeType)} · {snap.programmeBranch}
                              </dd>
                            </div>
                            <div className="flex flex-col justify-between gap-0.5 sm:flex-row sm:gap-4">
                              <dt className="text-civic-muted">
                                {snap.latestSemesterNumber
                                  ? `CGPA (up to Sem ${snap.latestSemesterNumber})`
                                  : 'Latest CGPA'}
                              </dt>
                              <dd className="font-semibold text-civic-ink tabular-nums sm:text-right">
                                {snap.latestCgpa ?? 'Not yet recorded'}
                              </dd>
                            </div>
                            <div className="flex flex-col justify-between gap-0.5 sm:flex-row sm:gap-4">
                              <dt className="text-civic-muted">Bonafide at Submission</dt>
                              <dd className="sm:text-right">
                                <Badge tone={bonafideBadgeMeta(snap.bonafideStatusAtSubmit).tone}>
                                  {bonafideBadgeMeta(snap.bonafideStatusAtSubmit).label}
                                </Badge>
                              </dd>
                            </div>
                            <div className="flex flex-col justify-between gap-0.5 sm:flex-row sm:gap-4">
                              <dt className="text-civic-muted">Review Acknowledged</dt>
                              <dd className="font-mono text-[12.5px] text-civic-ink tabular-nums sm:text-right">
                                Confirmed · {formatIstTimestamp(snap.reviewAcknowledgedAt)}
                              </dd>
                            </div>
                          </dl>

                          <dl className="space-y-2.5 text-sm">
                            <div className="flex flex-col justify-between gap-0.5 sm:flex-row sm:gap-4">
                              <dt className="text-civic-muted">Personal Email</dt>
                              <dd className="break-all font-medium text-civic-ink sm:text-right">
                                {snap.personalEmail}
                              </dd>
                            </div>
                            <div className="flex flex-col justify-between gap-0.5 sm:flex-row sm:gap-4">
                              <dt className="text-civic-muted">Contact Number</dt>
                              <dd className="font-mono text-[13px] font-medium text-civic-ink sm:text-right">
                                {snap.contactNumber}
                              </dd>
                            </div>
                            <div className="flex flex-col justify-between gap-0.5 sm:flex-row sm:gap-4">
                              <dt className="text-civic-muted">Permanent Address</dt>
                              <dd className="text-civic-ink sm:text-right">
                                {snap.permanentAddressProvided ? 'Provided at submission' : 'Not provided'}
                              </dd>
                            </div>
                            <div className="flex flex-col justify-between gap-0.5 sm:flex-row sm:gap-4">
                              <dt className="text-civic-muted">Resume Link at Submission</dt>
                              <dd className="max-w-xs break-all sm:text-right">
                                {snap.submittedResumeUrl ? (
                                  <>
                                    <a
                                      href={snap.submittedResumeUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 font-medium text-civic-sapphire-dark underline underline-offset-2 hover:text-civic-teal print:hidden"
                                    >
                                      <span>Open submitted resume</span>
                                      <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                    </a>
                                    <span className="hidden print:inline">Provided at submission</span>
                                  </>
                                ) : (
                                  <span className="text-civic-subtle-text">Not provided</span>
                                )}
                              </dd>
                            </div>
                          </dl>
                        </div>
                      )}

                      {snap?.submittedResumeUrl ? (
                        <p className="mt-3 text-xs text-civic-subtle-text print:hidden">
                          Note: saving a web link does not freeze the contents of an external file.
                        </p>
                      ) : null}
                    </div>
                  </section>

                  {/* Current Live Institutional Record (hidden from printed receipt!) */}
                  <section
                    aria-labelledby="current-record-heading"
                    className="rounded-lg border border-civic-border-soft bg-white p-5 print:hidden"
                  >
                    {hasLaterRecordUpdate ? (
                      <div className="mb-4">
                        <AlertBanner tone="info" title="Updated since registration">
                          One or more current profile or institutional fields changed after you
                          submitted. Your registration receipt above retains the original submitted
                          snapshot unchanged.
                        </AlertBanner>
                      </div>
                    ) : null}

                    <InstitutionalSummaryPanel
                      view={view}
                      headingId="current-record-heading"
                      headingLabel="Current Institutional Record"
                      correctionRequestSlot={correctionRequestSlot}
                    />
                  </section>
                </div>
              );
            })()
          ) : null}

          {/* STEP 1 — REVIEW INSTITUTIONAL RECORD & EDIT STUDENT DETAILS */}
          {step === 'details' && view.authoritative && view.verification ? (
            <div className="grid gap-5 lg:grid-cols-12">
              <div className="space-y-5 lg:col-span-7">
                {/* Student-Editable Form Section */}
                <section
                  aria-labelledby="editable-details-heading"
                  className="rounded-lg border border-civic-border-soft bg-white"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-civic-border-soft px-5 py-4">
                    <div>
                      <h2
                        id="editable-details-heading"
                        ref={stepHeadingRef}
                        tabIndex={-1}
                        className="text-base font-bold text-civic-ink focus:outline-none"
                      >
                        Your Contact &amp; Resume Details
                      </h2>
                      <p className="mt-0.5 text-xs text-civic-muted">
                        Fields marked <span className="font-semibold text-red-700">*</span> are required
                        before submitting. You can save a draft anytime.
                      </p>
                    </div>
                    <Badge tone={isDirty ? 'warning' : view.workflow?.draftSavedAt ? 'info' : 'neutral'}>
                      {isDirty
                        ? 'Unsaved changes'
                        : view.workflow?.draftSavedAt
                          ? `Saved ${formatIstTimestamp(view.workflow.draftSavedAt)}`
                          : 'Not saved yet'}
                    </Badge>
                  </div>

                  <div className="space-y-4 p-5">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <FormField
                        id="reg-personal-email"
                        label="Personal Email"
                        required
                        hint="Backup contact email"
                        error={fieldErrors.personalEmail}
                      >
                        <Input
                          ref={personalEmailRef}
                          type="email"
                          autoComplete="email"
                          placeholder="name@example.com"
                          value={form.personalEmail}
                          disabled={!seasonOpen || savingDraft || submitting}
                          onChange={(e) => updateField('personalEmail', e.target.value)}
                        />
                      </FormField>

                      <FormField
                        id="reg-contact-number"
                        label="Contact Number"
                        required
                        hint="10-digit mobile number or +country code."
                        error={fieldErrors.contactNumber}
                      >
                        <Input
                          ref={contactNumberRef}
                          type="tel"
                          inputMode="tel"
                          autoComplete="tel"
                          placeholder="e.g. 98765 43210"
                          value={form.contactNumber}
                          disabled={!seasonOpen || savingDraft || submitting}
                          onChange={(e) => updateField('contactNumber', e.target.value)}
                        />
                      </FormField>
                    </div>

                    <FormField
                      id="reg-permanent-address"
                      label="Permanent Address (Optional)"
                      hint={`${form.permanentAddress.length}/500 characters`}
                      error={fieldErrors.permanentAddress}
                    >
                      <Textarea
                        ref={permanentAddressRef}
                        rows={3}
                        maxLength={500}
                        placeholder="House/street, city, state, postal code"
                        value={form.permanentAddress}
                        disabled={!seasonOpen || savingDraft || submitting}
                        onChange={(e) => updateField('permanentAddress', e.target.value)}
                      />
                    </FormField>

                    <FormField
                      id="reg-resume-url"
                      label="Current Resume Link (Optional)"
                      hint="Use a secure https:// web link. Saving a link does not freeze the contents of an external file."
                      error={fieldErrors.currentResumeUrl}
                    >
                      <Input
                        ref={currentResumeUrlRef}
                        type="url"
                        inputMode="url"
                        placeholder="https://example.com/your-resume.pdf"
                        value={form.currentResumeUrl}
                        disabled={!seasonOpen || savingDraft || submitting}
                        onChange={(e) => updateField('currentResumeUrl', e.target.value)}
                      />
                    </FormField>
                  </div>

                  {seasonOpen ? (
                    <div className="flex flex-col-reverse gap-2.5 border-t border-civic-border-soft bg-civic-surface-subtle px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={savingDraft || submitting}
                        loading={savingDraft}
                        onClick={() => void handleSaveDraft()}
                      >
                        <Save className="h-4 w-4" aria-hidden="true" />
                        Save Draft
                      </Button>
                      <Button
                        type="button"
                        variant="primary"
                        disabled={savingDraft || submitting}
                        onClick={handleProceedToReview}
                      >
                        Review Registration
                      </Button>
                    </div>
                  ) : null}
                </section>
              </div>

              {/* Right Column: Read-Only Institutional & Verification Summary */}
              <div className="space-y-5 lg:col-span-5">
                <section
                  aria-labelledby="institutional-record-heading"
                  className="rounded-lg border border-civic-border-soft bg-white p-5"
                >
                  <InstitutionalSummaryPanel
                    view={view}
                    correctionRequestSlot={correctionRequestSlot}
                  />
                </section>

                <section
                  aria-labelledby="verification-summary-heading"
                  className="rounded-lg border border-civic-border-soft bg-white p-5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="h-4 w-4 text-civic-teal" aria-hidden="true" />
                      <h2
                        id="verification-summary-heading"
                        className="text-sm font-bold text-civic-ink"
                      >
                        Verification Status
                      </h2>
                    </div>
                    <Badge tone="neutral">Read-only</Badge>
                  </div>

                  <dl className="mt-3.5 space-y-2.5 text-sm">
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-civic-muted">Bonafide Certificate</dt>
                      <dd>
                        <Badge tone={bonafideBadgeMeta(view.verification.bonafideStatus).tone}>
                          {bonafideBadgeMeta(view.verification.bonafideStatus).label}
                        </Badge>
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-civic-muted">Date of Birth</dt>
                      <dd className="font-medium text-civic-ink">
                        {formatDateOfBirth(view.verification.dateOfBirth)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-civic-muted">Gender</dt>
                      <dd className="font-medium text-civic-ink">
                        {view.verification.gender ?? 'Not yet recorded'}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-civic-muted">Nationality</dt>
                      <dd className="font-medium text-civic-ink">
                        {view.verification.nationality ?? 'Not yet recorded'}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-civic-muted">PwD Status</dt>
                      <dd className="font-medium text-civic-ink">
                        {view.verification.isPwd === null
                          ? 'Not yet recorded'
                          : view.verification.isPwd
                            ? 'Yes'
                            : 'No'}
                      </dd>
                    </div>
                  </dl>
                </section>
              </div>
            </div>
          ) : null}

          {/* STEP 2 — REVIEW & CONFIRM */}
          {step === 'review' && view.authoritative && view.verification ? (
            <section
              aria-labelledby="review-confirm-heading"
              className="rounded-lg border border-civic-border-soft bg-white"
            >
              <div className="border-b border-civic-border-soft px-5 py-4">
                <h2
                  id="review-confirm-heading"
                  ref={stepHeadingRef}
                  tabIndex={-1}
                  className="text-base font-bold text-civic-ink focus:outline-none"
                >
                  Review Before Submitting
                </h2>
                <p className="mt-0.5 text-sm text-civic-muted">
                  Check your institutional record and contact details carefully. Once submitted,
                  your season registration is locked.
                </p>
              </div>

              <div className="grid gap-6 p-5 lg:grid-cols-2">
                <div className="space-y-4">
                  <div className="rounded-md border border-civic-border-soft bg-civic-surface-subtle p-4">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-civic-subtle-text">
                        Your Details
                      </h3>
                      <button
                        type="button"
                        onClick={() => setStep('details')}
                        className="text-xs font-semibold text-civic-sapphire-dark underline underline-offset-2 hover:text-civic-teal"
                      >
                        Edit details
                      </button>
                    </div>
                    <dl className="mt-3 space-y-2.5 text-sm">
                      <div className="flex flex-col justify-between gap-0.5 sm:flex-row sm:gap-4">
                        <dt className="text-civic-muted">Personal Email</dt>
                        <dd className="break-all font-medium text-civic-ink">
                          {form.personalEmail.trim().toLowerCase()}
                        </dd>
                      </div>
                      <div className="flex flex-col justify-between gap-0.5 sm:flex-row sm:gap-4">
                        <dt className="text-civic-muted">Contact Number</dt>
                        <dd className="font-mono text-[13px] font-medium text-civic-ink">
                          {(() => {
                            const norm = normalizeContactNumber(form.contactNumber.trim());
                            return norm.ok ? norm.value : form.contactNumber.trim();
                          })()}
                        </dd>
                      </div>
                      <div className="flex flex-col justify-between gap-0.5 sm:flex-row sm:gap-4">
                        <dt className="text-civic-muted">Permanent Address</dt>
                        <dd className="max-w-xs text-civic-ink sm:text-right">
                          {form.permanentAddress.trim() || 'Not provided (optional)'}
                        </dd>
                      </div>
                      <div className="flex flex-col justify-between gap-0.5 sm:flex-row sm:gap-4">
                        <dt className="text-civic-muted">Resume Link</dt>
                        <dd className="max-w-xs break-all text-civic-ink sm:text-right">
                          {form.currentResumeUrl.trim() || 'Not provided (optional)'}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  <div className="rounded-md border border-civic-border-soft bg-civic-surface-subtle p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <ShieldCheck className="h-4 w-4 text-civic-teal" aria-hidden="true" />
                        <h3 className="text-xs font-bold uppercase tracking-wider text-civic-subtle-text">
                          Verification Status
                        </h3>
                      </div>
                      <Badge tone="neutral">Read-only</Badge>
                    </div>
                    <dl className="mt-3 space-y-2 text-sm">
                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-civic-muted">Bonafide Certificate</dt>
                        <dd>
                          <Badge tone={bonafideBadgeMeta(view.verification.bonafideStatus).tone}>
                            {bonafideBadgeMeta(view.verification.bonafideStatus).label}
                          </Badge>
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-civic-muted">Date of Birth</dt>
                        <dd className="font-medium text-civic-ink">
                          {formatDateOfBirth(view.verification.dateOfBirth)}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-civic-muted">Gender</dt>
                        <dd className="font-medium text-civic-ink">
                          {view.verification.gender ?? 'Not yet recorded'}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-civic-muted">Nationality</dt>
                        <dd className="font-medium text-civic-ink">
                          {view.verification.nationality ?? 'Not yet recorded'}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-civic-muted">PwD Status</dt>
                        <dd className="font-medium text-civic-ink">
                          {view.verification.isPwd === null
                            ? 'Not yet recorded'
                            : view.verification.isPwd
                              ? 'Yes'
                              : 'No'}
                        </dd>
                      </div>
                    </dl>
                  </div>
                </div>

                <div className="rounded-md border border-civic-border-soft bg-civic-surface-subtle p-4">
                  <InstitutionalSummaryPanel
                    view={view}
                    correctionRequestSlot={correctionRequestSlot}
                  />
                </div>
              </div>

              <div className="border-t border-civic-border-soft px-5 py-4">
                <div className="flex items-start gap-3">
                  <Checkbox
                    id="reg-confirm-accurate"
                    checked={confirmedAccurate}
                    onCheckedChange={(checked) => {
                      setConfirmedAccurate(checked === true);
                      if (checked === true) {
                        setFieldErrors((prev) => {
                          const next = { ...prev };
                          delete next.confirmedAccurate;
                          return next;
                        });
                      }
                    }}
                    className="mt-0.5"
                    aria-invalid={fieldErrors.confirmedAccurate ? true : undefined}
                    aria-describedby={
                      fieldErrors.confirmedAccurate ? 'reg-confirm-accurate-error' : undefined
                    }
                  />
                  <label
                    htmlFor="reg-confirm-accurate"
                    className="cursor-pointer text-sm leading-snug text-civic-ink"
                  >
                    I have reviewed my institutional record above and confirm that the contact
                    details I entered are accurate.
                    <span className="ml-1 text-red-700" aria-hidden="true">
                      *
                    </span>
                  </label>
                </div>
                {fieldErrors.confirmedAccurate ? (
                  <p
                    id="reg-confirm-accurate-error"
                    role="alert"
                    className="mt-2 pl-7 text-xs font-medium text-red-800"
                  >
                    {fieldErrors.confirmedAccurate}
                  </p>
                ) : null}
              </div>

              <div className="flex flex-col-reverse gap-2.5 border-t border-civic-border-soft bg-civic-surface-subtle px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={submitting}
                  onClick={() => setStep('details')}
                >
                  Back to Edit
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  loading={submitting}
                  disabled={submitting}
                  onClick={() => void handleSubmitRegistration()}
                >
                  Submit Registration
                </Button>
              </div>
            </section>
          ) : null}
        </div>
      )}
    </PortalShell>
  );
}

function InstitutionalSummaryPanel({
  view,
  headingId = 'institutional-record-heading',
  headingLabel = 'Institutional Record',
  correctionRequestSlot,
}: {
  view: SeasonRegistrationView;
  headingId?: string;
  headingLabel?: string;
  correctionRequestSlot?: import('react').ReactNode;
}) {
  const auth = view.authoritative;
  if (!auth) return null;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Lock className="h-4 w-4 shrink-0 text-civic-muted" aria-hidden="true" />
          <h2 id={headingId} className="text-sm font-bold text-civic-ink">
            {headingLabel}
          </h2>
        </div>
        <Badge
          tone={
            view.verification?.bonafideStatus === 'VERIFIED' && auth.registerRevision >= 1
              ? 'teal'
              : 'neutral'
          }
        >
          {view.verification?.bonafideStatus === 'VERIFIED' && auth.registerRevision >= 1
            ? 'Verified · Read-only'
            : 'Read-only'}
        </Badge>
      </div>

      <dl className="mt-3.5 space-y-2.5 text-sm">
        <div className="flex flex-col justify-between gap-0.5 sm:flex-row sm:gap-4">
          <dt className="text-civic-muted">Full Name</dt>
          <dd className="font-medium text-civic-ink sm:text-right">{auth.fullName}</dd>
        </div>
        <div className="flex flex-col justify-between gap-0.5 sm:flex-row sm:gap-4">
          <dt className="text-civic-muted">Roll Number</dt>
          <dd className="font-mono text-[13px] font-semibold text-civic-ink sm:text-right">
            {auth.rollNumber}
          </dd>
        </div>
        <div className="flex flex-col justify-between gap-0.5 sm:flex-row sm:gap-4">
          <dt className="text-civic-muted">Institute Email</dt>
          <dd className="break-all font-mono text-[12.5px] text-civic-ink sm:text-right">
            {auth.institutionalEmail}
          </dd>
        </div>
        <div className="flex flex-col justify-between gap-0.5 sm:flex-row sm:gap-4">
          <dt className="text-civic-muted">Programme &amp; Branch</dt>
          <dd className="font-medium text-civic-ink sm:text-right">
            {formatProgramme(auth.programmeType)} · {auth.programmeBranch}
          </dd>
        </div>
        <div className="flex flex-col justify-between gap-0.5 sm:flex-row sm:gap-4">
          <dt className="text-civic-muted">
            {auth.latestSemesterNumber
              ? `CGPA (up to Sem ${auth.latestSemesterNumber})`
              : 'Latest CGPA'}
          </dt>
          <dd className="font-semibold text-civic-ink tabular-nums sm:text-right">
            {auth.latestCgpa ?? 'Not yet recorded'}
          </dd>
        </div>
        <div className="flex flex-col justify-between gap-0.5 sm:flex-row sm:gap-4">
          <dt className="text-civic-muted">Active Backlog</dt>
          <dd className="font-medium text-civic-ink sm:text-right">
            {auth.hasActiveBacklog === null
              ? 'Not yet recorded'
              : auth.hasActiveBacklog
                ? 'Yes'
                : 'No'}
          </dd>
        </div>

        <Separator className="my-2" />
        <div className="flex flex-col justify-between gap-0.5 sm:flex-row sm:gap-4">
          <dt className="text-civic-muted">Class 10th</dt>
          <dd className="text-civic-ink tabular-nums sm:text-right">
            {formatScore(auth.tenthScore, auth.tenthScoreScale)}
            {auth.tenthPassingYear ? ` (${auth.tenthPassingYear})` : ''}
          </dd>
        </div>
        <div className="flex flex-col justify-between gap-0.5 sm:flex-row sm:gap-4">
          <dt className="text-civic-muted">Class 12th</dt>
          <dd className="text-civic-ink tabular-nums sm:text-right">
            {formatScore(auth.twelfthScore, auth.twelfthScoreScale)}
            {auth.twelfthPassingYear ? ` (${auth.twelfthPassingYear})` : ''}
          </dd>
        </div>
        {auth.programmeType === 'M_TECH' ? (
          <>
            <div className="flex flex-col justify-between gap-0.5 sm:flex-row sm:gap-4">
              <dt className="text-civic-muted">Prior B.Tech</dt>
              <dd className="text-civic-ink tabular-nums sm:text-right">
                {[
                  auth.ugBranch,
                  auth.ugPassingYear ? String(auth.ugPassingYear) : null,
                  auth.ugCgpa ? formatScore(auth.ugCgpa, auth.ugScoreScale) : null,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Not yet recorded'}
              </dd>
            </div>
            <div className="flex flex-col justify-between gap-0.5 sm:flex-row sm:gap-4">
              <dt className="text-civic-muted">Work Experience</dt>
              <dd className="text-civic-ink sm:text-right">
                {auth.postUgWorkExperience ?? 'Not yet recorded'}
              </dd>
            </div>
            <div className="flex flex-col justify-between gap-0.5 sm:flex-row sm:gap-4">
              <dt className="text-civic-muted">Academic Gaps</dt>
              <dd className="text-civic-ink tabular-nums sm:text-right">
                {auth.academicGaps === null
                  ? 'Not yet recorded'
                  : `${auth.academicGaps} ${auth.academicGaps === 1 ? 'year' : 'years'}`}
              </dd>
            </div>
          </>
        ) : null}
      </dl>

      <div
        data-integration-point="record-correction-request"
        className="mt-3.5 border-t border-civic-border-hairline pt-3 text-xs leading-relaxed text-civic-subtle-text"
      >
        {correctionRequestSlot ?? (
          <p>
            Managed by the Training &amp; Placement Cell. Spot an error?{' '}
            <a
              href="/student/records"
              className="font-semibold text-civic-sapphire-dark underline underline-offset-2 hover:text-civic-teal"
            >
              View academic record &amp; request a correction
            </a>
            .
          </p>
        )}
      </div>
    </div>
  );
}
