import {
  convertIstInputToUtcIso,
  JOB_TYPE_LABELS,
  type DirectoryView,
  type DriveDirectoryResponse,
  type JobType,
  type SessionResponse,
} from '@placemd/contracts';
import {
  Filter,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSignOut } from '../components/auth/use-sign-out.js';
import {
  ADMIN_NAV,
  COORDINATOR_NAV,
  applicationWindowBadge,
  formatIstDateTime,
  formatRoleCompSummary,
  handleAdminNav,
  handleCoordinatorNav,
  publicationStatusBadge,
  recruitmentStageBadge,
} from '../components/drives/drive-display.js';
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
import { Tabs, TabsList, TabsTrigger } from '../components/ui/tabs.js';
import { EmptyState, LoadingState, UnavailableState } from '../components/ui/states.js';
import { ApiClientError, portalApi, StaleAuthResponseError } from '../lib/api.js';
import { getClientAuthEpoch } from '../lib/auth-sync.js';

function createKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `drv-${crypto.randomUUID()}`;
  }
  return `drv-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function DrivesDirectoryPage() {
  const [session, setSession] = useState<SessionResponse | null>(null);
  const [data, setData] = useState<DriveDirectoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Directory views & server-side filters
  const [view, setView] = useState<DirectoryView>('all');
  const [search, setSearch] = useState('');
  const [seasonId, setSeasonId] = useState('');
  const [coordinatorUserId, setCoordinatorUserId] = useState('');
  const [jobType, setJobType] = useState('');
  const [driveStatus, setDriveStatus] = useState('');
  const [minCtcLpa, setMinCtcLpa] = useState('');
  const [minStipendInr, setMinStipendInr] = useState('');
  const [cutoffBeforeIst, setCutoffBeforeIst] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);

  // Create Drive modal
  const [createOpen, setCreateOpen] = useState(false);
  const [createKeyVal, setCreateKeyVal] = useState(() => createKey());
  const [newSeasonId, setNewSeasonId] = useState('');
  const [newCompany, setNewCompany] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newWebsite, setNewWebsite] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newContactName, setNewContactName] = useState('');
  const [newContactEmail, setNewContactEmail] = useState('');
  const [newContactPhone, setNewContactPhone] = useState('');
  const [newAllowMultiple, setNewAllowMultiple] = useState(true);
  const [newTimeline, setNewTimeline] = useState('');
  const [newJoining, setNewJoining] = useState('');
  const [newInstructions, setNewInstructions] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // Monotonic sequence preventing stale overlapping directory responses (RA-02 pattern)
  const mountedRef = useRef(true);
  const seqRef = useRef(0);
  const latestStartedSeqRef = useRef(0);

  const lpaToExactInr = (raw: string): string | undefined => {
    const cleaned = raw.trim();
    if (!cleaned || !/^\d{1,5}(?:\.\d{1,5})?$/.test(cleaned)) return undefined;
    const [whole, frac = ''] = cleaned.split('.');
    const scaled = `${whole}${frac.padEnd(5, '0').slice(0, 5)}`.replace(/^0+(?=\d)/, '');
    return scaled;
  };

  const runFetch = useCallback(
    async (overrides?: { view?: DirectoryView }) => {
      const startEpoch = getClientAuthEpoch();
      const reqSeq = ++seqRef.current;
      latestStartedSeqRef.current = reqSeq;
      try {
        const s = await portalApi.getSession();
        if (
          !mountedRef.current ||
          getClientAuthEpoch() !== startEpoch ||
          reqSeq !== latestStartedSeqRef.current
        ) {
          return;
        }
        setSession(s);
        if (s.activeRoleContext !== 'COORDINATOR' && s.activeRoleContext !== 'ADMIN') {
          setLoadError(
            'The central recruitment directory requires an active Coordinator or Administrator session.',
          );
          return;
        }
        const cutoffBeforeUtc = cutoffBeforeIst
          ? convertIstInputToUtcIso(cutoffBeforeIst) ?? undefined
          : undefined;
        const resp = await portalApi.listDrives({
          view: overrides?.view ?? view,
          search: search.trim() || undefined,
          seasonId: seasonId || undefined,
          coordinatorUserId: coordinatorUserId || undefined,
          jobType: (jobType as JobType) || undefined,
          status: (driveStatus as 'DRAFT' | 'PUBLISHED' | 'CANCELLED') || undefined,
          minCtcInr: minCtcLpa ? lpaToExactInr(minCtcLpa) : undefined,
          minStipendInr: minStipendInr.trim() || undefined,
          cutoffBeforeUtc,
          sortBy: 'updated_at',
          sortDir: 'desc',
        });
        if (
          !mountedRef.current ||
          getClientAuthEpoch() !== startEpoch ||
          reqSeq !== latestStartedSeqRef.current
        ) {
          return;
        }
        setData(resp);
        setLoadError(null);
      } catch (err) {
        if (
          !mountedRef.current ||
          err instanceof StaleAuthResponseError ||
          getClientAuthEpoch() !== startEpoch ||
          reqSeq !== latestStartedSeqRef.current
        ) {
          return;
        }
        setLoadError(
          err instanceof ApiClientError
            ? err.message
            : 'Unable to load the recruitment directory right now.',
        );
      } finally {
        if (
          mountedRef.current &&
          getClientAuthEpoch() === startEpoch &&
          reqSeq === latestStartedSeqRef.current
        ) {
          setLoading(false);
        }
      }
    },
    [
      coordinatorUserId,
      cutoffBeforeIst,
      driveStatus,
      jobType,
      minCtcLpa,
      minStipendInr,
      search,
      seasonId,
      view,
    ],
  );

  const reload = useCallback(
    async (overrides?: { view?: DirectoryView }) => {
      setLoading(true);
      setLoadError(null);
      await runFetch(overrides);
    },
    [runFetch],
  );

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
      latestStartedSeqRef.current = seqRef.current;
      setSession(null);
      setData(null);
      setCreateOpen(false);
    },
  });

  const isAdmin = session?.activeRoleContext === 'ADMIN';
  const baseHref = isAdmin ? '/admin/drives' : '/coordinator/drives';
  const canCreate = Boolean(data && data.canCreateInSeasons.length > 0);

  function openCreateDialog() {
    setCreateError(null);
    setCreateKeyVal(createKey());
    setNewSeasonId(data?.canCreateInSeasons[0] ?? '');
    setNewCompany('');
    setNewTitle('');
    setNewWebsite('');
    setNewDescription('');
    setNewContactName('');
    setNewContactEmail('');
    setNewContactPhone('');
    setNewAllowMultiple(true);
    setNewTimeline('');
    setNewJoining('');
    setNewInstructions('');
    setCreateOpen(true);
  }

  async function submitCreateDrive() {
    if (!session || creating) return;
    if (!newSeasonId) {
      setCreateError('Select an open placement season.');
      return;
    }
    if (newCompany.trim().length < 2) {
      setCreateError('Enter the company name (at least 2 characters).');
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      const res = await portalApi.createDrive(
        {
          seasonId: newSeasonId,
          companyName: newCompany.trim(),
          driveTitle: newTitle.trim() || null,
          companyWebsite: newWebsite.trim() || null,
          companyDescription: newDescription.trim() || null,
          recruiterContactName: newContactName.trim() || null,
          recruiterContactEmail: newContactEmail.trim() || null,
          recruiterContactPhone: newContactPhone.trim() || null,
          supportingRefUrl: null,
          timelineNotes: newTimeline.trim() || null,
          joiningDetails: newJoining.trim() || null,
          additionalInstructions: newInstructions.trim() || null,
          allowMultipleRoles: newAllowMultiple,
          idempotencyKey: createKeyVal,
        },
        session.csrfToken,
      );
      setCreateOpen(false);
      window.location.assign(`${baseHref}/${res.drive.id}`);
    } catch (err) {
      setCreateError(
        err instanceof ApiClientError ? err.message : 'Unable to create draft drive right now.',
      );
    } finally {
      setCreating(false);
    }
  }

  function clearFilters() {
    setSearch('');
    setSeasonId('');
    setCoordinatorUserId('');
    setJobType('');
    setDriveStatus('');
    setMinCtcLpa('');
    setMinStipendInr('');
    setCutoffBeforeIst('');
  }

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
      pageTitle="Recruitment Drives"
      pageSubtitle="Central directory of active, completed, and historical campus placement drives"
      headerActions={
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => void reload()}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Refresh
          </Button>
          {canCreate ? (
            <Button variant="primary" size="sm" onClick={openCreateDialog}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              New Drive
            </Button>
          ) : null}
        </div>
      }
    >
      {loadError ? (
        <div className="rounded-lg border border-civic-border-soft bg-white p-8">
          <UnavailableState
            title="Directory unavailable"
            description={loadError}
            action={
              <Button variant="primary" onClick={() => window.location.assign('/')}>
                Go to Sign In
              </Button>
            }
          />
        </div>
      ) : (
        <div className="space-y-4">
          {/* Directory View Tabs */}
          <Tabs
            value={view}
            onValueChange={(next) => {
              const nv = next as DirectoryView;
              setView(nv);
              void reload({ view: nv });
            }}
          >
            <TabsList>
              <TabsTrigger value="all">All Drives</TabsTrigger>
              <TabsTrigger value="my">My Drives</TabsTrigger>
              <TabsTrigger value="completed">Completed Drives</TabsTrigger>
              <TabsTrigger value="historical">Historical Seasons</TabsTrigger>
            </TabsList>
          </Tabs>

          {/* Search & Filters */}
          <section className="rounded-lg border border-civic-border-soft bg-white">
            <div className="flex flex-col gap-3 border-b border-civic-border-soft px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative w-full sm:max-w-xs">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-civic-subtle-text"
                    aria-hidden="true"
                  />
                  <Input
                    aria-label="Search company, drive, or job role"
                    placeholder="Search company, code, or role"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="pl-8"
                  />
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setFiltersOpen((prev) => !prev)}
                  aria-expanded={filtersOpen}
                >
                  <Filter className="h-3.5 w-3.5" aria-hidden="true" />
                  {filtersOpen ? 'Hide Filters' : 'More Filters'}
                </Button>
                {(seasonId ||
                  coordinatorUserId ||
                  jobType ||
                  driveStatus ||
                  minCtcLpa ||
                  minStipendInr ||
                  cutoffBeforeIst) ? (
                  <Button variant="ghost" size="sm" onClick={clearFilters}>
                    Clear Filters
                  </Button>
                ) : null}
              </div>
              <p className="text-xs font-medium text-civic-subtle-text tabular-nums">
                {data ? `${data.total} ${data.total === 1 ? 'drive' : 'drives'} found` : 'Loading...'}
              </p>
            </div>

            {filtersOpen ? (
              <div className="grid gap-3 border-b border-civic-border-soft bg-civic-surface-subtle p-4 sm:grid-cols-2 lg:grid-cols-4">
                <FormField id="flt-season" label="Placement Season">
                  <select
                    id="flt-season"
                    value={seasonId}
                    onChange={(e) => setSeasonId(e.target.value)}
                    className="h-9 w-full rounded-md border border-civic-border bg-white px-2.5 text-sm text-civic-ink"
                  >
                    <option value="">All seasons</option>
                    {data?.seasons.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} — {s.status}
                      </option>
                    ))}
                  </select>
                </FormField>
                <FormField id="flt-coord" label="Assigned Coordinator">
                  <select
                    id="flt-coord"
                    value={coordinatorUserId}
                    onChange={(e) => setCoordinatorUserId(e.target.value)}
                    className="h-9 w-full rounded-md border border-civic-border bg-white px-2.5 text-sm text-civic-ink"
                  >
                    <option value="">Any coordinator</option>
                    {data?.coordinators.map((c) => (
                      <option key={c.userId} value={c.userId}>
                        {c.fullName}
                        {c.userStatus !== 'ACTIVE' ? ' (Inactive)' : ''}
                      </option>
                    ))}
                  </select>
                </FormField>
                <FormField id="flt-jobtype" label="Opportunity Type">
                  <select
                    id="flt-jobtype"
                    value={jobType}
                    onChange={(e) => setJobType(e.target.value)}
                    className="h-9 w-full rounded-md border border-civic-border bg-white px-2.5 text-sm text-civic-ink"
                  >
                    <option value="">All types</option>
                    {(Object.keys(JOB_TYPE_LABELS) as JobType[]).map((jt) => (
                      <option key={jt} value={jt}>
                        {JOB_TYPE_LABELS[jt]}
                      </option>
                    ))}
                  </select>
                </FormField>
                <FormField id="flt-status" label="Drive Status">
                  <select
                    id="flt-status"
                    value={driveStatus}
                    onChange={(e) => setDriveStatus(e.target.value)}
                    className="h-9 w-full rounded-md border border-civic-border bg-white px-2.5 text-sm text-civic-ink"
                  >
                    <option value="">All statuses</option>
                    <option value="DRAFT">Draft</option>
                    <option value="PUBLISHED">Published</option>
                    <option value="CANCELLED">Cancelled</option>
                  </select>
                </FormField>
                <FormField id="flt-min-ctc" label="Min Annual CTC (LPA)">
                  <Input
                    id="flt-min-ctc"
                    placeholder="e.g. 12"
                    value={minCtcLpa}
                    onChange={(e) => setMinCtcLpa(e.target.value)}
                  />
                </FormField>
                <FormField id="flt-min-stipend" label="Min Monthly Stipend (INR)">
                  <Input
                    id="flt-min-stipend"
                    placeholder="e.g. 30000"
                    value={minStipendInr}
                    onChange={(e) => setMinStipendInr(e.target.value)}
                  />
                </FormField>
                <FormField id="flt-cutoff" label="Deadline Before (IST)">
                  <Input
                    id="flt-cutoff"
                    type="datetime-local"
                    value={cutoffBeforeIst}
                    onChange={(e) => setCutoffBeforeIst(e.target.value)}
                  />
                </FormField>
              </div>
            ) : null}

            {loading ? (
              <div className="p-8">
                <LoadingState label="Loading recruitment directory..." />
              </div>
            ) : !data || data.items.length === 0 ? (
              <div className="p-8">
                <EmptyState
                  title="No matching recruitment drives"
                  description={
                    view === 'my'
                      ? 'You are not currently assigned to any drives matching these filters.'
                      : 'Adjust your filters or switch directory views to browse other drives.'
                  }
                  action={
                    canCreate && view === 'all' ? (
                      <Button variant="primary" size="sm" onClick={openCreateDialog}>
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        Prepare First Drive
                      </Button>
                    ) : undefined
                  }
                />
              </div>
            ) : (
              <>
                {/* Desktop table */}
                <div className="hidden overflow-x-auto lg:block">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-civic-border-soft bg-civic-surface-subtle text-[11.5px] font-bold uppercase tracking-wide text-civic-subtle-text">
                        <th className="px-4 py-2.5">Company &amp; Drive</th>
                        <th className="px-4 py-2.5">Season</th>
                        <th className="px-4 py-2.5">Roles &amp; Compensation</th>
                        <th className="px-4 py-2.5">Assigned Coordinators</th>
                        <th className="px-4 py-2.5">Status</th>
                        <th className="px-4 py-2.5">Next Deadline</th>
                        <th className="px-4 py-2.5 text-right">Access</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-civic-border-hairline">
                      {data.items.map((item) => {
                        const stage = recruitmentStageBadge(item.recruitmentStageSummary);
                        return (
                          <tr key={item.id} className="align-top hover:bg-civic-surface-subtle/60">
                            <td className="px-4 py-3">
                              <a
                                href={`${baseHref}/${item.id}`}
                                className="font-semibold text-civic-ink hover:text-civic-sapphire-dark hover:underline"
                              >
                                {item.companyName}
                              </a>
                              {item.driveTitle ? (
                                <p className="text-xs text-civic-muted">{item.driveTitle}</p>
                              ) : null}
                              <p className="mt-0.5 text-[11px] text-civic-subtle-text">
                                {item.roles.length}{' '}
                                {item.roles.length === 1 ? 'role' : 'roles'}
                                {item.allowMultipleRoles ? ' · Multi-role' : ''}
                              </p>
                            </td>
                            <td className="px-4 py-3">
                              <span className="font-mono text-xs font-medium text-civic-ink">
                                {item.seasonCode}
                              </span>
                              {item.isHistoricalSeason ? (
                                <div className="mt-1">
                                  <Badge tone="neutral">Historical</Badge>
                                </div>
                              ) : null}
                            </td>
                            <td className="px-4 py-3">
                              {item.roles.length === 0 ? (
                                <span className="text-xs text-civic-subtle-text">
                                  No roles added yet
                                </span>
                              ) : (
                                <ul className="space-y-1.5">
                                  {item.roles.map((r) => {
                                    const pub = publicationStatusBadge(r.publicationStatus);
                                    const win = applicationWindowBadge(r.applicationWindowStatus);
                                    return (
                                      <li key={r.id} className="text-xs">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <span className="font-medium text-civic-ink">
                                            {r.title}
                                          </span>
                                          {r.publicationStatus !== 'PUBLISHED' ? (
                                            <Badge tone={pub.tone}>{pub.label}</Badge>
                                          ) : (
                                            <Badge tone={win.tone}>{win.label}</Badge>
                                          )}
                                        </div>
                                        <p className="text-civic-muted tabular-nums">
                                          {JOB_TYPE_LABELS[r.jobType]} · {formatRoleCompSummary(r)}
                                        </p>
                                      </li>
                                    );
                                  })}
                                </ul>
                              )}
                            </td>
                            <td className="px-4 py-3 text-xs text-civic-muted">
                              {item.assignedCoordinators.length === 0 ? (
                                <span className="text-civic-subtle-text">Unassigned</span>
                              ) : (
                                <ul className="space-y-1">
                                  {item.assignedCoordinators.map((c) => (
                                    <li key={c.userId}>
                                      {c.fullName}
                                      {c.userStatus !== 'ACTIVE' ? ' (Inactive)' : ''}
                                      {c.scope === 'VIEW_ONLY' ? ' · Legacy Read-Only' : ''}
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              <Badge tone={stage.tone}>{stage.label}</Badge>
                              {item.status === 'DRAFT' ? (
                                <p className="mt-1 text-[11px] text-civic-subtle-text">
                                  Not yet published
                                </p>
                              ) : item.isHistoricalSeason ? (
                                <p className="mt-1 text-[11px] text-civic-subtle-text">
                                  Season archived
                                </p>
                              ) : null}
                            </td>
                            <td className="px-4 py-3 font-mono text-[11.5px] text-civic-muted tabular-nums">
                              {item.earliestOpenCutoffAt
                                ? formatIstDateTime(item.earliestOpenCutoffAt)
                                : item.roles.some((r) => r.cutoffAt)
                                  ? formatIstDateTime(
                                      item.roles
                                        .map((r) => r.cutoffAt)
                                        .filter((c): c is string => Boolean(c))
                                        .sort()
                                        .at(-1),
                                    )
                                  : '—'}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="flex flex-col items-end gap-1.5">
                                {item.canManage ? (
                                  <Badge tone="teal">
                                    {isAdmin ? 'Administrator' : 'Assigned'}
                                  </Badge>
                                ) : item.isSelfParticipant ? (
                                  <Badge tone="warning">Limited View</Badge>
                                ) : item.isAssigned ? (
                                  <Badge tone="info">Legacy Read-Only</Badge>
                                ) : (
                                  <Badge tone="neutral">Read-Only</Badge>
                                )}
                                <Button
                                  size="sm"
                                  variant={item.canManage ? 'primary' : 'secondary'}
                                  onClick={() => window.location.assign(`${baseHref}/${item.id}`)}
                                >
                                  {item.canManage ? 'Open' : 'View'}
                                </Button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile & tablet cards */}
                <div className="divide-y divide-civic-border-hairline lg:hidden">
                  {data.items.map((item) => {
                    const stage = recruitmentStageBadge(item.recruitmentStageSummary);
                    const nextDeadline =
                      item.earliestOpenCutoffAt ??
                      item.roles
                        .map((r) => r.cutoffAt)
                        .filter((c): c is string => Boolean(c))
                        .sort()
                        .at(-1) ??
                      null;
                    return (
                      <div key={item.id} className="space-y-2.5 p-4">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <a
                              href={`${baseHref}/${item.id}`}
                              className="font-semibold text-civic-ink hover:underline"
                            >
                              {item.companyName}
                            </a>
                            {item.driveTitle ? (
                              <p className="text-xs text-civic-muted">{item.driveTitle}</p>
                            ) : null}
                            <p className="mt-0.5 text-[11.5px] text-civic-subtle-text">
                              Season <span className="font-mono">{item.seasonCode}</span>
                              {item.isHistoricalSeason ? ' · Historical' : ''}
                            </p>
                          </div>
                          <Badge tone={stage.tone} className="shrink-0">
                            {stage.label}
                          </Badge>
                        </div>
                        {item.roles.length > 0 ? (
                          <ul className="space-y-1.5 rounded-md border border-civic-border-hairline bg-civic-surface-subtle p-2.5 text-xs text-civic-muted">
                            {item.roles.map((r) => {
                              const pub = publicationStatusBadge(r.publicationStatus);
                              const win = applicationWindowBadge(r.applicationWindowStatus);
                              return (
                                <li key={r.id} className="space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <strong className="text-civic-ink">{r.title}</strong>
                                    {r.publicationStatus !== 'PUBLISHED' ? (
                                      <Badge tone={pub.tone}>{pub.label}</Badge>
                                    ) : (
                                      <Badge tone={win.tone}>{win.label}</Badge>
                                    )}
                                  </div>
                                  <p className="tabular-nums">
                                    {JOB_TYPE_LABELS[r.jobType]} · {formatRoleCompSummary(r)}
                                    {r.cutoffAt ? ` · Due ${formatIstDateTime(r.cutoffAt)}` : ''}
                                  </p>
                                </li>
                              );
                            })}
                          </ul>
                        ) : (
                          <p className="text-xs text-civic-subtle-text">No roles added yet</p>
                        )}
                        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11.5px] text-civic-muted">
                          <p>
                            <span className="font-semibold text-civic-ink">Coordinators:</span>{' '}
                            {item.assignedCoordinators.length === 0
                              ? 'Unassigned'
                              : item.assignedCoordinators
                                  .map((c) =>
                                    c.scope === 'VIEW_ONLY'
                                      ? `${c.fullName} (Legacy Read-Only)`
                                      : c.fullName,
                                  )
                                  .join(', ')}
                          </p>
                          {nextDeadline ? (
                            <p className="font-mono text-[11px] tabular-nums">
                              {formatIstDateTime(nextDeadline)}
                            </p>
                          ) : null}
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          {item.canManage ? (
                            <Badge tone="teal">{isAdmin ? 'Administrator' : 'Assigned'}</Badge>
                          ) : item.isSelfParticipant ? (
                            <Badge tone="warning">Limited View</Badge>
                          ) : item.isAssigned ? (
                            <Badge tone="info">Legacy Read-Only</Badge>
                          ) : (
                            <Badge tone="neutral">Read-Only</Badge>
                          )}
                          <Button
                            size="sm"
                            variant={item.canManage ? 'primary' : 'secondary'}
                            onClick={() => window.location.assign(`${baseHref}/${item.id}`)}
                          >
                            {item.canManage ? 'Open Drive' : 'View Drive'}
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </section>

          {/* Create Draft Drive Dialog */}
          <Dialog open={createOpen} onOpenChange={(o) => !creating && setCreateOpen(o)}>
            <DialogContent className="flex max-h-[calc(100dvh-2rem)] max-w-2xl flex-col overflow-hidden p-5 sm:p-6">
              <DialogHeader>
                <DialogTitle>Prepare New Recruitment Drive</DialogTitle>
                <DialogDescription>
                  Save a draft drive shell first, then add one or more roles, compensation details,
                  and exact IST deadlines. Zero student invitations are sent when creating a drive.
                </DialogDescription>
              </DialogHeader>

              <div className="mt-2 min-h-0 flex-1 space-y-4 overflow-y-auto py-1 pr-1">
                {createError ? (
                  <AlertBanner tone="danger" title="Could not create drive">
                    {createError}
                  </AlertBanner>
                ) : null}

                <div className="grid gap-3 sm:grid-cols-2">
                  <FormField id="drv-season" label="Placement Season" required>
                    <select
                      id="drv-season"
                      value={newSeasonId}
                      onChange={(e) => setNewSeasonId(e.target.value)}
                      className="h-9 w-full rounded-md border border-civic-border bg-white px-2.5 text-sm text-civic-ink"
                    >
                      {data?.seasons
                        .filter((s) => data.canCreateInSeasons.includes(s.id))
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.code} — {s.name}
                          </option>
                        ))}
                    </select>
                  </FormField>
                  <FormField id="drv-company" label="Company Name" required>
                    <Input
                      id="drv-company"
                      value={newCompany}
                      onChange={(e) => setNewCompany(e.target.value)}
                      placeholder="e.g. Horizon Labs"
                    />
                  </FormField>
                  <FormField id="drv-title" label="Drive Title (Optional)">
                    <Input
                      id="drv-title"
                      value={newTitle}
                      onChange={(e) => setNewTitle(e.target.value)}
                      placeholder="e.g. 2026-27 Campus Recruitment Drive"
                    />
                  </FormField>
                  <FormField id="drv-website" label="Company Website (HTTPS, Optional)">
                    <Input
                      id="drv-website"
                      value={newWebsite}
                      onChange={(e) => setNewWebsite(e.target.value)}
                      placeholder="https://company-demo.invalid"
                    />
                  </FormField>
                </div>

                <FormField id="drv-desc" label="Company Overview (Student-Visible, Optional)">
                  <Textarea
                    id="drv-desc"
                    rows={2}
                    value={newDescription}
                    onChange={(e) => setNewDescription(e.target.value)}
                    placeholder="Brief company background for candidates..."
                  />
                </FormField>

                <div className="rounded-md border border-civic-border-soft bg-civic-surface-subtle p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold uppercase tracking-wide text-civic-ink">
                      Recruiter Contact (Internal T&amp;P Only)
                    </p>
                    <Badge tone="teal">
                      <ShieldCheck className="mr-1 h-3 w-3" aria-hidden="true" />
                      Hidden from Students
                    </Badge>
                  </div>
                  <p className="text-xs text-civic-muted">
                    At least one recruiter email or phone number is required before any role can be
                    published. These contacts are restricted to assigned coordinators and
                    administrators.
                  </p>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <FormField id="drv-cname" label="Contact Name">
                      <Input
                        id="drv-cname"
                        value={newContactName}
                        onChange={(e) => setNewContactName(e.target.value)}
                        placeholder="Recruiter name"
                      />
                    </FormField>
                    <FormField id="drv-cemail" label="Recruiter Email">
                      <Input
                        id="drv-cemail"
                        type="email"
                        value={newContactEmail}
                        onChange={(e) => setNewContactEmail(e.target.value)}
                        placeholder="hr@company-demo.invalid"
                      />
                    </FormField>
                    <FormField id="drv-cphone" label="Recruiter Phone">
                      <Input
                        id="drv-cphone"
                        value={newContactPhone}
                        onChange={(e) => setNewContactPhone(e.target.value)}
                        placeholder="+91 98765 00000"
                      />
                    </FormField>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <FormField id="drv-timeline" label="Tentative Timeline Notes (Optional)">
                    <Textarea
                      id="drv-timeline"
                      rows={2}
                      value={newTimeline}
                      onChange={(e) => setNewTimeline(e.target.value)}
                    />
                  </FormField>
                  <FormField id="drv-joining" label="Joining Details (Optional)">
                    <Textarea
                      id="drv-joining"
                      rows={2}
                      value={newJoining}
                      onChange={(e) => setNewJoining(e.target.value)}
                    />
                  </FormField>
                </div>

                <FormField id="drv-instr" label="Additional Drive Instructions (Optional)">
                  <Textarea
                    id="drv-instr"
                    rows={2}
                    value={newInstructions}
                    onChange={(e) => setNewInstructions(e.target.value)}
                  />
                </FormField>

                <label className="flex items-start gap-2.5 text-sm text-civic-ink">
                  <Checkbox
                    checked={newAllowMultiple}
                    onCheckedChange={(c) => setNewAllowMultiple(c === true)}
                    className="mt-0.5"
                  />
                  <span>
                    Allow eligible students to apply to multiple roles within this drive
                  </span>
                </label>
              </div>

              <DialogFooter className="mt-4 shrink-0 flex-col-reverse gap-2 sm:flex-row">
                <Button
                  variant="secondary"
                  disabled={creating}
                  onClick={() => setCreateOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  loading={creating}
                  disabled={creating}
                  onClick={() => void submitCreateDrive()}
                >
                  Create Draft Drive
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      )}
    </PortalShell>
  );
}
