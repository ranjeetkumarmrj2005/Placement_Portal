import {
  CORRECTION_FIELD_META,
  formatAcademicFieldValue,
  isContactCorrectionField,
  isScoreCorrectionField,
  type ReviewerCorrectionItem,
  type SessionResponse,
} from '@placemd/contracts';
import {
  ClipboardList,
  ExternalLink,
  RefreshCw,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSignOut } from '../components/auth/use-sign-out.js';
import { PortalShell, type NavItem } from '../components/layout/portal-shell.js';
import { Badge } from '../components/ui/badge.js';
import { Button } from '../components/ui/button.js';
import { Checkbox } from '../components/ui/checkbox.js';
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
import { cn } from '../lib/utils.js';

const ADMIN_NAV: NavItem[] = [
  { id: 'corrections', label: 'Record Corrections', shortLabel: 'Reviews', icon: ClipboardList },
];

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

function formatVal(
  item: ReviewerCorrectionItem,
  val: string | null,
  scale: ReviewerCorrectionItem['scoreScale'],
): string {
  return formatAcademicFieldValue(item.fieldName, val, scale);
}

function statusBadge(status: ReviewerCorrectionItem['status']): {
  label: string;
  tone: 'info' | 'warning' | 'success' | 'danger' | 'neutral';
} {
  switch (status) {
    case 'SUBMITTED':
      return { label: 'Pending Review', tone: 'info' };
    case 'APPROVED_PENDING_REGISTER_SYNC':
      return { label: 'Awaiting Register Update', tone: 'warning' };
    case 'RECONCILED_WITH_REGISTER':
      return { label: 'Updated in Register', tone: 'success' };
    case 'REJECTED':
      return { label: 'Rejected', tone: 'danger' };
    case 'SUPERSEDED_STALE':
      return { label: 'Closed (Stale)', tone: 'neutral' };
  }
}

function safeHttpsLink(raw: string | null): string | null {
  if (!raw) return null;
  return /^https:\/\//i.test(raw) ? raw : null;
}

function hasMaterialRecordChange(a: ReviewerCorrectionItem, b: ReviewerCorrectionItem): boolean {
  return (
    a.version !== b.version ||
    a.status !== b.status ||
    a.currentRegisterRevision !== b.currentRegisterRevision ||
    a.currentContactRevision !== b.currentContactRevision ||
    a.currentLiveValue !== b.currentLiveValue ||
    a.currentLiveScoreScale !== b.currentLiveScoreScale ||
    a.currentValueSnapshot !== b.currentValueSnapshot ||
    a.currentValueScaleSnapshot !== b.currentValueScaleSnapshot ||
    a.proposedValue !== b.proposedValue ||
    a.scoreScale !== b.scoreScale ||
    a.isStaleSource !== b.isStaleSource ||
    a.isWritebackStale !== b.isWritebackStale ||
    a.writebackIdempotencyKey !== b.writebackIdempotencyKey
  );
}

type StatusFilter = 'ALL' | ReviewerCorrectionItem['status'];

export function AdminCorrectionsPage() {
  const [session, setSession] = useState<SessionResponse | null>(null);
  const [items, setItems] = useState<ReviewerCorrectionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<{ code: string; message: string } | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [search, setSearch] = useState('');
  const [banner, setBanner] = useState<{
    tone: 'success' | 'info' | 'warning' | 'danger';
    title: string;
    message: string;
  } | null>(null);

  // Active review dialog state
  const [selected, setSelected] = useState<ReviewerCorrectionItem | null>(null);
  const [decisionMode, setDecisionMode] = useState<'APPROVE' | 'REJECT' | null>(null);
  const [reviewReason, setReviewReason] = useState('');
  const [ackStale, setAckStale] = useState(false);
  const [confirmDecision, setConfirmDecision] = useState(false);

  // Register writeback acknowledgement form
  const [ackId, setAckId] = useState('');
  const [ackRev, setAckRev] = useState('');

  // Stale pending writeback recovery form (PM-08)
  const [staleAction, setStaleAction] = useState<'CLOSE_STALE' | 'REISSUE_PENDING_APPROVAL'>(
    'REISSUE_PENDING_APPROVAL',
  );
  const [staleReason, setStaleReason] = useState('');
  const [confirmStaleReview, setConfirmStaleReview] = useState(false);

  const [actionError, setActionError] = useState<string | null>(null);
  const [conflictLockedIds, setConflictLockedIds] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState(false);

  // Shared monotonic event sequence for queue GET starts and conflict occurrences (RA-02).
  // A conflict lock recorded at `cSeq` may only be cleared by a successful, authoritative
  // queue response whose request started strictly AFTER `cSeq` (`reqSeq > cSeq`) and
  // actually returned that correction ID.
  const mountedRef = useRef(true);
  const seqRef = useRef(0);
  const latestStartedQueueSeqRef = useRef(0);
  const latestAcceptedQueueSeqRef = useRef(0);
  const conflictSeqByIdRef = useRef<Map<string, number>>(new Map());
  const itemsRef = useRef<ReviewerCorrectionItem[]>([]);
  const selectedRef = useRef<ReviewerCorrectionItem | null>(null);
  const busyRef = useRef(false);

  const conflictLocked = Boolean(selected && conflictLockedIds.has(selected.id));

  const syncConflictLockedState = useCallback(() => {
    const next = new Set(conflictSeqByIdRef.current.keys());
    setConflictLockedIds((prev) => {
      if (prev.size === next.size) {
        let same = true;
        for (const id of next) {
          if (!prev.has(id)) {
            same = false;
            break;
          }
        }
        if (same) return prev;
      }
      return next;
    });
  }, []);

  const resetReviewDialogState = useCallback(() => {
    selectedRef.current = null;
    setSelected(null);
    setDecisionMode(null);
    setReviewReason('');
    setAckStale(false);
    setConfirmDecision(false);
    setAckId('');
    setAckRev('');
    setStaleAction('REISSUE_PENDING_APPROVAL');
    setStaleReason('');
    setConfirmStaleReview(false);
    setActionError(null);
  }, []);

  const lockCorrectionId = useCallback(
    (id: string) => {
      const conflictSeq = ++seqRef.current;
      conflictSeqByIdRef.current.set(id, conflictSeq);
      syncConflictLockedState();
    },
    [syncConflictLockedState],
  );

  function isConflictError(err: unknown): boolean {
    if (!(err instanceof ApiClientError)) return false;
    return (
      err.status === 409 ||
      /STALE|CONFLICT|REGISTER_STATE_CHANGED|VERSION_CONFLICT|ALREADY_DECIDED/i.test(err.code ?? '')
    );
  }

  const runQueueFetch = useCallback(
    async (options?: { preserveBanner?: boolean }) => {
      const startEpoch = getClientAuthEpoch();
      const reqSeq = ++seqRef.current;
      latestStartedQueueSeqRef.current = reqSeq;
      try {
        const s = await portalApi.getSession();
        if (
          !mountedRef.current ||
          getClientAuthEpoch() !== startEpoch ||
          reqSeq !== latestStartedQueueSeqRef.current
        ) {
          return;
        }
        setSession(s);
        if (s.activeRoleContext !== 'ADMIN') {
          itemsRef.current = [];
          setItems([]);
          resetReviewDialogState();
          setLoadError({
            code: 'INSUFFICIENT_ROLE',
            message:
              'Academic record correction review currently requires an active Administrator session.',
          });
          return;
        }
        const list = await portalApi.listReviewCorrections();
        if (
          !mountedRef.current ||
          getClientAuthEpoch() !== startEpoch ||
          reqSeq !== latestStartedQueueSeqRef.current ||
          reqSeq <= latestAcceptedQueueSeqRef.current
        ) {
          return;
        }
        latestAcceptedQueueSeqRef.current = reqSeq;

        const prevItemsById = new Map(itemsRef.current.map((item) => [item.id, item]));
        const retrievedIds = new Set(list.map((item) => item.id));
        const unlockedIds: string[] = [];

        // Release a conflict lock ONLY when this accepted request started strictly
        // after that correction's latest conflict AND actually retrieved the correction.
        for (const [id, conflictSeq] of Array.from(conflictSeqByIdRef.current.entries())) {
          if (reqSeq > conflictSeq && retrievedIds.has(id)) {
            conflictSeqByIdRef.current.delete(id);
            unlockedIds.push(id);
          }
        }

        // Preserve previously displayed snapshots for any correction whose conflict
        // occurred at or after this request started so pre-conflict GETs cannot
        // downgrade or hide a conflicted item.
        const nextItems = list.map((incoming) => {
          const activeLockSeq = conflictSeqByIdRef.current.get(incoming.id);
          if (activeLockSeq !== undefined && reqSeq <= activeLockSeq) {
            return prevItemsById.get(incoming.id) ?? incoming;
          }
          return incoming;
        });
        for (const [id, activeLockSeq] of conflictSeqByIdRef.current.entries()) {
          if (reqSeq <= activeLockSeq && !retrievedIds.has(id)) {
            const existing = prevItemsById.get(id);
            if (existing) nextItems.push(existing);
          }
        }

        itemsRef.current = nextItems;
        setItems(nextItems);
        syncConflictLockedState();

        const currentSelected = selectedRef.current;
        if (currentSelected) {
          const freshSelected = nextItems.find((item) => item.id === currentSelected.id);
          if (
            unlockedIds.includes(currentSelected.id) ||
            !freshSelected ||
            hasMaterialRecordChange(currentSelected, freshSelected)
          ) {
            resetReviewDialogState();
          }
        }

        if (unlockedIds.length > 0 && !options?.preserveBanner) {
          setBanner({
            tone: 'info',
            title: 'Fresh record loaded',
            message:
              unlockedIds.length === 1
                ? 'Updated correction data has been retrieved. Open and review the latest values before submitting.'
                : `Updated data for ${unlockedIds.length} corrections has been retrieved. Open and review the latest values before submitting.`,
          });
        }
      } catch (err) {
        if (
          !mountedRef.current ||
          err instanceof StaleAuthResponseError ||
          getClientAuthEpoch() !== startEpoch ||
          reqSeq !== latestStartedQueueSeqRef.current
        ) {
          return;
        }
        if (err instanceof ApiClientError) setLoadError({ code: err.code, message: err.message });
        else {
          setLoadError({
            code: 'LOAD_FAILED',
            message: 'Unable to load the correction review queue.',
          });
        }
      } finally {
        if (
          mountedRef.current &&
          getClientAuthEpoch() === startEpoch &&
          reqSeq === latestStartedQueueSeqRef.current
        ) {
          setLoading(false);
        }
      }
    },
    [resetReviewDialogState, syncConflictLockedState],
  );

  const loadQueue = useCallback(
    async (options?: { preserveBanner?: boolean }) => {
      setLoading(true);
      setLoadError(null);
      await runQueueFetch(options);
    },
    [runQueueFetch],
  );

  useEffect(() => {
    let active = true;
    mountedRef.current = true;
    queueMicrotask(() => {
      if (active && mountedRef.current) {
        void runQueueFetch();
      }
    });
    return () => {
      active = false;
      mountedRef.current = false;
    };
  }, [runQueueFetch]);

  const counts = useMemo(
    () => ({
      ALL: items.length,
      SUBMITTED: items.filter((i) => i.status === 'SUBMITTED').length,
      APPROVED_PENDING_REGISTER_SYNC: items.filter(
        (i) => i.status === 'APPROVED_PENDING_REGISTER_SYNC',
      ).length,
      RECONCILED_WITH_REGISTER: items.filter((i) => i.status === 'RECONCILED_WITH_REGISTER')
        .length,
      REJECTED: items.filter((i) => i.status === 'REJECTED').length,
      SUPERSEDED_STALE: items.filter((i) => i.status === 'SUPERSEDED_STALE').length,
    }),
    [items],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.studentRollNumber.toLowerCase().includes(q) ||
        item.studentFullName.toLowerCase().includes(q) ||
        (CORRECTION_FIELD_META[item.fieldName]?.label ?? item.fieldName).toLowerCase().includes(q)
      );
    });
  }, [items, search, statusFilter]);

  function formatRoleCount(count: number): string {
    if (count === 0) return 'None';
    return `${count} ${count === 1 ? 'role' : 'roles'}`;
  }

  function openItem(item: ReviewerCorrectionItem) {
    selectedRef.current = item;
    setSelected(item);
    setDecisionMode(null);
    setReviewReason('');
    setAckStale(false);
    setConfirmDecision(false);
    setAckId('');
    setAckRev(String(item.currentRegisterRevision + 1));
    setStaleAction('REISSUE_PENDING_APPROVAL');
    setStaleReason('');
    setConfirmStaleReview(false);
    setActionError(null);
  }

  async function submitDecision() {
    if (!session || !selected || !decisionMode || busyRef.current) return;
    const targetId = selected.id;
    if (conflictSeqByIdRef.current.has(targetId)) {
      setActionError('Submission is locked until you reload and review the fresh record.');
      return;
    }
    if (reviewReason.trim().length < 10) {
      setActionError('Provide a clear review reason (at least 10 characters).');
      return;
    }
    if (!confirmDecision) {
      setActionError('Confirm that you reviewed the old, current, and requested values.');
      return;
    }
    if (decisionMode === 'APPROVE' && selected.isStaleSource && !ackStale) {
      setActionError(
        selectedMetadataOnlyMissing
          ? 'Confirm that you reviewed the current live value despite the missing historical baseline before approving.'
          : 'Acknowledge the newer revision before approving this request.',
      );
      return;
    }
    const startEpoch = getClientAuthEpoch();
    busyRef.current = true;
    setBusy(true);
    setActionError(null);
    try {
      await portalApi.decideCorrection(
        targetId,
        {
          decision: decisionMode,
          expectedVersion: selected.version,
          reviewReason: reviewReason.trim(),
          acknowledgeStaleSource: selected.isStaleSource && ackStale ? true : undefined,
          expectedRegisterRevision:
            decisionMode === 'APPROVE' ? selected.currentRegisterRevision : undefined,
          expectedContactRevision:
            decisionMode === 'APPROVE' && isContactCorrectionField(selected.fieldName)
              ? selected.currentContactRevision
              : undefined,
          expectedLiveScoreScale:
            decisionMode === 'APPROVE' && isScoreCorrectionField(selected.fieldName)
              ? selected.currentLiveScoreScale
              : undefined,
        },
        session.csrfToken,
      );
      if (!mountedRef.current || getClientAuthEpoch() !== startEpoch) return;
      resetReviewDialogState();
      setBanner({
        tone: decisionMode === 'APPROVE' ? 'warning' : 'info',
        title:
          decisionMode === 'APPROVE'
            ? 'Approved — awaiting official register update'
            : 'Correction request rejected',
        message:
          decisionMode === 'APPROVE'
            ? 'This update is approved and queued for the official academic register. The student’s official record remains unchanged until the register update is confirmed.'
            : 'The student can review your feedback privately. No official record was changed.',
      });
      await loadQueue({ preserveBanner: true });
    } catch (err) {
      if (!mountedRef.current || getClientAuthEpoch() !== startEpoch) return;
      if (isConflictError(err)) lockCorrectionId(targetId);
      if (selectedRef.current?.id === targetId) {
        setActionError(
          err instanceof ApiClientError ? err.message : 'Unable to record your decision right now.',
        );
      }
    } finally {
      if (getClientAuthEpoch() === startEpoch) {
        busyRef.current = false;
        if (mountedRef.current) setBusy(false);
      }
    }
  }

  async function submitAck() {
    if (!session || !selected || !selected.writebackIdempotencyKey || busyRef.current) {
      return;
    }
    const targetId = selected.id;
    if (conflictSeqByIdRef.current.has(targetId)) {
      setActionError('Submission is locked until you reload and review the fresh record.');
      return;
    }
    const revNum = Number(ackRev);
    if (!ackId.trim() || ackId.trim().length < 3) {
      setActionError('Enter a valid register confirmation ID (at least 3 characters).');
      return;
    }
    if (!Number.isInteger(revNum) || revNum <= selected.currentRegisterRevision) {
      setActionError(
        `Updated register revision must be greater than ${selected.currentRegisterRevision}.`,
      );
      return;
    }
    const startEpoch = getClientAuthEpoch();
    busyRef.current = true;
    setBusy(true);
    setActionError(null);
    try {
      await portalApi.acknowledgeWriteback(
        targetId,
        {
          expectedVersion: selected.version,
          writebackIdempotencyKey: selected.writebackIdempotencyKey,
          ackId: ackId.trim(),
          acknowledgedRegisterRev: revNum,
        },
        session.csrfToken,
      );
      if (!mountedRef.current || getClientAuthEpoch() !== startEpoch) return;
      resetReviewDialogState();
      setBanner({
        tone: 'success',
        title: 'Official register update confirmed',
        message: `Updated the official record to revision ${revNum}. Earlier semester records, registration receipts, and approved drive rosters remain preserved.`,
      });
      await loadQueue({ preserveBanner: true });
    } catch (err) {
      if (!mountedRef.current || getClientAuthEpoch() !== startEpoch) return;
      if (isConflictError(err)) lockCorrectionId(targetId);
      if (selectedRef.current?.id === targetId) {
        setActionError(
          err instanceof ApiClientError
            ? err.message
            : 'Unable to confirm the official register update.',
        );
      }
    } finally {
      if (getClientAuthEpoch() === startEpoch) {
        busyRef.current = false;
        if (mountedRef.current) setBusy(false);
      }
    }
  }

  async function submitStaleResolution() {
    if (!session || !selected || busyRef.current) return;
    const targetId = selected.id;
    if (conflictSeqByIdRef.current.has(targetId)) {
      setActionError('Submission is locked until you reload and review the fresh record.');
      return;
    }
    if (staleReason.trim().length < 10) {
      setActionError('Provide a clear resolution reason (at least 10 characters).');
      return;
    }
    if (!confirmStaleReview) {
      setActionError(
        'Confirm that you compared the fresh recorded, current official, and requested values.',
      );
      return;
    }
    const startEpoch = getClientAuthEpoch();
    busyRef.current = true;
    setBusy(true);
    setActionError(null);
    try {
      const res = await portalApi.resolveStaleCorrection(
        targetId,
        {
          expectedVersion: selected.version,
          action: staleAction,
          resolutionReason: staleReason.trim(),
          confirmReviewedFreshValues: true,
        },
        session.csrfToken,
      );
      if (!mountedRef.current || getClientAuthEpoch() !== startEpoch) return;
      resetReviewDialogState();
      setBanner({
        tone: 'info',
        title:
          res.replacementItem !== null
            ? 'Stale update closed and reissued for review'
            : 'Stale pending update closed',
        message:
          res.replacementItem !== null
            ? 'The obsolete pending update is preserved in history. A fresh request bound to the latest official record is now waiting in Pending Review for independent approval or rejection.'
            : 'The obsolete pending update is preserved in history and the student may submit a fresh correction request if still needed.',
      });
      await loadQueue({ preserveBanner: true });
    } catch (err) {
      if (!mountedRef.current || getClientAuthEpoch() !== startEpoch) return;
      if (isConflictError(err)) lockCorrectionId(targetId);
      if (selectedRef.current?.id === targetId) {
        setActionError(
          err instanceof ApiClientError
            ? err.message
            : 'Unable to resolve this stale pending update right now.',
        );
      }
    } finally {
      if (getClientAuthEpoch() === startEpoch) {
        busyRef.current = false;
        if (mountedRef.current) setBusy(false);
      }
    }
  }

  const { signOutState, startSignOut, retrySignOut } = useSignOut({
    csrfToken: session?.csrfToken,
    activeSession: session
      ? { userId: session.user.id, activeRoleContext: session.activeRoleContext }
      : null,
    onSessionCleared: () => {
      seqRef.current += 1;
      latestStartedQueueSeqRef.current = seqRef.current;
      latestAcceptedQueueSeqRef.current = seqRef.current;
      conflictSeqByIdRef.current.clear();
      itemsRef.current = [];
      busyRef.current = false;
      setBusy(false);
      setSession(null);
      setItems([]);
      resetReviewDialogState();
      setBanner(null);
      setLoadError(null);
      setLoading(false);
      setConflictLockedIds(new Set());
    },
  });

  const isSelfSelected = Boolean(
    selected && session && selected.studentUserId === session.user.id,
  );
  const selectedHasRegisterChange = Boolean(
    selected && selected.currentRegisterRevision !== selected.sourceRegisterRevision,
  );
  const selectedHasContactChange = Boolean(
    selected &&
      isContactCorrectionField(selected.fieldName) &&
      selected.sourceContactRevision !== null &&
      selected.currentContactRevision !== null &&
      selected.currentContactRevision !== selected.sourceContactRevision,
  );
  const selectedHasConfirmedScaleChange = Boolean(
    selected &&
      isScoreCorrectionField(selected.fieldName) &&
      selected.currentValueScaleSnapshot !== null &&
      selected.currentLiveScoreScale !== null &&
      selected.currentLiveScoreScale !== selected.currentValueScaleSnapshot,
  );
  const selectedMissingContactBaseline = Boolean(
    selected &&
      isContactCorrectionField(selected.fieldName) &&
      selected.sourceContactRevision === null,
  );
  const selectedMissingScaleBaseline = Boolean(
    selected &&
      isScoreCorrectionField(selected.fieldName) &&
      selected.currentValueSnapshot !== null &&
      selected.currentValueScaleSnapshot === null,
  );
  const selectedMetadataOnlyMissing = Boolean(
    selected &&
      selected.isStaleSource &&
      !selectedHasRegisterChange &&
      !selectedHasContactChange &&
      !selectedHasConfirmedScaleChange &&
      (selectedMissingContactBaseline || selectedMissingScaleBaseline),
  );

  return (
    <PortalShell
      role="admin"
      roleLabel="Administrator"
      userName={session?.user.fullName ?? 'Administrator'}
      userSubtitle={session?.user.institutionalEmail ?? 'Authorized Reviewer'}
      navItems={ADMIN_NAV}
      activeNavId="corrections"
      onSelectNav={() => undefined}
      onSignOut={session ? () => void startSignOut() : undefined}
      signOutState={signOutState}
      onRetrySignOut={() => void retrySignOut()}
      pageTitle="Academic Record Corrections"
      pageSubtitle="Review student correction requests and confirm updates with the official academic register"
      headerActions={
        <Button variant="secondary" size="sm" onClick={() => void loadQueue()}>
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Refresh Queue
        </Button>
      }
    >
      {loading ? (
        <div className="rounded-lg border border-civic-border-soft bg-white p-8">
          <LoadingState label="Loading correction review queue..." />
        </div>
      ) : loadError ? (
        <div className="rounded-lg border border-civic-border-soft bg-white p-8">
          <UnavailableState
            title="Reviewer access required"
            description={loadError.message}
            action={
              <Button variant="primary" onClick={() => window.location.assign('/')}>
                Go to Sign In
              </Button>
            }
          />
        </div>
      ) : (
        <div className="space-y-4">
          {banner ? (
            <AlertBanner tone={banner.tone} title={banner.title}>
              {banner.message}
            </AlertBanner>
          ) : null}

          {/* Compact clickable KPI strip */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
            {(
              [
                { id: 'ALL', label: 'All Requests', count: counts.ALL },
                { id: 'SUBMITTED', label: 'Pending Review', count: counts.SUBMITTED },
                {
                  id: 'APPROVED_PENDING_REGISTER_SYNC',
                  label: 'Awaiting Update',
                  count: counts.APPROVED_PENDING_REGISTER_SYNC,
                },
                {
                  id: 'RECONCILED_WITH_REGISTER',
                  label: 'Updated',
                  count: counts.RECONCILED_WITH_REGISTER,
                },
                { id: 'REJECTED', label: 'Rejected', count: counts.REJECTED },
                {
                  id: 'SUPERSEDED_STALE',
                  label: 'Closed (Stale)',
                  count: counts.SUPERSEDED_STALE,
                },
              ] as const
            ).map((tile) => {
              const active = statusFilter === tile.id;
              return (
                <button
                  key={tile.id}
                  type="button"
                  onClick={() => setStatusFilter(tile.id)}
                  aria-pressed={active}
                  className={cn(
                    'rounded-lg border bg-white px-3.5 py-2.5 text-left transition-colors',
                    active
                      ? 'border-civic-admin ring-1 ring-civic-admin/25'
                      : 'border-civic-border-soft hover:border-civic-border',
                  )}
                >
                  <p className="text-[11px] font-bold uppercase tracking-wide text-civic-subtle-text">
                    {tile.label}
                  </p>
                  <p className="mt-0.5 text-xl font-bold text-civic-ink tabular-nums">
                    {tile.count}
                  </p>
                </button>
              );
            })}
          </div>

          <section className="rounded-lg border border-civic-border-soft bg-white">
            <div className="flex flex-col gap-3 border-b border-civic-border-soft px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative w-full sm:max-w-xs">
                <Search
                  className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-civic-subtle-text"
                  aria-hidden="true"
                />
                <Input
                  aria-label="Search correction requests"
                  placeholder="Search roll number, name, or field"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-8"
                />
              </div>
              <p className="text-xs font-medium text-civic-subtle-text tabular-nums">
                Showing {filtered.length} of {items.length}{' '}
                {items.length === 1 ? 'request' : 'requests'} · Pending oldest first
              </p>
            </div>

            {filtered.length === 0 ? (
              <div className="p-8">
                <EmptyState
                  title="No matching correction requests"
                  description="Try clearing your search or selecting another status filter."
                />
              </div>
            ) : (
              <>
                {/* Desktop dense table */}
                <div className="hidden overflow-x-auto lg:block">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-civic-border-soft bg-civic-surface-subtle text-[11.5px] font-bold uppercase tracking-wide text-civic-subtle-text">
                        <th className="px-4 py-2.5">Student</th>
                        <th className="px-4 py-2.5">Field</th>
                        <th className="px-4 py-2.5">Before → Requested</th>
                        <th className="px-4 py-2.5">Impacted Drives</th>
                        <th className="px-4 py-2.5">Status</th>
                        <th className="px-4 py-2.5">Submitted</th>
                        <th className="px-4 py-2.5 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-civic-border-hairline">
                      {filtered.map((item) => {
                        const st = statusBadge(item.status);
                        return (
                          <tr key={item.id} className="hover:bg-civic-surface-subtle/60">
                            <td className="px-4 py-3">
                              <p className="font-semibold text-civic-ink">{item.studentFullName}</p>
                              <p className="font-mono text-[12px] text-civic-subtle-text">
                                {item.studentRollNumber} · {item.programmeBranch}
                              </p>
                            </td>
                            <td className="px-4 py-3 font-medium text-civic-ink">
                              {CORRECTION_FIELD_META[item.fieldName]?.label ?? item.fieldName}
                              {item.semesterNumber ? ` (Sem ${item.semesterNumber})` : ''}
                            </td>
                            <td className="px-4 py-3 tabular-nums">
                              <span className="text-civic-muted">
                                {item.status === 'RECONCILED_WITH_REGISTER' ||
                                item.status === 'SUPERSEDED_STALE'
                                  ? formatVal(
                                      item,
                                      item.currentValueSnapshot,
                                      item.currentValueScaleSnapshot,
                                    )
                                  : formatVal(
                                      item,
                                      item.currentLiveValue,
                                      item.currentLiveScoreScale,
                                    )}
                              </span>
                              <span className="mx-1.5 text-civic-subtle-text">→</span>
                              <span className="font-bold text-civic-ink">
                                {formatVal(item, item.proposedValue, item.scoreScale)}
                              </span>
                              {item.isWritebackStale ? (
                                <div className="mt-1">
                                  <Badge tone="warning">Needs Stale Recovery</Badge>
                                </div>
                              ) : item.isStaleSource ? (
                                <div className="mt-1">
                                  <Badge tone="warning">Record Updated</Badge>
                                </div>
                              ) : null}
                            </td>
                            <td className="px-4 py-3 text-xs text-civic-muted">
                              {formatRoleCount(item.impactedDrives.length)}
                            </td>
                            <td className="px-4 py-3">
                              <Badge tone={st.tone}>{st.label}</Badge>
                            </td>
                            <td className="px-4 py-3 font-mono text-[12px] text-civic-muted tabular-nums">
                              {formatIst(item.createdAt)}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <Button
                                size="sm"
                                variant={item.status === 'SUBMITTED' ? 'primary' : 'secondary'}
                                className="whitespace-nowrap"
                                onClick={() => openItem(item)}
                              >
                                {item.status === 'SUBMITTED'
                                  ? 'Review'
                                  : item.status === 'APPROVED_PENDING_REGISTER_SYNC'
                                    ? item.isWritebackStale
                                      ? 'Resolve Stale'
                                      : 'Confirm Update'
                                    : 'View'}
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile & tablet stacked cards */}
                <div className="divide-y divide-civic-border-hairline lg:hidden">
                  {filtered.map((item) => {
                    const st = statusBadge(item.status);
                    return (
                      <div key={item.id} className="space-y-2.5 p-4">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-semibold text-civic-ink">{item.studentFullName}</p>
                            <p className="font-mono text-[12px] text-civic-subtle-text">
                              {item.studentRollNumber} · {item.programmeBranch}
                            </p>
                          </div>
                          <Badge tone={st.tone}>{st.label}</Badge>
                        </div>
                        <p className="text-sm text-civic-ink">
                          <strong>{CORRECTION_FIELD_META[item.fieldName]?.label}</strong>
                          {item.semesterNumber ? ` (Sem ${item.semesterNumber})` : ''}:{' '}
                          <span className="text-civic-muted">
                            {item.status === 'RECONCILED_WITH_REGISTER' ||
                            item.status === 'SUPERSEDED_STALE'
                              ? formatVal(
                                  item,
                                  item.currentValueSnapshot,
                                  item.currentValueScaleSnapshot,
                                )
                              : formatVal(
                                  item,
                                  item.currentLiveValue,
                                  item.currentLiveScoreScale,
                                )}
                          </span>{' '}
                          →{' '}
                          <strong className="tabular-nums">
                            {formatVal(item, item.proposedValue, item.scoreScale)}
                          </strong>
                        </p>
                        {item.isWritebackStale ? (
                          <Badge tone="warning">Needs Stale Recovery</Badge>
                        ) : item.isStaleSource ? (
                          <Badge tone="warning">Official Record Updated Since Request</Badge>
                        ) : null}
                        <p className="text-xs text-civic-subtle-text">
                          Impacted roles:{' '}
                          <span className="font-medium text-civic-muted">
                            {formatRoleCount(item.impactedDrives.length)}
                          </span>
                        </p>
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <span className="font-mono text-[11px] text-civic-subtle-text tabular-nums">
                            {formatIst(item.createdAt)}
                          </span>
                          <Button
                            size="sm"
                            variant={item.status === 'SUBMITTED' ? 'primary' : 'secondary'}
                            className="whitespace-nowrap"
                            onClick={() => openItem(item)}
                          >
                            {item.status === 'SUBMITTED'
                              ? 'Review'
                              : item.status === 'APPROVED_PENDING_REGISTER_SYNC'
                                ? item.isWritebackStale
                                  ? 'Resolve Stale'
                                  : 'Confirm Update'
                                : 'View'}
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </section>

          {/* Review & Register Sync Dialog */}
          <Dialog
            open={Boolean(selected)}
            onOpenChange={(o) => !o && !busy && !busyRef.current && resetReviewDialogState()}
          >
            <DialogContent className="flex max-h-[calc(100dvh-2rem)] max-w-2xl flex-col overflow-hidden p-5 sm:p-6">
              {selected ? (
                <>
                  <DialogHeader>
                    <DialogTitle>
                      {CORRECTION_FIELD_META[selected.fieldName]?.label}
                      {selected.semesterNumber ? ` (Sem ${selected.semesterNumber})` : ''} —{' '}
                      {selected.studentRollNumber}
                    </DialogTitle>
                    <DialogDescription>
                      {selected.studentFullName} · Season {selected.seasonCode}
                    </DialogDescription>
                  </DialogHeader>

                  <div className="mt-2 min-h-0 flex-1 space-y-4 overflow-y-auto py-1 pr-1">
                    {actionError || conflictLocked ? (
                      <AlertBanner tone="danger" title="Action blocked">
                        <p>
                          {actionError ??
                            'This request hit a conflict earlier. Reload the fresh record before submitting a decision.'}
                        </p>
                        {conflictLocked ? (
                          <p className="mt-1 text-xs">
                            Submission is locked until you reload and review the fresh record.
                          </p>
                        ) : null}
                        {conflictLocked || (actionError && /reload|changed|revision/i.test(actionError)) ? (
                          <div className="mt-2">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                resetReviewDialogState();
                                // Keep conflict locks until an eligible post-conflict retrieval succeeds!
                                void loadQueue();
                              }}
                            >
                              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Reload Fresh Record</span>
                            </Button>
                          </div>
                        ) : null}
                      </AlertBanner>
                    ) : null}

                    {isSelfSelected ? (
                      <AlertBanner tone="danger" title="Self-review restricted">
                        You cannot approve, reject, or confirm a correction affecting your own
                        record.
                      </AlertBanner>
                    ) : null}

                    {selected.isStaleSource ? (
                      <AlertBanner
                        tone="warning"
                        title={
                          selectedMetadataOnlyMissing
                            ? 'Historical baseline not recorded'
                            : 'Official record updated since request'
                        }
                      >
                        {selectedHasRegisterChange
                          ? `The academic register moved from Revision ${selected.sourceRegisterRevision} to Revision ${selected.currentRegisterRevision}. Compare carefully before deciding.`
                          : selectedHasContactChange
                            ? `Contact details changed since this request (contact rev ${selected.sourceContactRevision} → ${selected.currentContactRevision}). Compare carefully before deciding.`
                            : selectedHasConfirmedScaleChange
                              ? `The recorded score scale changed since this request (${selected.currentValueScaleSnapshot} → ${selected.currentLiveScoreScale}). Compare carefully before deciding.`
                              : selectedMissingContactBaseline
                                ? 'This legacy contact correction lacks a recorded contact revision baseline. No contact revision change is confirmed, so verify the current live contact value below before deciding.'
                                : selectedMissingScaleBaseline
                                  ? 'This legacy score correction lacks a recorded original score scale. No record revision change is confirmed, so compare the original, live, and requested values carefully before deciding.'
                                  : selected.staleReason ??
                                    'The underlying official record changed since this request was submitted. Compare carefully before deciding.'}
                      </AlertBanner>
                    ) : null}

                    {/* 3-Column Value Comparison (each value formatted with its OWN authoritative scale!) */}
                    <div className="grid gap-3 rounded-md border border-civic-border-soft bg-civic-surface-subtle p-3.5 text-sm sm:grid-cols-3">
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wide text-civic-subtle-text">
                          {isContactCorrectionField(selected.fieldName)
                            ? selected.sourceContactRevision !== null
                              ? `At Request (Contact Rev ${selected.sourceContactRevision} · Reg Rev ${selected.sourceRegisterRevision})`
                              : `At Request (Contact Rev not recorded · Reg Rev ${selected.sourceRegisterRevision})`
                            : `At Request (Academic Reg Rev ${selected.sourceRegisterRevision})`}
                        </p>
                        <p className="mt-1 font-medium text-civic-muted tabular-nums">
                          {formatVal(
                            selected,
                            selected.currentValueSnapshot,
                            selected.currentValueScaleSnapshot,
                          )}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wide text-civic-subtle-text">
                          {isContactCorrectionField(selected.fieldName)
                            ? `Current Live (Contact Rev ${selected.currentContactRevision} · Reg Rev ${selected.currentRegisterRevision})`
                            : `Current Live (Academic Reg Rev ${selected.currentRegisterRevision})`}
                        </p>
                        <p className="mt-1 font-semibold text-civic-ink tabular-nums">
                          {formatVal(
                            selected,
                            selected.currentLiveValue,
                            selected.currentLiveScoreScale,
                          )}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wide text-civic-subtle-text">
                          Requested Value
                        </p>
                        <p className="mt-1 font-bold text-civic-sapphire-dark tabular-nums">
                          {formatVal(selected, selected.proposedValue, selected.scoreScale)}
                        </p>
                      </div>
                    </div>

                    {isScoreCorrectionField(selected.fieldName) &&
                    selected.currentValueSnapshot !== null &&
                    selected.currentValueScaleSnapshot === null ? (
                      <AlertBanner tone="info" title="Original scale not recorded">
                        This historical request does not contain a recorded original score scale.
                        The portal does not infer or convert it from the requested scale.
                      </AlertBanner>
                    ) : null}

                    <div className="space-y-1.5 text-sm">
                      <p>
                        <strong className="font-semibold text-civic-ink">Student reason:</strong>{' '}
                        {selected.reason}
                      </p>
                      {selected.evidenceRef ? (
                        <p className="text-xs text-civic-muted">
                          <strong className="font-semibold text-civic-ink">Supporting ref:</strong>{' '}
                          {safeHttpsLink(selected.evidenceRef) ? (
                            <a
                              href={safeHttpsLink(selected.evidenceRef)!}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-civic-sapphire-dark underline"
                            >
                              <span>Open link</span>
                              <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            </a>
                          ) : (
                            <span className="font-mono">{selected.evidenceRef}</span>
                          )}
                        </p>
                      ) : null}
                    </div>

                    {/* Read-only impacted drives notice */}
                    <div className="rounded-md border border-civic-border-soft bg-white p-3">
                      <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-civic-subtle-text">
                        <ShieldAlert className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
                        Impacted Drives &amp; Roles (Informational Only)
                      </div>
                      {selected.impactedDrives.length === 0 ? (
                        <p className="mt-1.5 text-xs text-civic-muted">
                          No active drive rosters or applications currently reference this student.
                        </p>
                      ) : (
                        <ul className="mt-2 space-y-1 text-xs text-civic-ink-secondary">
                          {selected.impactedDrives.map((d) => (
                            <li key={d.roleCode} className="flex justify-between gap-2">
                              <span>
                                <strong>{d.companyName}</strong> — {d.roleTitle}
                              </span>
                              <span className="font-mono text-civic-subtle-text">{d.roleCode}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                      <p className="mt-2 text-[11px] text-civic-subtle-text">
                        Approving or confirming this correction will not automatically alter drive
                        rosters, eligibility decisions, or submitted applications.
                      </p>
                    </div>

                    {/* Decision controls for SUBMITTED */}
                    {selected.status === 'SUBMITTED' && !isSelfSelected ? (
                      <>
                        <Separator />
                        <div className="space-y-3">
                          <div
                            role="group"
                            aria-label="Review decision"
                            className="grid gap-2 sm:grid-cols-2"
                          >
                            <button
                              type="button"
                              aria-pressed={decisionMode === 'APPROVE'}
                              onClick={() => {
                                setDecisionMode('APPROVE');
                                setActionError(null);
                              }}
                              className={cn(
                                'rounded-md border px-3.5 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-civic-sapphire',
                                decisionMode === 'APPROVE'
                                  ? 'border-civic-sapphire bg-sky-50/80 ring-1 ring-civic-sapphire/30'
                                  : 'border-civic-border-soft bg-white hover:border-civic-border',
                              )}
                            >
                              <p className="text-sm font-semibold text-civic-ink">
                                Approve Correction
                              </p>
                              <p className="text-[11.5px] text-civic-muted">
                                Queues update for official register confirmation
                              </p>
                            </button>
                            <button
                              type="button"
                              aria-pressed={decisionMode === 'REJECT'}
                              onClick={() => {
                                setDecisionMode('REJECT');
                                setActionError(null);
                              }}
                              className={cn(
                                'rounded-md border px-3.5 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700',
                                decisionMode === 'REJECT'
                                  ? 'border-red-600 bg-red-50/80 ring-1 ring-red-600/25'
                                  : 'border-civic-border-soft bg-white hover:border-civic-border',
                              )}
                            >
                              <p className="text-sm font-semibold text-civic-ink">
                                Reject Request
                              </p>
                              <p className="text-[11.5px] text-civic-muted">
                                Leaves the official record unchanged
                              </p>
                            </button>
                          </div>

                          {decisionMode ? (
                            <div className="space-y-3 rounded-md border border-civic-border-soft bg-civic-surface-subtle p-3.5">
                              <FormField
                                id="rev-reason"
                                label="Review Reason (Shown to Student)"
                                required
                                hint="Explain clearly why the request is approved or rejected."
                              >
                                <Textarea
                                  rows={3}
                                  maxLength={1000}
                                  value={reviewReason}
                                  onChange={(e) => setReviewReason(e.target.value)}
                                  placeholder="Verified against official grade sheet / document mismatch..."
                                />
                              </FormField>

                              {decisionMode === 'APPROVE' && selected.isStaleSource ? (
                                <label className="flex items-start gap-2.5 text-xs text-civic-ink">
                                  <Checkbox
                                    checked={ackStale}
                                    onCheckedChange={(c) => setAckStale(c === true)}
                                    className="mt-0.5"
                                  />
                                  <span>
                                    {selectedHasContactChange
                                      ? `I reviewed the newer contact value (Contact Rev ${selected.currentContactRevision}; Academic Reg Rev ${selected.currentRegisterRevision}) and still want to queue this update for official register confirmation.`
                                      : selectedHasRegisterChange
                                        ? `I reviewed the newer academic register value (Academic Reg Rev ${selected.currentRegisterRevision}) and still want to queue this update for official register confirmation.`
                                        : selectedMissingContactBaseline
                                          ? `I reviewed the current live contact value (Contact Rev ${selected.currentContactRevision}; Academic Reg Rev ${selected.currentRegisterRevision}) despite the missing historical contact baseline and want to queue this update for official register confirmation.`
                                          : selectedMissingScaleBaseline
                                            ? `I reviewed the current academic value (Academic Reg Rev ${selected.currentRegisterRevision}) despite the missing historical score scale and want to queue this update for official register confirmation.`
                                            : `I reviewed the current official value (Academic Reg Rev ${selected.currentRegisterRevision}) and still want to queue this update for official register confirmation.`}
                                  </span>
                                </label>
                              ) : null}

                              <label className="flex items-start gap-2.5 text-xs text-civic-ink">
                                <Checkbox
                                  checked={confirmDecision}
                                  onCheckedChange={(c) => setConfirmDecision(c === true)}
                                  className="mt-0.5"
                                />
                                <span>
                                  I confirm this decision is based on verified records. Approval
                                  queues this update for official register confirmation without
                                  altering historical records.
                                </span>
                              </label>
                            </div>
                          ) : null}
                        </div>
                      </>
                    ) : null}

                    {/* Register confirmation OR Stale Recovery for APPROVED_PENDING_REGISTER_SYNC */}
                    {selected.status === 'APPROVED_PENDING_REGISTER_SYNC' && !isSelfSelected ? (
                      <>
                        <Separator />
                        {selected.isWritebackStale ? (
                          <div className="space-y-3 rounded-md border border-status-warning-border bg-status-warning-bg/45 p-3.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-xs font-bold uppercase tracking-wide text-status-warning-fg">
                                Resolve Stale Pending Update
                              </p>
                              <Badge tone="warning">
                                {selectedMissingContactBaseline &&
                                !selectedHasRegisterChange &&
                                !selectedHasContactChange
                                  ? 'Needs Baseline Review'
                                  : 'Blocked — Record Changed'}
                              </Badge>
                            </div>
                            <p className="text-xs text-civic-ink">
                              {selected.staleReason ??
                                'The official record changed after this correction was approved.'}
                            </p>
                            <p className="break-all font-mono text-[11px] text-civic-muted">
                              Original Register Reference: {selected.writebackIdempotencyKey}
                            </p>
                            <div
                              role="group"
                              aria-label="Stale recovery action"
                              className="grid gap-2 sm:grid-cols-2"
                            >
                              <button
                                type="button"
                                aria-pressed={staleAction === 'REISSUE_PENDING_APPROVAL'}
                                onClick={() => setStaleAction('REISSUE_PENDING_APPROVAL')}
                                className={cn(
                                  'rounded-md border px-3 py-2 text-left text-xs transition-colors',
                                  staleAction === 'REISSUE_PENDING_APPROVAL'
                                    ? 'border-civic-sapphire bg-sky-50/90 ring-1 ring-civic-sapphire/30'
                                    : 'border-civic-border-soft bg-white hover:border-civic-border',
                                )}
                              >
                                <p className="font-semibold text-civic-ink">
                                  Close &amp; Reissue for Re-Review
                                </p>
                                <p className="mt-0.5 text-[11px] text-civic-muted">
                                  Marks old update stale and creates a fresh pending request bound
                                  to Rev {selected.currentRegisterRevision}.
                                </p>
                              </button>
                              <button
                                type="button"
                                aria-pressed={staleAction === 'CLOSE_STALE'}
                                onClick={() => setStaleAction('CLOSE_STALE')}
                                className={cn(
                                  'rounded-md border px-3 py-2 text-left text-xs transition-colors',
                                  staleAction === 'CLOSE_STALE'
                                    ? 'border-civic-admin bg-slate-100 ring-1 ring-civic-admin/25'
                                    : 'border-civic-border-soft bg-white hover:border-civic-border',
                                )}
                              >
                                <p className="font-semibold text-civic-ink">Close Stale Update</p>
                                <p className="mt-0.5 text-[11px] text-civic-muted">
                                  Closes this obsolete update so the student can submit a new
                                  request if still needed.
                                </p>
                              </button>
                            </div>
                            <FormField
                              id="stale-resolution-reason"
                              label="Recovery Reason (Audited & Shown to Student)"
                              required
                              hint="Explain why the prior pending update is superseded or closed."
                            >
                              <Textarea
                                rows={2}
                                maxLength={1000}
                                value={staleReason}
                                onChange={(e) => setStaleReason(e.target.value)}
                                placeholder="Another official update advanced the register before confirmation..."
                              />
                            </FormField>
                            <label className="flex items-start gap-2.5 text-xs text-civic-ink">
                              <Checkbox
                                checked={confirmStaleReview}
                                onCheckedChange={(c) => setConfirmStaleReview(c === true)}
                                className="mt-0.5"
                              />
                              <span>
                                I compared the fresh recorded, current official, and requested
                                values. The original approval and register reference remain
                                preserved in history; reissuing does not auto-approve.
                              </span>
                            </label>
                          </div>
                        ) : (
                          <div className="space-y-3 rounded-md border border-status-warning-border bg-status-warning-bg/35 p-3.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-xs font-bold uppercase tracking-wide text-status-warning-fg">
                                Confirm Official Register Update
                              </p>
                              <Badge tone="warning">Awaiting Update</Badge>
                            </div>
                            <p className="break-all font-mono text-[11.5px] text-civic-ink">
                              Register Reference: {selected.writebackIdempotencyKey}
                            </p>
                            <div className="grid gap-3 sm:grid-cols-2">
                              <FormField
                                id="wb-ack-id"
                                label="Register Confirmation ID"
                                required
                              >
                                <Input
                                  value={ackId}
                                  placeholder="e.g. REG-CONF-2026-041"
                                  onChange={(e) => setAckId(e.target.value)}
                                />
                              </FormField>
                              <FormField
                                id="wb-ack-rev"
                                label="Updated Register Revision"
                                required
                                hint={`Must exceed Rev ${selected.currentRegisterRevision}`}
                              >
                                <Input
                                  type="number"
                                  min={selected.currentRegisterRevision + 1}
                                  value={ackRev}
                                  onChange={(e) => setAckRev(e.target.value)}
                                />
                              </FormField>
                            </div>
                          </div>
                        )}
                      </>
                    ) : null}

                    {/* Terminal summary */}
                    {(selected.status === 'RECONCILED_WITH_REGISTER' ||
                      selected.status === 'REJECTED' ||
                      selected.status === 'SUPERSEDED_STALE') &&
                    (selected.reviewReason || selected.supersededReason) ? (
                      <div className="space-y-2 rounded-md border border-civic-border-soft bg-civic-surface-subtle p-3 text-xs">
                        {selected.reviewReason ? (
                          <div>
                            <p className="font-semibold text-civic-ink">
                              Original decision by {selected.reviewedByLabel ?? 'Authorized Reviewer'}{' '}
                              · {formatIst(selected.reviewedAt)}
                            </p>
                            <p className="mt-1 text-civic-ink-secondary">{selected.reviewReason}</p>
                          </div>
                        ) : null}
                        {selected.status === 'SUPERSEDED_STALE' && selected.supersededReason ? (
                          <div className="border-t border-civic-border-hairline pt-2">
                            <p className="font-semibold text-civic-ink">
                              Closed as stale by{' '}
                              {selected.supersededByLabel ?? 'Authorized Reviewer'} ·{' '}
                              {formatIst(selected.supersededAt)}
                            </p>
                            <p className="mt-1 text-civic-ink-secondary">
                              {selected.supersededReason}
                            </p>
                            {selected.supersededByCorrectionId &&
                            selected.supersededByCorrectionStatus ? (
                              <p className="mt-1 text-[11.5px] font-medium text-civic-ink">
                                Replacement request status:{' '}
                                {statusBadge(selected.supersededByCorrectionStatus).label}
                              </p>
                            ) : null}
                          </div>
                        ) : null}
                        {selected.ackId ? (
                          <p className="font-mono text-[11px] text-status-success-fg">
                            Confirmed Ref {selected.ackId} · Register Rev{' '}
                            {selected.acknowledgedRegisterRev}
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                  </div>

                  <DialogFooter className="mt-4 shrink-0 flex-col-reverse gap-2 sm:mt-6 sm:flex-row">
                    <Button
                      variant="secondary"
                      disabled={busy}
                      onClick={() => resetReviewDialogState()}
                    >
                      Close
                    </Button>
                    {selected.status === 'SUBMITTED' && decisionMode && !isSelfSelected ? (
                      <Button
                        variant={decisionMode === 'APPROVE' ? 'primary' : 'destructive'}
                        loading={busy}
                        disabled={busy || conflictLocked}
                        onClick={() => void submitDecision()}
                      >
                        {decisionMode === 'APPROVE' ? 'Confirm Approval' : 'Confirm Rejection'}
                      </Button>
                    ) : null}
                    {selected.status === 'APPROVED_PENDING_REGISTER_SYNC' && !isSelfSelected ? (
                      selected.isWritebackStale ? (
                        <Button
                          variant="primary"
                          loading={busy}
                          disabled={busy || conflictLocked}
                          onClick={() => void submitStaleResolution()}
                        >
                          {staleAction === 'REISSUE_PENDING_APPROVAL'
                            ? 'Close & Reissue Request'
                            : 'Close Stale Update'}
                        </Button>
                      ) : (
                        <Button
                          variant="primary"
                          loading={busy}
                          disabled={busy || conflictLocked}
                          onClick={() => void submitAck()}
                        >
                          Confirm Register Update
                        </Button>
                      )
                    ) : null}
                  </DialogFooter>
                </>
              ) : null}
            </DialogContent>
          </Dialog>
        </div>
      )}
    </PortalShell>
  );
}
