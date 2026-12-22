import {
  convertIstInputToUtcIso,
  formatUtcIsoToIstInput,
  JOB_TYPE_LABELS,
  WORK_MODE_LABELS,
  type CancellationImpactSummary,
  type CompensationDisclosureStatus,
  type CriteriaScoreScale,
  type DriveDetailView,
  type DriveRoleSummary,
  type JobType,
  type SessionResponse,
  type StaffOptionsResponse,
  type TentativeProcessStep,
  type WorkMode,
} from '@placemd/contracts';
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Eye,
  FileText,
  History,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSignOut } from '../components/auth/use-sign-out.js';
import {
  ADMIN_NAV,
  COORDINATOR_NAV,
  applicationWindowBadge,
  formatActionLabel,
  formatDisclosureComponent,
  formatIstDateTime,
  formatRoleCompSummary,
  handleAdminNav,
  handleCoordinatorNav,
  publicationStatusBadge,
  recruitmentStageBadge,
} from '../components/drives/drive-display.js';
import { DriveDocumentsPanel } from '../components/drives/drive-documents-panel.js';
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
import { Separator } from '../components/ui/separator.js';
import { EmptyState, LoadingState, UnavailableState } from '../components/ui/states.js';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs.js';
import { ApiClientError, portalApi, StaleAuthResponseError } from '../lib/api.js';
import { getClientAuthEpoch } from '../lib/auth-sync.js';

interface RoleFormState {
  id: string | null;
  version: number;
  status: DriveRoleSummary['status'];
  title: string;
  description: string;
  locationsText: string;
  workMode: '' | WorkMode;
  jobType: JobType;
  ctcDisclosureStatus: CompensationDisclosureStatus;
  annualCtcInr: string;
  stipendDisclosureStatus: CompensationDisclosureStatus;
  monthlyStipendInr: string;
  fixedCtcInr: string;
  variableCtcInr: string;
  bonusNotes: string;
  internshipDurationMonths: string;
  ppoDetails: string;
  eligibilitySummaryText: string;
  tenthVal: string;
  tenthScale: CriteriaScoreScale;
  twelfthVal: string;
  twelfthScale: CriteriaScoreScale;
  ugCgpaVal: string;
  ugCgpaScale: CriteriaScoreScale;
  backlogPolicy: 'NO_ACTIVE_BACKLOG' | 'ALLOWED' | 'UNSPECIFIED';
  branchesText: string;
  batchesText: string;
  otherCriteriaNotes: string;
  applicationInstructions: string;
  tentativeStepsText: string;
  cutoffIst: string;
  changeReason: string;
}

function emptyRoleForm(): RoleFormState {
  return {
    id: null,
    version: 1,
    status: 'DRAFT',
    title: '',
    description: '',
    locationsText: '',
    workMode: '',
    jobType: 'FTE',
    ctcDisclosureStatus: 'NOT_SET',
    annualCtcInr: '',
    stipendDisclosureStatus: 'NOT_SET',
    monthlyStipendInr: '',
    fixedCtcInr: '',
    variableCtcInr: '',
    bonusNotes: '',
    internshipDurationMonths: '',
    ppoDetails: '',
    eligibilitySummaryText: '',
    tenthVal: '',
    tenthScale: 'PERCENTAGE',
    twelfthVal: '',
    twelfthScale: 'PERCENTAGE',
    ugCgpaVal: '',
    ugCgpaScale: 'CGPA_10',
    backlogPolicy: 'UNSPECIFIED',
    branchesText: '',
    batchesText: '',
    otherCriteriaNotes: '',
    applicationInstructions: '',
    tentativeStepsText: '',
    cutoffIst: '',
    changeReason: '',
  };
}

function roleToForm(role: DriveRoleSummary): RoleFormState {
  const c = role.displayCriteria;
  return {
    id: role.id,
    version: role.version,
    status: role.status,
    title: role.title,
    description: role.description,
    locationsText: role.locations.join(', '),
    workMode: role.workMode ?? '',
    jobType: role.jobType,
    ctcDisclosureStatus: role.ctcDisclosureStatus,
    annualCtcInr: role.annualCtcInr ?? '',
    stipendDisclosureStatus: role.stipendDisclosureStatus,
    monthlyStipendInr: role.monthlyStipendInr ?? '',
    fixedCtcInr: role.fixedCtcInr ?? '',
    variableCtcInr: role.variableCtcInr ?? '',
    bonusNotes: role.bonusNotes ?? '',
    internshipDurationMonths:
      role.internshipDurationMonths !== null ? String(role.internshipDurationMonths) : '',
    ppoDetails: role.ppoDetails ?? '',
    eligibilitySummaryText: role.eligibilitySummaryText,
    tenthVal: c?.tenthMin?.value ?? '',
    tenthScale: c?.tenthMin?.scale ?? 'PERCENTAGE',
    twelfthVal: c?.twelfthMin?.value ?? '',
    twelfthScale: c?.twelfthMin?.scale ?? 'PERCENTAGE',
    ugCgpaVal: c?.ugCgpaMin?.value ?? '',
    ugCgpaScale: c?.ugCgpaMin?.scale ?? 'CGPA_10',
    backlogPolicy: c?.backlogPolicy ?? 'UNSPECIFIED',
    branchesText: c?.eligibleBranches?.join(', ') ?? '',
    batchesText: c?.eligibleBatches?.join(', ') ?? '',
    otherCriteriaNotes: c?.otherNotes ?? '',
    applicationInstructions: role.applicationInstructions ?? '',
    tentativeStepsText: role.tentativeProcessSteps
      .map((s) => [s.title, s.mode ?? '', s.tentativeDate ?? ''].filter(Boolean).join(' | '))
      .join('\n'),
    cutoffIst: formatUtcIsoToIstInput(role.cutoffAt),
    changeReason: '',
  };
}

function parseTentativeSteps(raw: string): TentativeProcessStep[] {
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 12)
    .map((line) => {
      const [title = '', mode = '', tentativeDate = ''] = line.split('|').map((s) => s.trim());
      return {
        title: title || line,
        mode: mode || null,
        tentativeDate: tentativeDate || null,
        description: null,
      };
    });
}

function safeHttpsHref(raw: string | null): string | null {
  if (!raw) return null;
  return /^https:\/\//i.test(raw) ? raw : null;
}

export function DriveWorkspacePage({ driveId }: { driveId: string }) {
  const [session, setSession] = useState<SessionResponse | null>(null);
  const [drive, setDrive] = useState<DriveDetailView | null>(null);
  const [staffOpts, setStaffOpts] = useState<StaffOptionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState('overview');
  const [banner, setBanner] = useState<{
    tone: 'success' | 'info' | 'warning' | 'danger';
    title: string;
    message: string;
  } | null>(null);

  // Edit drive dialog
  const [editDriveOpen, setEditDriveOpen] = useState(false);
  const [edCompany, setEdCompany] = useState('');
  const [edTitle, setEdTitle] = useState('');
  const [edWebsite, setEdWebsite] = useState('');
  const [edDesc, setEdDesc] = useState('');
  const [edCName, setEdCName] = useState('');
  const [edCEmail, setEdCEmail] = useState('');
  const [edCPhone, setEdCPhone] = useState('');
  const [edRefUrl, setEdRefUrl] = useState('');
  const [edTimeline, setEdTimeline] = useState('');
  const [edJoining, setEdJoining] = useState('');
  const [edInstr, setEdInstr] = useState('');
  const [edAllowMulti, setEdAllowMulti] = useState(true);
  const [edReason, setEdReason] = useState('');
  const [edErr, setEdErr] = useState<string | null>(null);
  const [edBusy, setEdBusy] = useState(false);

  // Role editor dialog
  const [roleDialogOpen, setRoleDialogOpen] = useState(false);
  const [roleForm, setRoleForm] = useState<RoleFormState>(emptyRoleForm);
  const [roleDirty, setRoleDirty] = useState(false);
  const [roleErr, setRoleErr] = useState<string | null>(null);
  const [roleBusy, setRoleBusy] = useState(false);

  // Publish review dialog
  const [publishTarget, setPublishTarget] = useState<DriveRoleSummary | null>(null);
  const [publishConfirmed, setPublishConfirmed] = useState(false);
  const [publishUndisclosedAck, setPublishUndisclosedAck] = useState(false);
  const [publishErr, setPublishErr] = useState<string | null>(null);
  const [publishBusy, setPublishBusy] = useState(false);

  // Expandable role cards (auto-expanded when single role; multi-role starts compact)
  const [expandedRoleIds, setExpandedRoleIds] = useState<Set<string>>(() => new Set());
  const autoExpandedDriveRef = useRef<string | null>(null);

  // Deadline change / reopen dialog
  const [deadlineTarget, setDeadlineTarget] = useState<DriveRoleSummary | null>(null);
  const [newDeadlineIst, setNewDeadlineIst] = useState('');
  const [deadlineReason, setDeadlineReason] = useState('');
  const [reopenApplications, setReopenApplications] = useState(false);
  const [deadlineErr, setDeadlineErr] = useState<string | null>(null);
  const [deadlineBusy, setDeadlineBusy] = useState(false);

  // Common deadline dialog (multiple roles)
  const [commonDeadlineOpen, setCommonDeadlineOpen] = useState(false);
  const [commonRoleIds, setCommonRoleIds] = useState<string[]>([]);
  const [commonDeadlineIst, setCommonDeadlineIst] = useState('');
  const [commonDeadlineReason, setCommonDeadlineReason] = useState('');
  const [commonReopenClosed, setCommonReopenClosed] = useState(false);
  const [commonDeadlineErr, setCommonDeadlineErr] = useState<string | null>(null);
  const [commonDeadlineBusy, setCommonDeadlineBusy] = useState(false);

  // Manual close dialog
  const [closeTarget, setCloseTarget] = useState<DriveRoleSummary | null>(null);
  const [closeReason, setCloseReason] = useState('');
  const [closeErr, setCloseErr] = useState<string | null>(null);
  const [closeBusy, setCloseBusy] = useState(false);

  // Cancellation dialog (drive or role)
  const [cancelTarget, setCancelTarget] = useState<{
    type: 'DRIVE' | 'ROLE';
    role: DriveRoleSummary | null;
    version: number;
    label: string;
  } | null>(null);
  const [cancelImpact, setCancelImpact] = useState<CancellationImpactSummary | null>(null);
  const [cancelImpactLoading, setCancelImpactLoading] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelAck, setCancelAck] = useState(false);
  const [cancelErr, setCancelErr] = useState<string | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);

  // Equal coordinator assignment & removal dialogs
  const [assignOpen, setAssignOpen] = useState(false);
  const [assignUserId, setAssignUserId] = useState('');
  const [assignScope, setAssignScope] = useState<'FULL_COORDINATOR' | 'VIEW_ONLY'>(
    'FULL_COORDINATOR',
  );
  const [assignErr, setAssignErr] = useState<string | null>(null);
  const [assignBusy, setAssignBusy] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<{
    id: string;
    fullName: string;
    isLastFull: boolean;
  } | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [revokeAllowOrphan, setRevokeAllowOrphan] = useState(false);
  const [revokeErr, setRevokeErr] = useState<string | null>(null);
  const [revokeBusy, setRevokeBusy] = useState(false);

  // Quick PDF preview modal from role cards
  const [quickPreview, setQuickPreview] = useState<{
    docId: string;
    title: string;
    versionNo: number;
    filename: string;
  } | null>(null);

  // Unsaved-change browser guard when Role Editor is dirty
  useEffect(() => {
    if (!roleDialogOpen || !roleDirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [roleDialogOpen, roleDirty]);

  const mountedRef = useRef(true);
  const seqRef = useRef(0);
  const latestSeqRef = useRef(0);

  const runFetch = useCallback(async () => {
    const startEpoch = getClientAuthEpoch();
    const reqSeq = ++seqRef.current;
    latestSeqRef.current = reqSeq;
    try {
      const s = await portalApi.getSession();
      if (
        !mountedRef.current ||
        getClientAuthEpoch() !== startEpoch ||
        reqSeq !== latestSeqRef.current
      ) {
        return;
      }
      setSession(s);
      if (s.activeRoleContext !== 'COORDINATOR' && s.activeRoleContext !== 'ADMIN') {
        setLoadError(
          'This recruitment drive workspace requires an active Coordinator or Administrator session.',
        );
        return;
      }
      const d = await portalApi.getDriveDetail(driveId);
      const opts = d.canAssignCoordinators
        ? await portalApi.getStaffOptions().catch(() => null)
        : null;
      if (
        !mountedRef.current ||
        getClientAuthEpoch() !== startEpoch ||
        reqSeq !== latestSeqRef.current
      ) {
        return;
      }
      setDrive(d);
      if (autoExpandedDriveRef.current !== d.id) {
        autoExpandedDriveRef.current = d.id;
        setExpandedRoleIds(d.roles.length === 1 ? new Set([d.roles[0]!.id]) : new Set());
      }
      if (opts) setStaffOpts(opts);
      setLoadError(null);
    } catch (err) {
      if (
        !mountedRef.current ||
        err instanceof StaleAuthResponseError ||
        getClientAuthEpoch() !== startEpoch ||
        reqSeq !== latestSeqRef.current
      ) {
        return;
      }
      setLoadError(
        err instanceof ApiClientError ? err.message : 'Unable to load this recruitment drive.',
      );
    } finally {
      if (
        mountedRef.current &&
        getClientAuthEpoch() === startEpoch &&
        reqSeq === latestSeqRef.current
      ) {
        setLoading(false);
      }
    }
  }, [driveId]);

  const reload = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    await runFetch();
  }, [runFetch]);

  useEffect(() => {
    let active = true;
    mountedRef.current = true;
    queueMicrotask(() => {
      if (active && mountedRef.current) void runFetch();
    });
    return () => {
      active = false;
      mountedRef.current = false;
    };
  }, [runFetch]);

  const { signOutState, startSignOut, retrySignOut } = useSignOut({
    csrfToken: session?.csrfToken,
    activeSession: session
      ? { userId: session.user.id, activeRoleContext: session.activeRoleContext }
      : null,
    onSessionCleared: () => {
      seqRef.current += 1;
      latestSeqRef.current = seqRef.current;
      setSession(null);
      setDrive(null);
    },
  });

  const isAdmin = session?.activeRoleContext === 'ADMIN';
  const dirHref = isAdmin ? '/admin/drives' : '/coordinator/drives';

  function openEditDrive() {
    if (!drive) return;
    setEdCompany(drive.companyName);
    setEdTitle(drive.driveTitle ?? '');
    setEdWebsite(drive.companyWebsite ?? '');
    setEdDesc(drive.companyDescription ?? '');
    setEdCName(drive.recruiterContactName ?? '');
    setEdCEmail(drive.recruiterContactEmail ?? '');
    setEdCPhone(drive.recruiterContactPhone ?? '');
    setEdRefUrl(drive.supportingRefUrl ?? '');
    setEdTimeline(drive.timelineNotes ?? '');
    setEdJoining(drive.joiningDetails ?? '');
    setEdInstr(drive.additionalInstructions ?? '');
    setEdAllowMulti(drive.allowMultipleRoles);
    setEdReason('');
    setEdErr(null);
    setEditDriveOpen(true);
  }

  async function saveDriveEdit() {
    if (!session || !drive || edBusy) return;
    setEdBusy(true);
    setEdErr(null);
    try {
      const updated = await portalApi.updateDrive(
        drive.id,
        {
          expectedVersion: drive.version,
          companyName: edCompany.trim(),
          driveTitle: edTitle.trim() || null,
          companyWebsite: edWebsite.trim() || null,
          companyDescription: edDesc.trim() || null,
          recruiterContactName: edCName.trim() || null,
          recruiterContactEmail: edCEmail.trim() || null,
          recruiterContactPhone: edCPhone.trim() || null,
          supportingRefUrl: edRefUrl.trim() || null,
          timelineNotes: edTimeline.trim() || null,
          joiningDetails: edJoining.trim() || null,
          additionalInstructions: edInstr.trim() || null,
          allowMultipleRoles: edAllowMulti,
          changeReason: edReason.trim() || undefined,
        },
        session.csrfToken,
      );
      setDrive(updated);
      setEditDriveOpen(false);
      setBanner({
        tone: 'success',
        title: 'Drive details saved',
        message: 'Changes are recorded in Activity History.',
      });
    } catch (err) {
      setEdErr(err instanceof ApiClientError ? err.message : 'Unable to save drive details.');
    } finally {
      setEdBusy(false);
    }
  }

  function openNewRole() {
    setRoleForm(emptyRoleForm());
    setRoleDirty(false);
    setRoleErr(null);
    setRoleDialogOpen(true);
  }

  function openEditRole(role: DriveRoleSummary) {
    setRoleForm(roleToForm(role));
    setRoleDirty(false);
    setRoleErr(null);
    setRoleDialogOpen(true);
  }

  function updateRoleField<K extends keyof RoleFormState>(key: K, val: RoleFormState[K]) {
    setRoleForm((prev) => ({ ...prev, [key]: val }));
    setRoleDirty(true);
  }

  async function saveRole() {
    if (!session || !drive || roleBusy) return;
    if (roleForm.title.trim().length < 2) {
      setRoleErr('Enter a job role title (at least 2 characters).');
      return;
    }
    const cutoffUtc = roleForm.cutoffIst
      ? convertIstInputToUtcIso(roleForm.cutoffIst)
      : null;
    if (roleForm.cutoffIst && !cutoffUtc) {
      setRoleErr('Enter a valid IST date and time.');
      return;
    }
    const locations = roleForm.locationsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const branches = roleForm.branchesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const batches = roleForm.batchesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const displayCriteria =
      branches.length > 0 ||
      batches.length > 0 ||
      roleForm.tenthVal ||
      roleForm.twelfthVal ||
      roleForm.ugCgpaVal ||
      roleForm.backlogPolicy !== 'UNSPECIFIED' ||
      roleForm.otherCriteriaNotes.trim()
        ? {
            eligibleProgrammes: [] as Array<'B_TECH' | 'M_TECH'>,
            eligibleBranches: branches,
            eligibleBatches: batches,
            tenthMin: roleForm.tenthVal.trim()
              ? { value: roleForm.tenthVal.trim(), scale: roleForm.tenthScale }
              : null,
            twelfthMin: roleForm.twelfthVal.trim()
              ? { value: roleForm.twelfthVal.trim(), scale: roleForm.twelfthScale }
              : null,
            ugCgpaMin: roleForm.ugCgpaVal.trim()
              ? { value: roleForm.ugCgpaVal.trim(), scale: roleForm.ugCgpaScale }
              : null,
            pgCgpaMin: null,
            backlogPolicy: roleForm.backlogPolicy,
            otherNotes: roleForm.otherCriteriaNotes.trim() || null,
          }
        : null;

    const common = {
      title: roleForm.title.trim(),
      description: roleForm.description.trim(),
      locations,
      workMode: roleForm.workMode === '' ? null : roleForm.workMode,
      jobType: roleForm.jobType,
      ctcDisclosureStatus: roleForm.ctcDisclosureStatus,
      annualCtcInr:
        roleForm.ctcDisclosureStatus === 'DISCLOSED'
          ? roleForm.annualCtcInr.trim() || null
          : null,
      stipendDisclosureStatus: roleForm.stipendDisclosureStatus,
      monthlyStipendInr:
        roleForm.stipendDisclosureStatus === 'DISCLOSED'
          ? roleForm.monthlyStipendInr.trim() || null
          : null,
      fixedCtcInr: roleForm.fixedCtcInr.trim() || null,
      variableCtcInr: roleForm.variableCtcInr.trim() || null,
      bonusNotes: roleForm.bonusNotes.trim() || null,
      internshipDurationMonths: roleForm.internshipDurationMonths.trim()
        ? Number(roleForm.internshipDurationMonths)
        : null,
      ppoDetails: roleForm.ppoDetails.trim() || null,
      eligibilitySummaryText: roleForm.eligibilitySummaryText.trim(),
      displayCriteria,
      applicationInstructions: roleForm.applicationInstructions.trim() || null,
      tentativeProcessSteps: parseTentativeSteps(roleForm.tentativeStepsText),
    };

    setRoleBusy(true);
    setRoleErr(null);
    try {
      const updated = roleForm.id
        ? await portalApi.updateDriveRole(
            drive.id,
            roleForm.id,
            {
              expectedVersion: roleForm.version,
              changeReason: roleForm.changeReason.trim() || undefined,
              ...common,
              ...(roleForm.status === 'DRAFT' ? { cutoffAtUtc: cutoffUtc } : {}),
            },
            session.csrfToken,
          )
        : await portalApi.createDriveRole(
            drive.id,
            { ...common, cutoffAtUtc: cutoffUtc },
            session.csrfToken,
          );
      setDrive(updated);
      setRoleDirty(false);
      setRoleDialogOpen(false);
      setBanner({
        tone: 'success',
        title: roleForm.id ? 'Role updated' : 'Draft role added',
        message: 'A revision snapshot was saved to Activity History.',
      });
    } catch (err) {
      setRoleErr(err instanceof ApiClientError ? err.message : 'Unable to save job role.');
    } finally {
      setRoleBusy(false);
    }
  }

  async function confirmPublish() {
    if (!session || !drive || !publishTarget || publishBusy) return;
    if (!publishConfirmed) {
      setPublishErr('Confirm that you reviewed all role details before publishing.');
      return;
    }
    if (publishTarget.requiresManualEligibilityAdvisory && !publishUndisclosedAck) {
      setPublishErr(
        'Acknowledge that undisclosed FTE CTC requires manual eligibility approval and preserves offer-limit restrictions.',
      );
      return;
    }
    setPublishBusy(true);
    setPublishErr(null);
    try {
      const updated = await portalApi.publishDriveRole(
        drive.id,
        publishTarget.id,
        {
          expectedVersion: publishTarget.version,
          confirmedReviewed: true,
          acknowledgeUndisclosedFtePolicy: publishTarget.requiresManualEligibilityAdvisory
            ? true
            : undefined,
        },
        session.csrfToken,
      );
      setDrive(updated);
      setPublishTarget(null);
      setBanner({
        tone: 'success',
        title: 'Role published',
        message:
          'The role is now open. Zero invitations were sent automatically — targeted notices are published separately.',
      });
    } catch (err) {
      setPublishErr(err instanceof ApiClientError ? err.message : 'Unable to publish this role.');
    } finally {
      setPublishBusy(false);
    }
  }

  async function confirmDeadlineChange() {
    if (!session || !drive || !deadlineTarget || deadlineBusy) return;
    const utcIso = convertIstInputToUtcIso(newDeadlineIst);
    if (!utcIso) {
      setDeadlineErr('Enter a valid future IST deadline.');
      return;
    }
    if (deadlineReason.trim().length < 10) {
      setDeadlineErr('Provide a clear reason (at least 10 characters).');
      return;
    }
    setDeadlineBusy(true);
    setDeadlineErr(null);
    try {
      const wantsReopen =
        reopenApplications || deadlineTarget.status === 'CLOSED';
      const updated = await portalApi.changeDriveRoleDeadline(
        drive.id,
        deadlineTarget.id,
        {
          expectedVersion: deadlineTarget.version,
          newCutoffAtUtc: utcIso,
          reason: deadlineReason.trim(),
          reopenApplications: wantsReopen ? true : undefined,
        },
        session.csrfToken,
      );
      setDrive(updated);
      setDeadlineTarget(null);
      setBanner({
        tone: 'warning',
        title: wantsReopen
          ? 'Application window reopened with extended deadline'
          : 'Application deadline updated',
        message:
          'Previous deadline history and existing applications remain preserved. Unsent email reminders for the obsolete cutoff were cancelled.',
      });
    } catch (err) {
      setDeadlineErr(err instanceof ApiClientError ? err.message : 'Unable to change deadline.');
    } finally {
      setDeadlineBusy(false);
    }
  }

  function openCommonDeadlineDialog() {
    if (!drive) return;
    const eligible = drive.roles.filter((r) => r.status !== 'CANCELLED');
    setCommonRoleIds(eligible.map((r) => r.id));
    const seedCutoff =
      eligible.find((r) => r.cutoffAt)?.cutoffAt ?? null;
    setCommonDeadlineIst(formatUtcIsoToIstInput(seedCutoff));
    setCommonDeadlineReason('');
    setCommonReopenClosed(false);
    setCommonDeadlineErr(null);
    setCommonDeadlineOpen(true);
  }

  async function confirmCommonDeadline() {
    if (!session || !drive || commonDeadlineBusy) return;
    if (commonRoleIds.length === 0) {
      setCommonDeadlineErr('Select at least one role.');
      return;
    }
    const utcIso = convertIstInputToUtcIso(commonDeadlineIst);
    if (!utcIso) {
      setCommonDeadlineErr('Enter a valid future IST deadline.');
      return;
    }
    if (commonDeadlineReason.trim().length < 5) {
      setCommonDeadlineErr('Provide a short reason (at least 5 characters).');
      return;
    }
    const expectedVersions: Record<string, number> = {};
    for (const rid of commonRoleIds) {
      const r = drive.roles.find((x) => x.id === rid);
      if (r) expectedVersions[rid] = r.version;
    }
    setCommonDeadlineBusy(true);
    setCommonDeadlineErr(null);
    try {
      const updated = await portalApi.setCommonDriveDeadline(
        drive.id,
        {
          newCutoffAtUtc: utcIso,
          roleIds: commonRoleIds,
          expectedVersions,
          reason: commonDeadlineReason.trim(),
          reopenClosedRoles: commonReopenClosed,
        },
        session.csrfToken,
      );
      setDrive(updated);
      setCommonDeadlineOpen(false);
      setBanner({
        tone: 'success',
        title: `Common deadline applied to ${commonRoleIds.length} ${commonRoleIds.length === 1 ? 'role' : 'roles'}`,
        message:
          'Individual deadline overrides remain available per role. Previous deadline history and existing applications stay preserved.',
      });
    } catch (err) {
      setCommonDeadlineErr(
        err instanceof ApiClientError ? err.message : 'Unable to apply common deadline.',
      );
    } finally {
      setCommonDeadlineBusy(false);
    }
  }

  async function confirmCloseRole() {
    if (!session || !drive || !closeTarget || closeBusy) return;
    if (closeReason.trim().length < 10) {
      setCloseErr('Provide a clear reason (at least 10 characters).');
      return;
    }
    setCloseBusy(true);
    setCloseErr(null);
    try {
      const updated = await portalApi.closeDriveRole(
        drive.id,
        closeTarget.id,
        { expectedVersion: closeTarget.version, reason: closeReason.trim() },
        session.csrfToken,
      );
      setDrive(updated);
      setCloseTarget(null);
      setBanner({
        tone: 'info',
        title: 'Role closed',
        message: 'No further applications will be accepted for this role.',
      });
    } catch (err) {
      setCloseErr(err instanceof ApiClientError ? err.message : 'Unable to close role.');
    } finally {
      setCloseBusy(false);
    }
  }

  async function openCancel(target: {
    type: 'DRIVE' | 'ROLE';
    role: DriveRoleSummary | null;
    version: number;
    label: string;
  }) {
    if (!drive) return;
    setCancelTarget(target);
    setCancelReason('');
    setCancelAck(false);
    setCancelErr(null);
    setCancelImpact(null);
    setCancelImpactLoading(true);
    try {
      const imp =
        target.type === 'DRIVE'
          ? await portalApi.getDriveCancellationImpact(drive.id)
          : await portalApi.getRoleCancellationImpact(drive.id, target.role!.id);
      setCancelImpact(imp);
    } catch (err) {
      setCancelErr(
        err instanceof ApiClientError ? err.message : 'Unable to load cancellation impact preview.',
      );
    } finally {
      setCancelImpactLoading(false);
    }
  }

  async function confirmCancel() {
    if (!session || !drive || !cancelTarget || cancelBusy) return;
    if (cancelReason.trim().length < 10) {
      setCancelErr('Provide a clear cancellation reason (at least 10 characters).');
      return;
    }
    if (!cancelAck) {
      setCancelErr('Confirm that you reviewed the impact summary before cancelling.');
      return;
    }
    setCancelBusy(true);
    setCancelErr(null);
    try {
      const res =
        cancelTarget.type === 'DRIVE'
          ? await portalApi.cancelDrive(
              drive.id,
              {
                expectedVersion: cancelTarget.version,
                reason: cancelReason.trim(),
                confirmedCascade: true,
              },
              session.csrfToken,
            )
          : await portalApi.cancelDriveRole(
              drive.id,
              cancelTarget.role!.id,
              {
                expectedVersion: cancelTarget.version,
                reason: cancelReason.trim(),
                confirmedCascade: true,
              },
              session.csrfToken,
            );
      setDrive(res.drive);
      setCancelTarget(null);
      setBanner({
        tone: 'danger',
        title: `${cancelTarget.type === 'DRIVE' ? 'Drive' : 'Role'} cancelled`,
        message: `Cancelled ${res.impact.applicationsToCancel} applications and ${res.impact.unsentEmailsToCancel} unsent email reminders. Published round outcomes and verified offers remain preserved.`,
      });
    } catch (err) {
      setCancelErr(err instanceof ApiClientError ? err.message : 'Unable to cancel.');
    } finally {
      setCancelBusy(false);
    }
  }

  async function submitAssignCoordinator() {
    if (!session || !drive || assignBusy) return;
    if (!assignUserId) {
      setAssignErr('Select an active coordinator for this placement season.');
      return;
    }
    setAssignBusy(true);
    setAssignErr(null);
    try {
      const updated = await portalApi.assignDriveCoordinator(
        drive.id,
        { userId: assignUserId, scope: assignScope },
        session.csrfToken,
      );
      setDrive(updated);
      setAssignOpen(false);
      setBanner({
        tone: 'success',
        title: 'Coordinator assigned',
        message: 'Assignment recorded in Activity History.',
      });
    } catch (err) {
      setAssignErr(err instanceof ApiClientError ? err.message : 'Unable to assign coordinator.');
    } finally {
      setAssignBusy(false);
    }
  }

  async function confirmRevokeAssignment() {
    if (!session || !drive || !revokeTarget || revokeBusy) return;
    if (revokeReason.trim().length < 5) {
      setRevokeErr('Enter a brief reason (at least 5 characters).');
      return;
    }
    setRevokeBusy(true);
    setRevokeErr(null);
    try {
      const updated = await portalApi.revokeDriveAssignment(
        drive.id,
        revokeTarget.id,
        {
          reason: revokeReason.trim(),
          allowOrphanDrive: isAdmin && revokeAllowOrphan ? true : undefined,
        },
        session.csrfToken,
      );
      setDrive(updated);
      setRevokeTarget(null);
      setBanner({
        tone: 'info',
        title: 'Coordinator assignment removed',
        message: 'Removal reason and historical attribution remain preserved in Activity History.',
      });
    } catch (err) {
      setRevokeErr(err instanceof ApiClientError ? err.message : 'Could not remove assignment.');
    } finally {
      setRevokeBusy(false);
    }
  }

  function toggleRoleExpanded(roleId: string) {
    setExpandedRoleIds((prev) => {
      const next = new Set(prev);
      if (next.has(roleId)) next.delete(roleId);
      else next.add(roleId);
      return next;
    });
  }

  const eligibleCoords =
    staffOpts?.assignableCoordinators.filter(
      (c) =>
        drive &&
        c.seasonIds.includes(drive.seasonId) &&
        !drive.assignments.some((a) => a.userId === c.userId && a.revokedAt === null),
    ) ?? [];

  return (
    <PortalShell
      role={isAdmin ? 'admin' : 'coordinator'}
      roleLabel={isAdmin ? 'Administrator' : 'T&P Coordinator'}
      userName={session?.user.fullName ?? 'T&P Staff'}
      userSubtitle={session?.user.institutionalEmail ?? 'Placement Cell'}
      navItems={isAdmin ? ADMIN_NAV : COORDINATOR_NAV}
      activeNavId="drives"
      onSelectNav={isAdmin ? handleAdminNav : handleCoordinatorNav}
      onSignOut={session ? () => void startSignOut() : undefined}
      signOutState={signOutState}
      onRetrySignOut={() => void retrySignOut()}
      pageTitle={drive ? drive.companyName : 'Recruitment Drive'}
      pageSubtitle={
        drive
          ? `${drive.driveTitle ? `${drive.driveTitle} · ` : ''}Season ${drive.seasonCode}`
          : 'Loading recruitment drive details'
      }
      headerActions={
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => window.location.assign(dirHref)}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Directory
          </Button>
          <Button variant="secondary" size="sm" onClick={() => void reload()}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Refresh
          </Button>
        </div>
      }
    >
      {loading ? (
        <div className="rounded-lg border border-civic-border-soft bg-white p-8">
          <LoadingState label="Loading drive workspace..." />
        </div>
      ) : loadError || !drive ? (
        <div className="rounded-lg border border-civic-border-soft bg-white p-8">
          <UnavailableState
            title="Drive unavailable"
            description={loadError ?? 'The requested drive could not be found.'}
            action={
              <Button variant="primary" onClick={() => window.location.assign(dirHref)}>
                Back to Directory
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

          {/* Access & Lifecycle Status Banners */}
          {drive.status === 'CANCELLED' ? (
            <AlertBanner tone="danger" title="Drive cancelled — read-only historical record">
              {drive.cancellationReason ?? 'This drive has been cancelled.'}
              {drive.cancelledAt ? ` · ${formatIstDateTime(drive.cancelledAt)}` : ''}
            </AlertBanner>
          ) : null}

          {drive.peerDataHiddenForSelfConflict ? (
            <AlertBanner tone="warning" title="Personal participation restriction">
              Because you are listed as a student participant in this drive, management actions,
              recruiter contact details, applicant lists, outcomes, and notifications are hidden.
              You can still review the public drive details, job descriptions, compensation, and
              eligibility criteria below.
            </AlertBanner>
          ) : !drive.canManage ? (
            <AlertBanner tone="info" title="Read-only cross-drive view">
              You are viewing this drive in read-only mode. Only assigned coordinators and
              administrators can edit, publish, change deadlines, close, or cancel it.
            </AlertBanner>
          ) : null}

          {/* 8 Progressive Drive Workspace Tabs */}
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList>
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="roles">Roles and JDs ({drive.roles.length})</TabsTrigger>
              <TabsTrigger value="eligibility">Eligibility</TabsTrigger>
              <TabsTrigger value="applications">Applications</TabsTrigger>
              <TabsTrigger value="notifications">Notifications</TabsTrigger>
              <TabsTrigger value="progress">Recruitment Progress</TabsTrigger>
              <TabsTrigger value="results">Results</TabsTrigger>
              <TabsTrigger value="activity">Activity History ({drive.activity.length})</TabsTrigger>
            </TabsList>

            {/* Tab 1: Overview */}
            <TabsContent value="overview" className="mt-4 space-y-4">
              <div className="grid gap-4 lg:grid-cols-3">
                <section className="rounded-lg border border-civic-border-soft bg-white p-5 lg:col-span-2 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-bold text-civic-ink">{drive.companyName}</h2>
                        <Badge tone={recruitmentStageBadge(drive.recruitmentStageSummary).tone}>
                          {recruitmentStageBadge(drive.recruitmentStageSummary).label}
                        </Badge>
                        {drive.status === 'DRAFT' ? (
                          <Badge tone="neutral">Draft</Badge>
                        ) : drive.status === 'PUBLISHED' ? (
                          <Badge tone="info">Published</Badge>
                        ) : (
                          <Badge tone="danger">Cancelled</Badge>
                        )}
                        {drive.canManage ? (
                          <Badge tone="teal">
                            {isAdmin ? 'Administrator' : 'Assigned Coordinator'}
                          </Badge>
                        ) : (
                          <Badge tone="neutral">Read-Only</Badge>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-civic-subtle-text">
                        Season <span className="font-mono">{drive.seasonCode}</span> (
                        {drive.seasonStatus === 'ARCHIVED'
                          ? 'Archived'
                          : drive.seasonStatus === 'OPEN'
                            ? 'Active'
                            : drive.seasonStatus}
                        ) · {drive.roles.length} {drive.roles.length === 1 ? 'role' : 'roles'} ·{' '}
                        {drive.documents.filter((doc) => doc.status === 'ACTIVE').length} active{' '}
                        {drive.documents.filter((doc) => doc.status === 'ACTIVE').length === 1
                          ? 'PDF'
                          : 'PDFs'}
                      </p>
                    </div>
                    {drive.canManage && drive.status !== 'CANCELLED' ? (
                      <Button variant="secondary" size="sm" onClick={openEditDrive}>
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        Edit Drive Details
                      </Button>
                    ) : null}
                  </div>

                  <Separator />

                  <dl className="grid gap-4 text-sm sm:grid-cols-2">
                    <div>
                      <dt className="text-[11px] font-bold uppercase tracking-wide text-civic-subtle-text">
                        Drive Title
                      </dt>
                      <dd className="mt-0.5 text-civic-ink">
                        {drive.driveTitle ?? drive.companyName}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-bold uppercase tracking-wide text-civic-subtle-text">
                        Company Website
                      </dt>
                      <dd className="mt-0.5">
                        {safeHttpsHref(drive.companyWebsite) ? (
                          <a
                            href={safeHttpsHref(drive.companyWebsite)!}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-civic-sapphire-dark underline"
                          >
                            <span>{drive.companyWebsite}</span>
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </a>
                        ) : (
                          <span className="text-civic-subtle-text">Not provided</span>
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-bold uppercase tracking-wide text-civic-subtle-text">
                        Multi-Role Applications
                      </dt>
                      <dd className="mt-0.5 text-civic-ink">
                        {drive.allowMultipleRoles
                          ? 'Allowed (eligible students may apply to multiple roles)'
                          : 'Restricted to one role per drive'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-bold uppercase tracking-wide text-civic-subtle-text">
                        Created By
                      </dt>
                      <dd className="mt-0.5 text-civic-ink">
                        {drive.createdByName}{' '}
                        <span className="font-mono text-xs text-civic-subtle-text">
                          ({drive.createdByCode})
                        </span>
                        {drive.createdByStatus !== 'ACTIVE' ? (
                          <Badge tone="neutral" className="ml-1.5">
                            Inactive
                          </Badge>
                        ) : null}
                      </dd>
                    </div>
                  </dl>

                  {drive.companyDescription ? (
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wide text-civic-subtle-text">
                        Company Overview (Student-Visible)
                      </p>
                      <p className="mt-1 whitespace-pre-wrap text-sm text-civic-ink-secondary">
                        {drive.companyDescription}
                      </p>
                    </div>
                  ) : null}

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wide text-civic-subtle-text">
                        Tentative Timeline
                      </p>
                      <p className="mt-1 whitespace-pre-wrap text-sm text-civic-muted">
                        {drive.timelineNotes ?? 'Not provided'}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wide text-civic-subtle-text">
                        Joining Details
                      </p>
                      <p className="mt-1 whitespace-pre-wrap text-sm text-civic-muted">
                        {drive.joiningDetails ?? 'Not provided'}
                      </p>
                    </div>
                  </div>

                  {drive.additionalInstructions ? (
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wide text-civic-subtle-text">
                        Additional Instructions
                      </p>
                      <p className="mt-1 whitespace-pre-wrap text-sm text-civic-muted">
                        {drive.additionalInstructions}
                      </p>
                    </div>
                  ) : null}
                </section>

                {/* Right Rail: Confidential Contacts + Coordinator Assignments */}
                <div className="space-y-4">
                  <section className="rounded-lg border border-civic-border-soft bg-white p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-bold uppercase tracking-wide text-civic-ink">
                        Recruiter Contacts
                      </h3>
                      <Badge tone="teal">
                        <Lock className="mr-1 h-3 w-3" aria-hidden="true" />
                        Internal Only
                      </Badge>
                    </div>
                    {!drive.confidentialContactsVisible ? (
                      <p className="text-xs text-civic-muted">
                        Confidential recruiter contact details and supporting references are
                        restricted to assigned coordinators and administrators.
                      </p>
                    ) : (
                      <dl className="space-y-2 text-xs">
                        <div>
                          <dt className="font-semibold text-civic-subtle-text">Name</dt>
                          <dd className="text-civic-ink">
                            {drive.recruiterContactName ?? 'Not provided'}
                          </dd>
                        </div>
                        <div>
                          <dt className="font-semibold text-civic-subtle-text">Email</dt>
                          <dd className="font-mono text-civic-ink">
                            {drive.recruiterContactEmail ?? 'Not provided'}
                          </dd>
                        </div>
                        <div>
                          <dt className="font-semibold text-civic-subtle-text">Phone</dt>
                          <dd className="font-mono text-civic-ink">
                            {drive.recruiterContactPhone ?? 'Not provided'}
                          </dd>
                        </div>
                        {safeHttpsHref(drive.supportingRefUrl) ? (
                          <div>
                            <dt className="font-semibold text-civic-subtle-text">
                              Supporting Reference
                            </dt>
                            <dd>
                              <a
                                href={safeHttpsHref(drive.supportingRefUrl)!}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-civic-sapphire-dark underline"
                              >
                                <span>Open reference</span>
                                <ExternalLink className="h-3 w-3" aria-hidden="true" />
                              </a>
                            </dd>
                          </div>
                        ) : null}
                      </dl>
                    )}
                  </section>

                  <section className="rounded-lg border border-civic-border-soft bg-white p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-bold uppercase tracking-wide text-civic-ink">
                        Coordinator Assignments
                      </h3>
                      {drive.canAssignCoordinators && drive.status !== 'CANCELLED' ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setAssignErr(null);
                            setAssignUserId(eligibleCoords[0]?.userId ?? '');
                            setAssignScope('FULL_COORDINATOR');
                            setAssignOpen(true);
                          }}
                        >
                          <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                          Assign
                        </Button>
                      ) : null}
                    </div>
                    {drive.assignments.length === 0 ? (
                      <p className="text-xs text-civic-muted">
                        No coordinators are currently assigned.
                      </p>
                    ) : (
                      <ul className="divide-y divide-civic-border-hairline text-xs">
                        {drive.assignments.map((a) => (
                          <li key={a.id} className="py-2 first:pt-0 last:pb-0">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <p className="font-semibold text-civic-ink">
                                  {a.fullName}
                                  {a.userStatus !== 'ACTIVE' ? (
                                    <Badge tone="neutral" className="ml-1.5">
                                      Inactive
                                    </Badge>
                                  ) : null}
                                </p>
                                <p className="font-mono text-[11px] text-civic-subtle-text">
                                  {a.scope === 'FULL_COORDINATOR'
                                    ? 'Full Access (Equal Manager)'
                                    : 'Legacy Read-Only'}
                                  {drive.isSelfParticipant && a.userId === session?.user.id
                                    ? ' · Restricted (self-participant)'
                                    : ''}
                                </p>
                                {a.revokedAt ? (
                                  <p className="text-[11px] text-civic-subtle-text">
                                    Removed {formatIstDateTime(a.revokedAt)}
                                    {a.revokedByName ? ` by ${a.revokedByName}` : ''}
                                    {a.revokeReason ? ` · “${a.revokeReason}”` : ''}
                                  </p>
                                ) : a.status === 'LOCKED_CONFLICT_OF_INTEREST' ? (
                                  <p className="text-[11px] text-status-warning-fg">
                                    Locked (conflict restriction)
                                  </p>
                                ) : null}
                              </div>
                              {drive.canAssignCoordinators && !a.revokedAt ? (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => {
                                    setRevokeTarget({
                                      id: a.id,
                                      fullName: a.fullName,
                                      isLastFull:
                                        a.scope === 'FULL_COORDINATOR' &&
                                        a.status === 'ACTIVE' &&
                                        drive.activeFullCoordinatorCount <= 1,
                                    });
                                    setRevokeReason('');
                                    setRevokeAllowOrphan(false);
                                    setRevokeErr(null);
                                  }}
                                >
                                  Remove
                                </Button>
                              ) : null}
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                </div>
              </div>

              {/* Quick summary link to PDF documents + separated Danger Zone */}
              <div className="grid gap-4 lg:grid-cols-3">
                <section className="rounded-lg border border-civic-border-soft bg-white p-4 lg:col-span-2 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <h3 className="flex items-center gap-1.5 text-sm font-bold text-civic-ink">
                      <FileText className="h-4 w-4 text-civic-sapphire-dark" aria-hidden="true" />
                      PDF Job Descriptions &amp; Supporting Documents
                    </h3>
                    <p className="text-xs text-civic-muted">
                      {drive.documents.filter((doc) => doc.status === 'ACTIVE').length} active{' '}
                      {drive.documents.filter((doc) => doc.status === 'ACTIVE').length === 1
                        ? 'attachment'
                        : 'attachments'}{' '}
                      (common drive JDs, role-specific PDFs, and internal sheets).
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setActiveTab('roles')}
                  >
                    Manage Roles &amp; PDFs
                  </Button>
                </section>

                {drive.canManage && drive.status !== 'CANCELLED' ? (
                  <section className="rounded-lg border border-status-danger-border/70 bg-status-danger-bg/20 p-4 space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-status-danger-fg">
                      Danger Zone
                    </h3>
                    <p className="text-xs text-civic-muted">
                      Permanent action separated from routine editing. Cancels active roles and
                      unsent reminders while keeping history.
                    </p>
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={() =>
                        void openCancel({
                          type: 'DRIVE',
                          role: null,
                          version: drive.version,
                          label: drive.companyName,
                        })
                      }
                    >
                      <XCircle className="h-4 w-4" aria-hidden="true" />
                      Cancel Drive
                    </Button>
                  </section>
                ) : null}
              </div>
            </TabsContent>

            {/* Tab 2: Roles and JDs */}
            <TabsContent value="roles" className="mt-4 space-y-6">
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-civic-ink">Job Roles &amp; Descriptions</h2>
                    <p className="text-xs text-civic-muted">
                      Each role keeps its own compensation unit, deadline (IST), display criteria,
                      linked PDFs, and revision history.
                    </p>
                  </div>
                  {drive.canManage && drive.status !== 'CANCELLED' ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {drive.roles.filter((r) => r.status !== 'CANCELLED').length > 1 ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={openCommonDeadlineDialog}
                        >
                          <CalendarClock className="h-4 w-4" aria-hidden="true" />
                          Set Common Deadline
                        </Button>
                      ) : null}
                      <Button variant="primary" size="sm" onClick={openNewRole}>
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        Add Job Role
                      </Button>
                    </div>
                  ) : null}
                </div>

                {drive.roles.length === 0 ? (
                  <div className="rounded-lg border border-civic-border-soft bg-white p-8">
                    <EmptyState
                      title="No job roles added yet"
                      description="Add a single role or multiple roles to prepare this recruitment drive for publication."
                      action={
                        drive.canManage && drive.status !== 'CANCELLED' ? (
                          <Button variant="primary" size="sm" onClick={openNewRole}>
                            <Plus className="h-4 w-4" aria-hidden="true" />
                            Add First Role
                          </Button>
                        ) : undefined
                      }
                    />
                  </div>
                ) : (
                  <div className="space-y-3">
                    {drive.roles.map((role) => {
                      const pub = publicationStatusBadge(role.publicationStatus);
                      const win = applicationWindowBadge(role.applicationWindowStatus);
                      const dhList = drive.deadlineHistory[role.id] ?? [];
                      const revList = drive.roleRevisions[role.id] ?? [];
                      const linkedDocs = drive.documents.filter(
                        (doc) =>
                          doc.status === 'ACTIVE' &&
                          (doc.isDriveCommon || doc.linkedRoleIds.includes(role.id)),
                      );
                      const expanded = expandedRoleIds.has(role.id);
                      const canExtendOrReopen =
                        role.status === 'PUBLISHED_OPEN' ||
                        role.canReopenByDeadlineExtension;

                      return (
                        <section
                          key={role.id}
                          className="rounded-lg border border-civic-border-soft bg-white overflow-hidden"
                        >
                          {/* Compact Summary Row */}
                          <div className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => toggleRoleExpanded(role.id)}
                                  aria-expanded={expanded}
                                  className="inline-flex items-center gap-1.5 text-left text-base font-bold text-civic-ink hover:text-civic-sapphire-dark"
                                >
                                  {expanded ? (
                                    <ChevronDown className="h-4 w-4 shrink-0 text-civic-subtle-text" aria-hidden="true" />
                                  ) : (
                                    <ChevronRight className="h-4 w-4 shrink-0 text-civic-subtle-text" aria-hidden="true" />
                                  )}
                                  <span>{role.title}</span>
                                </button>
                                <Badge tone="neutral">{JOB_TYPE_LABELS[role.jobType]}</Badge>
                                <Badge tone={pub.tone}>{pub.label}</Badge>
                                {role.publicationStatus === 'PUBLISHED' ? (
                                  <Badge tone={win.tone}>{win.label}</Badge>
                                ) : null}
                              </div>
                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pl-5 text-xs text-civic-muted tabular-nums">
                                <span className="font-semibold text-civic-ink">
                                  {formatRoleCompSummary(role)}
                                </span>
                                <span>
                                  {role.locations.length > 0
                                    ? role.locations.join(', ')
                                    : 'Location not set'}
                                  {role.workMode ? ` · ${WORK_MODE_LABELS[role.workMode]}` : ''}
                                </span>
                                <span className="font-mono text-[11.5px]">
                                  Due: {formatIstDateTime(role.cutoffAt)}
                                </span>
                                <span>
                                  {linkedDocs.length}{' '}
                                  {linkedDocs.length === 1 ? 'PDF' : 'PDFs'}
                                </span>
                                {role.existingApplicationsCount > 0 ? (
                                  <span>
                                    {role.existingApplicationsCount}{' '}
                                    {role.existingApplicationsCount === 1
                                      ? 'application'
                                      : 'applications'}
                                  </span>
                                ) : null}
                              </div>
                            </div>

                            {drive.canManage && role.status !== 'CANCELLED' ? (
                              <div className="flex flex-wrap items-center gap-2 pl-5 lg:pl-0">
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={() => openEditRole(role)}
                                >
                                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                                  Edit
                                </Button>
                                {role.status === 'DRAFT' ? (
                                  <Button
                                    variant="primary"
                                    size="sm"
                                    onClick={() => {
                                      setPublishTarget(role);
                                      setPublishConfirmed(false);
                                      setPublishUndisclosedAck(false);
                                      setPublishErr(null);
                                    }}
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                    Review &amp; Publish
                                  </Button>
                                ) : null}
                                {canExtendOrReopen ? (
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => {
                                      setDeadlineTarget(role);
                                      setNewDeadlineIst(formatUtcIsoToIstInput(role.cutoffAt));
                                      setDeadlineReason('');
                                      setReopenApplications(
                                        role.status === 'CLOSED' ||
                                          role.applicationWindowStatus === 'EXPIRED',
                                      );
                                      setDeadlineErr(null);
                                    }}
                                  >
                                    <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                                    {role.status === 'CLOSED' ||
                                    role.applicationWindowStatus === 'EXPIRED'
                                      ? 'Extend & Reopen'
                                      : 'Change Deadline'}
                                  </Button>
                                ) : null}
                                {role.status === 'PUBLISHED_OPEN' ? (
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => {
                                      setCloseTarget(role);
                                      setCloseReason('');
                                      setCloseErr(null);
                                    }}
                                  >
                                    Close Role
                                  </Button>
                                ) : null}
                              </div>
                            ) : (
                              <div className="pl-5 lg:pl-0">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => toggleRoleExpanded(role.id)}
                                >
                                  {expanded ? 'Collapse' : 'View Details'}
                                </Button>
                              </div>
                            )}
                          </div>

                          {/* Always-visible blockers / undisclosed advisory */}
                          {role.requiresManualEligibilityAdvisory ? (
                            <div className="border-t border-civic-border-hairline px-4 py-2.5">
                              <AlertBanner
                                tone="warning"
                                title="Manual eligibility approval required (Undisclosed FTE CTC)"
                              >
                                Eligible student rosters must be manually approved and never bypass
                                institutional offer-limit restrictions.
                              </AlertBanner>
                            </div>
                          ) : null}

                          {role.status === 'DRAFT' && role.publishBlockers.length > 0 ? (
                            <div className="border-t border-status-warning-border/60 bg-status-warning-bg/30 px-4 py-2.5 text-xs text-status-warning-fg">
                              <p className="font-bold">Required before publishing:</p>
                              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                                {role.publishBlockers.map((b) => (
                                  <li key={b}>{b}</li>
                                ))}
                              </ul>
                            </div>
                          ) : null}

                          {/* Expandable Details */}
                          {expanded ? (
                            <div className="border-t border-civic-border-soft bg-civic-surface-subtle/40 p-4 space-y-4">
                              <div className="grid gap-3 rounded-md border border-civic-border-soft bg-white p-3.5 text-sm sm:grid-cols-2 lg:grid-cols-4">
                                <div>
                                  <p className="text-[11px] font-bold uppercase tracking-wide text-civic-subtle-text">
                                    Compensation
                                  </p>
                                  <p className="mt-0.5 font-semibold text-civic-ink tabular-nums">
                                    {formatRoleCompSummary(role)}
                                  </p>
                                  {role.internshipDurationMonths ? (
                                    <p className="text-xs text-civic-muted">
                                      Duration: {role.internshipDurationMonths}{' '}
                                      {role.internshipDurationMonths === 1 ? 'month' : 'months'}
                                    </p>
                                  ) : null}
                                </div>
                                <div>
                                  <p className="text-[11px] font-bold uppercase tracking-wide text-civic-subtle-text">
                                    Locations &amp; Mode
                                  </p>
                                  <p className="mt-0.5 text-civic-ink">
                                    {role.locations.length > 0
                                      ? role.locations.join(', ')
                                      : 'Not set'}
                                  </p>
                                  {role.workMode ? (
                                    <p className="text-xs text-civic-muted">
                                      {WORK_MODE_LABELS[role.workMode]}
                                    </p>
                                  ) : null}
                                </div>
                                <div>
                                  <p className="text-[11px] font-bold uppercase tracking-wide text-civic-subtle-text">
                                    Application Deadline
                                  </p>
                                  <p className="mt-0.5 font-mono text-xs text-civic-ink tabular-nums">
                                    {formatIstDateTime(role.cutoffAt)}
                                  </p>
                                  {role.publishedAt ? (
                                    <p className="text-[11px] text-civic-subtle-text">
                                      Published {formatIstDateTime(role.publishedAt)}
                                    </p>
                                  ) : null}
                                </div>
                                <div>
                                  <p className="text-[11px] font-bold uppercase tracking-wide text-civic-subtle-text">
                                    Fixed / Variable / Bonus
                                  </p>
                                  <p className="mt-0.5 text-xs text-civic-muted tabular-nums">
                                    {role.fixedCtcInr || role.variableCtcInr || role.bonusNotes
                                      ? [
                                          role.fixedCtcInr
                                            ? `Fixed: ${formatDisclosureComponent('CTC', 'DISCLOSED', role.fixedCtcInr)}`
                                            : null,
                                          role.variableCtcInr
                                            ? `Var: ${formatDisclosureComponent('CTC', 'DISCLOSED', role.variableCtcInr)}`
                                            : null,
                                        ]
                                          .filter(Boolean)
                                          .join(' · ') || '—'
                                      : '—'}
                                  </p>
                                  {role.bonusNotes ? (
                                    <p className="text-[11px] text-civic-muted">{role.bonusNotes}</p>
                                  ) : null}
                                </div>
                              </div>

                              {role.description ? (
                                <div>
                                  <p className="text-[11px] font-bold uppercase tracking-wide text-civic-subtle-text">
                                    Job Description (Text)
                                  </p>
                                  <p className="mt-1 whitespace-pre-wrap text-sm text-civic-ink-secondary">
                                    {role.description}
                                  </p>
                                </div>
                              ) : null}

                              {linkedDocs.length > 0 ? (
                                <div>
                                  <p className="text-[11px] font-bold uppercase tracking-wide text-civic-subtle-text">
                                    Linked PDF Attachments
                                  </p>
                                  <div className="mt-1.5 flex flex-wrap gap-2">
                                    {linkedDocs.map((doc) => {
                                      const av =
                                        doc.versions.find(
                                          (v) => v.versionNo === doc.activeVersionNo,
                                        ) ?? doc.versions[0];
                                      if (!av) return null;
                                      return (
                                        <button
                                          key={doc.id}
                                          type="button"
                                          onClick={() =>
                                            setQuickPreview({
                                              docId: doc.id,
                                              title: doc.title,
                                              versionNo: av.versionNo,
                                              filename: av.originalFilename,
                                            })
                                          }
                                          className="inline-flex items-center gap-1.5 rounded-md border border-civic-border bg-white px-2.5 py-1.5 text-xs font-medium text-civic-ink hover:border-civic-sapphire hover:text-civic-sapphire-dark"
                                        >
                                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                                          <span>
                                            {doc.title} (v{av.versionNo})
                                          </span>
                                          {doc.isDriveCommon ? (
                                            <span className="text-[10px] text-civic-subtle-text">
                                              · Common
                                            </span>
                                          ) : null}
                                          {doc.visibility === 'INTERNAL_ONLY' ? (
                                            <Lock className="h-3 w-3 text-status-warning-fg" aria-hidden="true" />
                                          ) : null}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              ) : null}

                              <div className="grid gap-4 sm:grid-cols-2">
                                <div>
                                  <p className="text-[11px] font-bold uppercase tracking-wide text-civic-subtle-text">
                                    Recruiter-Stated Eligibility (Informational Only)
                                  </p>
                                  <p className="mt-1 text-xs text-civic-ink-secondary">
                                    {role.eligibilitySummaryText || 'No summary recorded yet.'}
                                  </p>
                                  {role.displayCriteria ? (
                                    <ul className="mt-1.5 space-y-0.5 text-xs text-civic-muted">
                                      {(role.displayCriteria.eligibleBranches ?? []).length > 0 ? (
                                        <li>
                                          Branches:{' '}
                                          {(role.displayCriteria.eligibleBranches ?? []).join(', ')}
                                        </li>
                                      ) : null}
                                      {role.displayCriteria.tenthMin ? (
                                        <li>
                                          Class 10th: {role.displayCriteria.tenthMin.value} (
                                          {role.displayCriteria.tenthMin.scale})
                                        </li>
                                      ) : null}
                                      {role.displayCriteria.twelfthMin ? (
                                        <li>
                                          Class 12th: {role.displayCriteria.twelfthMin.value} (
                                          {role.displayCriteria.twelfthMin.scale})
                                        </li>
                                      ) : null}
                                      {role.displayCriteria.ugCgpaMin ? (
                                        <li>
                                          UG CGPA: {role.displayCriteria.ugCgpaMin.value} (
                                          {role.displayCriteria.ugCgpaMin.scale})
                                        </li>
                                      ) : null}
                                    </ul>
                                  ) : null}
                                  <p className="mt-1 text-[11px] text-civic-subtle-text">
                                    Displayed for awareness only. Final eligibility is verified
                                    separately through the approved roster process.
                                  </p>
                                </div>

                                <div>
                                  <p className="text-[11px] font-bold uppercase tracking-wide text-civic-subtle-text">
                                    Tentative Selection Process
                                  </p>
                                  {role.tentativeProcessSteps.length === 0 ? (
                                    <p className="mt-1 text-xs text-civic-muted">
                                      Not recorded yet.
                                    </p>
                                  ) : (
                                    <ol className="mt-1 list-decimal space-y-1 pl-4 text-xs text-civic-ink-secondary">
                                      {role.tentativeProcessSteps.map((step, idx) => (
                                        <li key={`${step.title}-${idx}`}>
                                          <strong>{step.title}</strong>
                                          {step.mode ? ` · ${step.mode}` : ''}
                                          {step.tentativeDate ? ` · ${step.tentativeDate}` : ''}
                                        </li>
                                      ))}
                                    </ol>
                                  )}
                                </div>
                              </div>

                              {dhList.length > 0 ? (
                                <div className="border-t border-civic-border-hairline pt-3">
                                  <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-civic-subtle-text">
                                    <History className="h-3.5 w-3.5" aria-hidden="true" />
                                    Deadline Revision History
                                  </p>
                                  <ul className="mt-1.5 space-y-1 text-xs text-civic-muted">
                                    {dhList.map((dh) => (
                                      <li key={dh.id}>
                                        <span className="font-mono font-semibold text-civic-ink">
                                          Rev {dh.revisionNo}
                                        </span>
                                        :{' '}
                                        {dh.previousCutoffAt
                                          ? formatIstDateTime(dh.previousCutoffAt)
                                          : 'Draft'}{' '}
                                        →{' '}
                                        <strong className="font-mono text-civic-ink">
                                          {formatIstDateTime(dh.newCutoffAt)}
                                        </strong>{' '}
                                        · {dh.changedByName}
                                        {dh.changedByStatus !== 'ACTIVE' ? ' (Inactive)' : ''} ·{' '}
                                        {dh.reason}
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              ) : null}

                              {revList.length > 0 ? (
                                <div className="border-t border-civic-border-hairline pt-3">
                                  <p className="text-[11px] font-bold uppercase tracking-wide text-civic-subtle-text">
                                    Role &amp; Material Revision History
                                  </p>
                                  <ul className="mt-1.5 space-y-1.5 text-xs text-civic-muted">
                                    {revList.map((rv) => (
                                      <li
                                        key={rv.id}
                                        className="flex flex-wrap items-center justify-between gap-2 rounded border border-civic-border-hairline bg-white px-2.5 py-1.5"
                                      >
                                        <div className="space-y-0.5">
                                          <div className="flex flex-wrap items-center gap-1.5">
                                            <span className="font-mono font-semibold text-civic-ink">
                                              Rev {rv.revisionNo}
                                            </span>
                                            <Badge tone="neutral">{rv.changeType}</Badge>
                                            {rv.changeCategories.map((cat) => (
                                              <Badge key={cat} tone="info">
                                                {cat}
                                              </Badge>
                                            ))}
                                            {rv.isMaterialChange ? (
                                              <Badge tone="warning">Material Change</Badge>
                                            ) : null}
                                            {rv.linkedDocumentVersionIds.length > 0 ? (
                                              <span className="text-[11px] text-civic-subtle-text">
                                                {rv.linkedDocumentVersionIds.length} linked PDF{' '}
                                                {rv.linkedDocumentVersionIds.length === 1
                                                  ? 'version'
                                                  : 'versions'}
                                              </span>
                                            ) : null}
                                          </div>
                                          {rv.changeReason ? (
                                            <p className="text-civic-ink-secondary">
                                              {rv.changeReason}
                                            </p>
                                          ) : null}
                                        </div>
                                        <span className="font-mono text-[11px] text-civic-subtle-text">
                                          {rv.changedByName} · {formatIstDateTime(rv.changedAt)}
                                        </span>
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              ) : null}

                              {/* Separated destructive role action */}
                              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-civic-border-hairline pt-3">
                                <span className="font-mono text-[11px] text-civic-subtle-text">
                                  Ref: {role.roleCode} · Version {role.version} · Deadline Rev{' '}
                                  {role.deadlineRevisionNo}
                                </span>
                                {drive.canManage && role.status !== 'CANCELLED' ? (
                                  <Button
                                    variant="destructive"
                                    size="sm"
                                    onClick={() =>
                                      void openCancel({
                                        type: 'ROLE',
                                        role,
                                        version: role.version,
                                        label: role.title,
                                      })
                                    }
                                  >
                                    <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                                    Cancel Role
                                  </Button>
                                ) : null}
                              </div>
                            </div>
                          ) : null}
                        </section>
                      );
                    })}
                  </div>
                )}
              </div>

              <Separator />

              {/* Full Direct PDF JD & Supporting Documents Management */}
              {session ? (
                <DriveDocumentsPanel
                  drive={drive}
                  csrfToken={session.csrfToken}
                  onUpdated={(next, notice) => {
                    setDrive(next);
                    setBanner({
                      tone: 'success',
                      title: 'Document updated',
                      message: notice,
                    });
                  }}
                />
              ) : null}
            </TabsContent>

            {/* Progressive Tabs (honest placeholders without fake data or jargon) */}
            <TabsContent value="eligibility" className="mt-4">
              <div className="rounded-lg border border-civic-border-soft bg-white p-8">
                {drive.peerDataHiddenForSelfConflict ? (
                  <EmptyState
                    title="Restricted while participating"
                    description="Individual eligibility rosters are hidden because you are a candidate in this drive."
                  />
                ) : (
                  <EmptyState
                    title="Eligibility rosters coming next"
                    description="Versioned eligibility imports, validation previews, and review requests will appear here as this drive moves forward."
                  />
                )}
              </div>
            </TabsContent>

            <TabsContent value="applications" className="mt-4">
              <div className="rounded-lg border border-civic-border-soft bg-white p-8">
                {drive.peerDataHiddenForSelfConflict ? (
                  <EmptyState
                    title="Applicant list hidden"
                    description="Peer applicant lists and submitted documents are restricted because you are participating in this drive."
                  />
                ) : (
                  <EmptyState
                    title="No applications module connected yet"
                    description="Complete applicant lists, including unsuccessful candidates and submitted resume links, will appear here once applications open."
                  />
                )}
              </div>
            </TabsContent>

            <TabsContent value="notifications" className="mt-4">
              <div className="rounded-lg border border-civic-border-soft bg-white p-6 space-y-3">
                {drive.peerDataHiddenForSelfConflict ? (
                  <EmptyState
                    title="Notification history hidden"
                    description="Drive-wide notification records are restricted while you are a candidate in this drive."
                  />
                ) : drive.cancellationNotifications.length > 0 ? (
                  <>
                    <h2 className="text-sm font-bold text-civic-ink">
                      Cancellation Notice Batches
                    </h2>
                    <ul className="divide-y divide-civic-border-hairline text-sm">
                      {drive.cancellationNotifications.map((n) => (
                        <li
                          key={n.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                        >
                          <div>
                            <p className="font-semibold text-civic-ink">
                              Drive / Role Cancellation Notice
                            </p>
                            <p className="text-xs text-civic-muted tabular-nums">
                              {n.recipientCount}{' '}
                              {n.recipientCount === 1 ? 'recipient' : 'recipients'} ·{' '}
                              {n.inAppCount} in-app published · {n.emailCount} email queued (not
                              yet dispatched) · 0 dispatched
                            </p>
                          </div>
                          <span className="font-mono text-xs text-civic-subtle-text">
                            {formatIstDateTime(n.createdAt)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <EmptyState
                    title="No notifications published yet"
                    description="Targeted invitations, announcements, and delivery tracking will appear here once notifications are published."
                  />
                )}
              </div>
            </TabsContent>

            <TabsContent value="progress" className="mt-4">
              <div className="rounded-lg border border-civic-border-soft bg-white p-8">
                <EmptyState
                  title="Recruitment rounds not configured yet"
                  description="Formal recruitment rounds, shortlists, and participation confirmations will appear here once round execution begins."
                />
              </div>
            </TabsContent>

            <TabsContent value="results" className="mt-4">
              <div className="rounded-lg border border-civic-border-soft bg-white p-8">
                {drive.peerDataHiddenForSelfConflict ? (
                  <EmptyState
                    title="Results restricted"
                    description="Peer round outcomes, shortlists, and final selections are hidden because you are a candidate in this drive."
                  />
                ) : (
                  <EmptyState
                    title="No results recorded yet"
                    description="Published round outcomes, final selections, and verified offers will appear here when recorded."
                  />
                )}
              </div>
            </TabsContent>

            {/* Tab 8: Complete Activity History */}
            <TabsContent value="activity" className="mt-4">
              <section className="rounded-lg border border-civic-border-soft bg-white">
                <div className="border-b border-civic-border-soft px-4 py-3">
                  <h2 className="text-sm font-bold text-civic-ink">
                    Recruitment Lifecycle &amp; Revision History
                  </h2>
                  <p className="text-xs text-civic-muted">
                    Append-only record of creation, JD and compensation revisions, deadlines,
                    assignments, and cancellations. Attribution is preserved even after an account
                    becomes inactive.
                  </p>
                </div>
                {drive.activity.length === 0 ? (
                  <div className="p-8">
                    <EmptyState
                      title="No activity recorded yet"
                      description="Actions taken on this drive will appear here chronologically."
                    />
                  </div>
                ) : (
                  <ul className="divide-y divide-civic-border-hairline">
                    {drive.activity.map((ev) => (
                      <li key={ev.id} className="flex flex-col gap-1 px-4 py-3 text-sm sm:flex-row sm:items-start sm:justify-between">
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-civic-ink">
                              {formatActionLabel(ev.action)}
                            </span>
                            <Badge tone="neutral">{ev.actingRoleContext}</Badge>
                          </div>
                          {ev.reason ? (
                            <p className="text-xs text-civic-ink-secondary">{ev.reason}</p>
                          ) : null}
                          <p className="text-xs text-civic-subtle-text">
                            {ev.actorName}{' '}
                            <span className="font-mono">({ev.actorCode})</span>
                            {ev.actorStatus !== 'ACTIVE' ? ' · Inactive account' : ''}
                          </p>
                        </div>
                        <span className="shrink-0 font-mono text-[11.5px] text-civic-subtle-text tabular-nums">
                          {formatIstDateTime(ev.occurredAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </TabsContent>
          </Tabs>

          {/* Edit Drive Dialog */}
          <Dialog open={editDriveOpen} onOpenChange={(o) => !edBusy && setEditDriveOpen(o)}>
            <DialogContent className="flex max-h-[calc(100dvh-2rem)] max-w-2xl flex-col overflow-hidden p-5 sm:p-6">
              <DialogHeader>
                <DialogTitle>Edit Drive Details</DialogTitle>
                <DialogDescription>
                  Updates are version-checked and logged to Activity History.
                </DialogDescription>
              </DialogHeader>
              <div className="mt-2 min-h-0 flex-1 space-y-3 overflow-y-auto py-1 pr-1">
                {edErr ? (
                  <AlertBanner tone="danger" title="Save failed">
                    {edErr}
                  </AlertBanner>
                ) : null}
                <div className="grid gap-3 sm:grid-cols-2">
                  <FormField id="ed-comp" label="Company Name" required>
                    <Input id="ed-comp" value={edCompany} onChange={(e) => setEdCompany(e.target.value)} />
                  </FormField>
                  <FormField id="ed-title" label="Drive Title">
                    <Input id="ed-title" value={edTitle} onChange={(e) => setEdTitle(e.target.value)} />
                  </FormField>
                  <FormField id="ed-web" label="Company Website (HTTPS)">
                    <Input id="ed-web" value={edWebsite} onChange={(e) => setEdWebsite(e.target.value)} />
                  </FormField>
                  <FormField id="ed-ref" label="Supporting Reference Link (Internal, HTTPS)">
                    <Input id="ed-ref" value={edRefUrl} onChange={(e) => setEdRefUrl(e.target.value)} />
                  </FormField>
                </div>
                <FormField id="ed-desc" label="Company Description (Student-Visible)">
                  <Textarea id="ed-desc" rows={2} value={edDesc} onChange={(e) => setEdDesc(e.target.value)} />
                </FormField>
                <div className="grid gap-3 rounded-md border border-civic-border-soft bg-civic-surface-subtle p-3 sm:grid-cols-3">
                  <FormField id="ed-cn" label="Recruiter Name">
                    <Input id="ed-cn" value={edCName} onChange={(e) => setEdCName(e.target.value)} />
                  </FormField>
                  <FormField id="ed-ce" label="Recruiter Email">
                    <Input id="ed-ce" type="email" value={edCEmail} onChange={(e) => setEdCEmail(e.target.value)} />
                  </FormField>
                  <FormField id="ed-cp" label="Recruiter Phone">
                    <Input id="ed-cp" value={edCPhone} onChange={(e) => setEdCPhone(e.target.value)} />
                  </FormField>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <FormField id="ed-tl" label="Tentative Timeline Notes">
                    <Textarea id="ed-tl" rows={2} value={edTimeline} onChange={(e) => setEdTimeline(e.target.value)} />
                  </FormField>
                  <FormField id="ed-jd" label="Joining Details">
                    <Textarea id="ed-jd" rows={2} value={edJoining} onChange={(e) => setEdJoining(e.target.value)} />
                  </FormField>
                </div>
                <FormField id="ed-in" label="Additional Instructions">
                  <Textarea id="ed-in" rows={2} value={edInstr} onChange={(e) => setEdInstr(e.target.value)} />
                </FormField>
                <label className="flex items-start gap-2.5 text-sm text-civic-ink">
                  <Checkbox
                    checked={edAllowMulti}
                    onCheckedChange={(c) => setEdAllowMulti(c === true)}
                    className="mt-0.5"
                  />
                  <span>Allow eligible students to apply to multiple roles in this drive</span>
                </label>
                <FormField id="ed-rsn" label="Edit Note (Optional, Logged)">
                  <Input id="ed-rsn" value={edReason} onChange={(e) => setEdReason(e.target.value)} placeholder="Updated recruiter contact per email..." />
                </FormField>
              </div>
              <DialogFooter className="mt-4 shrink-0 gap-2">
                <Button variant="secondary" disabled={edBusy} onClick={() => setEditDriveOpen(false)}>
                  Cancel
                </Button>
                <Button variant="primary" loading={edBusy} disabled={edBusy} onClick={() => void saveDriveEdit()}>
                  Save Changes
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          {/* Role Editor Dialog */}
          <Dialog
            open={roleDialogOpen}
            onOpenChange={(o) => {
              if (!o && !roleBusy) {
                if (roleDirty && !window.confirm('Discard unsaved role changes?')) return;
                setRoleDialogOpen(false);
                setRoleDirty(false);
              }
            }}
          >
            <DialogContent className="flex max-h-[calc(100dvh-2rem)] max-w-3xl flex-col overflow-hidden p-5 sm:p-6">
              <DialogHeader>
                <DialogTitle>{roleForm.id ? 'Edit Job Role' : 'Add Job Role'}</DialogTitle>
                <DialogDescription>
                  Save drafts incrementally. Exact INR amounts are preserved without rounding and
                  displayed in LPA (annual CTC) or INR per month (stipend).
                </DialogDescription>
              </DialogHeader>
              <div className="mt-2 min-h-0 flex-1 space-y-4 overflow-y-auto py-1 pr-1">
                {roleErr ? (
                  <AlertBanner tone="danger" title="Could not save role">
                    {roleErr}
                  </AlertBanner>
                ) : null}

                <div className="grid gap-3 sm:grid-cols-2">
                  <FormField id="rf-title" label="Role Title" required>
                    <Input id="rf-title" value={roleForm.title} onChange={(e) => updateRoleField('title', e.target.value)} placeholder="e.g. Software Engineer" />
                  </FormField>
                  <FormField id="rf-type" label="Opportunity Type" required>
                    <select
                      id="rf-type"
                      value={roleForm.jobType}
                      onChange={(e) => updateRoleField('jobType', e.target.value as JobType)}
                      className="h-9 w-full rounded-md border border-civic-border bg-white px-2.5 text-sm text-civic-ink"
                    >
                      {(Object.keys(JOB_TYPE_LABELS) as JobType[]).map((jt) => (
                        <option key={jt} value={jt}>
                          {JOB_TYPE_LABELS[jt]}
                        </option>
                      ))}
                    </select>
                  </FormField>
                  <FormField id="rf-locs" label="Job Locations (Comma-Separated)" hint="Required before publishing.">
                    <Input id="rf-locs" value={roleForm.locationsText} onChange={(e) => updateRoleField('locationsText', e.target.value)} placeholder="Bengaluru, Hyderabad" />
                  </FormField>
                  <FormField id="rf-mode" label="Work Mode (Optional)">
                    <select
                      id="rf-mode"
                      value={roleForm.workMode}
                      onChange={(e) => updateRoleField('workMode', e.target.value as '' | WorkMode)}
                      className="h-9 w-full rounded-md border border-civic-border bg-white px-2.5 text-sm text-civic-ink"
                    >
                      <option value="">Not specified</option>
                      <option value="ONSITE">On-site</option>
                      <option value="HYBRID">Hybrid</option>
                      <option value="REMOTE">Remote</option>
                    </select>
                  </FormField>
                </div>

                {/* Compensation — 3-state disclosure distinguishing Not Set, Undisclosed, and explicit 0 */}
                <div className="space-y-3 rounded-md border border-civic-border-soft bg-civic-surface-subtle p-3.5">
                  <p className="text-xs font-bold uppercase tracking-wide text-civic-ink">
                    Compensation Structure (INR — Exact Units)
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-2">
                      <FormField id="rf-stip-st" label="Monthly Stipend Status">
                        <select
                          id="rf-stip-st"
                          value={roleForm.stipendDisclosureStatus}
                          onChange={(e) => {
                            const next = e.target.value as CompensationDisclosureStatus;
                            setRoleForm((prev) => ({
                              ...prev,
                              stipendDisclosureStatus: next,
                              monthlyStipendInr: next === 'DISCLOSED' ? prev.monthlyStipendInr : '',
                            }));
                            setRoleDirty(true);
                          }}
                          className="h-9 w-full rounded-md border border-civic-border bg-white px-2.5 text-sm text-civic-ink"
                        >
                          <option value="NOT_SET">Not set yet</option>
                          <option value="DISCLOSED">Disclosed (enter INR/month, 0 for unpaid)</option>
                          <option value="UNDISCLOSED">Explicitly undisclosed</option>
                        </select>
                      </FormField>
                      {roleForm.stipendDisclosureStatus === 'DISCLOSED' ? (
                        <FormField id="rf-stip-amt" label="Monthly Stipend (INR/month)">
                          <Input id="rf-stip-amt" value={roleForm.monthlyStipendInr} onChange={(e) => updateRoleField('monthlyStipendInr', e.target.value)} placeholder="e.g. 45000 or 0" />
                        </FormField>
                      ) : null}
                    </div>
                    <div className="space-y-2">
                      <FormField id="rf-ctc-st" label="Annual CTC Status">
                        <select
                          id="rf-ctc-st"
                          value={roleForm.ctcDisclosureStatus}
                          onChange={(e) => {
                            const next = e.target.value as CompensationDisclosureStatus;
                            setRoleForm((prev) => ({
                              ...prev,
                              ctcDisclosureStatus: next,
                              annualCtcInr: next === 'DISCLOSED' ? prev.annualCtcInr : '',
                            }));
                            setRoleDirty(true);
                          }}
                          className="h-9 w-full rounded-md border border-civic-border bg-white px-2.5 text-sm text-civic-ink"
                        >
                          <option value="NOT_SET">Not set yet</option>
                          <option value="DISCLOSED">Disclosed (enter annual INR, e.g. 1800000)</option>
                          <option value="UNDISCLOSED">Explicitly undisclosed</option>
                        </select>
                      </FormField>
                      {roleForm.ctcDisclosureStatus === 'DISCLOSED' ? (
                        <FormField id="rf-ctc-amt" label="Annual CTC (INR per year)">
                          <Input id="rf-ctc-amt" value={roleForm.annualCtcInr} onChange={(e) => updateRoleField('annualCtcInr', e.target.value)} placeholder="e.g. 1800000" />
                        </FormField>
                      ) : null}
                    </div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <FormField id="rf-fixed" label="Fixed Component (INR, opt)">
                      <Input id="rf-fixed" value={roleForm.fixedCtcInr} onChange={(e) => updateRoleField('fixedCtcInr', e.target.value)} />
                    </FormField>
                    <FormField id="rf-var" label="Variable Component (INR, opt)">
                      <Input id="rf-var" value={roleForm.variableCtcInr} onChange={(e) => updateRoleField('variableCtcInr', e.target.value)} />
                    </FormField>
                    <FormField id="rf-dur" label="Internship Months (opt)">
                      <Input id="rf-dur" type="number" min={1} max={24} value={roleForm.internshipDurationMonths} onChange={(e) => updateRoleField('internshipDurationMonths', e.target.value)} />
                    </FormField>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <FormField id="rf-bonus" label="Bonus / Other Notes (opt)">
                      <Input id="rf-bonus" value={roleForm.bonusNotes} onChange={(e) => updateRoleField('bonusNotes', e.target.value)} />
                    </FormField>
                    <FormField id="rf-ppo" label="PPO / Conversion Notes (opt)">
                      <Input id="rf-ppo" value={roleForm.ppoDetails} onChange={(e) => updateRoleField('ppoDetails', e.target.value)} />
                    </FormField>
                  </div>
                </div>

                <FormField id="rf-desc" label="Role Job Description" hint="Required before publishing.">
                  <Textarea id="rf-desc" rows={3} value={roleForm.description} onChange={(e) => updateRoleField('description', e.target.value)} />
                </FormField>

                {roleForm.status === 'DRAFT' ? (
                  <FormField id="rf-cutoff" label="Application Deadline (IST · UTC+05:30)" hint="Converted to UTC automatically and checked against server time.">
                    <Input id="rf-cutoff" type="datetime-local" value={roleForm.cutoffIst} onChange={(e) => updateRoleField('cutoffIst', e.target.value)} />
                  </FormField>
                ) : (
                  <p className="text-xs text-civic-subtle-text">
                    Use <strong>Change Deadline</strong> on the role card to modify a published
                    deadline with audit history.
                  </p>
                )}

                <div className="space-y-3 rounded-md border border-civic-border-soft p-3.5">
                  <p className="text-xs font-bold uppercase tracking-wide text-civic-ink">
                    Recruiter-Stated Eligibility Criteria (Informational Only)
                  </p>
                  <FormField id="rf-elig" label="Summary Text">
                    <Textarea id="rf-elig" rows={2} value={roleForm.eligibilitySummaryText} onChange={(e) => updateRoleField('eligibilitySummaryText', e.target.value)} />
                  </FormField>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <FormField id="rf-br" label="Branches (comma-separated)">
                      <Input id="rf-br" value={roleForm.branchesText} onChange={(e) => updateRoleField('branchesText', e.target.value)} placeholder="CSE, IT, ECE" />
                    </FormField>
                    <FormField id="rf-ba" label="Graduating Batches (comma-separated)">
                      <Input id="rf-ba" value={roleForm.batchesText} onChange={(e) => updateRoleField('batchesText', e.target.value)} placeholder="2024-28" />
                    </FormField>
                  </div>
                </div>

                <FormField
                  id="rf-proc"
                  label="Tentative Recruitment Process (Informational — one step per line)"
                  hint="Format: Title | Mode | Tentative Date"
                >
                  <Textarea
                    id="rf-proc"
                    rows={3}
                    value={roleForm.tentativeStepsText}
                    onChange={(e) => updateRoleField('tentativeStepsText', e.target.value)}
                    placeholder="Online Screening | Remote | Feb 2027"
                  />
                </FormField>

                {roleForm.id ? (
                  <FormField id="rf-rsn" label="Revision Note (Optional, Logged)">
                    <Input id="rf-rsn" value={roleForm.changeReason} onChange={(e) => updateRoleField('changeReason', e.target.value)} />
                  </FormField>
                ) : null}
              </div>
              <DialogFooter className="mt-4 shrink-0 gap-2">
                <Button
                  variant="secondary"
                  disabled={roleBusy}
                  onClick={() => {
                    if (roleDirty && !window.confirm('Discard unsaved role changes?')) return;
                    setRoleDialogOpen(false);
                    setRoleDirty(false);
                  }}
                >
                  Cancel
                </Button>
                <Button variant="primary" loading={roleBusy} disabled={roleBusy} onClick={() => void saveRole()}>
                  {roleForm.id ? 'Save Role' : 'Create Draft Role'}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          {/* Pre-Publish Review Dialog */}
          <Dialog open={Boolean(publishTarget)} onOpenChange={(o) => !o && !publishBusy && setPublishTarget(null)}>
            <DialogContent className="max-w-lg p-5 sm:p-6">
              {publishTarget ? (
                <>
                  <DialogHeader>
                    <DialogTitle>Review &amp; Publish — {publishTarget.title}</DialogTitle>
                    <DialogDescription>
                      Publishing makes this role open for upcoming eligibility review. Zero
                      invitations or emails are sent automatically.
                    </DialogDescription>
                  </DialogHeader>
                  <div className="mt-3 space-y-3 text-sm">
                    {publishErr ? (
                      <AlertBanner tone="danger" title="Cannot publish">
                        {publishErr}
                      </AlertBanner>
                    ) : null}
                    {publishTarget.publishBlockers.length > 0 ? (
                      <AlertBanner tone="danger" title="Missing required details">
                        <ul className="list-disc pl-4 text-xs space-y-0.5">
                          {publishTarget.publishBlockers.map((b) => (
                            <li key={b}>{b}</li>
                          ))}
                        </ul>
                      </AlertBanner>
                    ) : (
                      <div className="rounded-md border border-status-success-border bg-status-success-bg/40 p-3 text-xs text-status-success-fg">
                        <p className="font-semibold">All required publish checks passed.</p>
                        <p className="mt-1">
                          Compensation: <strong>{formatRoleCompSummary(publishTarget)}</strong> ·
                          Deadline: <strong>{formatIstDateTime(publishTarget.cutoffAt)}</strong>
                        </p>
                      </div>
                    )}
                    <div className="rounded-md border border-civic-border-soft bg-civic-surface-subtle p-3 text-xs text-civic-muted">
                      <p className="font-semibold text-civic-ink">
                        <ShieldCheck className="mr-1 inline h-3.5 w-3.5 text-civic-teal" aria-hidden="true" />
                        Privacy boundary check
                      </p>
                      <p className="mt-1">
                        Recruiter email/phone and internal supporting links stay strictly hidden
                        from students and unassigned read-only coordinators.
                      </p>
                    </div>
                    {publishTarget.requiresManualEligibilityAdvisory ? (
                      <label className="flex items-start gap-2.5 text-xs text-civic-ink">
                        <Checkbox
                          checked={publishUndisclosedAck}
                          onCheckedChange={(c) => setPublishUndisclosedAck(c === true)}
                          className="mt-0.5"
                        />
                        <span>
                          I understand that undisclosed FTE CTC requires manual eligibility approval
                          where required and never bypasses institutional offer-limit restrictions.
                        </span>
                      </label>
                    ) : null}
                    <label className="flex items-start gap-2.5 text-xs text-civic-ink">
                      <Checkbox
                        checked={publishConfirmed}
                        onCheckedChange={(c) => setPublishConfirmed(c === true)}
                        className="mt-0.5"
                      />
                      <span>
                        I reviewed the job description, compensation units, display criteria, and
                        exact IST deadline.
                      </span>
                    </label>
                  </div>
                  <DialogFooter className="mt-5 gap-2">
                    <Button variant="secondary" disabled={publishBusy} onClick={() => setPublishTarget(null)}>
                      Cancel
                    </Button>
                    <Button
                      variant="primary"
                      loading={publishBusy}
                      disabled={publishBusy || publishTarget.publishBlockers.length > 0}
                      onClick={() => void confirmPublish()}
                    >
                      Publish Role
                    </Button>
                  </DialogFooter>
                </>
              ) : null}
            </DialogContent>
          </Dialog>

          {/* Change / Extend / Reopen Deadline Dialog */}
          <Dialog open={Boolean(deadlineTarget)} onOpenChange={(o) => !o && !deadlineBusy && setDeadlineTarget(null)}>
            <DialogContent className="max-w-md p-5 sm:p-6">
              {deadlineTarget ? (
                <>
                  <DialogHeader>
                    <DialogTitle>
                      {deadlineTarget.status === 'CLOSED' ||
                      deadlineTarget.applicationWindowStatus === 'EXPIRED'
                        ? `Extend & Reopen — ${deadlineTarget.title}`
                        : `Change Deadline — ${deadlineTarget.title}`}
                    </DialogTitle>
                    <DialogDescription>
                      Preserves the previous deadline in history, keeps existing applications (
                      {deadlineTarget.existingApplicationsCount}) intact, and cancels unsent email
                      reminders for the obsolete cutoff.
                    </DialogDescription>
                  </DialogHeader>
                  <div className="mt-3 space-y-3">
                    {deadlineErr ? (
                      <AlertBanner tone="danger" title="Could not update deadline">
                        {deadlineErr}
                      </AlertBanner>
                    ) : null}
                    <FormField id="dl-new" label="New Future Deadline (IST · UTC+05:30)" required>
                      <Input id="dl-new" type="datetime-local" value={newDeadlineIst} onChange={(e) => setNewDeadlineIst(e.target.value)} />
                    </FormField>
                    {deadlineTarget.status === 'CLOSED' ||
                    deadlineTarget.applicationWindowStatus === 'EXPIRED' ? (
                      <label className="flex items-start gap-2.5 rounded-md border border-status-info-border bg-status-info-bg/30 p-2.5 text-xs text-civic-ink">
                        <Checkbox
                          checked={reopenApplications || deadlineTarget.status === 'CLOSED'}
                          disabled={deadlineTarget.status === 'CLOSED'}
                          onCheckedChange={(c) => setReopenApplications(c === true)}
                          className="mt-0.5"
                        />
                        <span>
                          Reopen the application window using this new future cutoff. Existing
                          applications remain preserved.
                        </span>
                      </label>
                    ) : null}
                    <FormField id="dl-rsn" label="Reason for Deadline Change" required hint="Minimum 10 characters.">
                      <Textarea id="dl-rsn" rows={3} value={deadlineReason} onChange={(e) => setDeadlineReason(e.target.value)} />
                    </FormField>
                  </div>
                  <DialogFooter className="mt-5 gap-2">
                    <Button variant="secondary" disabled={deadlineBusy} onClick={() => setDeadlineTarget(null)}>
                      Cancel
                    </Button>
                    <Button variant="primary" loading={deadlineBusy} disabled={deadlineBusy} onClick={() => void confirmDeadlineChange()}>
                      {reopenApplications || deadlineTarget.status === 'CLOSED'
                        ? 'Save & Reopen Window'
                        : 'Update Deadline'}
                    </Button>
                  </DialogFooter>
                </>
              ) : null}
            </DialogContent>
          </Dialog>

          {/* Common Deadline Dialog */}
          <Dialog open={commonDeadlineOpen} onOpenChange={(o) => !o && !commonDeadlineBusy && setCommonDeadlineOpen(false)}>
            <DialogContent className="max-w-lg p-5 sm:p-6">
              <DialogHeader>
                <DialogTitle>Set Common Application Deadline</DialogTitle>
                <DialogDescription>
                  Apply one shared IST deadline across selected roles. You can override any
                  individual role&apos;s deadline separately afterward.
                </DialogDescription>
              </DialogHeader>
              <div className="mt-3 space-y-3">
                {commonDeadlineErr ? (
                  <AlertBanner tone="danger" title="Could not apply common deadline">
                    {commonDeadlineErr}
                  </AlertBanner>
                ) : null}
                <FormField id="cdl-dt" label="Common Deadline (IST · UTC+05:30)" required>
                  <Input
                    id="cdl-dt"
                    type="datetime-local"
                    value={commonDeadlineIst}
                    onChange={(e) => setCommonDeadlineIst(e.target.value)}
                  />
                </FormField>
                <div className="space-y-1.5 rounded-md border border-civic-border-soft bg-civic-surface-subtle p-3">
                  <p className="text-xs font-bold text-civic-ink">Apply to roles:</p>
                  {drive.roles
                    .filter((r) => r.status !== 'CANCELLED')
                    .map((r) => (
                      <label key={r.id} className="flex items-center gap-2 text-xs text-civic-ink">
                        <Checkbox
                          checked={commonRoleIds.includes(r.id)}
                          onCheckedChange={() =>
                            setCommonRoleIds((prev) =>
                              prev.includes(r.id)
                                ? prev.filter((id) => id !== r.id)
                                : [...prev, r.id],
                            )
                          }
                        />
                        <span>{r.title}</span>
                        <span className="text-civic-subtle-text">
                          ({applicationWindowBadge(r.applicationWindowStatus).label})
                        </span>
                      </label>
                    ))}
                </div>
                <label className="flex items-start gap-2.5 text-xs text-civic-ink">
                  <Checkbox
                    checked={commonReopenClosed}
                    onCheckedChange={(c) => setCommonReopenClosed(c === true)}
                    className="mt-0.5"
                  />
                  <span>Reopen any selected manually closed roles with this future cutoff</span>
                </label>
                <FormField id="cdl-rsn" label="Reason" required hint="Minimum 5 characters.">
                  <Input
                    id="cdl-rsn"
                    value={commonDeadlineReason}
                    onChange={(e) => setCommonDeadlineReason(e.target.value)}
                    placeholder="e.g., Coordinated extension approved by recruiter."
                  />
                </FormField>
              </div>
              <DialogFooter className="mt-5 gap-2">
                <Button variant="secondary" disabled={commonDeadlineBusy} onClick={() => setCommonDeadlineOpen(false)}>
                  Cancel
                </Button>
                <Button variant="primary" loading={commonDeadlineBusy} disabled={commonDeadlineBusy} onClick={() => void confirmCommonDeadline()}>
                  Apply Common Deadline
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          {/* Close Role Dialog */}
          <Dialog open={Boolean(closeTarget)} onOpenChange={(o) => !o && !closeBusy && setCloseTarget(null)}>
            <DialogContent className="max-w-md p-5 sm:p-6">
              {closeTarget ? (
                <>
                  <DialogHeader>
                    <DialogTitle>Close Role — {closeTarget.title}</DialogTitle>
                    <DialogDescription>
                      Stops new applications immediately. You can later reopen this role by
                      extending its deadline to a future IST cutoff.
                    </DialogDescription>
                  </DialogHeader>
                  <div className="mt-3 space-y-3">
                    {closeErr ? (
                      <AlertBanner tone="danger" title="Could not close role">
                        {closeErr}
                      </AlertBanner>
                    ) : null}
                    <FormField id="cl-rsn" label="Close Reason" required hint="Minimum 10 characters.">
                      <Textarea id="cl-rsn" rows={3} value={closeReason} onChange={(e) => setCloseReason(e.target.value)} />
                    </FormField>
                  </div>
                  <DialogFooter className="mt-5 gap-2">
                    <Button variant="secondary" disabled={closeBusy} onClick={() => setCloseTarget(null)}>
                      Cancel
                    </Button>
                    <Button variant="primary" loading={closeBusy} disabled={closeBusy} onClick={() => void confirmCloseRole()}>
                      Close Role
                    </Button>
                  </DialogFooter>
                </>
              ) : null}
            </DialogContent>
          </Dialog>

          {/* Cancel Drive / Role Dialog */}
          <Dialog open={Boolean(cancelTarget)} onOpenChange={(o) => !o && !cancelBusy && setCancelTarget(null)}>
            <DialogContent className="max-w-lg p-5 sm:p-6">
              {cancelTarget ? (
                <>
                  <DialogHeader>
                    <DialogTitle>
                      Cancel {cancelTarget.type === 'DRIVE' ? 'Drive' : 'Job Role'} —{' '}
                      {cancelTarget.label}
                    </DialogTitle>
                    <DialogDescription>
                      Cancellation is permanent. Historical round results and verified offers remain
                      preserved.
                    </DialogDescription>
                  </DialogHeader>
                  <div className="mt-3 space-y-3 text-sm">
                    {cancelErr ? (
                      <AlertBanner tone="danger" title="Cancellation blocked">
                        {cancelErr}
                      </AlertBanner>
                    ) : null}
                    {cancelImpactLoading ? (
                      <LoadingState label="Calculating affected records..." />
                    ) : cancelImpact ? (
                      <div className="rounded-md border border-status-warning-border bg-status-warning-bg/35 p-3 text-xs space-y-1 text-civic-ink">
                        <p className="font-bold flex items-center gap-1.5">
                          <ShieldAlert className="h-3.5 w-3.5 text-status-warning-fg" aria-hidden="true" />
                          Cancellation Impact Summary
                        </p>
                        <ul className="grid grid-cols-2 gap-1 pt-1 tabular-nums">
                          <li>Roles affected: <strong>{cancelImpact.driveRolesAffected}</strong></li>
                          <li>Students notified: <strong>{cancelImpact.distinctAffectedStudents}</strong></li>
                          <li>Applications cancelled: <strong>{cancelImpact.applicationsToCancel}</strong></li>
                          <li>Closed apps cancelled: <strong>{cancelImpact.lockedApplicationsToCancel}</strong></li>
                          <li>Unstarted rounds: <strong>{cancelImpact.unstartedRoundsToCancel}</strong></li>
                          <li>Upcoming confirmations: <strong>{cancelImpact.participationsToCancel}</strong></li>
                          <li>Unsent emails cancelled: <strong>{cancelImpact.unsentEmailsToCancel}</strong></li>
                          <li>Offers kept &amp; flagged: <strong>{cancelImpact.verifiedOffersPreservedAndFlagged}</strong></li>
                        </ul>
                        <p className="pt-1 text-civic-muted">
                          Published round outcomes preserved: <strong>{cancelImpact.publishedRoundResultsPreserved}</strong> ·
                          Already-dispatched emails preserved: <strong>{cancelImpact.alreadyDispatchedEmailsKept}</strong>
                        </p>
                      </div>
                    ) : null}
                    <FormField id="cn-rsn" label="Cancellation Reason" required hint="Minimum 10 characters; logged and shown in cancellation notices.">
                      <Textarea id="cn-rsn" rows={3} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
                    </FormField>
                    <label className="flex items-start gap-2.5 text-xs text-civic-ink">
                      <Checkbox checked={cancelAck} onCheckedChange={(c) => setCancelAck(c === true)} className="mt-0.5" />
                      <span>
                        I reviewed the impact summary and understand this cancellation cannot be
                        undone.
                      </span>
                    </label>
                  </div>
                  <DialogFooter className="mt-5 gap-2">
                    <Button variant="secondary" disabled={cancelBusy} onClick={() => setCancelTarget(null)}>
                      Keep Active
                    </Button>
                    <Button variant="destructive" loading={cancelBusy} disabled={cancelBusy || cancelImpactLoading} onClick={() => void confirmCancel()}>
                      Confirm Cancellation
                    </Button>
                  </DialogFooter>
                </>
              ) : null}
            </DialogContent>
          </Dialog>

          {/* Equal Coordinator Assignment Dialog */}
          <Dialog open={assignOpen} onOpenChange={(o) => !o && !assignBusy && setAssignOpen(false)}>
            <DialogContent className="max-w-md p-5 sm:p-6">
              <DialogHeader>
                <DialogTitle>Assign Coordinator</DialogTitle>
                <DialogDescription>
                  All assigned coordinators share equal management access for this drive. Student
                  participants cannot be assigned as managers.
                </DialogDescription>
              </DialogHeader>
              <div className="mt-3 space-y-3">
                {assignErr ? (
                  <AlertBanner tone="danger" title="Assignment failed">
                    {assignErr}
                  </AlertBanner>
                ) : null}
                {eligibleCoords.length === 0 ? (
                  <p className="text-xs text-civic-muted">
                    No additional active coordinators are available for this placement season.
                  </p>
                ) : (
                  <>
                    <FormField id="as-user" label="Coordinator">
                      <select
                        id="as-user"
                        value={assignUserId}
                        onChange={(e) => setAssignUserId(e.target.value)}
                        className="h-9 w-full rounded-md border border-civic-border bg-white px-2.5 text-sm text-civic-ink"
                      >
                        {eligibleCoords.map((c) => (
                          <option key={c.userId} value={c.userId}>
                            {c.fullName} ({c.canonicalCode})
                          </option>
                        ))}
                      </select>
                    </FormField>
                    {isAdmin ? (
                      <FormField id="as-scope" label="Access Level">
                        <select
                          id="as-scope"
                          value={assignScope}
                          onChange={(e) =>
                            setAssignScope(e.target.value as 'FULL_COORDINATOR' | 'VIEW_ONLY')
                          }
                          className="h-9 w-full rounded-md border border-civic-border bg-white px-2.5 text-sm text-civic-ink"
                        >
                          <option value="FULL_COORDINATOR">Full Access (Equal Manager)</option>
                          <option value="VIEW_ONLY">Legacy Read-Only (Restricted)</option>
                        </select>
                      </FormField>
                    ) : (
                      <p className="rounded-md border border-civic-border-soft bg-civic-surface-subtle px-3 py-2 text-xs text-civic-muted">
                        Access level: <strong className="text-civic-ink">Full Access (Equal Manager)</strong>
                      </p>
                    )}
                  </>
                )}
              </div>
              <DialogFooter className="mt-5 gap-2">
                <Button variant="secondary" disabled={assignBusy} onClick={() => setAssignOpen(false)}>
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  loading={assignBusy}
                  disabled={assignBusy || eligibleCoords.length === 0}
                  onClick={() => void submitAssignCoordinator()}
                >
                  Assign Coordinator
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          {/* Remove Coordinator Dialog */}
          <Dialog open={Boolean(revokeTarget)} onOpenChange={(o) => !o && !revokeBusy && setRevokeTarget(null)}>
            <DialogContent className="max-w-md p-5 sm:p-6">
              {revokeTarget ? (
                <>
                  <DialogHeader>
                    <DialogTitle>Remove Coordinator — {revokeTarget.fullName}</DialogTitle>
                    <DialogDescription>
                      Preserves historical assignment attribution and logs who removed access and
                      why.
                    </DialogDescription>
                  </DialogHeader>
                  <div className="mt-3 space-y-3">
                    {revokeErr ? (
                      <AlertBanner tone="danger" title="Could not remove coordinator">
                        {revokeErr}
                      </AlertBanner>
                    ) : null}
                    {revokeTarget.isLastFull ? (
                      <AlertBanner tone="warning" title="Last active manager on this drive">
                        Removing the final full-access coordinator is blocked to avoid orphaning
                        this drive. Assign another coordinator first
                        {isAdmin ? ', or confirm emergency override below.' : '.'}
                      </AlertBanner>
                    ) : null}
                    <FormField id="rv-rsn" label="Reason for Removal" required hint="Minimum 5 characters.">
                      <Textarea
                        id="rv-rsn"
                        rows={2}
                        value={revokeReason}
                        onChange={(e) => setRevokeReason(e.target.value)}
                        placeholder="e.g., Handing over drive ownership to replacement coordinator."
                      />
                    </FormField>
                    {isAdmin && revokeTarget.isLastFull ? (
                      <label className="flex items-start gap-2.5 text-xs text-civic-ink">
                        <Checkbox
                          checked={revokeAllowOrphan}
                          onCheckedChange={(c) => setRevokeAllowOrphan(c === true)}
                          className="mt-0.5"
                        />
                        <span>Emergency Admin override: leave this drive temporarily unassigned</span>
                      </label>
                    ) : null}
                  </div>
                  <DialogFooter className="mt-5 gap-2">
                    <Button variant="secondary" disabled={revokeBusy} onClick={() => setRevokeTarget(null)}>
                      Keep Assigned
                    </Button>
                    <Button
                      variant="destructive"
                      loading={revokeBusy}
                      disabled={revokeBusy || (revokeTarget.isLastFull && !(isAdmin && revokeAllowOrphan))}
                      onClick={() => void confirmRevokeAssignment()}
                    >
                      Remove Access
                    </Button>
                  </DialogFooter>
                </>
              ) : null}
            </DialogContent>
          </Dialog>

          {/* Quick Authorized PDF Preview from Role Cards */}
          <Dialog open={Boolean(quickPreview)} onOpenChange={(o) => !o && setQuickPreview(null)}>
            <DialogContent className="max-w-4xl">
              <DialogHeader>
                <DialogTitle>
                  {quickPreview?.title} — Version {quickPreview?.versionNo}
                </DialogTitle>
                <DialogDescription>
                  <span className="font-mono text-xs">{quickPreview?.filename}</span> · Private
                  authenticated preview
                </DialogDescription>
              </DialogHeader>
              {quickPreview ? (
                <iframe
                  title={`PDF preview: ${quickPreview.title} v${quickPreview.versionNo}`}
                  src={portalApi.getDriveDocumentPreviewUrl(
                    drive.id,
                    quickPreview.docId,
                    quickPreview.versionNo,
                  )}
                  className="h-[62vh] w-full rounded-md border border-civic-border-soft bg-slate-100"
                />
              ) : null}
            </DialogContent>
          </Dialog>
        </div>
      )}
    </PortalShell>
  );
}
