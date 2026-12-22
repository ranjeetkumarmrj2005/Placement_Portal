import {
  ELIGIBILITY_IMPORT_MODE_LABELS,
  HANDOFF_RUN_STATUS_LABELS,
  HANDOFF_VERDICT_LABELS,
  ROSTER_ENTRY_STATUS_LABELS,
  STALE_REASON_LABELS,
  VALIDATION_OUTCOME_LABELS,
  convertIstInputToUtcIso,
  formatEligibilityReasonCode,
  type DriveDetailView,
  type EligibilityDiffSummary,
  type EligibilityImportMode,
  type EligibilityRunEntryView,
  type EligibilityRunPreviewView,
  type HandoffProducer,
  type PreviewFilter,
  type RoleEligibilityWorkspaceView,
  type RosterRevisionComparisonView,
  type RosterSortDir,
  type RosterSortField,
} from '@placemd/contracts';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  GitCompareArrows,
  History,
  Lock,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiClientError, portalApi, StaleAuthResponseError } from '../../lib/api.js';
import { getClientAuthEpoch } from '../../lib/auth-sync.js';
import { Badge } from '../ui/badge.js';
import { Button } from '../ui/button.js';
import { Checkbox } from '../ui/checkbox.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog.js';
import { AlertBanner } from '../ui/feedback.js';
import { FormField } from '../ui/form-field.js';
import { Input, Textarea } from '../ui/input.js';
import { EmptyState, LoadingState } from '../ui/states.js';
import { formatDocumentBytes, formatIstDateTime } from './drive-display.js';

interface Props {
  drive: DriveDetailView;
  csrfToken: string;
  onDriveChanged?: () => void;
}

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;

function outcomeTone(entry: EligibilityRunEntryView): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  if (entry.isBlocking) return 'danger';
  if (entry.diffBucket === 'OMITTED') return 'warning';
  if (entry.diffBucket === 'NEEDS_REVIEW') return 'info';
  if (entry.diffBucket === 'INELIGIBLE') return 'neutral';
  return 'success';
}

function rosterStatusTone(status: string): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  switch (status) {
    case 'ELIGIBLE_APPROVED':
      return 'success';
    case 'ELIGIBLE_FLAGGED_FOR_REVIEW':
      return 'warning';
    case 'NEEDS_REVIEW':
      return 'info';
    case 'ELIGIBLE_REMOVED_WITH_REASON':
      return 'danger';
    default:
      return 'neutral';
  }
}

function runStatusTone(status: string): 'success' | 'danger' | 'info' | 'neutral' {
  if (status === 'APPROVED') return 'success';
  if (status === 'REJECTED_ERRORS') return 'danger';
  if (status === 'STAGED_PREVIEW') return 'info';
  return 'neutral';
}

/**
 * Shared server-calculated Roster Impact breakdown rendered identically in both
 * the Staged Preview and the Confirm & Finalize dialog.
 */
function RosterImpactGrid({
  diff,
  importMode,
  compact = false,
}: {
  diff: EligibilityDiffSummary;
  importMode: EligibilityImportMode;
  compact?: boolean;
}) {
  return (
    <div
      className={
        compact
          ? 'grid grid-cols-2 gap-2 text-xs tabular-nums sm:grid-cols-3'
          : 'grid grid-cols-2 gap-2 text-xs tabular-nums sm:grid-cols-3 lg:grid-cols-6'
      }
    >
      <div className="rounded-md border border-civic-border-soft bg-white p-2.5">
        <p className="text-[10.5px] font-bold uppercase tracking-wide text-civic-subtle-text">
          Currently Eligible
        </p>
        <p className="mt-1 text-base font-bold text-civic-ink">{diff.currentlyEligibleCount}</p>
      </div>
      <div className="rounded-md border border-status-success-border/70 bg-status-success-bg/25 p-2.5">
        <p className="text-[10.5px] font-bold uppercase tracking-wide text-status-success-fg">
          Newly Eligible
        </p>
        <p className="mt-1 text-base font-bold text-status-success-fg">+{diff.newlyEligibleCount}</p>
      </div>
      <div className="rounded-md border border-civic-border-soft bg-white p-2.5">
        <p className="text-[10.5px] font-bold uppercase tracking-wide text-civic-subtle-text">
          Remaining Eligible
        </p>
        <p className="mt-1 text-base font-bold text-civic-ink">{diff.retainedTotalCount}</p>
        {importMode === 'INCREMENTAL' ? (
          <p className="mt-0.5 text-[10.5px] text-civic-subtle-text">
            {diff.retainedInFileCount} in file · {diff.retainedUnlistedCount} unlisted &amp; kept
          </p>
        ) : (
          <p className="mt-0.5 text-[10.5px] text-civic-subtle-text">In uploaded list</p>
        )}
      </div>
      <div className="rounded-md border border-status-warning-border/80 bg-status-warning-bg/30 p-2.5">
        <p className="text-[10.5px] font-bold uppercase tracking-wide text-status-warning-fg">
          Omitted · Review
        </p>
        <p className="mt-1 text-base font-bold text-status-warning-fg">
          {diff.omittedNeedsReviewCount}
        </p>
        <p className="mt-0.5 text-[10.5px] text-civic-subtle-text">Never auto-rejected</p>
      </div>
      <div className="rounded-md border border-civic-border-soft bg-white p-2.5">
        <p className="text-[10.5px] font-bold uppercase tracking-wide text-civic-subtle-text">
          Excluded / Review
        </p>
        <p className="mt-1 text-sm font-bold text-civic-ink">
          {diff.explicitlyExcludedCount} excl. · {diff.unresolvedCount} rev.
        </p>
        {diff.explicitlyExcludedFromApprovedCount > 0 ? (
          <p className="mt-0.5 text-[10.5px] text-status-danger-fg">
            {diff.explicitlyExcludedFromApprovedCount} dropped from active
          </p>
        ) : (
          <p className="mt-0.5 text-[10.5px] text-civic-subtle-text">Internal only</p>
        )}
      </div>
      <div className="rounded-md border border-civic-teal/40 bg-civic-teal-soft/50 p-2.5">
        <p className="text-[10.5px] font-bold uppercase tracking-wide text-civic-teal-dark">
          Total After Approval
        </p>
        <p className="mt-1 text-base font-bold text-civic-teal-dark">
          {diff.totalEligibleAfterApproval}
        </p>
        <p className="mt-0.5 text-[10.5px] text-civic-teal-dark/80">Auto-emails sent: 0</p>
      </div>
    </div>
  );
}

function PaginationBar({
  page,
  pageSize,
  total,
  label,
  onPageChange,
  onPageSizeChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  label: string;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange?: (nextSize: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-civic-border-hairline bg-civic-surface-subtle/50 px-3 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-2 text-civic-subtle-text tabular-nums">
        <span>
          Showing <strong className="text-civic-ink">{start}–{end}</strong> of{' '}
          <strong className="text-civic-ink">{total}</strong> {label}
        </span>
        {onPageSizeChange ? (
          <label className="inline-flex items-center gap-1">
            <span>Rows:</span>
            <select
              aria-label={`Rows per page for ${label}`}
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              className="h-7 rounded border border-civic-border bg-white px-1.5 text-xs text-civic-ink"
            >
              {PAGE_SIZE_OPTIONS.map((sz) => (
                <option key={sz} value={sz}>
                  {sz}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
      <div className="flex items-center gap-1">
        <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => onPageChange(1)}>
          First
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          Prev
        </Button>
        <span className="px-2 text-[11.5px] font-semibold text-civic-ink tabular-nums">
          {page} / {totalPages}
        </span>
        <Button
          size="sm"
          variant="secondary"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Next
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={page >= totalPages}
          onClick={() => onPageChange(totalPages)}
        >
          Last
        </Button>
      </div>
    </div>
  );
}

function SortIcon({ active, dir }: { active: boolean; dir: RosterSortDir }) {
  if (!active) return <ArrowUpDown className="h-3 w-3 opacity-45" aria-hidden="true" />;
  return dir === 'asc' ? (
    <ArrowUp className="h-3 w-3 text-civic-teal-dark" aria-hidden="true" />
  ) : (
    <ArrowDown className="h-3 w-3 text-civic-teal-dark" aria-hidden="true" />
  );
}

function formatNoteText(flagReason: string | null, latestRevisionNo: number | null): string {
  if (!flagReason) {
    return latestRevisionNo ? `Approved in Rev v${latestRevisionNo}` : '—';
  }
  if (flagReason.startsWith('Omitted from ')) {
    return flagReason;
  }
  return formatEligibilityReasonCode(flagReason);
}

export function EligibilityPanel({ drive, csrfToken, onDriveChanged }: Props) {
  const [selectedRoleId, setSelectedRoleId] = useState<string>(drive.roles[0]?.id ?? '');
  const [workspace, setWorkspace] = useState<RoleEligibilityWorkspaceView | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    tone: 'success' | 'info' | 'warning' | 'danger';
    title: string;
    body: string;
  } | null>(null);

  // Current roster filters, sorting & pagination
  const [rosterSearch, setRosterSearch] = useState('');
  const [rosterStatusFilter, setRosterStatusFilter] = useState('ALL');
  const [rosterSortBy, setRosterSortBy] = useState<RosterSortField>('rollNumber');
  const [rosterSortDir, setRosterSortDir] = useState<RosterSortDir>('asc');
  const [rosterPage, setRosterPage] = useState(1);
  const [rosterPageSize, setRosterPageSize] = useState(25);

  // Collapsible history panels (Recent Imports auto-expands if blocked errors or open preview exist)
  const [importsExpanded, setImportsExpanded] = useState<boolean | null>(null);
  const [historyExpanded, setHistoryExpanded] = useState(false);

  // Upload & staging state
  const [uploadOpen, setUploadOpen] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [sourceRevision, setSourceRevision] = useState('');
  const [importMode, setImportMode] = useState<'AUTO' | EligibilityImportMode>('AUTO');
  const [preparedAtIst, setPreparedAtIst] = useState('');
  const [showAdvancedMeta, setShowAdvancedMeta] = useState(false);
  const [producer, setProducer] = useState<HandoffProducer>('MANUAL_EXCEL');
  const [policyRevision, setPolicyRevision] = useState('');
  const [academicRegisterRev, setAcademicRegisterRev] = useState('');
  const [staging, setStaging] = useState(false);
  const [stageError, setStageError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Active staged preview & in-memory one-time preview tokens keyed by runId
  const [activePreview, setActivePreview] = useState<EligibilityRunPreviewView | null>(null);
  const [previewTokens, setPreviewTokens] = useState<Record<string, string>>({});
  const [previewFilter, setPreviewFilter] = useState<PreviewFilter>('all');
  const [previewSearch, setPreviewSearch] = useState('');
  const [previewPage, setPreviewPage] = useState(1);
  const [previewPageSize, setPreviewPageSize] = useState(25);
  const [previewLoading, setPreviewLoading] = useState(false);

  // Confirmation dialog
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmChecked, setConfirmChecked] = useState(false);
  const [staleOverrideChecked, setStaleOverrideChecked] = useState(false);
  const [staleOverrideReason, setStaleOverrideReason] = useState('');
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  // Discard preview dialog
  const [discardTargetId, setDiscardTargetId] = useState<string | null>(null);
  const [discardReason, setDiscardReason] = useState('');
  const [discarding, setDiscarding] = useState(false);
  const [discardError, setDiscardError] = useState<string | null>(null);

  // Revision comparison dialog (with server-side search & pagination)
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareTargetRev, setCompareTargetRev] = useState<number | null>(null);
  const [compareSearch, setCompareSearch] = useState('');
  const [comparePage, setComparePage] = useState(1);
  const [comparePageSize, setComparePageSize] = useState(25);
  const [compareData, setCompareData] = useState<RosterRevisionComparisonView | null>(null);
  const [compareLoading, setCompareLoading] = useState(false);

  const reqSeqRef = useRef(0);
  const previewReqSeqRef = useRef(0);
  const compareReqSeqRef = useRef(0);

  const effectiveRoleId =
    selectedRoleId && drive.roles.some((r) => r.id === selectedRoleId)
      ? selectedRoleId
      : (drive.roles[0]?.id ?? '');

  const loadWorkspace = useCallback(
    async (opts?: { page?: number; pageSize?: number; search?: string; status?: string }) => {
      if (!effectiveRoleId) return;
      const startEpoch = getClientAuthEpoch();
      const seq = ++reqSeqRef.current;
      setLoading(true);
      setError(null);
      try {
        const ws = await portalApi.getEligibilityWorkspace(drive.id, effectiveRoleId, {
          page: opts?.page ?? rosterPage,
          pageSize: opts?.pageSize ?? rosterPageSize,
          sortBy: rosterSortBy,
          sortDir: rosterSortDir,
          search: (opts?.search ?? rosterSearch).trim() || undefined,
          status:
            (opts?.status ?? rosterStatusFilter) !== 'ALL'
              ? (opts?.status ?? rosterStatusFilter)
              : undefined,
        });
        if (seq !== reqSeqRef.current || getClientAuthEpoch() !== startEpoch) return;
        setWorkspace(ws);
      } catch (err) {
        if (seq !== reqSeqRef.current || err instanceof StaleAuthResponseError) return;
        setError(
          err instanceof ApiClientError ? err.message : 'Unable to load eligibility workspace.',
        );
      } finally {
        if (seq === reqSeqRef.current) setLoading(false);
      }
    },
    [drive.id, effectiveRoleId, rosterPage, rosterPageSize, rosterSearch, rosterSortBy, rosterSortDir, rosterStatusFilter],
  );

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) void loadWorkspace();
    });
    return () => {
      active = false;
    };
  }, [loadWorkspace]);

  const loadPreviewPage = useCallback(
    async (
      runId: string,
      filter: PreviewFilter,
      search: string,
      page: number,
      pageSize = previewPageSize,
    ) => {
      if (!effectiveRoleId) return;
      const startEpoch = getClientAuthEpoch();
      const seq = ++previewReqSeqRef.current;
      const scopedRoleId = effectiveRoleId;
      setPreviewLoading(true);
      try {
        const next = await portalApi.getEligibilityRunPreview(drive.id, scopedRoleId, runId, {
          filter,
          search: search.trim() || undefined,
          page,
          pageSize,
        });
        if (
          seq !== previewReqSeqRef.current ||
          getClientAuthEpoch() !== startEpoch ||
          scopedRoleId !== effectiveRoleId
        ) {
          return;
        }
        setActivePreview(next);
      } catch (err) {
        if (seq !== previewReqSeqRef.current || err instanceof StaleAuthResponseError) return;
        setNotice({
          tone: 'danger',
          title: 'Could not load staged preview',
          body: err instanceof ApiClientError ? err.message : 'Try refreshing the page.',
        });
      } finally {
        if (seq === previewReqSeqRef.current) setPreviewLoading(false);
      }
    },
    [drive.id, effectiveRoleId, previewPageSize],
  );

  const loadComparison = useCallback(
    async (targetRevNo: number, search: string, page: number, pageSize: number) => {
      if (!effectiveRoleId) return;
      const startEpoch = getClientAuthEpoch();
      const seq = ++compareReqSeqRef.current;
      const scopedRoleId = effectiveRoleId;
      setCompareLoading(true);
      try {
        const cmp = await portalApi.compareRosterRevisions(drive.id, scopedRoleId, targetRevNo, {
          search: search.trim() || undefined,
          page,
          pageSize,
        });
        if (
          seq !== compareReqSeqRef.current ||
          getClientAuthEpoch() !== startEpoch ||
          scopedRoleId !== effectiveRoleId
        ) {
          return;
        }
        setCompareData(cmp);
      } catch (err) {
        if (seq !== compareReqSeqRef.current || err instanceof StaleAuthResponseError) return;
        setNotice({
          tone: 'danger',
          title: 'Comparison unavailable',
          body: err instanceof ApiClientError ? err.message : 'Unable to load revision comparison.',
        });
        setCompareOpen(false);
      } finally {
        if (seq === compareReqSeqRef.current) setCompareLoading(false);
      }
    },
    [drive.id, effectiveRoleId],
  );

  function toggleSort(field: RosterSortField) {
    if (rosterSortBy === field) {
      setRosterSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setRosterSortBy(field);
      setRosterSortDir('asc');
    }
    setRosterPage(1);
  }

  function openUploadModal() {
    setSelectedFile(null);
    const revNum = (workspace?.activeRosterRevisionNo ?? 0) + 1;
    setSourceRevision(`${drive.seasonCode}-AllDB-r${revNum}`);
    setImportMode('AUTO');
    setPreparedAtIst('');
    setProducer('MANUAL_EXCEL');
    setPolicyRevision('');
    setAcademicRegisterRev('');
    setShowAdvancedMeta(false);
    setStageError(null);
    setUploadOpen(true);
  }

  function acceptFile(file: File | null) {
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.xlsx')) {
      setStageError(
        'Only .xlsx workbooks are accepted. Save legacy .xls, .xlsm, or .csv files as .xlsx first.',
      );
      setSelectedFile(null);
      return;
    }
    const maxBytes = workspace?.uploadLimits.maxFileBytes ?? 5 * 1024 * 1024;
    if (file.size > maxBytes) {
      setStageError(`File exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB upload limit.`);
      setSelectedFile(null);
      return;
    }
    setStageError(null);
    setSelectedFile(file);
  }

  async function handleStageSubmit() {
    if (!effectiveRoleId || !selectedFile || staging) return;
    if (sourceRevision.trim().length < 2) {
      setStageError('Enter a source label (for example, AllDB-2026-10-01-r1).');
      return;
    }
    if (producer === 'PLACED' && policyRevision.trim().length < 1) {
      setStageError('Enter the PlaceD policy revision reference before continuing.');
      return;
    }
    let preparedAtUtc: string | null = null;
    if (preparedAtIst.trim()) {
      const converted = convertIstInputToUtcIso(preparedAtIst.trim());
      if (!converted) {
        setStageError('Enter a valid preparation date and time (IST).');
        return;
      }
      preparedAtUtc = converted;
    }
    setStaging(true);
    setStageError(null);
    try {
      const preview = await portalApi.stageEligibilityImport(
        drive.id,
        effectiveRoleId,
        {
          originalFilename: selectedFile.name,
          sourceRevision: sourceRevision.trim(),
          importMode: importMode === 'AUTO' ? undefined : importMode,
          overrideWorkbookImportMode: false,
          producer,
          policyRevision: policyRevision.trim() || null,
          academicRegisterRev: academicRegisterRev.trim()
            ? Number.parseInt(academicRegisterRev, 10)
            : null,
          preparedAtUtc,
        },
        selectedFile,
        csrfToken,
      );
      if (preview.run.previewToken) {
        const tok = preview.run.previewToken;
        setPreviewTokens((prev) => ({ ...prev, [preview.run.id]: tok }));
      }
      previewReqSeqRef.current += 1;
      setActivePreview(preview);
      setPreviewFilter(preview.run.diff.blockingErrorCount > 0 ? 'errors' : 'all');
      setPreviewSearch('');
      setPreviewPage(1);
      setUploadOpen(false);
      await loadWorkspace({ page: 1 });
      if (preview.run.status === 'REJECTED_ERRORS') {
        setNotice({
          tone: 'danger',
          title: `Validation blocked (${preview.run.diff.blockingErrorCount} ${preview.run.diff.blockingErrorCount === 1 ? 'error' : 'errors'})`,
          body: 'Review the flagged rows below or download the validation report (.xlsx), fix issues, and upload again. No roster changes or invitations occurred.',
        });
      } else if (preview.run.status === 'NO_CHANGES_DETECTED') {
        setNotice({
          tone: 'info',
          title: 'No changes detected',
          body: 'This file matches the active approved roster exactly. No duplicate revision was created.',
        });
      } else {
        setNotice({
          tone: 'info',
          title: 'Preview ready for review',
          body: 'Review the exact roster impact below before confirming finalization. Zero student emails or invitations have been sent.',
        });
      }
    } catch (err) {
      setStageError(err instanceof ApiClientError ? err.message : 'Unable to validate workbook.');
    } finally {
      setStaging(false);
    }
  }

  async function handleConfirmFinalize() {
    if (!activePreview || !effectiveRoleId || confirming) return;
    const token = previewTokens[activePreview.run.id] ?? activePreview.run.previewToken;
    if (!token || !activePreview.run.fileSha256) {
      setConfirmError(
        'This staged preview requires a fresh upload in this browser session before finalizing.',
      );
      return;
    }
    if (!confirmChecked) {
      setConfirmError('Confirm that you reviewed the complete preview before finalizing.');
      return;
    }
    if (
      activePreview.run.staleWarning &&
      (!staleOverrideChecked || staleOverrideReason.trim().length < 10)
    ) {
      setConfirmError(
        'Confirm the stale-source warning acknowledgement and enter a clear reason (at least 10 characters).',
      );
      return;
    }
    setConfirming(true);
    setConfirmError(null);
    try {
      const res = await portalApi.confirmEligibilityRun(
        drive.id,
        effectiveRoleId,
        activePreview.run.id,
        {
          expectedRosterRevisionNo: activePreview.currentRosterRevisionNo,
          previewToken: token,
          fileSha256: activePreview.run.fileSha256,
          confirmReviewed: true,
          allowStaleOverride: activePreview.run.staleWarning ? staleOverrideChecked : false,
          staleOverrideReason: activePreview.run.staleWarning ? staleOverrideReason.trim() : null,
        },
        csrfToken,
      );
      setPreviewTokens((prev) => {
        const next = { ...prev };
        delete next[activePreview.run.id];
        return next;
      });
      setWorkspace(res.workspace);
      setActivePreview(null);
      setConfirmOpen(false);
      setNotice({
        tone: 'success',
        title: `Eligibility Revision v${res.revisionNo} finalized`,
        body: res.idempotentReplay
          ? 'This revision was already finalized earlier.'
          : 'Approved eligibility is saved in Eligibility History. Zero student invitations or emails were sent automatically.',
      });
      onDriveChanged?.();
    } catch (err) {
      setConfirmError(err instanceof ApiClientError ? err.message : 'Unable to finalize roster.');
    } finally {
      setConfirming(false);
    }
  }

  async function handleDiscardRun() {
    if (!discardTargetId || !effectiveRoleId || discarding) return;
    if (discardReason.trim().length < 5) {
      setDiscardError('Provide a short reason (at least 5 characters).');
      return;
    }
    setDiscarding(true);
    setDiscardError(null);
    try {
      const ws = await portalApi.discardEligibilityRun(
        drive.id,
        effectiveRoleId,
        discardTargetId,
        { reason: discardReason.trim() },
        csrfToken,
      );
      setPreviewTokens((prev) => {
        const next = { ...prev };
        delete next[discardTargetId];
        return next;
      });
      setWorkspace(ws);
      if (activePreview?.run.id === discardTargetId) setActivePreview(null);
      setDiscardTargetId(null);
      setDiscardReason('');
      setNotice({
        tone: 'info',
        title: 'Staged preview discarded',
        body: 'The active approved roster remains unchanged.',
      });
    } catch (err) {
      setDiscardError(err instanceof ApiClientError ? err.message : 'Could not discard preview.');
    } finally {
      setDiscarding(false);
    }
  }

  function openCompare(targetRevNo: number) {
    setCompareTargetRev(targetRevNo);
    setCompareSearch('');
    setComparePage(1);
    setCompareData(null);
    setCompareOpen(true);
    void loadComparison(targetRevNo, '', 1, comparePageSize);
  }

  if (drive.roles.length === 0) {
    return (
      <div className="rounded-lg border border-civic-border-soft bg-white p-8">
        <EmptyState
          title="Add a job role before importing eligibility"
          description="Eligibility rosters are specific to each role. Create at least one role under Roles and JDs first."
        />
      </div>
    );
  }

  const isRestrictedSelfParticipant = Boolean(
    drive.peerDataHiddenForSelfConflict || workspace?.peerDataHiddenForSelfConflict,
  );
  const activeTokenPresent = activePreview
    ? Boolean(previewTokens[activePreview.run.id] ?? activePreview.run.previewToken)
    : false;
  const maxMb = Math.round((workspace?.uploadLimits.maxFileBytes ?? 5 * 1024 * 1024) / (1024 * 1024));
  const selectedRole = drive.roles.find((r) => r.id === effectiveRoleId);
  const actionRequiredRunsCount = (workspace?.stagedRuns ?? []).filter(
    (r) => r.status === 'STAGED_PREVIEW' || r.status === 'REJECTED_ERRORS',
  ).length;
  const showImportsBody = importsExpanded ?? actionRequiredRunsCount > 0;

  return (
    <div className="space-y-4">
      {/* Role Selector & Primary Actions (hides roster revision badges for self-participants) */}
      <section className="rounded-lg border border-civic-border-soft bg-white p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <label
                htmlFor="elig-role-select"
                className="text-xs font-bold uppercase tracking-wide text-civic-subtle-text"
              >
                Active Job Role
              </label>
              <select
                id="elig-role-select"
                value={effectiveRoleId}
                onChange={(e) => {
                  setSelectedRoleId(e.target.value);
                  setActivePreview(null);
                  setRosterPage(1);
                  setRosterSearch('');
                  setRosterStatusFilter('ALL');
                  setImportsExpanded(null);
                  setNotice(null);
                }}
                className="h-9 w-full max-w-full rounded-md border border-civic-border bg-white px-2.5 text-sm font-semibold text-civic-ink sm:w-auto"
              >
                {drive.roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title}
                    {!isRestrictedSelfParticipant && r.activeRosterRevisionNo !== null
                      ? r.activeRosterRevisionNo > 0
                        ? ` (Rev v${r.activeRosterRevisionNo})`
                        : ' (No roster yet)'
                      : ''}
                  </option>
                ))}
              </select>
              {workspace && !isRestrictedSelfParticipant && workspace.activeRosterRevisionNo !== null ? (
                <Badge tone={workspace.activeRosterRevisionNo > 0 ? 'teal' : 'neutral'}>
                  {workspace.activeRosterRevisionNo > 0
                    ? `Active: Rev v${workspace.activeRosterRevisionNo}`
                    : 'No Approved Roster'}
                </Badge>
              ) : null}
            </div>
            {!isRestrictedSelfParticipant ? (
              <p className="text-xs text-civic-muted">
                Role-specific eligibility import (.xlsx, max {maxMb} MB). Finalizing saves a
                versioned record and sends <strong>zero automatic invitations</strong>.
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => void loadWorkspace()}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Refresh
            </Button>
            {workspace?.canManage && !isRestrictedSelfParticipant && selectedRole?.status !== 'CANCELLED' ? (
              <>
                <a
                  href={portalApi.getEligibilityTemplateUrl(drive.id, effectiveRoleId)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-civic-border bg-white px-3 text-xs font-semibold text-civic-ink hover:bg-civic-surface-subtle"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Template (.xlsx)
                </a>
                <Button variant="primary" size="sm" onClick={openUploadModal}>
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  Import Excel
                </Button>
              </>
            ) : null}
          </div>
        </div>
      </section>

      {notice ? (
        <AlertBanner tone={notice.tone} title={notice.title}>
          {notice.body}
        </AlertBanner>
      ) : null}

      {error ? (
        <AlertBanner tone="danger" title="Could not load eligibility">
          {error}
        </AlertBanner>
      ) : null}

      {loading && !workspace ? (
        <div className="rounded-lg border border-civic-border-soft bg-white p-8">
          <LoadingState label="Loading role eligibility..." />
        </div>
      ) : isRestrictedSelfParticipant ? (
        /* Clean restricted card — zero peer counts, zero revision badges, zero history or misleading zeros */
        <section className="rounded-lg border border-status-warning-border bg-status-warning-bg/35 p-6">
          <div className="flex items-start gap-3">
            <Lock className="mt-0.5 h-5 w-5 shrink-0 text-status-warning-fg" aria-hidden="true" />
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-civic-ink">
                Eligibility management restricted while participating
              </h3>
              <p className="text-sm text-civic-ink-secondary">
                Because you are listed as a student candidate in this recruitment drive, peer
                eligibility lists, revision numbers, import runs, history, and management actions
                are hidden to prevent conflicts of interest.
              </p>
              <p className="text-xs text-civic-muted">
                You may still review public drive details and job descriptions on the Overview and
                Roles tabs. Contact the T&amp;P Office if you have a question about your own
                eligibility status.
              </p>
            </div>
          </div>
        </section>
      ) : workspace && workspace.counts ? (
        <>
          {workspace.isReadOnlyCrossDrive ? (
            <AlertBanner tone="info" title="Read-only eligibility view">
              You can review approved eligibility rosters and Eligibility History for this role.
              Internal exclusion records and import actions are restricted to assigned coordinators
              and administrators.
            </AlertBanner>
          ) : null}

          {/* Compact Clickable Status Strip */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <button
              type="button"
              onClick={() => {
                setRosterStatusFilter('ELIGIBLE_APPROVED');
                setRosterPage(1);
              }}
              className="rounded-lg border border-civic-border-soft bg-white p-3 text-left transition hover:border-civic-border"
            >
              <p className="text-[11px] font-bold uppercase tracking-wide text-civic-subtle-text">
                Eligible Approved
              </p>
              <p className="mt-1 text-xl font-bold text-status-success-fg tabular-nums">
                {workspace.counts.eligibleApproved}
              </p>
              {workspace.counts.staleSyncReviewCount > 0 ? (
                <p className="mt-0.5 text-[11px] font-semibold text-status-warning-fg tabular-nums">
                  {workspace.counts.staleSyncReviewCount} needing revalidation
                </p>
              ) : null}
            </button>
            <button
              type="button"
              onClick={() => {
                setRosterStatusFilter('ELIGIBLE_FLAGGED_FOR_REVIEW');
                setRosterPage(1);
              }}
              className="rounded-lg border border-civic-border-soft bg-white p-3 text-left transition hover:border-civic-border"
            >
              <p className="text-[11px] font-bold uppercase tracking-wide text-civic-subtle-text">
                Omitted · Review
              </p>
              <p className="mt-1 text-xl font-bold text-status-warning-fg tabular-nums">
                {workspace.counts.omittedNeedsReview}
              </p>
            </button>
            <button
              type="button"
              onClick={() => {
                setRosterStatusFilter('NEEDS_REVIEW');
                setRosterPage(1);
              }}
              className="rounded-lg border border-civic-border-soft bg-white p-3 text-left transition hover:border-civic-border"
            >
              <p className="text-[11px] font-bold uppercase tracking-wide text-civic-subtle-text">
                Needs Review
              </p>
              <p className="mt-1 text-xl font-bold text-status-info-fg tabular-nums">
                {workspace.counts.needsReview}
              </p>
            </button>
            <button
              type="button"
              onClick={() => {
                setRosterStatusFilter(workspace.canManage ? 'INELIGIBLE_INTERNAL' : 'ALL');
                setRosterPage(1);
              }}
              className="rounded-lg border border-civic-border-soft bg-white p-3 text-left transition hover:border-civic-border"
            >
              <p className="text-[11px] font-bold uppercase tracking-wide text-civic-subtle-text">
                {workspace.canManage ? 'Not Eligible (Internal)' : 'Total Visible'}
              </p>
              <p className="mt-1 text-xl font-bold text-civic-ink tabular-nums">
                {workspace.canManage
                  ? workspace.counts.ineligibleInternal
                  : workspace.totalRosterEntries}
              </p>
            </button>
          </div>

          {/* Active Staged Import Preview (Complete Explicit Impact Before Commit) */}
          {activePreview ? (
            <section className="overflow-hidden rounded-lg border-2 border-civic-sapphire/40 bg-white">
              <div className="space-y-3 border-b border-civic-border-soft bg-civic-surface-subtle p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <FileSpreadsheet
                        className="h-4 w-4 text-civic-sapphire-dark"
                        aria-hidden="true"
                      />
                      <h3 className="text-sm font-bold text-civic-ink">
                        Import Preview —{' '}
                        {activePreview.run.sourceFilename ?? activePreview.run.handoffRunCode}
                      </h3>
                      <Badge
                        tone={
                          activePreview.run.status === 'REJECTED_ERRORS' ||
                          activePreview.selfConflictBlocked
                            ? 'danger'
                            : runStatusTone(activePreview.run.status)
                        }
                      >
                        {HANDOFF_RUN_STATUS_LABELS[activePreview.run.status]}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-civic-muted">
                      Source <span className="font-mono">{activePreview.run.sourceRevision}</span> ·{' '}
                      {ELIGIBILITY_IMPORT_MODE_LABELS[activePreview.run.importMode]} ·{' '}
                      {activePreview.run.metadataTrustLabel} · Prepared{' '}
                      {formatIstDateTime(activePreview.run.asOfUtc)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={portalApi.getEligibilityReportUrl(
                        drive.id,
                        effectiveRoleId,
                        activePreview.run.id,
                      )}
                      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-civic-border bg-white px-2.5 text-xs font-semibold text-civic-ink hover:bg-civic-surface-subtle"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      Validation Report
                    </a>
                    {activePreview.run.status !== 'APPROVED' ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setDiscardTargetId(activePreview.run.id);
                          setDiscardReason('');
                          setDiscardError(null);
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Discard
                      </Button>
                    ) : null}
                    {activePreview.run.status === 'STAGED_PREVIEW' ? (
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={!activePreview.canApprove || !activeTokenPresent || previewLoading}
                        onClick={() => {
                          setConfirmChecked(false);
                          setStaleOverrideChecked(false);
                          setStaleOverrideReason('');
                          setConfirmError(null);
                          setConfirmOpen(true);
                        }}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Approve &amp; Finalize
                      </Button>
                    ) : null}
                  </div>
                </div>

                {/* Server-calculated explicit roster impact summary */}
                <RosterImpactGrid
                  diff={activePreview.run.diff}
                  importMode={activePreview.run.importMode}
                />

                {activePreview.approveBlockers.length > 0 &&
                activePreview.run.status === 'STAGED_PREVIEW' ? (
                  <AlertBanner tone="danger" title="Cannot finalize this preview">
                    <ul className="list-disc pl-4 text-xs">
                      {activePreview.approveBlockers.map((b) => (
                        <li key={b}>{b}</li>
                      ))}
                    </ul>
                  </AlertBanner>
                ) : null}

                {activePreview.run.status === 'STAGED_PREVIEW' && !activeTokenPresent ? (
                  <AlertBanner tone="warning" title="Upload again to confirm">
                    For security, confirmation tokens are cleared when the page reloads. Upload the
                    spreadsheet again to review and finalize.
                  </AlertBanner>
                ) : null}

                {activePreview.run.staleWarning && activePreview.run.staleReasons.length > 0 ? (
                  <AlertBanner tone="warning" title="Older source warning">
                    <ul className="list-disc pl-4 text-xs">
                      {activePreview.run.staleReasons.map((r) => (
                        <li key={r}>{r}</li>
                      ))}
                    </ul>
                  </AlertBanner>
                ) : null}

                {/* Diff Summary Filter Chips */}
                <div className="flex flex-wrap gap-1.5 text-xs">
                  {(
                    [
                      [
                        'all',
                        `All (${activePreview.run.diff.totalRows + activePreview.run.diff.omittedNeedsReviewCount})`,
                      ],
                      ['errors', `Errors (${activePreview.run.diff.blockingErrorCount})`],
                      ['added', `Newly Eligible (${activePreview.run.diff.newlyEligibleCount})`],
                      ['retained', `In File & Retained (${activePreview.run.diff.retainedInFileCount})`],
                      ['omitted', `Omitted · Review (${activePreview.run.diff.omittedNeedsReviewCount})`],
                      ['needs_review', `Needs Review (${activePreview.run.diff.unresolvedCount})`],
                      ['ineligible', `Excluded (${activePreview.run.diff.explicitlyExcludedCount})`],
                    ] as Array<[PreviewFilter, string]>
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setPreviewFilter(key);
                        setPreviewPage(1);
                        void loadPreviewPage(activePreview.run.id, key, previewSearch, 1);
                      }}
                      className={`rounded-full border px-2.5 py-1 font-semibold tabular-nums transition ${
                        previewFilter === key
                          ? 'border-civic-teal bg-civic-teal text-white'
                          : 'border-civic-border bg-white text-civic-ink hover:bg-civic-canvas'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-civic-border-hairline px-4 py-2.5">
                <div className="relative w-full sm:max-w-xs">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-civic-subtle-text"
                    aria-hidden="true"
                  />
                  <Input
                    aria-label="Search preview rows"
                    placeholder="Filter roll number, name, or message"
                    value={previewSearch}
                    onChange={(e) => {
                      const val = e.target.value;
                      setPreviewSearch(val);
                      setPreviewPage(1);
                      void loadPreviewPage(activePreview.run.id, previewFilter, val, 1);
                    }}
                    className="h-8 pl-8 text-xs"
                  />
                </div>
                <p className="text-xs text-civic-subtle-text tabular-nums">
                  {activePreview.run.diff.totalRows} uploaded{' '}
                  {activePreview.run.diff.totalRows === 1 ? 'row' : 'rows'} ·{' '}
                  {activePreview.totalMatchingEntries} matching · Zero auto-emails
                </p>
              </div>

              {previewLoading ? (
                <div className="p-6">
                  <LoadingState label="Filtering preview rows..." />
                </div>
              ) : activePreview.entries.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    title="No rows match this filter"
                    description="Switch filter chips or clear the search box to inspect other rows."
                  />
                </div>
              ) : (
                <>
                  <div className="hidden max-h-[460px] overflow-auto lg:block">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead className="sticky top-0 z-10 bg-civic-surface-subtle shadow-[0_1px_0_0_#E2E8F0]">
                        <tr className="text-[11px] font-bold uppercase tracking-wide text-civic-subtle-text">
                          <th className="px-3 py-2">Row</th>
                          <th className="px-3 py-2">Roll Number</th>
                          <th className="px-3 py-2">Student Match</th>
                          <th className="px-3 py-2">Verdict</th>
                          <th className="px-3 py-2">Validation Result</th>
                          <th className="px-3 py-2">Action / Feedback</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-civic-border-hairline">
                        {activePreview.entries.map((entry) => (
                          <tr key={entry.id} className="align-top hover:bg-civic-surface-subtle/50">
                            <td className="px-3 py-2 font-mono text-civic-subtle-text tabular-nums">
                              {entry.rowNumber}
                            </td>
                            <td className="px-3 py-2 font-mono font-semibold text-civic-ink">
                              {entry.rawRollNumber}
                            </td>
                            <td className="px-3 py-2 text-civic-ink">
                              {entry.matchedFullName ? (
                                <>
                                  <p className="font-medium">{entry.matchedFullName}</p>
                                  <p className="text-[11px] text-civic-subtle-text">
                                    {entry.matchedBranch}
                                  </p>
                                </>
                              ) : (
                                <span className="italic text-civic-subtle-text">
                                  {entry.uploadedFullName
                                    ? `Unmatched (sheet: ${entry.uploadedFullName})`
                                    : 'Unmatched'}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2">
                              <Badge tone="neutral">{HANDOFF_VERDICT_LABELS[entry.verdict]}</Badge>
                            </td>
                            <td className="px-3 py-2">
                              <Badge tone={outcomeTone(entry)}>
                                {VALIDATION_OUTCOME_LABELS[entry.validationOutcome]}
                              </Badge>
                            </td>
                            <td className="px-3 py-2 text-civic-muted">{entry.message}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="divide-y divide-civic-border-hairline lg:hidden">
                    {activePreview.entries.map((entry) => (
                      <div key={entry.id} className="space-y-1.5 p-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-civic-ink">
                            Row {entry.rowNumber} · {entry.rawRollNumber}
                          </span>
                          <Badge tone={outcomeTone(entry)}>
                            {VALIDATION_OUTCOME_LABELS[entry.validationOutcome]}
                          </Badge>
                        </div>
                        {entry.matchedFullName ? (
                          <p className="text-civic-ink">
                            {entry.matchedFullName} ({entry.matchedBranch})
                          </p>
                        ) : entry.uploadedFullName ? (
                          <p className="italic text-civic-subtle-text">
                            Unmatched (sheet: {entry.uploadedFullName})
                          </p>
                        ) : null}
                        <p className="text-civic-muted">{entry.message}</p>
                      </div>
                    ))}
                  </div>

                  <PaginationBar
                    page={previewPage}
                    pageSize={previewPageSize}
                    total={activePreview.totalMatchingEntries}
                    label="preview rows"
                    onPageChange={(np) => {
                      setPreviewPage(np);
                      void loadPreviewPage(activePreview.run.id, previewFilter, previewSearch, np);
                    }}
                    onPageSizeChange={(ns) => {
                      setPreviewPageSize(ns);
                      setPreviewPage(1);
                      void loadPreviewPage(activePreview.run.id, previewFilter, previewSearch, 1, ns);
                    }}
                  />
                </>
              )}
            </section>
          ) : null}

          {/* Current Active Roster List (Sortable, Sticky Header, Paginated) */}
          <section className="overflow-hidden rounded-lg border border-civic-border-soft bg-white">
            <div className="flex flex-col gap-2 border-b border-civic-border-soft px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-sm font-bold text-civic-ink">
                  Current Role Eligibility Roster ({workspace.totalRosterEntries})
                </h3>
                <p className="text-xs text-civic-muted">
                  Omitted students remain flagged for explicit review — never silently rejected.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-full sm:w-48">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-civic-subtle-text"
                    aria-hidden="true"
                  />
                  <Input
                    aria-label="Search roster"
                    placeholder="Roll no. or name"
                    value={rosterSearch}
                    onChange={(e) => {
                      setRosterSearch(e.target.value);
                      setRosterPage(1);
                    }}
                    className="h-8 pl-8 text-xs"
                  />
                </div>
                <select
                  aria-label="Filter roster status"
                  value={rosterStatusFilter}
                  onChange={(e) => {
                    setRosterStatusFilter(e.target.value);
                    setRosterPage(1);
                  }}
                  className="h-8 rounded-md border border-civic-border bg-white px-2 text-xs text-civic-ink"
                >
                  <option value="ALL">All statuses</option>
                  <option value="ELIGIBLE_APPROVED">Eligible (Approved)</option>
                  <option value="STALE_SYNC_PENDING">Needs Revalidation (Flagged)</option>
                  <option value="ELIGIBLE_FLAGGED_FOR_REVIEW">Omitted — Needs Review</option>
                  <option value="NEEDS_REVIEW">Needs Review</option>
                  {workspace.canManage ? (
                    <option value="INELIGIBLE_INTERNAL">Not Eligible (Internal)</option>
                  ) : null}
                </select>
              </div>
            </div>

            {workspace.rosterEntries.length === 0 ? (
              <div className="p-8">
                <EmptyState
                  title="No roster entries yet"
                  description={
                    workspace.canManage
                      ? 'Download the standardized .xlsx template and import your reviewed shortlist to create Revision v1.'
                      : 'An approved eligibility roster has not been published for this role yet.'
                  }
                />
              </div>
            ) : (
              <>
                <div className="hidden max-h-[540px] overflow-auto md:block">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 z-10 bg-civic-surface-subtle shadow-[0_1px_0_0_#E2E8F0]">
                      <tr className="text-[11px] font-bold uppercase tracking-wide text-civic-subtle-text">
                        {(
                          [
                            ['rollNumber', 'Roll Number'],
                            ['fullName', 'Student Name'],
                            ['branch', 'Branch'],
                            ['status', 'Eligibility Status'],
                          ] as Array<[RosterSortField, string]>
                        ).map(([field, heading]) => (
                          <th
                            key={field}
                            className="px-4 py-2"
                            aria-sort={
                              rosterSortBy === field
                                ? rosterSortDir === 'asc'
                                  ? 'ascending'
                                  : 'descending'
                                : 'none'
                            }
                          >
                            <button
                              type="button"
                              onClick={() => toggleSort(field)}
                              className="inline-flex items-center gap-1 hover:text-civic-ink"
                            >
                              <span>{heading}</span>
                              <SortIcon active={rosterSortBy === field} dir={rosterSortDir} />
                            </button>
                          </th>
                        ))}
                        <th className="px-4 py-2">Notes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-civic-border-hairline">
                      {workspace.rosterEntries.map((row) => (
                        <tr key={row.id} className="hover:bg-civic-surface-subtle/50">
                          <td className="px-4 py-2.5 font-mono font-semibold text-civic-ink">
                            {row.rollNumber}
                          </td>
                          <td className="px-4 py-2.5 text-civic-ink">{row.fullName}</td>
                          <td className="px-4 py-2.5 text-civic-muted">{row.branch}</td>
                          <td className="px-4 py-2.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge tone={rosterStatusTone(row.status)}>
                                {ROSTER_ENTRY_STATUS_LABELS[row.status]}
                              </Badge>
                              {row.staleSyncPending && row.status === 'ELIGIBLE_APPROVED' ? (
                                <Badge tone="warning">Needs Revalidation</Badge>
                              ) : null}
                              {row.staleReasonTypes?.map((rt) => (
                                <span
                                  key={rt}
                                  className="rounded border border-status-warning-border bg-status-warning-bg/35 px-1.5 py-0.5 text-[10.5px] font-medium text-status-warning-fg"
                                >
                                  {STALE_REASON_LABELS[rt] ?? rt}
                                </span>
                              ))}
                              {row.hasExistingApplication ? (
                                <Badge tone="teal">Has Application</Badge>
                              ) : null}
                              {row.status === 'INELIGIBLE_INTERNAL' ? (
                                <Lock
                                  className="h-3 w-3 text-civic-subtle-text"
                                  aria-hidden="true"
                                />
                              ) : null}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 text-civic-muted">
                            {formatNoteText(row.flagReason, row.latestRevisionNo)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards with Compact Sort & Top Pagination */}
                <div className="md:hidden">
                  <div className="flex items-center justify-between gap-2 border-b border-civic-border-hairline bg-civic-surface-subtle/40 px-3 py-2 text-[11px]">
                    <span className="font-semibold text-civic-subtle-text">Sort:</span>
                    <select
                      aria-label="Sort roster cards"
                      value={`${rosterSortBy}:${rosterSortDir}`}
                      onChange={(e) => {
                        const [f, d] = e.target.value.split(':') as [RosterSortField, RosterSortDir];
                        setRosterSortBy(f);
                        setRosterSortDir(d);
                        setRosterPage(1);
                      }}
                      className="h-7 rounded border border-civic-border bg-white px-1.5 text-xs text-civic-ink"
                    >
                      <option value="rollNumber:asc">Roll No. (A → Z)</option>
                      <option value="rollNumber:desc">Roll No. (Z → A)</option>
                      <option value="fullName:asc">Name (A → Z)</option>
                      <option value="branch:asc">Branch (A → Z)</option>
                      <option value="status:asc">Status</option>
                    </select>
                  </div>
                  <div className="divide-y divide-civic-border-hairline">
                    {workspace.rosterEntries.map((row) => (
                      <div key={row.id} className="space-y-1 p-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-civic-ink">
                            {row.rollNumber}
                          </span>
                          <div className="flex flex-wrap items-center gap-1">
                            <Badge tone={rosterStatusTone(row.status)}>
                              {ROSTER_ENTRY_STATUS_LABELS[row.status]}
                            </Badge>
                            {row.staleSyncPending && row.status === 'ELIGIBLE_APPROVED' ? (
                              <Badge tone="warning">Needs Revalidation</Badge>
                            ) : null}
                          </div>
                        </div>
                        <p className="text-civic-ink">
                          {row.fullName} · {row.branch}
                        </p>
                        {row.flagReason ? (
                          <p className="text-civic-muted">
                            {formatNoteText(row.flagReason, row.latestRevisionNo)}
                          </p>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>

                <PaginationBar
                  page={rosterPage}
                  pageSize={rosterPageSize}
                  total={workspace.totalRosterEntries}
                  label="students"
                  onPageChange={(np) => setRosterPage(np)}
                  onPageSizeChange={(ns) => {
                    setRosterPageSize(ns);
                    setRosterPage(1);
                  }}
                />
              </>
            )}
          </section>

          {/* Collapsible Recent Imports (Auto-Expanded when Actionable Errors / Staged Previews Exist) */}
          {workspace.canManage && workspace.stagedRuns.length > 0 ? (
            <section className="overflow-hidden rounded-lg border border-civic-border-soft bg-white">
              <button
                type="button"
                aria-expanded={showImportsBody}
                onClick={() => setImportsExpanded(!showImportsBody)}
                className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left hover:bg-civic-surface-subtle/50"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <FileSpreadsheet className="h-3.5 w-3.5 text-civic-sapphire-dark" aria-hidden="true" />
                  <h3 className="text-xs font-bold uppercase tracking-wide text-civic-ink">
                    Recent Imports ({workspace.stagedRuns.length})
                  </h3>
                  {actionRequiredRunsCount > 0 ? (
                    <Badge tone="danger">
                      {actionRequiredRunsCount} needing attention
                    </Badge>
                  ) : null}
                </div>
                {showImportsBody ? (
                  <ChevronUp className="h-4 w-4 text-civic-subtle-text" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-civic-subtle-text" aria-hidden="true" />
                )}
              </button>
              {showImportsBody ? (
                <ul className="divide-y divide-civic-border-hairline border-t border-civic-border-soft px-4 text-xs">
                  {workspace.stagedRuns.slice(0, 8).map((run) => (
                    <li key={run.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                      <div>
                        <p className="font-semibold text-civic-ink">
                          {run.sourceFilename ?? run.handoffRunCode}{' '}
                          <Badge tone={runStatusTone(run.status)}>
                            {HANDOFF_RUN_STATUS_LABELS[run.status]}
                          </Badge>
                        </p>
                        <p className="text-civic-muted tabular-nums">
                          {run.sourceRevision} · {run.metadataTrustLabel} ·{' '}
                          {run.diff.validEligibleCount} eligible · {run.diff.blockingErrorCount}{' '}
                          {run.diff.blockingErrorCount === 1 ? 'error' : 'errors'} ·{' '}
                          {run.stagedByName} · {formatIstDateTime(run.createdAt)}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setPreviewFilter(run.diff.blockingErrorCount > 0 ? 'errors' : 'all');
                          setPreviewSearch('');
                          setPreviewPage(1);
                          void loadPreviewPage(
                            run.id,
                            run.diff.blockingErrorCount > 0 ? 'errors' : 'all',
                            '',
                            1,
                          );
                        }}
                      >
                        Inspect
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}

          {/* Collapsible Eligibility History */}
          <section className="overflow-hidden rounded-lg border border-civic-border-soft bg-white">
            <button
              type="button"
              aria-expanded={historyExpanded}
              onClick={() => setHistoryExpanded((v) => !v)}
              className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left hover:bg-civic-surface-subtle/50"
            >
              <div className="flex flex-wrap items-center gap-2">
                <History className="h-3.5 w-3.5 text-civic-teal-dark" aria-hidden="true" />
                <h3 className="text-xs font-bold uppercase tracking-wide text-civic-ink">
                  Eligibility History ({workspace.revisions.length})
                </h3>
                {workspace.revisions[0] ? (
                  <span className="text-xs font-normal text-civic-subtle-text tabular-nums">
                    Latest: Rev v{workspace.revisions[0].revisionNo} ({workspace.revisions[0].approvedCount}{' '}
                    approved · {formatIstDateTime(workspace.revisions[0].approvedAt)})
                  </span>
                ) : null}
              </div>
              {historyExpanded ? (
                <ChevronUp className="h-4 w-4 text-civic-subtle-text" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4 text-civic-subtle-text" aria-hidden="true" />
              )}
            </button>
            {historyExpanded ? (
              <div className="border-t border-civic-border-soft px-4 py-2">
                {workspace.revisions.length === 0 ? (
                  <p className="py-2 text-xs text-civic-muted">
                    No approved eligibility revisions yet.
                  </p>
                ) : (
                  <ul className="divide-y divide-civic-border-hairline text-xs">
                    {workspace.revisions.map((rev) => (
                      <li
                        key={rev.id}
                        className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                      >
                        <div className="space-y-0.5">
                          <p className="font-semibold text-civic-ink tabular-nums">
                            Revision v{rev.revisionNo}{' '}
                            <Badge tone="teal">{rev.approvedCount} approved</Badge>
                            {rev.addedCount > 0 ? (
                              <span className="ml-1.5 text-status-success-fg">
                                +{rev.addedCount} newly eligible
                              </span>
                            ) : null}
                            {rev.omittedFlaggedCount > 0 ? (
                              <span className="ml-1.5 text-status-warning-fg">
                                {rev.omittedFlaggedCount} omitted for review
                              </span>
                            ) : null}
                          </p>
                          <p className="text-civic-muted">
                            Source: <span className="font-mono">{rev.sourceRevision}</span>
                            {rev.producer
                              ? ` · ${rev.producer === 'PLACED' ? 'Self-reported PlaceD label (unverified)' : 'Manual Excel upload'}`
                              : ''}{' '}
                            · {rev.approvedByName}
                            {rev.approvedByStatus !== 'ACTIVE' ? ' (Inactive)' : ''} ·{' '}
                            {formatIstDateTime(rev.approvedAt)}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => openCompare(rev.revisionNo)}
                        >
                          <GitCompareArrows className="h-3.5 w-3.5" aria-hidden="true" />
                          Compare
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : null}
          </section>
        </>
      ) : null}

      {/* Upload Eligibility Excel Dialog (Streamlined Normal Flow + Honest Advanced Details) */}
      <Dialog open={uploadOpen} onOpenChange={(o) => !staging && setUploadOpen(o)}>
        <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto p-5 sm:p-6">
          <DialogHeader>
            <DialogTitle>Import Eligibility Excel (.xlsx)</DialogTitle>
            <DialogDescription>
              Upload a reviewed shortlist for <strong>{selectedRole?.title}</strong>. Format roll
              numbers as Text (@). Zero invitations are sent during import.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3.5 py-2">
            {stageError ? <AlertBanner tone="danger">{stageError}</AlertBanner> : null}

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                acceptFile(e.dataTransfer.files?.[0] ?? null);
              }}
              className={`rounded-lg border-2 border-dashed p-5 text-center transition ${
                dragActive
                  ? 'border-civic-sapphire bg-sky-50'
                  : 'border-civic-border bg-civic-surface-subtle'
              }`}
            >
              <FileSpreadsheet
                className="mx-auto h-7 w-7 text-civic-sapphire-dark"
                aria-hidden="true"
              />
              <p className="mt-2 text-xs font-semibold text-civic-ink">
                {selectedFile
                  ? `${selectedFile.name} (${formatDocumentBytes(selectedFile.size)})`
                  : 'Drag and drop your .xlsx file here, or choose from your device'}
              </p>
              <p className="mt-0.5 text-[11px] text-civic-subtle-text">
                .xlsx only · max {maxMb} MB · formulas &amp; numeric roll numbers rejected
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="sr-only"
                onChange={(e) => acceptFile(e.target.files?.[0] ?? null)}
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="mt-3"
                onClick={() => fileInputRef.current?.click()}
              >
                Choose .xlsx File
              </Button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <FormField id="elig-src-rev" label="Source Label" required>
                <Input
                  id="elig-src-rev"
                  value={sourceRevision}
                  onChange={(e) => setSourceRevision(e.target.value)}
                  placeholder="2026-27-AllDB-r1"
                />
              </FormField>
              <FormField id="elig-prep-dt" label="Prepared At (IST, optional)">
                <Input
                  id="elig-prep-dt"
                  type="datetime-local"
                  value={preparedAtIst}
                  onChange={(e) => setPreparedAtIst(e.target.value)}
                />
              </FormField>
            </div>

            <FormField id="elig-mode" label="Import Method" required>
              <select
                id="elig-mode"
                value={importMode}
                onChange={(e) => setImportMode(e.target.value as 'AUTO' | EligibilityImportMode)}
                className="h-9 w-full rounded-md border border-civic-border bg-white px-2.5 text-sm text-civic-ink"
              >
                <option value="AUTO">
                  Use workbook metadata (default: Full Replacement if unspecified)
                </option>
                <option value="FULL_REPLACEMENT">
                  Full Replacement — flag omitted students for review (never auto-reject)
                </option>
                <option value="INCREMENTAL">
                  Incremental Update — keep unlisted approved students eligible
                </option>
              </select>
            </FormField>

            <button
              type="button"
              onClick={() => setShowAdvancedMeta((v) => !v)}
              className="text-xs font-semibold text-civic-sapphire-dark hover:underline"
            >
              {showAdvancedMeta
                ? 'Hide advanced source details'
                : 'Advanced source details (optional)'}
            </button>

            {showAdvancedMeta ? (
              <div className="space-y-2.5 rounded-md border border-civic-border-soft bg-civic-surface-subtle p-3">
                <p className="text-[11px] text-civic-muted">
                  Manually entered source metadata is self-reported and does{' '}
                  <strong>not</strong> verify an authenticated or officially approved PlaceD
                  handoff.
                </p>
                <div className="grid gap-3 sm:grid-cols-3">
                  <FormField id="elig-prod" label="Declared Source">
                    <select
                      id="elig-prod"
                      value={producer}
                      onChange={(e) => setProducer(e.target.value as HandoffProducer)}
                      className="h-9 w-full rounded-md border border-civic-border bg-white px-2 text-xs text-civic-ink"
                    >
                      <option value="MANUAL_EXCEL">Manual Excel</option>
                      <option value="PLACED">PlaceD (self-reported)</option>
                    </select>
                  </FormField>
                  <FormField id="elig-pol" label="Policy Reference">
                    <Input
                      id="elig-pol"
                      value={policyRevision}
                      onChange={(e) => setPolicyRevision(e.target.value)}
                      placeholder="PLACED-2026.1"
                    />
                  </FormField>
                  <FormField id="elig-reg" label="Register Rev #">
                    <Input
                      id="elig-reg"
                      type="number"
                      min={0}
                      value={academicRegisterRev}
                      onChange={(e) => setAcademicRegisterRev(e.target.value)}
                      placeholder="1"
                    />
                  </FormField>
                </div>
              </div>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="secondary" disabled={staging} onClick={() => setUploadOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={staging}
              disabled={!selectedFile || staging}
              onClick={() => void handleStageSubmit()}
            >
              {staging ? 'Validating...' : 'Validate & Preview'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Finalization Confirmation Dialog (Identical Server-Calculated Roster Impact) */}
      <Dialog open={confirmOpen} onOpenChange={(o) => !confirming && setConfirmOpen(o)}>
        <DialogContent className="max-w-2xl p-5 sm:p-6">
          {activePreview ? (
            <>
              <DialogHeader>
                <DialogTitle>Finalize Eligibility Revision</DialogTitle>
                <DialogDescription>
                  Creates Eligibility Revision v{activePreview.currentRosterRevisionNo + 1} for{' '}
                  <strong>{selectedRole?.title}</strong> ({activePreview.run.metadataTrustLabel}).
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3 py-2 text-xs">
                {confirmError ? <AlertBanner tone="danger">{confirmError}</AlertBanner> : null}
                <RosterImpactGrid
                  diff={activePreview.run.diff}
                  importMode={activePreview.run.importMode}
                  compact
                />
                {activePreview.run.staleWarning ? (
                  <div className="space-y-2 rounded-md border border-status-warning-border bg-status-warning-bg/35 p-3">
                    <label className="flex items-start gap-2 text-civic-ink">
                      <Checkbox
                        checked={staleOverrideChecked}
                        onCheckedChange={(v) => setStaleOverrideChecked(v === true)}
                        className="mt-0.5"
                      />
                      <span className="font-semibold">
                        <AlertTriangle
                          className="mr-1 inline h-3.5 w-3.5 text-status-warning-fg"
                          aria-hidden="true"
                        />
                        Proceed despite older source warning (does not bypass mandatory freshness or
                        authorization checks)
                      </span>
                    </label>
                    <Textarea
                      rows={2}
                      value={staleOverrideReason}
                      onChange={(e) => setStaleOverrideReason(e.target.value)}
                      placeholder="Explain why approving this older snapshot is authorized (min 10 characters)."
                    />
                  </div>
                ) : null}
                <label className="flex items-start gap-2 text-civic-ink">
                  <Checkbox
                    checked={confirmChecked}
                    onCheckedChange={(v) => setConfirmChecked(v === true)}
                    className="mt-0.5"
                  />
                  <span>
                    I reviewed the complete preview. Finalizing saves an immutable Eligibility
                    History revision, preserves existing applications, and sends zero automatic
                    student invitations.
                  </span>
                </label>
              </div>
              <DialogFooter>
                <Button
                  variant="secondary"
                  disabled={confirming}
                  onClick={() => setConfirmOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  loading={confirming}
                  disabled={confirming}
                  onClick={() => void handleConfirmFinalize()}
                >
                  Confirm &amp; Finalize
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Discard Preview Dialog */}
      <Dialog
        open={Boolean(discardTargetId)}
        onOpenChange={(o) => !o && !discarding && setDiscardTargetId(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Discard Staged Preview</DialogTitle>
            <DialogDescription>
              Marks this staged import as superseded without affecting the active approved roster.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            {discardError ? <AlertBanner tone="danger">{discardError}</AlertBanner> : null}
            <FormField id="elig-disc-rsn" label="Reason" required>
              <Textarea
                id="elig-disc-rsn"
                rows={2}
                value={discardReason}
                onChange={(e) => setDiscardReason(e.target.value)}
                placeholder="For example, uploading a corrected spreadsheet."
              />
            </FormField>
          </div>
          <DialogFooter>
            <Button
              variant="secondary"
              disabled={discarding}
              onClick={() => setDiscardTargetId(null)}
            >
              Keep Preview
            </Button>
            <Button
              variant="destructive"
              loading={discarding}
              onClick={() => void handleDiscardRun()}
            >
              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
              Discard Preview
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Set-Exact Revision Comparison Dialog (Explicit Buckets + Search + Pagination) */}
      <Dialog open={compareOpen} onOpenChange={(o) => !o && setCompareOpen(false)}>
        <DialogContent className="max-h-[88vh] max-w-4xl overflow-y-auto p-5 sm:p-6">
          <DialogHeader>
            <DialogTitle>
              Eligibility Comparison{' '}
              {compareData
                ? compareData.baseRevisionNo
                  ? `— Rev v${compareData.baseRevisionNo} → Rev v${compareData.targetRevisionNo}`
                  : `— Initial Rev v${compareData.targetRevisionNo}`
                : ''}
            </DialogTitle>
            <DialogDescription>
              Exact roll-number comparison separating newly eligible students, omitted students
              flagged for review, explicit exclusions, and held reviews.
            </DialogDescription>
          </DialogHeader>
          {compareLoading && !compareData ? (
            <LoadingState label="Computing exact roll-number comparison..." />
          ) : compareData ? (
            <div className="space-y-4 text-xs">
              <div className="grid gap-2 tabular-nums sm:grid-cols-2 lg:grid-cols-5">
                <div className="rounded border border-status-success-border bg-status-success-bg/35 p-2.5">
                  <p className="font-bold text-status-success-fg">
                    Newly Eligible (+{compareData.addedRolls.length})
                  </p>
                  <p className="mt-1 max-h-20 overflow-y-auto break-words font-mono text-[11px] text-civic-ink">
                    {compareData.addedRolls.length > 0
                      ? compareData.addedRolls.join(', ')
                      : 'None'}
                  </p>
                </div>
                {compareData.internalClassificationsRedacted ? (
                  <div className="rounded border border-civic-border-soft bg-civic-surface-subtle p-2.5 sm:col-span-3">
                    <p className="font-bold text-civic-ink">
                      Left Approved Set ({compareData.removedFromSetRolls.length})
                    </p>
                    <p className="mt-0.5 text-[11px] text-civic-muted">
                      Internal exclusion/review classifications are restricted to assigned coordinators and administrators.
                    </p>
                    <p className="mt-1 max-h-20 overflow-y-auto break-words font-mono text-[11px] text-civic-ink">
                      {compareData.removedFromSetRolls.length > 0
                        ? compareData.removedFromSetRolls.join(', ')
                        : 'None'}
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="rounded border border-status-warning-border bg-status-warning-bg/35 p-2.5">
                      <p className="font-bold text-status-warning-fg">
                        Omitted · Review ({compareData.omittedFlaggedRolls.length})
                      </p>
                      <p className="mt-1 max-h-20 overflow-y-auto break-words font-mono text-[11px] text-civic-ink">
                        {compareData.omittedFlaggedRolls.length > 0
                          ? compareData.omittedFlaggedRolls.join(', ')
                          : 'None'}
                      </p>
                    </div>
                    <div className="rounded border border-status-danger-border/70 bg-status-danger-bg/25 p-2.5">
                      <p className="font-bold text-status-danger-fg">
                        Explicitly Excluded ({compareData.explicitlyExcludedRolls.length})
                      </p>
                      <p className="mt-1 max-h-20 overflow-y-auto break-words font-mono text-[11px] text-civic-ink">
                        {compareData.explicitlyExcludedRolls.length > 0
                          ? compareData.explicitlyExcludedRolls.join(', ')
                          : 'None'}
                      </p>
                    </div>
                    <div className="rounded border border-civic-border bg-sky-50/60 p-2.5">
                      <p className="font-bold text-status-info-fg">
                        Held for Review ({compareData.heldForReviewRolls.length})
                      </p>
                      <p className="mt-1 max-h-20 overflow-y-auto break-words font-mono text-[11px] text-civic-ink">
                        {compareData.heldForReviewRolls.length > 0
                          ? compareData.heldForReviewRolls.join(', ')
                          : 'None'}
                      </p>
                    </div>
                  </>
                )}
                <div className="rounded border border-civic-border-soft bg-civic-surface-subtle p-2.5">
                  <p className="font-bold text-civic-ink">Unchanged</p>
                  <p className="mt-1 text-base font-bold text-civic-ink">
                    {compareData.unchangedCount}
                  </p>
                </div>
              </div>

              <div className="overflow-hidden rounded border border-civic-border-hairline">
                <div className="flex items-center justify-between gap-2 border-b border-civic-border-hairline bg-white px-3 py-2">
                  <div className="relative w-full max-w-xs">
                    <Search
                      className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-civic-subtle-text"
                      aria-hidden="true"
                    />
                    <Input
                      aria-label="Search comparison members"
                      placeholder="Filter roll number, name, or branch"
                      value={compareSearch}
                      onChange={(e) => {
                        const val = e.target.value;
                        setCompareSearch(val);
                        setComparePage(1);
                        if (compareTargetRev !== null) {
                          void loadComparison(compareTargetRev, val, 1, comparePageSize);
                        }
                      }}
                      className="h-8 pl-8 text-xs"
                    />
                  </div>
                </div>
                <div className="max-h-64 overflow-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 bg-civic-surface-subtle shadow-[0_1px_0_0_#E2E8F0]">
                      <tr className="text-[11px] font-bold uppercase text-civic-subtle-text">
                        <th className="px-3 py-1.5">Roll Number</th>
                        <th className="px-3 py-1.5">Full Name</th>
                        <th className="px-3 py-1.5">Branch</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-civic-border-hairline">
                      {compareData.targetMembers.map((m) => (
                        <tr key={m.rollNumber}>
                          <td className="px-3 py-1.5 font-mono font-semibold text-civic-ink">
                            {m.rollNumber}
                          </td>
                          <td className="px-3 py-1.5 text-civic-ink">{m.fullName}</td>
                          <td className="px-3 py-1.5 text-civic-muted">{m.branch}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <PaginationBar
                  page={comparePage}
                  pageSize={comparePageSize}
                  total={compareData.totalTargetMembers}
                  label="members"
                  onPageChange={(np) => {
                    setComparePage(np);
                    if (compareTargetRev !== null) {
                      void loadComparison(compareTargetRev, compareSearch, np, comparePageSize);
                    }
                  }}
                  onPageSizeChange={(ns) => {
                    setComparePageSize(ns);
                    setComparePage(1);
                    if (compareTargetRev !== null) {
                      void loadComparison(compareTargetRev, compareSearch, 1, ns);
                    }
                  }}
                />
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="secondary" onClick={() => setCompareOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
