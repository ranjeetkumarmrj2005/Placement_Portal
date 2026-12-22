import {
  REGISTER_SYNC_BATCH_STATUS_LABELS,
  REGISTER_SYNC_OUTCOME_LABELS,
  convertIstInputToUtcIso,
  type RegisterSyncEntryView,
  type RegisterSyncPreviewFilter,
  type RegisterSyncPreviewView,
  type RegisterSyncSortField,
  type RegisterSyncSummaryCounts,
  type RegisterSyncWorkspaceView,
  type SessionResponse,
} from '@placemd/contracts';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  FileSpreadsheet,
  History,
  Info,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSignOut } from '../components/auth/use-sign-out.js';
import {
  ADMIN_NAV,
  formatIstDateTime,
  handleAdminNav,
} from '../components/drives/drive-display.js';
import { formatDocumentBytes } from '../components/drives/drive-display.js';
import { PortalShell } from '../components/layout/portal-shell.js';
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
import { EmptyState, LoadingState, UnavailableState } from '../components/ui/states.js';
import { ApiClientError, portalApi, StaleAuthResponseError } from '../lib/api.js';
import { getClientAuthEpoch } from '../lib/auth-sync.js';

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;

function batchTone(status: string): 'success' | 'danger' | 'info' | 'neutral' {
  if (status === 'CONFIRMED') return 'success';
  if (status === 'REJECTED') return 'danger';
  if (status === 'STAGED_PREVIEW') return 'info';
  return 'neutral';
}

function outcomeTone(entry: RegisterSyncEntryView): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  if (entry.isBlocking) return 'danger';
  if (entry.validationOutcome === 'MATCHED_CHANGED') {
    return entry.affectedRolesCount > 0 ? 'warning' : 'info';
  }
  return 'success';
}

function SortIcon({ active, dir }: { active: boolean; dir: 'asc' | 'desc' }) {
  if (!active) return <ArrowUpDown className="h-3 w-3 opacity-45" aria-hidden="true" />;
  return dir === 'asc' ? (
    <ArrowUp className="h-3 w-3 text-civic-teal-dark" aria-hidden="true" />
  ) : (
    <ArrowDown className="h-3 w-3 text-civic-teal-dark" aria-hidden="true" />
  );
}

/**
 * Shared server-calculated summary grid rendered identically in the preview pane
 * and the Confirm & Apply dialog.
 */
function SyncImpactGrid({
  counts,
  compact = false,
}: {
  counts: RegisterSyncSummaryCounts;
  compact?: boolean;
}) {
  const cards = [
    { label: 'Uploaded Rows', value: counts.totalRows, sub: `${counts.matchedStudents} matched`, cls: 'text-civic-ink', box: 'border-civic-border-soft bg-white' },
    { label: 'Changed Records', value: counts.changedStudents, sub: `${counts.totalFieldChanges} field ${counts.totalFieldChanges === 1 ? 'edit' : 'edits'}`, cls: 'text-status-info-fg', box: 'border-civic-sapphire/35 bg-sky-50/40' },
    { label: 'Unchanged', value: counts.unchangedStudents, sub: 'Blanks keep existing', cls: 'text-civic-ink', box: 'border-civic-border-soft bg-white' },
    { label: 'Omitted (Untouched)', value: counts.omittedUntouchedCount, sub: 'Never deleted or altered', cls: 'text-civic-ink', box: 'border-civic-border-soft bg-white' },
    { label: 'Blocking Errors', value: counts.blockingErrorCount, sub: `${counts.conflictCount} corr. ${counts.conflictCount === 1 ? 'conflict' : 'conflicts'}`, cls: counts.blockingErrorCount > 0 ? 'text-status-danger-fg' : 'text-civic-ink', box: counts.blockingErrorCount > 0 ? 'border-status-danger-border bg-status-danger-bg/30' : 'border-civic-border-soft bg-white' },
    { label: 'Affected Drives', value: counts.affectedDrivesCount, sub: `${counts.affectedRolesCount} ${counts.affectedRolesCount === 1 ? 'role' : 'roles'} · ${counts.affectedStudentsWithActiveDrives} ${counts.affectedStudentsWithActiveDrives === 1 ? 'student' : 'students'}`, cls: counts.affectedDrivesCount > 0 ? 'text-status-warning-fg' : 'text-civic-ink', box: counts.affectedDrivesCount > 0 ? 'border-status-warning-border bg-status-warning-bg/30' : 'border-civic-border-soft bg-white' },
  ];
  return (
    <div className={compact ? 'grid grid-cols-2 gap-2 text-xs tabular-nums sm:grid-cols-3' : 'grid grid-cols-2 gap-2 text-xs tabular-nums sm:grid-cols-3 lg:grid-cols-6'}>
      {cards.map((c) => (
        <div key={c.label} className={`rounded-md border p-2.5 ${c.box}`}>
          <p className="text-[10.5px] font-bold uppercase tracking-wide text-civic-subtle-text">
            {c.label}
          </p>
          <p className={`mt-1 text-base font-bold ${c.cls}`}>{c.value}</p>
          <p className="mt-0.5 text-[10px] text-civic-subtle-text">{c.sub}</p>
        </div>
      ))}
    </div>
  );
}

function PaginationBar({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (next: number) => void;
  onPageSizeChange: (next: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-civic-border-hairline bg-civic-surface-subtle/50 px-3 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-2 text-civic-subtle-text tabular-nums">
        <span>
          Showing <strong className="text-civic-ink">{start}–{end}</strong> of{' '}
          <strong className="text-civic-ink">{total}</strong> rows
        </span>
        <label className="inline-flex items-center gap-1">
          <span>Rows:</span>
          <select
            aria-label="Rows per page"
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
      </div>
      <div className="flex items-center gap-1">
        <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => onPageChange(1)}>First</Button>
        <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>Prev</Button>
        <span className="px-2 text-[11.5px] font-semibold text-civic-ink tabular-nums">
          {page} / {totalPages}
        </span>
        <Button size="sm" variant="secondary" disabled={page >= totalPages} onClick={() => onPageChange(page + 1)}>Next</Button>
        <Button size="sm" variant="secondary" disabled={page >= totalPages} onClick={() => onPageChange(totalPages)}>Last</Button>
      </div>
    </div>
  );
}

export function AdminRegisterSyncPage() {
  const [session, setSession] = useState<SessionResponse | null>(null);
  const [workspace, setWorkspace] = useState<RegisterSyncWorkspaceView | null>(null);
  const [selectedSeasonId, setSelectedSeasonId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    tone: 'success' | 'info' | 'warning' | 'danger';
    title: string;
    body: string;
  } | null>(null);

  // Upload dialog state
  const [uploadOpen, setUploadOpen] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [sourceRevision, setSourceRevision] = useState('');
  const [preparedAtIst, setPreparedAtIst] = useState('');
  const [academicRegisterRev, setAcademicRegisterRev] = useState('');
  const [staging, setStaging] = useState(false);
  const [stageError, setStageError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Active preview + in-memory one-time confirmation tokens
  const [activePreview, setActivePreview] = useState<RegisterSyncPreviewView | null>(null);
  const [previewTokens, setPreviewTokens] = useState<Record<string, string>>({});
  const [previewFilter, setPreviewFilter] = useState<RegisterSyncPreviewFilter>('all');
  const [previewSearch, setPreviewSearch] = useState('');
  const [previewSortBy, setPreviewSortBy] = useState<RegisterSyncSortField>('rowNumber');
  const [previewSortDir, setPreviewSortDir] = useState<'asc' | 'desc'>('asc');
  const [previewPage, setPreviewPage] = useState(1);
  const [previewPageSize, setPreviewPageSize] = useState(25);
  const [previewLoading, setPreviewLoading] = useState(false);

  // History collapsible
  const [historyExpanded, setHistoryExpanded] = useState<boolean | null>(null);

  // Confirm & Cancel dialogs
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmAck, setConfirmAck] = useState(false);
  const [staleOverrideAck, setStaleOverrideAck] = useState(false);
  const [staleOverrideReason, setStaleOverrideReason] = useState('');
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [cancelTargetId, setCancelTargetId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const reqSeqRef = useRef(0);
  const previewReqSeqRef = useRef(0);

  const loadWorkspace = useCallback(async (seasonIdOverride?: string) => {
    const startEpoch = getClientAuthEpoch();
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setLoadError(null);
    try {
      const s = await portalApi.getSession();
      if (seq !== reqSeqRef.current || getClientAuthEpoch() !== startEpoch) return;
      setSession(s);
      if (s.activeRoleContext !== 'ADMIN') {
        setLoadError('Bulk Academic Register Sync requires an active Administrator session.');
        return;
      }
      const ws = await portalApi.getRegisterSyncWorkspace(seasonIdOverride || undefined);
      if (seq !== reqSeqRef.current || getClientAuthEpoch() !== startEpoch) return;
      setWorkspace(ws);
      if (ws.selectedSeason) setSelectedSeasonId(ws.selectedSeason.id);
    } catch (err) {
      if (seq !== reqSeqRef.current || err instanceof StaleAuthResponseError) return;
      setLoadError(
        err instanceof ApiClientError ? err.message : 'Unable to load Academic Register Sync.',
      );
    } finally {
      if (seq === reqSeqRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) void loadWorkspace();
    });
    return () => {
      active = false;
    };
  }, [loadWorkspace]);

  const { signOutState, startSignOut, retrySignOut } = useSignOut({
    csrfToken: session?.csrfToken,
    activeSession: session
      ? { userId: session.user.id, activeRoleContext: session.activeRoleContext }
      : null,
    onSessionCleared: () => {
      reqSeqRef.current += 1;
      previewReqSeqRef.current += 1;
      setSession(null);
      setWorkspace(null);
      setActivePreview(null);
      setPreviewTokens({});
    },
  });

  const loadPreviewPage = useCallback(
    async (
      batchId: string,
      opts: {
        filter?: RegisterSyncPreviewFilter;
        search?: string;
        sortBy?: RegisterSyncSortField;
        sortDir?: 'asc' | 'desc';
        page?: number;
        pageSize?: number;
      } = {},
    ) => {
      const startEpoch = getClientAuthEpoch();
      const seq = ++previewReqSeqRef.current;
      setPreviewLoading(true);
      try {
        const next = await portalApi.getRegisterSyncPreview(batchId, {
          filter: opts.filter ?? previewFilter,
          search: (opts.search ?? previewSearch).trim() || undefined,
          sortBy: opts.sortBy ?? previewSortBy,
          sortDir: opts.sortDir ?? previewSortDir,
          page: opts.page ?? previewPage,
          pageSize: opts.pageSize ?? previewPageSize,
        });
        if (seq !== previewReqSeqRef.current || getClientAuthEpoch() !== startEpoch) return;
        setActivePreview(next);
      } catch (err) {
        if (seq !== previewReqSeqRef.current || err instanceof StaleAuthResponseError) return;
        setNotice({
          tone: 'danger',
          title: 'Could not load batch preview',
          body: err instanceof ApiClientError ? err.message : 'Please refresh and try again.',
        });
      } finally {
        if (seq === previewReqSeqRef.current) setPreviewLoading(false);
      }
    },
    [previewFilter, previewPage, previewPageSize, previewSearch, previewSortBy, previewSortDir],
  );

  function openUploadModal() {
    const rev = (workspace?.selectedSeason?.maxRegisterRevision ?? 0) + 1;
    const seasonCode = workspace?.selectedSeason?.code ?? '2026-27';
    setSelectedFile(null);
    setSourceRevision(`Academic-${seasonCode}-r${rev}`);
    setPreparedAtIst('');
    setAcademicRegisterRev('');
    setStageError(null);
    setUploadOpen(true);
  }

  function acceptFile(file: File | null) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.xlsx')) {
      setStageError('Only .xlsx workbooks are accepted. Save .xls, .xlsm, or .csv files as .xlsx first.');
      setSelectedFile(null);
      return;
    }
    const maxBytes = workspace?.uploadLimits.maxFileBytes ?? 5 * 1024 * 1024;
    if (file.size > maxBytes) {
      setStageError(`Workbook exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB upload limit.`);
      setSelectedFile(null);
      return;
    }
    setStageError(null);
    setSelectedFile(file);
  }

  async function handleStageSubmit() {
    if (!session || !workspace?.selectedSeason || !selectedFile || staging) return;
    if (sourceRevision.trim().length < 2) {
      setStageError('Enter a source revision label (for example, Academic-2026-27-r1).');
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
      const preview = await portalApi.stageRegisterSyncBatch(
        {
          seasonId: workspace.selectedSeason.id,
          originalFilename: selectedFile.name,
          sourceRevision: sourceRevision.trim(),
          academicRegisterRev: academicRegisterRev.trim()
            ? Number.parseInt(academicRegisterRev, 10)
            : null,
          preparedAtUtc,
        },
        selectedFile,
        session.csrfToken,
      );
      if (preview.batch.previewToken) {
        const tok = preview.batch.previewToken;
        setPreviewTokens((prev) => ({ ...prev, [preview.batch.id]: tok }));
      }
      const nextFilter: RegisterSyncPreviewFilter =
        preview.batch.counts.blockingErrorCount > 0 ? 'errors' : 'all';
      setActivePreview(preview);
      setPreviewFilter(nextFilter);
      setPreviewSearch('');
      setPreviewSortBy('rowNumber');
      setPreviewSortDir('asc');
      setPreviewPage(1);
      setUploadOpen(false);
      await loadWorkspace(workspace.selectedSeason.id);

      if (preview.batch.status === 'REJECTED') {
        setNotice({
          tone: 'danger',
          title: `Sync blocked (${preview.batch.counts.blockingErrorCount} ${preview.batch.counts.blockingErrorCount === 1 ? 'issue' : 'issues'})`,
          body: 'Review the flagged rows or download the validation report (.xlsx). No verified records, rosters, or notifications were changed.',
        });
      } else if (preview.batch.counts.changedStudents === 0) {
        setNotice({
          tone: 'info',
          title: 'No academic record changes detected',
          body: 'All matched records already match the uploaded values (blank cells keep existing values).',
        });
      } else {
        setNotice({
          tone: 'info',
          title: 'Preview ready — review before applying',
          body: 'Verify every before-and-after change and affected recruitment drive below. Applying updates sends zero student emails and never auto-rejects students.',
        });
      }
    } catch (err) {
      setStageError(err instanceof ApiClientError ? err.message : 'Unable to validate workbook.');
    } finally {
      setStaging(false);
    }
  }

  async function handleConfirmApply() {
    if (!session || !activePreview || confirming) return;
    const token = previewTokens[activePreview.batch.id] ?? activePreview.batch.previewToken;
    if (!token) {
      setConfirmError('Upload this workbook again in the current session to confirm.');
      return;
    }
    if (!confirmAck) {
      setConfirmError('Confirm that you reviewed all changes and affected drives.');
      return;
    }
    const requiresStaleOverride = Boolean(
      activePreview.batch.staleWarning || activePreview.batch.externalSourceRegressed,
    );
    if (
      requiresStaleOverride &&
      (!staleOverrideAck || staleOverrideReason.trim().length < 10)
    ) {
      setConfirmError(
        'Acknowledge the stale-source warning separately and provide a reason (at least 10 characters).',
      );
      return;
    }
    setConfirming(true);
    setConfirmError(null);
    try {
      const res = await portalApi.confirmRegisterSyncBatch(
        activePreview.batch.id,
        {
          seasonId: activePreview.batch.seasonId,
          expectedBaseRevision: activePreview.batch.expectedBaseRevision,
          previewToken: token,
          fileSha256: activePreview.batch.fileSha256,
          confirmReviewed: true,
          allowStaleOverride: requiresStaleOverride ? staleOverrideAck : false,
          staleOverrideReason: requiresStaleOverride ? staleOverrideReason.trim() : null,
        },
        session.csrfToken,
      );
      previewReqSeqRef.current += 1;
      setPreviewTokens((prev) => {
        const next = { ...prev };
        delete next[activePreview.batch.id];
        return next;
      });
      setWorkspace(res.workspace);
      setActivePreview(null);
      setConfirmOpen(false);
      setStaleOverrideAck(false);
      setStaleOverrideReason('');
      const appliedBatch = res.batch;
      setNotice({
        tone: 'success',
        title: appliedBatch
          ? `Academic Register Sync ${appliedBatch.batchCode} applied`
          : 'Academic Register Sync applied',
        body: res.idempotentReplay
          ? 'This batch was already applied earlier.'
          : `${appliedBatch?.counts.changedStudents ?? 0} student ${(appliedBatch?.counts.changedStudents ?? 0) === 1 ? 'record' : 'records'} updated; ${appliedBatch?.counts.affectedDrivesCount ?? 0} active ${(appliedBatch?.counts.affectedDrivesCount ?? 0) === 1 ? 'drive' : 'drives'} flagged for review. Registration receipts, applications, resumes, verified offers, and PlaceD outputs remain intact. Zero emails sent.`,
      });
    } catch (err) {
      setConfirmError(err instanceof ApiClientError ? err.message : 'Unable to apply register sync.');
    } finally {
      setConfirming(false);
    }
  }

  async function handleCancelBatch() {
    if (!session || !cancelTargetId || cancelling) return;
    if (cancelReason.trim().length < 5) {
      setCancelError('Provide a short reason (at least 5 characters).');
      return;
    }
    setCancelling(true);
    setCancelError(null);
    try {
      const ws = await portalApi.cancelRegisterSyncBatch(
        cancelTargetId,
        { reason: cancelReason.trim() },
        session.csrfToken,
      );
      setPreviewTokens((prev) => {
        const next = { ...prev };
        delete next[cancelTargetId];
        return next;
      });
      setWorkspace(ws);
      if (activePreview?.batch.id === cancelTargetId) setActivePreview(null);
      setCancelTargetId(null);
      setCancelReason('');
      setNotice({
        tone: 'info',
        title: 'Staged batch cancelled',
        body: 'Verified academic records remain unchanged.',
      });
    } catch (err) {
      setCancelError(err instanceof ApiClientError ? err.message : 'Could not cancel batch.');
    } finally {
      setCancelling(false);
    }
  }

  function toggleSort(field: RegisterSyncSortField) {
    if (!activePreview) return;
    const nextDir: 'asc' | 'desc' =
      previewSortBy === field ? (previewSortDir === 'asc' ? 'desc' : 'asc') : 'asc';
    setPreviewSortBy(field);
    setPreviewSortDir(nextDir);
    setPreviewPage(1);
    void loadPreviewPage(activePreview.batch.id, {
      sortBy: field,
      sortDir: nextDir,
      page: 1,
    });
  }

  const maxMb = Math.round((workspace?.uploadLimits.maxFileBytes ?? 5 * 1024 * 1024) / (1024 * 1024));
  const selectedSeason = workspace?.selectedSeason ?? null;
  const activeTokenPresent = activePreview
    ? Boolean(previewTokens[activePreview.batch.id] ?? activePreview.batch.previewToken)
    : false;
  const openBatchesCount = (workspace?.batches ?? []).filter(
    (b) => b.status === 'STAGED_PREVIEW' || b.status === 'REJECTED',
  ).length;
  const showHistory = historyExpanded ?? (activePreview === null && (workspace?.batches.length ?? 0) > 0);
  const currentStep = !activePreview ? 1 : activePreview.batch.status === 'CONFIRMED' ? 4 : 3;

  return (
    <PortalShell
      role="admin"
      roleLabel="Administrator"
      userName={session?.user.fullName ?? 'Administrator'}
      userSubtitle={session?.user.institutionalEmail ?? 'Authorized Reviewer'}
      navItems={ADMIN_NAV}
      activeNavId="register-sync"
      onSelectNav={handleAdminNav}
      onSignOut={session ? () => void startSignOut() : undefined}
      signOutState={signOutState}
      onRetrySignOut={() => void retrySignOut()}
      pageTitle="Academic Register Sync"
      pageSubtitle="Bulk-update verified academic records safely without overwriting open corrections, snapshots, or PlaceD outputs"
      headerActions={
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => void loadWorkspace(selectedSeasonId || undefined)}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </Button>
          {selectedSeason ? (
            <>
              <a
                href={portalApi.getRegisterSyncTemplateUrl(selectedSeason.id)}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-civic-border bg-white px-3 text-xs font-semibold text-civic-ink hover:bg-civic-surface-subtle"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Template (.xlsx)
              </a>
              <Button variant="primary" size="sm" onClick={openUploadModal}>
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                Upload Workbook
              </Button>
            </>
          ) : null}
        </div>
      }
    >
      {loading && !workspace && !loadError ? (
        <div className="rounded-lg border border-civic-border-soft bg-white p-8">
          <LoadingState label="Loading academic register workspace..." />
        </div>
      ) : loadError ? (
        <div className="rounded-lg border border-civic-border-soft bg-white p-8">
          <UnavailableState
            title="Academic Register Sync unavailable"
            description={loadError}
          />
        </div>
      ) : workspace && selectedSeason ? (
        <div className="space-y-4">
          {/* Season Context & Compact 4-Step Workflow */}
          <section className="rounded-lg border border-civic-border-soft bg-white p-4">
            <div className="flex flex-col gap-3">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <label
                  htmlFor="rs-season-select"
                  className="text-xs font-bold uppercase tracking-wide text-civic-subtle-text"
                >
                  Placement Season
                </label>
                <select
                  id="rs-season-select"
                  value={selectedSeason.id}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    previewReqSeqRef.current += 1;
                    setSelectedSeasonId(nextId);
                    setActivePreview(null);
                    setNotice(null);
                    void loadWorkspace(nextId);
                  }}
                  className="h-9 w-full min-w-0 max-w-full rounded-md border border-civic-border bg-white px-2.5 text-sm font-semibold text-civic-ink sm:w-auto"
                >
                  {workspace.seasons.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
                <Badge tone="teal">
                  {selectedSeason.studentCount} verified {selectedSeason.studentCount === 1 ? 'student' : 'students'}
                </Badge>
                <Badge tone="neutral">Max Student Rev {selectedSeason.maxRegisterRevision}</Badge>
                <Badge tone="neutral">Season Academic Seq {selectedSeason.academicChangeSeq}</Badge>
                {selectedSeason.openCorrectionCount > 0 ? (
                  <a
                    href="/admin/corrections"
                    className="inline-flex items-center gap-1 rounded-full border border-status-warning-border bg-status-warning-bg/50 px-2.5 py-0.5 text-[11px] font-semibold text-status-warning-fg hover:underline"
                  >
                    <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                    {selectedSeason.openCorrectionCount} open correction {selectedSeason.openCorrectionCount === 1 ? 'request' : 'requests'}
                  </a>
                ) : null}
              </div>

              <ol className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold lg:shrink-0 lg:flex-nowrap">
                {[
                  [1, 'Template'],
                  [2, 'Upload'],
                  [3, 'Preview & Conflicts'],
                  [4, 'Confirm Sync'],
                ].map(([num, label]) => (
                  <li
                    key={label}
                    className={`whitespace-nowrap rounded-full border px-2.5 py-0.5 ${
                      currentStep >= Number(num)
                        ? 'border-civic-teal/40 bg-civic-teal-soft/60 text-civic-teal-dark'
                        : 'border-civic-border-soft bg-civic-surface-subtle text-civic-subtle-text'
                    }`}
                  >
                    {num}. {label}
                  </li>
                ))}
              </ol>
            </div>
            <p className="mt-2.5 text-xs text-civic-muted">
              <strong>Blank cells keep existing values.</strong> Omitted students are never deleted
              or deactivated. PlaceD-derived columns are rejected and never recalculated here.
            </p>
          </section>

          {notice ? (
            <AlertBanner tone={notice.tone} title={notice.title}>
              {notice.body}
            </AlertBanner>
          ) : null}

          {/* Active Batch Preview */}
          {activePreview ? (
            <section className="overflow-hidden rounded-lg border-2 border-civic-sapphire/40 bg-white">
              <div className="space-y-3 border-b border-civic-border-soft bg-civic-surface-subtle p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <FileSpreadsheet className="h-4 w-4 text-civic-sapphire-dark" aria-hidden="true" />
                      <h2 className="text-sm font-bold text-civic-ink">
                        Sync Preview — {activePreview.batch.sourceFilename ?? activePreview.batch.batchCode}
                      </h2>
                      <Badge tone={batchTone(activePreview.batch.status)}>
                        {REGISTER_SYNC_BATCH_STATUS_LABELS[activePreview.batch.status]}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-civic-muted">
                      Batch <span className="font-mono">{activePreview.batch.batchCode}</span> ·
                      Source <span className="font-mono">{activePreview.batch.sourceRevision}</span> ·
                      Base Rev {activePreview.batch.expectedBaseRevision}
                      {activePreview.batch.asOfUtc
                        ? ` · Prepared ${formatIstDateTime(activePreview.batch.asOfUtc)}`
                        : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={portalApi.getRegisterSyncReportUrl(activePreview.batch.id)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-civic-border bg-white px-2.5 text-xs font-semibold text-civic-ink hover:bg-civic-surface-subtle"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      Validation Report
                    </a>
                    {activePreview.batch.status !== 'CONFIRMED' &&
                    activePreview.batch.status !== 'CANCELLED' ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setCancelTargetId(activePreview.batch.id);
                          setCancelReason('');
                          setCancelError(null);
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Cancel Batch
                      </Button>
                    ) : null}
                    {activePreview.batch.status === 'STAGED_PREVIEW' ? (
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={!activePreview.canConfirm || !activeTokenPresent || previewLoading}
                        onClick={() => {
                          setConfirmAck(false);
                          setStaleOverrideAck(false);
                          setStaleOverrideReason('');
                          setConfirmError(null);
                          setConfirmOpen(true);
                        }}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Review &amp; Apply
                      </Button>
                    ) : null}
                  </div>
                </div>

                <SyncImpactGrid counts={activePreview.batch.counts} />

                {activePreview.confirmBlockers.length > 0 &&
                activePreview.batch.status === 'STAGED_PREVIEW' ? (
                  <AlertBanner tone="danger" title="Cannot apply this batch yet">
                    <ul className="list-disc pl-4 text-xs">
                      {activePreview.confirmBlockers.map((b) => (
                        <li key={b}>{b}</li>
                      ))}
                    </ul>
                  </AlertBanner>
                ) : null}

                {activePreview.batch.counts.conflictCount > 0 ? (
                  <AlertBanner tone="warning" title="Individual correction conflicts detected">
                    <p className="text-xs">
                      One or more rows touch fields that already have a pending or approved-pending
                      individual correction request. Bulk sync refuses to overwrite them silently.{' '}
                      <a href="/admin/corrections" className="font-semibold underline">
                        Open Record Corrections <ExternalLink className="inline h-3 w-3" aria-hidden="true" />
                      </a>{' '}
                      to resolve or reconcile them first, then upload again.
                    </p>
                  </AlertBanner>
                ) : null}

                {activePreview.batch.staleWarning && activePreview.batch.staleReasons.length > 0 ? (
                  <AlertBanner tone="warning" title="Older source timestamp or revision warning">
                    <ul className="list-disc pl-4 text-xs">
                      {activePreview.batch.staleReasons.map((r) => (
                        <li key={r}>{r}</li>
                      ))}
                    </ul>
                  </AlertBanner>
                ) : null}

                {activePreview.batch.status === 'STAGED_PREVIEW' &&
                activePreview.canConfirm &&
                !activeTokenPresent ? (
                  <AlertBanner tone="warning" title="Upload again to confirm">
                    For security, confirmation tokens are cleared when the page reloads. Re-upload
                    the spreadsheet to review and apply these changes.
                  </AlertBanner>
                ) : null}

                {/* Affected Active Drives Summary */}
                {activePreview.affectedDrives.length > 0 ? (
                  <div className="rounded-md border border-status-warning-border bg-white p-3 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5 font-bold text-civic-ink">
                      <Building2 className="h-3.5 w-3.5 text-status-warning-fg" aria-hidden="true" />
                      <span>
                        Affected Active Recruitment Drives ({activePreview.affectedDrives.length})
                      </span>
                      <span className="font-normal text-civic-muted">
                        — active rosters will be flagged for review; zero auto-rejections or emails
                      </span>
                    </div>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      {activePreview.affectedDrives.map((d) => (
                        <div
                          key={d.driveId}
                          className="rounded border border-civic-border-hairline bg-civic-surface-subtle/60 p-2"
                        >
                          <a
                            href={`/admin/drives/${d.driveId}`}
                            className="font-semibold text-civic-sapphire-dark hover:underline"
                          >
                            {d.companyName} <span className="font-mono text-[10.5px] text-civic-subtle-text">({d.driveCode})</span>
                          </a>
                          <ul className="mt-1 space-y-0.5 text-[11px] text-civic-muted">
                            {d.roles.map((r) => (
                              <li key={r.roleId}>
                                {r.title} — <strong className="text-civic-ink">{r.affectedStudentsCount}</strong>{' '}
                                {r.affectedStudentsCount === 1 ? 'student' : 'students'}
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                {/* Filter Chips */}
                <div className="flex flex-wrap gap-1.5 text-xs">
                  {(
                    [
                      ['all', `All (${activePreview.batch.counts.totalRows})`],
                      ['changed', `Changed (${activePreview.batch.counts.changedStudents})`],
                      ['errors', `Errors (${activePreview.batch.counts.blockingErrorCount})`],
                      ['conflicts', `Conflicts (${activePreview.batch.counts.conflictCount})`],
                      ['warnings', `Warnings (${activePreview.batch.counts.warningCount})`],
                      ['unchanged', `Unchanged (${activePreview.batch.counts.unchangedStudents})`],
                    ] as Array<[RegisterSyncPreviewFilter, string]>
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setPreviewFilter(key);
                        setPreviewPage(1);
                        void loadPreviewPage(activePreview.batch.id, { filter: key, page: 1 });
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

              {/* Search & Sort Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-civic-border-hairline px-4 py-2.5">
                <div className="relative w-full sm:max-w-xs">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-civic-subtle-text"
                    aria-hidden="true"
                  />
                  <Input
                    aria-label="Search preview rows"
                    placeholder="Roll no., name, or feedback"
                    value={previewSearch}
                    onChange={(e) => {
                      const val = e.target.value;
                      setPreviewSearch(val);
                      setPreviewPage(1);
                      void loadPreviewPage(activePreview.batch.id, { search: val, page: 1 });
                    }}
                    className="h-8 pl-8 text-xs"
                  />
                </div>
                <div className="flex items-center gap-2 text-xs text-civic-subtle-text lg:hidden">
                  <span>Sort:</span>
                  <select
                    aria-label="Sort preview rows"
                    value={`${previewSortBy}:${previewSortDir}`}
                    onChange={(e) => {
                      const [f, d] = e.target.value.split(':') as [RegisterSyncSortField, 'asc' | 'desc'];
                      setPreviewSortBy(f);
                      setPreviewSortDir(d);
                      setPreviewPage(1);
                      void loadPreviewPage(activePreview.batch.id, { sortBy: f, sortDir: d, page: 1 });
                    }}
                    className="h-7 rounded border border-civic-border bg-white px-1.5 text-xs text-civic-ink"
                  >
                    <option value="rowNumber:asc">Priority / Row #</option>
                    <option value="rollNumber:asc">Roll No. (A → Z)</option>
                    <option value="fullName:asc">Name (A → Z)</option>
                    <option value="outcome:asc">Outcome</option>
                  </select>
                </div>
              </div>

              {previewLoading ? (
                <div className="p-6">
                  <LoadingState label="Filtering sync preview..." />
                </div>
              ) : activePreview.entries.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    title="No rows match this filter"
                    description="Switch filter chips or clear search to inspect other rows."
                  />
                </div>
              ) : (
                <>
                  {/* Desktop Sticky-Header Table */}
                  <div className="hidden max-h-[520px] overflow-auto lg:block">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead className="sticky top-0 z-10 bg-civic-surface-subtle shadow-[0_1px_0_0_#E2E8F0]">
                        <tr className="text-[11px] font-bold uppercase tracking-wide text-civic-subtle-text">
                          <th className="px-3 py-2">
                            <button type="button" onClick={() => toggleSort('rowNumber')} className="inline-flex items-center gap-1 hover:text-civic-ink">
                              Row <SortIcon active={previewSortBy === 'rowNumber'} dir={previewSortDir} />
                            </button>
                          </th>
                          <th className="px-3 py-2">
                            <button type="button" onClick={() => toggleSort('rollNumber')} className="inline-flex items-center gap-1 hover:text-civic-ink">
                              Roll Number <SortIcon active={previewSortBy === 'rollNumber'} dir={previewSortDir} />
                            </button>
                          </th>
                          <th className="px-3 py-2">
                            <button type="button" onClick={() => toggleSort('fullName')} className="inline-flex items-center gap-1 hover:text-civic-ink">
                              Student <SortIcon active={previewSortBy === 'fullName'} dir={previewSortDir} />
                            </button>
                          </th>
                          <th className="px-3 py-2">
                            <button type="button" onClick={() => toggleSort('outcome')} className="inline-flex items-center gap-1 hover:text-civic-ink">
                              Status <SortIcon active={previewSortBy === 'outcome'} dir={previewSortDir} />
                            </button>
                          </th>
                          <th className="px-3 py-2">Before → Proposed</th>
                          <th className="px-3 py-2">Notes / Impact</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-civic-border-hairline">
                        {activePreview.entries.map((entry) => (
                          <tr key={entry.id} className="align-top hover:bg-civic-surface-subtle/50">
                            <td className="px-3 py-2.5 font-mono text-civic-subtle-text tabular-nums">
                              {entry.rowNumber}
                            </td>
                            <td className="px-3 py-2.5 font-mono font-semibold text-civic-ink">
                              {entry.rawRollNumber}
                            </td>
                            <td className="px-3 py-2.5 text-civic-ink">
                              {entry.matchedFullName ? (
                                <>
                                  <p className="font-medium">{entry.matchedFullName}</p>
                                  <p className="text-[11px] text-civic-subtle-text">
                                    {entry.matchedBranch} · {entry.programmeType === 'M_TECH' ? 'M.Tech' : 'B.Tech'}
                                  </p>
                                </>
                              ) : (
                                <span className="italic text-civic-subtle-text">
                                  {entry.uploadedFullName ? `Unmatched (sheet: ${entry.uploadedFullName})` : 'Unmatched'}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5">
                              <Badge tone={outcomeTone(entry)}>
                                {REGISTER_SYNC_OUTCOME_LABELS[entry.validationOutcome]}
                              </Badge>
                            </td>
                            <td className="px-3 py-2.5">
                              {entry.diffs.length === 0 ? (
                                <span className="text-civic-subtle-text">—</span>
                              ) : (
                                <ul className="space-y-1">
                                  {entry.diffs.map((d) => (
                                    <li key={`${d.fieldName}:${d.semesterNumber ?? 0}`} className="tabular-nums">
                                      <span className="font-semibold text-civic-ink">{d.label}:</span>{' '}
                                      <span className={d.previousValue !== null ? 'text-civic-muted line-through decoration-civic-border' : 'italic text-civic-subtle-text'}>
                                        {d.previousDisplay}
                                      </span>{' '}
                                      <span aria-hidden="true" className="text-civic-subtle-text">→</span>{' '}
                                      <span className="font-semibold text-civic-teal-dark">
                                        {d.proposedDisplay}
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-civic-muted">
                              <p>{entry.message}</p>
                              {entry.hasCorrectionConflict && entry.conflictCorrectionIds.length > 0 ? (
                                <p className="mt-1 text-[11px] font-medium text-status-warning-fg">
                                  Open correction IDs: {entry.conflictCorrectionIds.map((id) => id.slice(0, 8)).join(', ')}
                                </p>
                              ) : null}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Tablet / Mobile Stacked Cards */}
                  <div className="divide-y divide-civic-border-hairline lg:hidden">
                    {activePreview.entries.map((entry) => (
                      <div key={entry.id} className="space-y-1.5 p-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-civic-ink">
                            Row {entry.rowNumber} · {entry.rawRollNumber}
                          </span>
                          <Badge tone={outcomeTone(entry)}>
                            {REGISTER_SYNC_OUTCOME_LABELS[entry.validationOutcome]}
                          </Badge>
                        </div>
                        {entry.matchedFullName ? (
                          <p className="text-civic-ink">
                            {entry.matchedFullName} · {entry.matchedBranch} ({entry.programmeType === 'M_TECH' ? 'M.Tech' : 'B.Tech'})
                          </p>
                        ) : null}
                        {entry.diffs.length > 0 ? (
                          <ul className="space-y-0.5 rounded bg-civic-surface-subtle p-2">
                            {entry.diffs.map((d) => (
                              <li key={`${d.fieldName}:${d.semesterNumber ?? 0}`} className="tabular-nums">
                                <span className="font-semibold text-civic-ink">{d.label}:</span>{' '}
                                <span className="text-civic-muted">{d.previousDisplay}</span> →{' '}
                                <span className="font-semibold text-civic-teal-dark">{d.proposedDisplay}</span>
                              </li>
                            ))}
                          </ul>
                        ) : null}
                        <p className="text-civic-muted">{entry.message}</p>
                      </div>
                    ))}
                  </div>

                  <PaginationBar
                    page={previewPage}
                    pageSize={previewPageSize}
                    total={activePreview.totalMatchingEntries}
                    onPageChange={(np) => {
                      setPreviewPage(np);
                      void loadPreviewPage(activePreview.batch.id, { page: np });
                    }}
                    onPageSizeChange={(ns) => {
                      setPreviewPageSize(ns);
                      setPreviewPage(1);
                      void loadPreviewPage(activePreview.batch.id, { pageSize: ns, page: 1 });
                    }}
                  />
                </>
              )}
            </section>
          ) : (
            <section className="rounded-lg border border-civic-border-soft bg-white p-8">
              <EmptyState
                title="Start a verified academic register update"
                description={`Download the standardized ${selectedSeason.code} template (.xlsx), update only the verified fields you need (leave blanks untouched), and upload it to preview exact diffs and affected recruitment drives.`}
                action={
                  <div className="flex flex-wrap justify-center gap-2">
                    <a
                      href={portalApi.getRegisterSyncTemplateUrl(selectedSeason.id)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-md border border-civic-border bg-white px-3.5 text-xs font-semibold text-civic-ink hover:bg-civic-surface-subtle"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      Download Template (.xlsx)
                    </a>
                    <Button variant="primary" size="sm" onClick={openUploadModal}>
                      <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                      Upload Workbook
                    </Button>
                  </div>
                }
              />
            </section>
          )}

          {/* Collapsible Synchronization History */}
          <section className="overflow-hidden rounded-lg border border-civic-border-soft bg-white">
            <button
              type="button"
              aria-expanded={showHistory}
              onClick={() => setHistoryExpanded(!showHistory)}
              className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left hover:bg-civic-surface-subtle/50"
            >
              <div className="flex flex-wrap items-center gap-2">
                <History className="h-3.5 w-3.5 text-civic-teal-dark" aria-hidden="true" />
                <h2 className="text-xs font-bold uppercase tracking-wide text-civic-ink">
                  Synchronization History ({workspace.batches.length})
                </h2>
                {openBatchesCount > 0 ? (
                  <Badge tone="warning">{openBatchesCount} needing attention</Badge>
                ) : null}
              </div>
              {showHistory ? (
                <ChevronUp className="h-4 w-4 text-civic-subtle-text" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4 text-civic-subtle-text" aria-hidden="true" />
              )}
            </button>
            {showHistory ? (
              <div className="border-t border-civic-border-soft px-4 py-2">
                {workspace.batches.length === 0 ? (
                  <p className="py-3 text-xs text-civic-muted">
                    No bulk academic register sync runs have been recorded for {selectedSeason.code} yet.
                  </p>
                ) : (
                  <ul className="divide-y divide-civic-border-hairline text-xs">
                    {workspace.batches.map((b) => (
                      <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                        <div className="space-y-0.5">
                          <p className="font-semibold text-civic-ink">
                            {b.sourceFilename ?? b.batchCode}{' '}
                            <Badge tone={batchTone(b.status)}>
                              {REGISTER_SYNC_BATCH_STATUS_LABELS[b.status]}
                            </Badge>
                          </p>
                          <p className="text-civic-muted tabular-nums">
                            <span className="font-mono">{b.batchCode}</span> · {b.sourceRevision} ·{' '}
                            {b.counts.changedStudents} changed · {b.counts.blockingErrorCount}{' '}
                            {b.counts.blockingErrorCount === 1 ? 'error' : 'errors'} ·{' '}
                            {b.counts.affectedDrivesCount} affected{' '}
                            {b.counts.affectedDrivesCount === 1 ? 'drive' : 'drives'} ·{' '}
                            {b.confirmedByName ? `Applied by ${b.confirmedByName}` : `Staged by ${b.stagedByName}`} ·{' '}
                            {formatIstDateTime(b.confirmedAt ?? b.createdAt)}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            const f: RegisterSyncPreviewFilter =
                              b.counts.blockingErrorCount > 0 ? 'errors' : 'all';
                            setPreviewFilter(f);
                            setPreviewSearch('');
                            setPreviewSortBy('rowNumber');
                            setPreviewSortDir('asc');
                            setPreviewPage(1);
                            void loadPreviewPage(b.id, {
                              filter: f,
                              search: '',
                              sortBy: 'rowNumber',
                              sortDir: 'asc',
                              page: 1,
                            });
                          }}
                        >
                          Inspect
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : null}
          </section>
        </div>
      ) : null}

      {/* Upload Dialog */}
      <Dialog open={uploadOpen} onOpenChange={(o) => !staging && setUploadOpen(o)}>
        <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto p-5 sm:p-6">
          <DialogHeader>
            <DialogTitle>Upload Verified Academic Register (.xlsx)</DialogTitle>
            <DialogDescription>
              Updates authoritative academic fields for{' '}
              <strong>{selectedSeason?.code}</strong>. Blank cells keep existing verified records;
              omitted students are never modified or deactivated.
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
                dragActive ? 'border-civic-sapphire bg-sky-50' : 'border-civic-border bg-civic-surface-subtle'
              }`}
            >
              <FileSpreadsheet className="mx-auto h-7 w-7 text-civic-sapphire-dark" aria-hidden="true" />
              <p className="mt-2 text-xs font-semibold text-civic-ink">
                {selectedFile
                  ? `${selectedFile.name} (${formatDocumentBytes(selectedFile.size)})`
                  : 'Drag and drop your .xlsx workbook here, or choose from your device'}
              </p>
              <p className="mt-0.5 text-[11px] text-civic-subtle-text">
                .xlsx only · max {maxMb} MB · Roll Number formatted as Text (@) · zero formulas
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

            <div className="rounded-md border border-civic-border-soft bg-civic-surface-subtle/70 p-3 text-[11px] text-civic-muted">
              <p className="flex items-center gap-1 font-semibold text-civic-ink">
                <Info className="h-3.5 w-3.5 text-civic-sapphire-dark" aria-hidden="true" />
                Permitted vs. Blocked Columns
              </p>
              <p className="mt-1">
                <strong>Permitted:</strong> Roll Number, Full Name (cross-check only), Branch, Latest
                Semester + Semester CGPA, Active Backlog, 10th/12th Passing Year/Score/Scale/Board,
                Is PwD, and M.Tech-only prior B.Tech degree details (never current B.Tech CGPA) /
                Work Experience / Academic Gaps.
              </p>
              <p className="mt-1">
                <strong>Blocked automatically:</strong> PlaceD-derived policy columns (Min Elligible
                CTC, Blocking, Non Blocking, Eligibility Verdict), Personal Email, Contact Number,
                DOB, Address, Resume Link, and Verified Offers.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <FormField id="rs-src-rev" label="Source Revision Label" required>
                <Input
                  id="rs-src-rev"
                  value={sourceRevision}
                  onChange={(e) => setSourceRevision(e.target.value)}
                  placeholder="Academic-2026-27-r1"
                />
              </FormField>
              <FormField id="rs-prep-dt" label="Prepared At (IST, optional)">
                <Input
                  id="rs-prep-dt"
                  type="datetime-local"
                  value={preparedAtIst}
                  onChange={(e) => setPreparedAtIst(e.target.value)}
                />
              </FormField>
            </div>
            <FormField id="rs-ext-rev" label="Declared External Register Revision (optional)">
              <Input
                id="rs-ext-rev"
                type="number"
                min={0}
                value={academicRegisterRev}
                onChange={(e) => setAcademicRegisterRev(e.target.value)}
                placeholder={String(selectedSeason?.maxRegisterRevision ?? 0)}
              />
            </FormField>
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

      {/* Confirm & Apply Dialog */}
      <Dialog open={confirmOpen} onOpenChange={(o) => !confirming && setConfirmOpen(o)}>
        <DialogContent className="max-w-2xl p-5 sm:p-6">
          {activePreview ? (
            <>
              <DialogHeader>
                <DialogTitle>Confirm Academic Register Sync</DialogTitle>
                <DialogDescription>
                  Applies verified changes from{' '}
                  <strong className="font-mono">{activePreview.batch.batchCode}</strong> to{' '}
                  <strong>{activePreview.batch.seasonCode}</strong>.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3 py-2 text-xs">
                {confirmError ? <AlertBanner tone="danger">{confirmError}</AlertBanner> : null}
                <SyncImpactGrid counts={activePreview.batch.counts} compact />
                {activePreview.batch.counts.affectedDrivesCount > 0 ? (
                  <p className="rounded-md border border-status-warning-border bg-status-warning-bg/35 p-2.5 text-civic-ink">
                    <AlertTriangle className="mr-1 inline h-3.5 w-3.5 text-status-warning-fg" aria-hidden="true" />
                    <strong>{activePreview.batch.counts.affectedDrivesCount}</strong> active{' '}
                    {activePreview.batch.counts.affectedDrivesCount === 1 ? 'drive' : 'drives'} (
                    {activePreview.batch.counts.affectedRolesCount}{' '}
                    {activePreview.batch.counts.affectedRolesCount === 1 ? 'role' : 'roles'}) will
                    be flagged for eligibility review. No student is auto-rejected and no
                    application is withdrawn.
                  </p>
                ) : null}
                <label className="flex items-start gap-2 text-civic-ink">
                  <Checkbox
                    checked={confirmAck}
                    onCheckedChange={(v) => setConfirmAck(v === true)}
                    className="mt-0.5"
                  />
                  <span>
                    I reviewed all before-and-after changes and affected drives. Applying preserves
                    registration receipts, application versions, resume references, verified offers,
                    and PlaceD-derived snapshots, and sends zero unsolicited emails.
                  </span>
                </label>
                {activePreview.batch.staleWarning || activePreview.batch.externalSourceRegressed ? (
                  <div className="space-y-2 rounded-md border border-status-warning-border bg-status-warning-bg/35 p-3">
                    <label className="flex items-start gap-2 font-semibold text-civic-ink">
                      <Checkbox
                        checked={staleOverrideAck}
                        onCheckedChange={(v) => setStaleOverrideAck(v === true)}
                        className="mt-0.5"
                      />
                      <span>
                        Explicit stale-source exception: I verified why this older or unprovenanced
                        academic extract should still be applied.
                      </span>
                    </label>
                    <FormField id="rs-stale-reason" label="Stale-source exception reason" required>
                      <Textarea
                        id="rs-stale-reason"
                        rows={2}
                        value={staleOverrideReason}
                        onChange={(e) => setStaleOverrideReason(e.target.value)}
                        placeholder="Document the verified source and reason (min 10 characters)..."
                      />
                    </FormField>
                  </div>
                ) : null}
              </div>
              <DialogFooter>
                <Button variant="secondary" disabled={confirming} onClick={() => setConfirmOpen(false)}>
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  loading={confirming}
                  disabled={confirming}
                  onClick={() => void handleConfirmApply()}
                >
                  Apply Verified Updates
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Cancel Batch Dialog */}
      <Dialog
        open={Boolean(cancelTargetId)}
        onOpenChange={(o) => !o && !cancelling && setCancelTargetId(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Cancel Staged Register Sync</DialogTitle>
            <DialogDescription>
              Cancels this preview without modifying any student academic records or active rosters.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            {cancelError ? <AlertBanner tone="danger">{cancelError}</AlertBanner> : null}
            <FormField id="rs-cancel-rsn" label="Reason" required>
              <Textarea
                id="rs-cancel-rsn"
                rows={2}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="For example, replacing with a corrected file."
              />
            </FormField>
          </div>
          <DialogFooter>
            <Button variant="secondary" disabled={cancelling} onClick={() => setCancelTargetId(null)}>
              Keep Preview
            </Button>
            <Button variant="destructive" loading={cancelling} onClick={() => void handleCancelBatch()}>
              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
              Cancel Batch
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PortalShell>
  );
}
