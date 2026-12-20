import type { ColumnDef } from '@tanstack/react-table';
import {
  Briefcase,
  Building2,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileSpreadsheet,
  FileText,
  Inbox,
  LayoutDashboard,
  Mail,
  MoreHorizontal,
  RefreshCw,
  Scale,
  Send,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import {
  formatAnnualCtcLpa,
  formatMonthlyStipendInr,
  formatRoleCompensation,
} from '../lib/compensation.js';
import { PortalShell, type NavItem } from '../components/layout/portal-shell.js';
import {
  AlertBanner,
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  DataTable,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  FormField,
  Input,
  LoadingState,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Separator,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
  UnavailableState,
} from '../components/ui/index.js';

type ShowcaseMode = 'coordinator' | 'student' | 'admin' | 'components';

interface ApplicantRow {
  id: string;
  rollNumber: string;
  name: string;
  branch: string;
  cgpa: string;
  resumeSnapshot: string;
  submittedAt: string;
  roundStatus:
    | 'Qualified'
    | 'Pending'
    | 'Unsuccessful'
    | 'Withdrawn'
    | 'Awaiting Reply'
    | 'Pending Review';
}

const SAMPLE_APPLICANTS: ApplicantRow[] = [
  { id: '26DEMO001', rollNumber: '26DEMO001', name: 'Aarav Kulkarni', branch: 'CSE', cgpa: '8.62', resumeSnapshot: 'https://demo.invalid/resumes/s01-a.pdf', submittedAt: '09 Oct 2026, 14:22 IST', roundStatus: 'Qualified' },
  { id: '26DEMO002', rollNumber: '26DEMO002', name: 'Diya Nair', branch: 'CSE', cgpa: '8.40', resumeSnapshot: 'https://demo.invalid/resumes/s02-a.pdf', submittedAt: '09 Oct 2026, 16:08 IST', roundStatus: 'Withdrawn' },
  { id: '26DEMO003', rollNumber: '26DEMO003', name: 'Kabir Sharma', branch: 'IT', cgpa: '8.15', resumeSnapshot: 'https://demo.invalid/resumes/s03-a.pdf', submittedAt: '10 Oct 2026, 09:41 IST', roundStatus: 'Awaiting Reply' },
  { id: '26DEMO004', rollNumber: '26DEMO004', name: 'Meera Iyer', branch: 'CSE', cgpa: '7.90', resumeSnapshot: 'https://demo.invalid/resumes/s04-a.pdf', submittedAt: '10 Oct 2026, 11:15 IST', roundStatus: 'Unsuccessful' },
  { id: '26DEMO005', rollNumber: '26DEMO005', name: 'Rohan Menon', branch: 'ECE', cgpa: '7.85', resumeSnapshot: 'https://demo.invalid/resumes/s05-a.pdf', submittedAt: '10 Oct 2026, 13:02 IST', roundStatus: 'Unsuccessful' },
  { id: '26DEMO006', rollNumber: '26DEMO006', name: 'Ananya Verma', branch: 'CSE', cgpa: '8.05', resumeSnapshot: 'https://demo.invalid/resumes/s06-a.pdf', submittedAt: '10 Oct 2026, 15:19 IST', roundStatus: 'Pending' },
  { id: '26DEMO007', rollNumber: '26DEMO007', name: 'Vikram Rao', branch: 'IT', cgpa: '7.65', resumeSnapshot: 'https://demo.invalid/resumes/s07-a.pdf', submittedAt: '10 Oct 2026, 16:44 IST', roundStatus: 'Pending' },
  { id: '26DEMO008', rollNumber: '26DEMO008', name: 'Priya Deshmukh', branch: 'ECE', cgpa: '7.55', resumeSnapshot: 'https://demo.invalid/resumes/s08-a.pdf', submittedAt: '10 Oct 2026, 17:38 IST', roundStatus: 'Pending' },
  { id: '26DEMO009', rollNumber: '26DEMO009', name: 'Siddharth Joshi', branch: 'CSE', cgpa: '7.70', resumeSnapshot: 'https://demo.invalid/resumes/s09-a.pdf', submittedAt: '10 Oct 2026, 17:54 IST', roundStatus: 'Pending Review' },
  { id: '26DEMO010', rollNumber: '26DEMO010', name: 'Neha Bhatia', branch: 'IT', cgpa: '7.60', resumeSnapshot: 'https://demo.invalid/resumes/s10-a.pdf', submittedAt: '10 Oct 2026, 17:58 IST', roundStatus: 'Qualified' },
];

interface QueueRow {
  id: string;
  category:
    | 'Conflict Referral'
    | 'Pending Acknowledgement'
    | 'Academic Correction'
    | 'Delivery Needs Verification';
  subject: string;
  rollRef: string;
  age: string;
  waitingMinutes: number;
  priority: 'High' | 'Normal';
  priorityRank: number;
}

// Default order: Priority (High first), then longest waiting time (no SLA thresholds defined)
const ADMIN_QUEUE_ROWS: QueueRow[] = [
  { id: 'ADM-2', category: 'Delivery Needs Verification', subject: 'Round 1 email timed out — verify email dispatch status before retrying', rollRef: '26DEMO003', age: '42 mins ago', waitingMinutes: 42, priority: 'High', priorityRank: 0 },
  { id: 'ADM-1', category: 'Conflict Referral', subject: 'Self-affected roster upload blocked for independent review', rollRef: '26DEMO011', age: '14 mins ago', waitingMinutes: 14, priority: 'High', priorityRank: 0 },
  { id: 'ADM-4', category: 'Academic Correction', subject: '6th-semester CGPA update awaiting proof review', rollRef: '26DEMO010', age: '1 day ago', waitingMinutes: 1440, priority: 'Normal', priorityRank: 1 },
  { id: 'ADM-3', category: 'Pending Acknowledgement', subject: 'Verified FTE offer awaiting register confirmation', rollRef: '26DEMO001', age: '3 hours ago', waitingMinutes: 180, priority: 'Normal', priorityRank: 1 },
];

interface StudentNotice {
  id: string;
  title: string;
  body: string;
  timestamp: string;
  categoryLabel: 'Action Needed' | 'Receipt' | 'General';
  categoryTone: 'warning' | 'info' | 'neutral';
  unread: boolean;
}

// Ordered by urgency first, then recency (no missed-confirmation penalty invented)
const INITIAL_STUDENT_NOTICES: StudentNotice[] = [
  {
    id: 'n1',
    title: 'Final Round Invitation',
    body: 'You have qualified for Round 3 — Leadership Interview. Confirm attendance by 16 Oct 2026, 18:00:00 IST.',
    timestamp: '10 Oct 2026, 19:15 IST',
    categoryLabel: 'Action Needed',
    categoryTone: 'warning',
    unread: true,
  },
  {
    id: 'n2',
    title: 'Application Receipt — Aster Labs',
    body: 'Your submission for Software Engineer (resume s01-a.pdf) was recorded.',
    timestamp: '09 Oct 2026, 14:22 IST',
    categoryLabel: 'Receipt',
    categoryTone: 'info',
    unread: true,
  },
  {
    id: 'n3',
    title: 'General Announcement',
    body: 'Beacon Systems drive opens next week. Review eligibility criteria.',
    timestamp: '08 Oct 2026, 11:00 IST',
    categoryLabel: 'General',
    categoryTone: 'neutral',
    unread: false,
  },
];

interface InventoryItem {
  component: string;
  path: string;
  purpose: string;
  usage: string;
}

const SHARED_COMPONENT_INVENTORY: InventoryItem[] = [
  { component: 'PortalShell, InstitutionalCrest', path: 'apps/web/src/components/layout/portal-shell.tsx', purpose: 'Collapsible desktop rail, mobile header/dock, conditional urgent IST strip, NIT Delhi crest lockup', usage: 'Student, Coordinator, and Admin workspace frames' },
  { component: 'LoginPage', path: 'apps/web/src/pages/login-page.tsx', purpose: 'Approved Variation A (Civic Crest Hero) institutional sign-in entry', usage: 'Root route / (zero dev controls or fake auth)' },
  { component: 'NotFoundPage', path: 'apps/web/src/pages/not-found-page.tsx', purpose: 'Institutional 404 fallback page', usage: 'Unmatched production routes' },
  { component: 'Button', path: 'apps/web/src/components/ui/button.tsx', purpose: 'Primary, secondary, teal, ghost, and destructive actions with native disabled & busy states', usage: 'Toolbars, dialogs, form submit, row actions' },
  { component: 'Badge', path: 'apps/web/src/components/ui/badge.tsx', purpose: 'High-contrast semantic status chips', usage: 'Qualification, review, withdrawn, and queue tags' },
  { component: 'Input, Textarea', path: 'apps/web/src/components/ui/input.tsx', purpose: 'Accessible bordered text controls with focus rings and invalid styling', usage: 'Search inputs, resume URL fields, appeal notes' },
  { component: 'Label', path: 'apps/web/src/components/ui/label.tsx', purpose: 'Radix-backed form label primitive', usage: 'Paired automatically via FormField' },
  { component: 'FormField', path: 'apps/web/src/components/ui/form-field.tsx', purpose: 'Connects label, required marker, hint, and inline alert error via aria-describedby/aria-invalid', usage: 'Resume updates, appeals, drive setup forms' },
  { component: 'Checkbox', path: 'apps/web/src/components/ui/checkbox.tsx', purpose: 'Radix checkbox supporting checked, unchecked, and indeterminate states', usage: 'Table/card selection and dialog acknowledgments' },
  { component: 'Select (+ parts)', path: 'apps/web/src/components/ui/select.tsx', purpose: 'Accessible Radix dropdown selector', usage: 'Status and branch filters on Coordinator tables' },
  { component: 'Tabs (+ parts)', path: 'apps/web/src/components/ui/tabs.tsx', purpose: 'Horizontally scrollable single-row Radix workspace tabs', usage: 'Drive-scoped sections (Overview, Eligibility, Applications, Rounds, Messages)' },
  { component: 'Dialog (+ parts)', path: 'apps/web/src/components/ui/dialog.tsx', purpose: 'Accessible modal dialog container with backdrop and focus trap', usage: 'Foundation for ConfirmDialog and detail drawers' },
  { component: 'ConfirmDialog', path: 'apps/web/src/components/ui/confirm-dialog.tsx', purpose: 'Guards consequential actions behind summary counts, optional checkbox, and focus return', usage: 'Result publication, bulk staging, cancellation confirmation' },
  { component: 'DropdownMenu (+ parts)', path: 'apps/web/src/components/ui/dropdown-menu.tsx', purpose: 'Accessible Radix action menu', usage: 'Per-row actions, desktop account menu, mobile navigation menu' },
  { component: 'Tooltip (+ parts)', path: 'apps/web/src/components/ui/tooltip.tsx', purpose: 'Accessible hover/focus contextual label', usage: 'Collapsed rail icons and icon-only buttons' },
  { component: 'Separator', path: 'apps/web/src/components/ui/separator.tsx', purpose: 'Subtle horizontal/vertical divider', usage: 'Card metadata and menu grouping' },
  { component: 'Skeleton', path: 'apps/web/src/components/ui/skeleton.tsx', purpose: 'Motion-respecting loading placeholder block', usage: 'Used inside LoadingState and async cards' },
  { component: 'AlertBanner', path: 'apps/web/src/components/ui/feedback.tsx', purpose: 'Inline info, success, warning, and danger feedback banner with live roles', usage: 'Action confirmations, partial-result warnings, dispatch notices' },
  { component: 'LoadingState, EmptyState, UnavailableState', path: 'apps/web/src/components/ui/states.tsx', purpose: 'Consistent async, zero-result, and service-error layouts', usage: 'Table empty states, retry prompts, empty upload queues' },
  { component: 'DataTable', path: 'apps/web/src/components/ui/data-table.tsx', purpose: 'TanStack Table with search, density toggle, sticky header, sorting, selection scope, and mobile cards', usage: 'Coordinator applicant roster, Admin governance queue' },
];

const GALLERY_MINI_ROWS: ApplicantRow[] = SAMPLE_APPLICANTS.slice(0, 4);

function formatResumeLabel(url: string): string {
  const parts = url.split('/');
  return parts[parts.length - 1] || 'resume.pdf';
}

function statusTone(status: ApplicantRow['roundStatus']) {
  switch (status) {
    case 'Qualified':
      return 'success' as const;
    case 'Awaiting Reply':
      return 'warning' as const;
    case 'Unsuccessful':
      return 'danger' as const;
    case 'Pending Review':
      return 'info' as const;
    case 'Pending':
    case 'Withdrawn':
      return 'neutral' as const;
  }
}

function adminCategoryTone(category: QueueRow['category']) {
  switch (category) {
    case 'Conflict Referral':
    case 'Delivery Needs Verification':
      return 'danger' as const;
    case 'Pending Acknowledgement':
      return 'warning' as const;
    case 'Academic Correction':
      return 'info' as const;
  }
}

function getInitialMode(): ShowcaseMode {
  if (typeof window === 'undefined') return 'coordinator';
  const view = new URLSearchParams(window.location.search).get('view');
  if (
    view === 'student' ||
    view === 'admin' ||
    view === 'components' ||
    view === 'coordinator'
  ) {
    return view;
  }
  return 'coordinator';
}

/**
 * Isolated developer-only showcase (`/__dev/components`, tree-shaken out of production).
 * Zero links from ordinary production navigation or Login.
 */
export function ComponentShowcase() {
  const [mode, setMode] = useState<ShowcaseMode>(getInitialMode);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [branchFilter, setBranchFilter] = useState<string>('ALL');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmCount, setConfirmCount] = useState(0);
  const [galleryConfirmOpen, setGalleryConfirmOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [notices, setNotices] = useState<StudentNotice[]>(INITIAL_STUDENT_NOTICES);
  const [showUrgentStrip, setShowUrgentStrip] = useState(true);
  const [studentNav, setStudentNav] = useState('today');
  const [coordNav, setCoordNav] = useState('drives');
  const [adminNav, setAdminNav] = useState('queue');
  const [formInputVal, setFormInputVal] = useState('https://demo.invalid/resumes/s01-b.pdf');
  const [gallerySelectVal, setGallerySelectVal] = useState('round-2');
  const [devBarHeight, setDevBarHeight] = useState(44);

  const devBarRef = useRef<HTMLDivElement | null>(null);
  const publishTriggerRef = useRef<HTMLButtonElement | null>(null);
  const bulkStageTriggerRef = useRef<HTMLButtonElement | null>(null);
  const galleryConfirmTriggerRef = useRef<HTMLButtonElement | null>(null);
  const activeConfirmTriggerRef = useRef<HTMLButtonElement | null>(null);

  // Measure sticky dev toolbar dynamically so scrolled mobile headers and desktop rail never clip
  useEffect(() => {
    const el = devBarRef.current;
    if (!el) return;
    const measure = () => {
      setDevBarHeight(Math.ceil(el.getBoundingClientRect().height));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [mode, showUrgentStrip]);

  const studentUnread = notices.filter((n) => n.unread).length;
  const activeFiltersCount =
    (statusFilter !== 'ALL' ? 1 : 0) + (branchFilter !== 'ALL' ? 1 : 0);

  const filteredApplicants = useMemo(
    () =>
      SAMPLE_APPLICANTS.filter(
        (r) =>
          (statusFilter === 'ALL' || r.roundStatus === statusFilter) &&
          (branchFilter === 'ALL' || r.branch === branchFilter),
      ),
    [statusFilter, branchFilter],
  );

  const applicantColumns = useMemo<ColumnDef<ApplicantRow>[]>(
    () => [
      {
        accessorKey: 'rollNumber',
        header: 'Roll Number',
        cell: ({ row }) => (
          <span className="font-mono text-[12.5px] font-semibold tabular-nums text-civic-ink">
            {row.original.rollNumber}
          </span>
        ),
      },
      {
        accessorKey: 'name',
        header: 'Student',
        cell: ({ row }) => (
          <span className="font-medium text-civic-ink">{row.original.name}</span>
        ),
      },
      {
        accessorKey: 'branch',
        header: 'Branch',
        cell: ({ row }) => (
          <span className="text-civic-muted">{row.original.branch}</span>
        ),
      },
      {
        accessorKey: 'cgpa',
        header: 'CGPA',
        cell: ({ row }) => (
          <span className="font-mono text-[12.5px] tabular-nums">
            {row.original.cgpa}
          </span>
        ),
      },
      {
        accessorKey: 'roundStatus',
        header: 'Round Status',
        cell: ({ row }) => (
          <Badge tone={statusTone(row.original.roundStatus)}>
            {row.original.roundStatus}
          </Badge>
        ),
      },
      {
        accessorKey: 'submittedAt',
        header: 'Submitted (IST)',
        cell: ({ row }) => (
          <span className="font-mono text-[12px] tabular-nums text-civic-subtle-text whitespace-nowrap">
            {row.original.submittedAt}
          </span>
        ),
      },
      {
        id: 'actions',
        enableSorting: false,
        header: 'Actions',
        cell: ({ row }) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Actions for ${row.original.rollNumber}`}
              >
                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onSelect={() =>
                  setToastMsg(`Viewing captured resume snapshot (${formatResumeLabel(row.original.resumeSnapshot)}) for ${row.original.rollNumber}.`)
                }
              >
                Inspect Resume Snapshot
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() =>
                  setToastMsg(`Opened application history for ${row.original.rollNumber}.`)
                }
              >
                View Application History
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      },
    ],
    [],
  );

  const adminColumns = useMemo<ColumnDef<QueueRow>[]>(
    () => [
      {
        accessorKey: 'priorityRank',
        header: 'Priority',
        cell: ({ row }) => (
          <Badge tone={row.original.priority === 'High' ? 'danger' : 'neutral'}>
            {row.original.priority}
          </Badge>
        ),
      },
      {
        accessorKey: 'category',
        header: 'Item Type',
        cell: ({ row }) => (
          <Badge tone={adminCategoryTone(row.original.category)}>
            {row.original.category}
          </Badge>
        ),
      },
      {
        accessorKey: 'subject',
        header: 'Summary',
        cell: ({ row }) => (
          <span className="font-medium text-civic-ink">{row.original.subject}</span>
        ),
      },
      {
        accessorKey: 'rollRef',
        header: 'Roll Ref',
        cell: ({ row }) => (
          <span className="font-mono text-[12.5px] font-semibold tabular-nums">
            {row.original.rollRef}
          </span>
        ),
      },
      {
        accessorKey: 'waitingMinutes',
        header: 'Waiting',
        cell: ({ row }) => (
          <span className="text-xs text-civic-subtle-text whitespace-nowrap">
            {row.original.age}
          </span>
        ),
      },
      {
        id: 'review',
        enableSorting: false,
        header: 'Action',
        cell: ({ row }) => (
          <Button
            size="sm"
            variant="secondary"
            aria-label={`Review ${row.original.rollRef}: ${row.original.category}`}
            onClick={() =>
              setToastMsg(`Opened review record for ${row.original.rollRef} (${row.original.category}).`)
            }
          >
            Review
          </Button>
        ),
      },
    ],
    [],
  );

  // Global season-level Coordinator navigation — cleanly separated from drive-specific tabs
  const coordinatorNavItems: NavItem[] = [
    { id: 'dashboard', label: 'Dashboard', shortLabel: 'Home', icon: LayoutDashboard },
    { id: 'drives', label: 'Assigned Drives', shortLabel: 'Drives', icon: Building2 },
    { id: 'appeals', label: 'Appeals Queue', shortLabel: 'Appeals', icon: Scale, badgeCount: 1, badgeLabel: 'pending' },
    { id: 'notifications', label: 'Notifications', shortLabel: 'Notices', icon: Mail, badgeCount: 1, badgeLabel: 'pending' },
  ];

  const studentNavItems: NavItem[] = [
    { id: 'today', label: 'Today', shortLabel: 'Today', icon: CalendarClock },
    { id: 'opportunities', label: 'Opportunities', shortLabel: 'Jobs', icon: Briefcase },
    { id: 'applications', label: 'My Applications', shortLabel: 'Applied', icon: ClipboardCheck },
    { id: 'inbox', label: 'Inbox', shortLabel: 'Inbox', icon: Inbox, badgeCount: studentUnread, badgeLabel: 'unread' },
    { id: 'profile', label: 'My Profile', shortLabel: 'Profile', icon: UserCheck },
  ];

  const adminNavItems: NavItem[] = [
    { id: 'queue', label: 'Governance Queue', shortLabel: 'Queue', icon: ShieldAlert, badgeCount: 4, badgeLabel: 'pending' },
    { id: 'drives', label: 'All Drives', shortLabel: 'Drives', icon: Building2 },
    { id: 'records', label: 'Verified Records', shortLabel: 'Records', icon: FileSpreadsheet },
    { id: 'offers', label: 'Offers & Register', shortLabel: 'Offers', icon: Scale },
    { id: 'audit', label: 'Audit History', shortLabel: 'Audit', icon: CheckCircle2 },
  ];

  function selectMode(next: ShowcaseMode) {
    setMode(next);
    setToastMsg(null);
    const url = new URL(window.location.href);
    url.searchParams.set('view', next);
    window.history.replaceState({}, '', url);
  }

  function markAllNoticesRead() {
    setNotices((prev) => prev.map((n) => ({ ...n, unread: false })));
  }

  const coordHeaderMeta =
    coordNav === 'drives'
      ? {
          title: 'Aster Labs — Software Engineer',
          subtitle: `Full-Time · Bengaluru · ${formatAnnualCtcLpa(1_800_000)} · Closed 10 Oct 2026, 18:00 IST`,
        }
      : coordNav === 'dashboard'
        ? {
            title: 'Coordinator Dashboard',
            subtitle: 'Season 2026–27 overview across assigned placement drives.',
          }
        : coordNav === 'appeals'
          ? {
              title: 'Eligibility Appeals Queue',
              subtitle: 'Private review requests submitted by students across assigned drives.',
            }
          : {
              title: 'Notifications & Dispatch Status',
              subtitle: 'Season-wide email and in-app delivery tracking.',
            };

  const studentPageTitle =
    studentNav === 'inbox'
      ? 'Inbox'
      : studentNav === 'opportunities'
        ? 'Eligible Opportunities'
        : studentNav === 'applications'
          ? 'My Applications'
          : studentNav === 'profile'
            ? 'My Profile'
            : 'Today';

  const adminPageMeta =
    adminNav === 'queue'
      ? {
          title: 'Governance & Exception Queue',
          subtitle: 'Restricted oversight for conflict referrals, register confirmations, academic corrections, and delivery checks.',
        }
      : {
          title: adminNavItems.find((i) => i.id === adminNav)?.label ?? 'Administration',
          subtitle: 'Restricted season oversight preview (live data workflows arrive in later stages).',
        };

  return (
    <div
      className="min-h-screen bg-civic-canvas"
      style={{ '--shell-top-offset': `${devBarHeight}px` } as CSSProperties}
    >
      {/* Clearly Isolated Developer-Only Toolbar (NEVER in production builds) */}
      <div
        ref={devBarRef}
        role="region"
        aria-label="Developer component preview bar"
        className="sticky top-0 z-40 flex flex-wrap items-center justify-between gap-2 border-b-2 border-amber-500 bg-slate-900 px-4 py-2 text-xs text-slate-100"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded bg-amber-400 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-950">
            Dev Preview Only
          </span>
          <span className="text-slate-300">
            Excluded from production builds &amp; normal navigation
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {mode === 'student' ? (
            <button
              type="button"
              onClick={() => setShowUrgentStrip((s) => !s)}
              className="mr-1 rounded border border-amber-400/60 bg-slate-800 px-2.5 py-1 text-xs font-semibold text-amber-200 hover:bg-slate-700"
            >
              {showUrgentStrip ? 'Hide Urgent Strip' : 'Show Urgent Strip'}
            </button>
          ) : null}
          {(['coordinator', 'student', 'admin', 'components'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => selectMode(m)}
              className={`rounded px-2.5 py-1 text-xs font-semibold capitalize transition-colors ${
                mode === m
                  ? 'bg-civic-sapphire text-white'
                  : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
              }`}
            >
              {m === 'components' ? 'UI Gallery' : m}
            </button>
          ))}
          <a
            href="/"
            className="ml-1 rounded border border-slate-600 px-2.5 py-1 font-semibold text-slate-200 hover:bg-slate-800"
          >
            View Login
          </a>
        </div>
      </div>

      {mode === 'coordinator' ? (
        <PortalShell
          role="coordinator"
          roleLabel="T&P Coordinator"
          userName="Anjali Sharma"
          userSubtitle="Assigned Coordinator · Season 2026–27"
          navItems={coordinatorNavItems}
          activeNavId={coordNav}
          onSelectNav={(id) => {
            setCoordNav(id);
            setToastMsg(null);
          }}
          pageTitle={coordHeaderMeta.title}
          pageSubtitle={coordHeaderMeta.subtitle}
          breadcrumb={
            coordNav === 'drives' ? (
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-civic-subtle-text">
                <button
                  type="button"
                  onClick={() => setCoordNav('dashboard')}
                  className="font-medium text-civic-sapphire-dark underline-offset-2 hover:underline"
                >
                  Assigned Drives
                </button>
                <span aria-hidden="true">/</span>
                <span className="font-semibold text-civic-ink">Aster Labs — Software Engineer</span>
                <Badge tone="neutral" className="ml-1">Applications Closed</Badge>
              </div>
            ) : undefined
          }
          headerActions={
            coordNav === 'drives' ? (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  className="whitespace-nowrap"
                  onClick={() => setToastMsg('Previewed approved export columns (no internal fields included).')}
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Export Excel
                </Button>
                <Button
                  ref={publishTriggerRef}
                  variant="primary"
                  size="sm"
                  className="whitespace-nowrap"
                  onClick={() => {
                    activeConfirmTriggerRef.current = publishTriggerRef.current;
                    setConfirmCount(3);
                    setConfirmOpen(true);
                  }}
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                  Publish Results
                </Button>
              </>
            ) : undefined
          }
        >
          {toastMsg ? (
            <AlertBanner tone="success" title="Action updated" className="mb-4">
              {toastMsg}
            </AlertBanner>
          ) : null}

          {coordNav === 'drives' ? (
            <TooltipProvider delayDuration={200}>
              <Tabs defaultValue="applications" className="space-y-3">
                <TabsList aria-label="Drive workspace sections">
                  <TabsTrigger value="overview">Overview</TabsTrigger>
                  <TabsTrigger value="eligibility">Eligibility</TabsTrigger>
                  <TabsTrigger value="applications">Applications (10)</TabsTrigger>
                  <TabsTrigger value="rounds">Rounds</TabsTrigger>
                  <TabsTrigger value="messages" className="gap-1.5">
                    <span>Messages</span>
                    <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-400 px-1 text-[10px] font-extrabold text-slate-950 tabular-nums">
                      1
                      <span className="sr-only"> pending</span>
                    </span>
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="applications" className="mt-3 space-y-2.5">
                  {/* Compact Clickable Summary Strip (mapped to actual sample rows; proportional tabular-nums) */}
                  <div
                    role="group"
                    aria-label="Filter applicants by round status"
                    className="grid grid-cols-2 overflow-hidden rounded-md border border-civic-border-soft bg-white sm:grid-cols-5 sm:divide-x sm:divide-civic-border-hairline"
                  >
                    {[
                      { label: 'Total', filterVal: 'ALL', val: SAMPLE_APPLICANTS.length, tone: 'text-civic-ink' },
                      { label: 'Qualified', filterVal: 'Qualified', val: SAMPLE_APPLICANTS.filter((r) => r.roundStatus === 'Qualified').length, tone: 'text-status-success-fg' },
                      { label: 'Pending', filterVal: 'Pending', val: SAMPLE_APPLICANTS.filter((r) => r.roundStatus === 'Pending').length, tone: 'text-civic-ink-secondary' },
                      { label: 'Awaiting Reply', filterVal: 'Awaiting Reply', val: SAMPLE_APPLICANTS.filter((r) => r.roundStatus === 'Awaiting Reply').length, tone: 'text-status-warning-fg' },
                      { label: 'Pending Review', filterVal: 'Pending Review', val: SAMPLE_APPLICANTS.filter((r) => r.roundStatus === 'Pending Review').length, tone: 'text-status-info-fg' },
                    ].map((stat, idx) => {
                      const isActive = statusFilter === stat.filterVal;
                      return (
                        <button
                          key={stat.label}
                          type="button"
                          aria-pressed={isActive}
                          onClick={() => setStatusFilter(stat.filterVal)}
                          className={`flex items-baseline justify-between gap-2 px-3.5 py-2 text-left transition-colors focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-civic-sapphire ${
                            idx === 0 ? 'col-span-2 border-b border-civic-border-hairline sm:col-span-1 sm:border-b-0' : idx < 3 ? 'border-b border-civic-border-hairline sm:border-b-0' : ''
                          } ${
                            isActive
                              ? 'bg-civic-sapphire-soft/60 ring-1 ring-inset ring-civic-sapphire/40'
                              : 'hover:bg-slate-50'
                          }`}
                        >
                          <span className="truncate text-[11.5px] font-semibold text-civic-subtle-text">
                            {stat.label}
                          </span>
                          <span className={`font-sans text-lg font-bold leading-none tabular-nums ${stat.tone}`}>
                            {stat.val}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Round Context & Observational Publication Readiness Indicator */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-civic-muted">
                    <p>
                      <span className="font-semibold text-civic-ink">Round 1 — Screening</span>
                      {' · '}
                      3 unreported outcomes · 1 pending review · 1 withdrawn · 2 unsuccessful
                    </p>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span className="inline-flex cursor-help items-center">
                          <Badge tone="info">Draft Preview — Not Published</Badge>
                        </span>
                      </TooltipTrigger>
                      <TooltipContent side="left">
                        Observational preview only. Publication checks are wired in Stages 5–7.
                      </TooltipContent>
                    </Tooltip>
                  </div>

                  <DataTable
                    data={filteredApplicants}
                    totalCount={SAMPLE_APPLICANTS.length}
                    activeFiltersCount={activeFiltersCount}
                    onResetAllFilters={() => {
                      setStatusFilter('ALL');
                      setBranchFilter('ALL');
                    }}
                    columns={applicantColumns}
                    caption="Aster Labs Software Engineer applicants"
                    enableRowSelection
                    filterSlot={
                      <>
                        <Select value={statusFilter} onValueChange={setStatusFilter}>
                          <SelectTrigger className="w-40" aria-label="Filter by status">
                            <SelectValue placeholder="All statuses" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="ALL">All statuses</SelectItem>
                            <SelectItem value="Qualified">Qualified</SelectItem>
                            <SelectItem value="Pending">Pending</SelectItem>
                            <SelectItem value="Awaiting Reply">Awaiting Reply</SelectItem>
                            <SelectItem value="Unsuccessful">Unsuccessful</SelectItem>
                            <SelectItem value="Withdrawn">Withdrawn</SelectItem>
                            <SelectItem value="Pending Review">Pending Review</SelectItem>
                          </SelectContent>
                        </Select>
                        <Select value={branchFilter} onValueChange={setBranchFilter}>
                          <SelectTrigger className="w-36" aria-label="Filter by branch">
                            <SelectValue placeholder="All branches" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="ALL">All branches</SelectItem>
                            <SelectItem value="CSE">CSE</SelectItem>
                            <SelectItem value="IT">IT</SelectItem>
                            <SelectItem value="ECE">ECE</SelectItem>
                          </SelectContent>
                        </Select>
                      </>
                    }
                    bulkActions={(selected, clear) => {
                      const ineligibleRows = selected.filter(
                        (r) =>
                          r.roundStatus === 'Withdrawn' ||
                          r.roundStatus === 'Pending Review',
                      );
                      const stageBlocked = ineligibleRows.length > 0;
                      return (
                        <div className="flex flex-col items-start gap-1.5 sm:flex-row sm:items-center sm:gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                setToastMsg(`Prepared allowlisted Excel export for ${selected.length} selected applicants.`);
                                clear();
                              }}
                            >
                              Export Selected
                            </Button>
                            <Button
                              ref={bulkStageTriggerRef}
                              size="sm"
                              variant="primary"
                              disabled={stageBlocked}
                              aria-describedby={stageBlocked ? 'bulk-stage-blocked-note' : undefined}
                              onClick={() => {
                                activeConfirmTriggerRef.current = bulkStageTriggerRef.current;
                                setConfirmCount(selected.length);
                                setConfirmOpen(true);
                              }}
                            >
                              Stage Selected for Round 2
                            </Button>
                          </div>
                          {stageBlocked ? (
                            <p
                              id="bulk-stage-blocked-note"
                              className="text-[11px] font-medium text-status-warning-fg"
                            >
                              Withdrawn or Pending Review records ({ineligibleRows.length}) cannot be staged for Round 2.
                            </p>
                          ) : null}
                        </div>
                      );
                    }}
                    renderMobileCard={(row, { selected, toggleSelect }) => (
                      <div
                        className={`rounded-lg border p-3.5 transition-colors ${
                          selected
                            ? 'border-civic-sapphire bg-civic-sapphire-soft/40'
                            : 'border-civic-border-soft bg-white'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-start gap-2.5">
                            <Checkbox
                              aria-label={`Select ${row.rollNumber}`}
                              checked={selected}
                              onCheckedChange={toggleSelect}
                              className="mt-0.5"
                            />
                            <div className="min-w-0">
                              <p className="font-mono text-xs font-bold tabular-nums text-civic-teal">
                                {row.rollNumber}
                              </p>
                              <p className="truncate text-sm font-bold text-civic-ink">
                                {row.name}
                              </p>
                              <p className="text-xs text-civic-subtle-text">
                                {row.branch} · CGPA{' '}
                                <span className="font-mono tabular-nums">{row.cgpa}</span>
                              </p>
                            </div>
                          </div>
                          <Badge tone={statusTone(row.roundStatus)}>{row.roundStatus}</Badge>
                        </div>
                        <p className="mt-2.5 flex items-center gap-1.5 text-xs text-civic-muted">
                          <FileText className="h-3.5 w-3.5 shrink-0 text-civic-teal" aria-hidden="true" />
                          <span>Submitted resume:</span>
                          <span className="font-mono font-semibold text-civic-ink">
                            {formatResumeLabel(row.resumeSnapshot)}
                          </span>
                        </p>
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-civic-border-hairline pt-2.5">
                          <span className="font-mono text-[11px] tabular-nums text-civic-subtle-text">
                            {row.submittedAt}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`View application history for ${row.rollNumber}`}
                              onClick={() =>
                                setToastMsg(`Opened application history for ${row.rollNumber}.`)
                              }
                            >
                              History
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              aria-label={`Inspect resume snapshot for ${row.rollNumber}`}
                              onClick={() =>
                                setToastMsg(`Viewing captured resume snapshot (${formatResumeLabel(row.resumeSnapshot)}) for ${row.rollNumber}.`)
                              }
                            >
                              Snapshot
                            </Button>
                          </div>
                        </div>
                      </div>
                    )}
                  />
                </TabsContent>

                <TabsContent value="overview">
                  <AlertBanner tone="info" title="Drive workspace summary">
                    Applications closed strictly at the server deadline. Omitted rows from
                    recruiter outcome sheets remain marked Pending and never receive
                    automatic rejection notices.
                  </AlertBanner>
                </TabsContent>
                <TabsContent value="eligibility">
                  <EmptyState
                    title="No staged eligibility upload"
                    description="Upload a reviewed Excel shortlist to preview duplicates, unknown roll numbers, and changes before approval."
                  />
                </TabsContent>
                <TabsContent value="rounds">
                  <AlertBanner tone="warning" title="Partial Round 1 outcomes">
                    3 students remain unreported by the recruiter. Use Upload Remaining
                    Results when the next shortlist arrives.
                  </AlertBanner>
                </TabsContent>
                <TabsContent value="messages">
                  <AlertBanner tone="danger" title="1 email delivery needs dispatch verification">
                    An email dispatch timed out before provider confirmation. Verify email
                    dispatch status before retrying. In-app notifications remain visible.
                  </AlertBanner>
                </TabsContent>
              </Tabs>
            </TooltipProvider>
          ) : coordNav === 'dashboard' ? (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                {[
                  { label: 'Assigned Drives', val: '1' },
                  { label: 'Open Appeals', val: '1' },
                  { label: 'Pending Delivery Checks', val: '1' },
                ].map((kpi) => (
                  <div key={kpi.label} className="rounded-md border border-civic-border-soft bg-white px-4 py-3.5">
                    <p className="text-[11.5px] font-semibold uppercase tracking-wide text-civic-subtle-text">
                      {kpi.label}
                    </p>
                    <p className="mt-1 font-sans text-2xl font-bold tabular-nums text-civic-ink">
                      {kpi.val}
                    </p>
                  </div>
                ))}
              </div>
              <section className="rounded-lg border border-civic-border-soft bg-white p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-civic-ink">
                      Aster Labs — Software Engineer
                    </h2>
                    <p className="mt-0.5 text-sm text-civic-muted">
                      10 approved eligible · 10 submitted · 3 pending Round 1 outcomes
                    </p>
                  </div>
                  <Button variant="primary" size="sm" onClick={() => setCoordNav('drives')}>
                    Open Drive Workspace
                  </Button>
                </div>
              </section>
            </div>
          ) : coordNav === 'appeals' ? (
            <AlertBanner tone="info" title="1 appeal awaiting coordinator review">
              Open Aster Labs — Software Engineer inside Assigned Drives to review private
              student requests. Self-affected appeals are automatically routed to an Administrator.
            </AlertBanner>
          ) : (
            <AlertBanner tone="warning" title="1 email delivery needs dispatch verification">
              Verify email dispatch status before retrying the timed-out Round 1 notification.
              Students continue to see in-app notices without interruption.
            </AlertBanner>
          )}

          <ConfirmDialog
            open={confirmOpen}
            onOpenChange={setConfirmOpen}
            returnFocusRef={activeConfirmTriggerRef}
            title="Confirm notification publication"
            description="Review the exact recipient and channel counts before sending messages to students."
            confirmLabel="Confirm & Publish"
            requireAcknowledgmentLabel="I have verified the recipient list, message preview, and channel counts."
            disabledReason="Check the confirmation box above to enable publication."
            summary={
              <div className="grid grid-cols-3 gap-2 text-center">
                <div>
                  <p className="text-[11px] font-semibold uppercase text-civic-subtle-text">Recipients</p>
                  <p className="font-mono text-lg font-bold tabular-nums">{confirmCount}</p>
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase text-civic-subtle-text">In-App</p>
                  <p className="font-mono text-lg font-bold tabular-nums">{confirmCount}</p>
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase text-civic-subtle-text">Email</p>
                  <p className="font-mono text-lg font-bold tabular-nums">{confirmCount}</p>
                </div>
              </div>
            }
            onConfirm={() => {
              setConfirmOpen(false);
              setToastMsg(`Published to ${confirmCount} recipients (${confirmCount} In-App + ${confirmCount} Email).`);
            }}
          />
        </PortalShell>
      ) : null}

      {mode === 'student' ? (
        <PortalShell
          role="student"
          roleLabel="Student"
          userName="Aarav Kulkarni"
          userSubtitle="26DEMO001 · B.Tech CSE"
          navItems={studentNavItems}
          activeNavId={studentNav}
          onSelectNav={(id) => {
            setStudentNav(id);
            setToastMsg(null);
          }}
          unreadInboxCount={studentUnread}
          onOpenInbox={() => setStudentNav('inbox')}
          pageTitle={studentPageTitle}
          pageSubtitle="Academic Placement Season 2026–27"
          urgentAction={
            showUrgentStrip
              ? {
                  message: 'Confirm participation for Aster Labs Final Interview by',
                  deadlineLabel: '16 Oct 2026, 18:00:00 IST',
                  actionLabel: 'Review & Confirm',
                  onAction: () => {
                    setShowUrgentStrip(false);
                    setToastMsg('Participation confirmed. Withdrawal remains locked for the final round.');
                  },
                }
              : null
          }
        >
          {toastMsg ? (
            <AlertBanner tone="success" className="mb-4">
              {toastMsg}
            </AlertBanner>
          ) : null}

          {studentNav === 'inbox' ? (
            <section className="rounded-lg border border-civic-border-soft bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-civic-ink">Your Messages</h2>
                  <p className="text-xs text-civic-subtle-text">
                    {studentUnread} unread {studentUnread === 1 ? 'notice' : 'notices'}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={markAllNoticesRead}
                  disabled={studentUnread === 0}
                >
                  Mark All Read
                </Button>
              </div>
              <div className="mt-4 space-y-2.5">
                {notices.map((notice) => (
                  <div
                    key={notice.id}
                    className={`rounded-md border p-3.5 ${
                      notice.unread
                        ? 'border-civic-border-soft bg-civic-surface-subtle'
                        : 'border-civic-border-hairline bg-white'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-bold text-civic-ink">{notice.title}</span>
                      <div className="flex items-center gap-2">
                        <Badge tone={notice.unread ? notice.categoryTone : 'neutral'}>
                          {notice.unread ? notice.categoryLabel : 'Read'}
                        </Badge>
                        <span className="font-mono text-[11px] tabular-nums text-civic-subtle-text">
                          {notice.timestamp}
                        </span>
                      </div>
                    </div>
                    <p className="mt-1 text-xs text-civic-muted">{notice.body}</p>
                  </div>
                ))}
              </div>
            </section>
          ) : studentNav === 'today' ? (
            <div className="grid gap-4 lg:grid-cols-3">
              <section className="rounded-lg border border-civic-border-soft bg-white p-5 lg:col-span-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-civic-teal">
                      Final Round — Participation
                    </p>
                    <h2 className="mt-1 text-lg font-bold text-civic-ink">
                      Aster Labs · Software Engineer
                    </h2>
                    <p className="mt-0.5 text-sm text-civic-muted">
                      Full-Time · Bengaluru · {formatAnnualCtcLpa(1_800_000)}
                    </p>
                  </div>
                  <Badge tone="success">Qualified for Final</Badge>
                </div>
                <Separator className="my-4" />
                <div className="grid gap-3 text-sm sm:grid-cols-3">
                  <div>
                    <p className="text-xs font-semibold text-civic-subtle-text">Interview Schedule (Demo)</p>
                    <p className="mt-1 inline-flex items-center gap-1.5 text-xs font-semibold text-civic-ink">
                      <CalendarClock className="h-3.5 w-3.5 shrink-0 text-civic-teal" aria-hidden="true" />
                      <span>18 Oct 2026, 10:30–11:15 IST</span>
                    </p>
                    <p className="mt-0.5 text-[11px] text-civic-subtle-text">
                      Seminar Hall B (synthetic schedule)
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-civic-subtle-text">Reply Deadline</p>
                    <p className="mt-1 font-mono text-xs font-semibold tabular-nums text-status-warning-fg">
                      16 Oct 2026, 18:00:00 IST
                    </p>
                    <p className="mt-0.5 text-[11px] text-civic-subtle-text">
                      Subject to T&amp;P policy after cutoff
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-civic-subtle-text">Submitted Resume</p>
                    <p className="mt-1 inline-flex items-center gap-1.5 text-sm font-semibold text-civic-ink">
                      <FileText className="h-4 w-4 text-civic-teal" aria-hidden="true" />
                      <span className="font-mono text-xs">s01-a.pdf</span>
                    </p>
                    <p className="mt-0.5 text-[11px] text-civic-subtle-text">
                      Captured snapshot (secure link)
                    </p>
                  </div>
                </div>
                <div className="mt-5 flex flex-wrap items-center gap-2.5">
                  <Button
                    variant="primary"
                    onClick={() => {
                      setShowUrgentStrip(false);
                      setToastMsg('Final round participation confirmed.');
                    }}
                  >
                    Confirm Participation
                  </Button>
                  <Button
                    variant="secondary"
                    disabled
                    aria-describedby="withdraw-lock-reason"
                  >
                    Withdraw Locked
                  </Button>
                </div>
                <p id="withdraw-lock-reason" className="mt-2 text-xs text-civic-subtle-text">
                  Withdrawal is locked upon qualifying for the final round. Confirming your
                  attendance remains available until the deadline.
                </p>
              </section>

              <section className="rounded-lg border border-civic-border-soft bg-white p-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-civic-ink">Recent Notices</h2>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={markAllNoticesRead}
                    disabled={studentUnread === 0}
                  >
                    Mark All Read
                  </Button>
                </div>
                <div className="mt-3 space-y-2.5">
                  {notices.map((notice) => (
                    <div
                      key={notice.id}
                      className={`rounded-md border p-3 ${
                        notice.unread
                          ? 'border-civic-border-soft bg-civic-surface-subtle'
                          : 'border-civic-border-soft bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-civic-ink">{notice.title}</span>
                        {notice.unread ? (
                          <Badge tone={notice.categoryTone}>{notice.categoryLabel}</Badge>
                        ) : null}
                      </div>
                      <p className="mt-1 text-xs text-civic-muted">{notice.body}</p>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          ) : (
            <EmptyState
              title={`${studentPageTitle} preview`}
              description="This role-specific student section connects to live placement records in the upcoming implementation stages."
              action={
                <Button variant="secondary" size="sm" onClick={() => setStudentNav('today')}>
                  Back to Today
                </Button>
              }
            />
          )}
        </PortalShell>
      ) : null}

      {mode === 'admin' ? (
        <PortalShell
          role="admin"
          roleLabel="Administrator"
          userName="Dr. Rajesh Kumar"
          userSubtitle="Training & Placement Office"
          navItems={adminNavItems}
          activeNavId={adminNav}
          onSelectNav={(id) => {
            setAdminNav(id);
            setToastMsg(null);
          }}
          pageTitle={adminPageMeta.title}
          pageSubtitle={adminPageMeta.subtitle}
        >
          {toastMsg ? (
            <AlertBanner tone="info" className="mb-4">
              {toastMsg}
            </AlertBanner>
          ) : null}
          {adminNav === 'queue' ? (
            <div className="space-y-2.5">
              <p className="text-xs text-civic-subtle-text">
                Default order: <strong className="font-semibold text-civic-ink">Priority</strong> (High first), then <strong className="font-semibold text-civic-ink">longest waiting time</strong>. Institutional SLA thresholds are not yet defined.
              </p>
              <DataTable
                data={ADMIN_QUEUE_ROWS}
                columns={adminColumns}
                initialSorting={[
                  { id: 'priorityRank', desc: false },
                  { id: 'waitingMinutes', desc: true },
                ]}
                caption="Administrator governance queue"
                searchPlaceholder="Search by roll reference or summary..."
                renderMobileCard={(row) => (
                  <div className="rounded-lg border border-civic-border-soft bg-white p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone={row.priority === 'High' ? 'danger' : 'neutral'}>
                          {row.priority}
                        </Badge>
                        <Badge tone={adminCategoryTone(row.category)}>
                          {row.category}
                        </Badge>
                      </div>
                      <span className="font-mono text-xs font-semibold tabular-nums">
                        {row.rollRef}
                      </span>
                    </div>
                    <p className="mt-2 text-sm font-semibold text-civic-ink">{row.subject}</p>
                    <div className="mt-3 flex items-center justify-between border-t border-civic-border-hairline pt-2.5">
                      <span className="text-xs text-civic-subtle-text">{row.age}</span>
                      <Button
                        size="sm"
                        variant="secondary"
                        aria-label={`Review ${row.rollRef}: ${row.category}`}
                        onClick={() =>
                          setToastMsg(`Opened review record for ${row.rollRef} (${row.category}).`)
                        }
                      >
                        Review
                      </Button>
                    </div>
                  </div>
                )}
              />
            </div>
          ) : (
            <EmptyState
              title={`${adminPageMeta.title} preview`}
              description="Restricted administrative views connect to verified records and audit history in subsequent implementation stages."
              action={
                <Button variant="secondary" size="sm" onClick={() => setAdminNav('queue')}>
                  Back to Governance Queue
                </Button>
              }
            />
          )}
        </PortalShell>
      ) : null}

      {mode === 'components' ? (
        <TooltipProvider>
          <main className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6">
            <header className="border-b border-civic-border-soft pb-4">
              <p className="text-xs font-bold uppercase tracking-widest text-civic-teal">
                Civic Clarity+ Shared Component Library
              </p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-civic-ink">
                Tokens, Controls, Patterns &amp; Inventory
              </h1>
              <p className="mt-1 text-sm text-civic-muted">
                Developer-only reference rendering live reusable React components. Excluded
                from production navigation and production builds.
              </p>
            </header>

            {/* 1. Palette & Semantic Tokens */}
            <section className="space-y-5 rounded-lg border border-civic-border-soft bg-white p-5">
              <div>
                <h2 className="text-base font-bold text-civic-ink">Color Palette &amp; Semantic Tokens</h2>
                <p className="mt-0.5 text-xs text-civic-subtle-text">
                  Green is reserved strictly for positive or completed outcomes. Pending work uses neutral, warning, or informational tones.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                {[
                  { name: 'Civic Teal', hex: '#0D4A4E', cls: 'bg-civic-teal', ratio: '9.97:1 w/ white' },
                  { name: 'Admin Slate', hex: '#102A43', cls: 'bg-civic-admin', ratio: '14.64:1 w/ white' },
                  { name: 'Sapphire CTA', hex: '#0369A1', cls: 'bg-civic-sapphire', ratio: '5.93:1 w/ white' },
                  { name: 'Cool Canvas', hex: '#F1F5F9', cls: 'bg-civic-canvas border border-civic-border', ratio: '6.92:1 w/ subtle' },
                  { name: 'Ink', hex: '#090D16', cls: 'bg-civic-ink', ratio: '19.43:1 on white' },
                ].map((sw) => (
                  <div key={sw.name} className="space-y-1">
                    <div className={`h-12 rounded-md ${sw.cls}`} />
                    <p className="text-xs font-bold text-civic-ink">{sw.name}</p>
                    <p className="font-mono text-[11px] text-civic-subtle-text">{sw.hex}</p>
                    <p className="text-[11px] text-civic-muted">{sw.ratio}</p>
                  </div>
                ))}
              </div>
              <Separator />
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {[
                  { name: 'Success', note: 'Positive / completed', sample: 'Qualified', cls: 'bg-status-success-bg border-status-success-border text-status-success-fg', ratio: '8.30:1' },
                  { name: 'Warning', note: 'Pending action / ack', sample: 'Awaiting Reply', cls: 'bg-status-warning-bg border-status-warning-border text-status-warning-fg', ratio: '8.15:1' },
                  { name: 'Error / Danger', note: 'Unsuccessful / blocked', sample: 'Unsuccessful', cls: 'bg-status-danger-bg border-status-danger-border text-status-danger-fg', ratio: '8.20:1' },
                  { name: 'Informational', note: 'Review / receipt', sample: 'Pending Review', cls: 'bg-status-info-bg border-status-info-border text-status-info-fg', ratio: '8.24:1' },
                  { name: 'Neutral', note: 'Unreported / closed', sample: 'Pending', cls: 'bg-status-neutral-bg border-status-neutral-border text-status-neutral-fg', ratio: '13.35:1' },
                  { name: 'Teal Accent', note: 'Verified record', sample: 'Verified', cls: 'bg-civic-teal-soft border-civic-teal/35 text-civic-teal-dark', ratio: '12.45:1' },
                ].map((tok) => (
                  <div key={tok.name} className="space-y-1">
                    <div className={`flex h-11 items-center justify-center rounded-md border px-2 text-xs font-semibold ${tok.cls}`}>
                      {tok.sample}
                    </div>
                    <p className="text-xs font-bold text-civic-ink">{tok.name}</p>
                    <p className="text-[11px] text-civic-subtle-text">{tok.note}</p>
                    <p className="font-mono text-[10.5px] text-civic-muted tabular-nums">Contrast {tok.ratio}</p>
                  </div>
                ))}
              </div>
            </section>

            {/* 2. KPI Summary Tiles */}
            <section className="rounded-lg border border-civic-border-soft bg-white p-5">
              <h2 className="text-base font-bold text-civic-ink">KPI Summary Tiles</h2>
              <p className="mt-0.5 text-xs text-civic-subtle-text">
                Proportional font with tabular numerals for counts; monospace reserved for identifiers and timestamps.
              </p>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  { label: 'Registered Cohort', val: '12', tone: 'text-civic-ink' },
                  { label: 'Qualified', val: '2', tone: 'text-status-success-fg' },
                  { label: 'Awaiting Reply', val: '1', tone: 'text-status-warning-fg' },
                  { label: 'Pending Review', val: '1', tone: 'text-status-info-fg' },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="rounded-md border border-civic-border-soft bg-civic-surface-subtle px-4 py-3"
                  >
                    <p className="text-[11.5px] font-semibold uppercase tracking-wide text-civic-subtle-text">
                      {stat.label}
                    </p>
                    <p className={`mt-1 font-sans text-2xl font-bold tabular-nums ${stat.tone}`}>
                      {stat.val}
                    </p>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-civic-border-hairline pt-3 text-xs text-civic-muted">
                <span className="font-semibold text-civic-ink">Compensation Format:</span>
                <span>Annual CTC: <strong className="font-semibold text-civic-ink tabular-nums">{formatAnnualCtcLpa(1_800_000)}</strong> / <strong className="font-semibold text-civic-ink tabular-nums">{formatAnnualCtcLpa(1_250_000)}</strong> / <strong className="font-semibold text-civic-ink tabular-nums">{formatAnnualCtcLpa(875_000)}</strong></span>
                <span>Monthly Stipend: <strong className="font-semibold text-civic-ink tabular-nums">{formatMonthlyStipendInr(30_000)}</strong></span>
                <span>Combined: <strong className="font-semibold text-civic-ink tabular-nums">{formatRoleCompensation({ monthlyStipendInr: 30_000, annualCtcInr: 1_250_000 })}</strong></span>
              </div>
            </section>

            {/* 3. Buttons, Badges, Tooltip, DropdownMenu, ConfirmDialog */}
            <section className="space-y-4 rounded-lg border border-civic-border-soft bg-white p-5">
              <h2 className="text-base font-bold text-civic-ink">
                Buttons, Badges, Tooltip, DropdownMenu &amp; ConfirmDialog
              </h2>
              <div className="flex flex-wrap items-center gap-2.5">
                <Button variant="primary">Primary Action</Button>
                <Button variant="secondary">Secondary</Button>
                <Button variant="teal">Institutional Teal</Button>
                <Button variant="destructive">Cancel Drive</Button>
                <Button variant="primary" loading>Saving</Button>
                <Button variant="primary" disabled aria-describedby="demo-disabled-note">
                  Unavailable
                </Button>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button variant="ghost" size="icon" aria-label="Refresh records">
                      <RefreshCw className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Refresh from server</TooltipContent>
                </Tooltip>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="secondary" size="sm">
                      Row Actions
                      <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    <DropdownMenuItem onSelect={() => setToastMsg('Selected: Inspect Resume Snapshot.')}>
                      Inspect Resume Snapshot
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setToastMsg('Selected: View Application History.')}>
                      View Application History
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <Button
                  ref={galleryConfirmTriggerRef}
                  variant="secondary"
                  size="sm"
                  onClick={() => setGalleryConfirmOpen(true)}
                >
                  Open ConfirmDialog
                </Button>
              </div>
              <p id="demo-disabled-note" className="text-xs text-civic-subtle-text">
                Unavailable: Resolve blocking validation errors before approving.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <Badge tone="success">Qualified</Badge>
                <Badge tone="warning">Awaiting Reply</Badge>
                <Badge tone="neutral">Pending — Unreported</Badge>
                <Badge tone="info">Pending Review</Badge>
                <Badge tone="danger">Unsuccessful</Badge>
                <Badge tone="neutral">Withdrawn</Badge>
                <Badge tone="teal">Verified Record</Badge>
              </div>
              {toastMsg ? (
                <AlertBanner tone="info" title="Gallery interaction">
                  {toastMsg}
                </AlertBanner>
              ) : null}
            </section>

            {/* 4. Forms, Select & Feedback */}
            <section className="grid gap-4 lg:grid-cols-2">
              <div className="space-y-4 rounded-lg border border-civic-border-soft bg-white p-5">
                <h2 className="text-base font-bold text-civic-ink">Forms, Select &amp; Validation</h2>
                <FormField
                  id="resume-url-valid"
                  label="Current Resume Link"
                  required
                  hint="Use a secure link starting with https://. Changes apply to future applications."
                >
                  <Input
                    value={formInputVal}
                    onChange={(e) => setFormInputVal(e.target.value)}
                  />
                </FormField>
                <FormField
                  id="resume-url-error"
                  label="Alternate Portfolio Link"
                  error="Enter a secure web link starting with https://."
                >
                  <Input defaultValue="http://portfolio.example/me" />
                </FormField>
                <div className="space-y-1.5">
                  <label htmlFor="gallery-stage-select" className="text-xs font-semibold text-civic-ink">
                    Target Recruitment Round
                  </label>
                  <Select value={gallerySelectVal} onValueChange={setGallerySelectVal}>
                    <SelectTrigger id="gallery-stage-select" aria-label="Target recruitment round">
                      <SelectValue placeholder="Choose round" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="round-1">Round 1 — Screening</SelectItem>
                      <SelectItem value="round-2">Round 2 — Technical Interview</SelectItem>
                      <SelectItem value="round-3">Round 3 — Final Interview</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <FormField id="appeal-note" label="Private Review Note">
                  <Textarea placeholder="Provide context for the Training & Placement team..." />
                </FormField>
                <div className="flex items-center gap-2">
                  <Checkbox id="ack-demo" />
                  <label htmlFor="ack-demo" className="text-xs font-medium text-civic-muted">
                    Confirm exact recipient preview before sending
                  </label>
                </div>
              </div>

              <div className="space-y-3 rounded-lg border border-civic-border-soft bg-white p-5">
                <h2 className="text-base font-bold text-civic-ink">Feedback Banners</h2>
                <AlertBanner tone="info" title="Informational">
                  Roster approval updates eligibility only; invitations require a separate confirmation.
                </AlertBanner>
                <AlertBanner tone="success" title="Saved">
                  Resume link updated successfully for future applications.
                </AlertBanner>
                <AlertBanner tone="warning" title="Cutoff approaching">
                  Applications close strictly at 18:00:00 IST.
                </AlertBanner>
                <AlertBanner tone="danger" title="Submission closed">
                  Applications closed at the exact deadline and cannot be submitted.
                </AlertBanner>
              </div>
            </section>

            {/* 5. Tabs Primitive */}
            <section className="rounded-lg border border-civic-border-soft bg-white p-5">
              <h2 className="mb-3 text-base font-bold text-civic-ink">Tabs (Single-Row Scrollable)</h2>
              <Tabs defaultValue="summary">
                <TabsList aria-label="Example tabs">
                  <TabsTrigger value="summary">Overview</TabsTrigger>
                  <TabsTrigger value="roster">Roster Checks</TabsTrigger>
                  <TabsTrigger value="dispatch">Email Dispatch</TabsTrigger>
                </TabsList>
                <TabsContent value="summary" className="text-sm text-civic-muted">
                  Tabs switch drive-scoped panels without cluttering the global navigation rail.
                </TabsContent>
                <TabsContent value="roster" className="text-sm text-civic-muted">
                  Blocking errors, warnings, and omitted rows remain strictly separated before approval.
                </TabsContent>
                <TabsContent value="dispatch" className="text-sm text-civic-muted">
                  Timed-out dispatches require status verification before any retry is issued.
                </TabsContent>
              </Tabs>
            </section>

            {/* 6. Live DataTable Demo */}
            <section className="space-y-3 rounded-lg border border-civic-border-soft bg-white p-5">
              <div>
                <h2 className="text-base font-bold text-civic-ink">
                  DataTable (Density Toggle, Sticky Header &amp; Bulk Actions)
                </h2>
                <p className="mt-0.5 text-xs text-civic-subtle-text">
                  Sample 4-row preview demonstrating compact density, sorting, selection scope, and mobile cards.
                </p>
              </div>
              <DataTable
                data={GALLERY_MINI_ROWS}
                columns={applicantColumns.slice(0, 5)}
                caption="Gallery sample applicant table"
                enableRowSelection
                defaultDensity="compact"
                bulkActions={(selected, clear) => (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setToastMsg(`Gallery bulk action triggered for ${selected.length} row(s).`);
                      clear();
                    }}
                  >
                    Preview Action
                  </Button>
                )}
                renderMobileCard={(row, { selected, toggleSelect }) => (
                  <div className="flex items-center justify-between gap-2 rounded-md border border-civic-border-soft bg-civic-surface-subtle p-3">
                    <div className="flex items-center gap-2.5">
                      <Checkbox
                        aria-label={`Select ${row.rollNumber}`}
                        checked={selected}
                        onCheckedChange={toggleSelect}
                      />
                      <div>
                        <p className="font-mono text-xs font-bold text-civic-teal">{row.rollNumber}</p>
                        <p className="text-xs font-semibold text-civic-ink">{row.name}</p>
                      </div>
                    </div>
                    <Badge tone={statusTone(row.roundStatus)}>{row.roundStatus}</Badge>
                  </div>
                )}
              />
            </section>

            {/* 7. Operational States */}
            <section className="grid gap-4 lg:grid-cols-3">
              <LoadingState rows={3} />
              <EmptyState
                title="No pending appeals"
                description="Private eligibility review requests from students will appear here."
              />
              <UnavailableState
                description="Could not reach the portal service. Your saved draft remains intact; retry in a moment."
                action={<Button size="sm" variant="secondary">Retry Connection</Button>}
              />
            </section>

            {/* 8. Shared Component Inventory */}
            <section className="rounded-lg border border-civic-border-soft bg-white p-5">
              <h2 className="text-base font-bold text-civic-ink">Shared Component Inventory</h2>
              <p className="mt-1 text-xs text-civic-subtle-text">
                Authoritative inventory of reusable React primitives and shells under{' '}
                <code className="font-mono">apps/web/src/</code> (also documented in{' '}
                <code className="font-mono">docs/UI_FOUNDATION.md</code>).
              </p>
              <div className="mt-4 overflow-x-auto rounded-md border border-civic-border-soft">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="border-b border-civic-border-soft bg-civic-surface-subtle">
                    <tr>
                      <th scope="col" className="px-3 py-2 font-bold text-civic-muted">Component(s)</th>
                      <th scope="col" className="px-3 py-2 font-bold text-civic-muted">Source File</th>
                      <th scope="col" className="px-3 py-2 font-bold text-civic-muted">Purpose</th>
                      <th scope="col" className="px-3 py-2 font-bold text-civic-muted">Representative Usage</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-civic-border-hairline">
                    {SHARED_COMPONENT_INVENTORY.map((item) => (
                      <tr key={item.path} className="align-top">
                        <td className="px-3 py-2 font-semibold text-civic-ink whitespace-nowrap">
                          {item.component}
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] text-civic-teal whitespace-nowrap">
                          {item.path}
                        </td>
                        <td className="px-3 py-2 text-civic-muted">{item.purpose}</td>
                        <td className="px-3 py-2 text-civic-subtle-text">{item.usage}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <ConfirmDialog
              open={galleryConfirmOpen}
              onOpenChange={setGalleryConfirmOpen}
              returnFocusRef={galleryConfirmTriggerRef}
              title="Example confirmation dialog"
              description="Press Escape or Cancel to verify focus returns cleanly to the triggering button."
              confirmLabel="Confirm Example"
              requireAcknowledgmentLabel="I reviewed the summary details."
              disabledReason="Check the box above to enable confirmation."
              onConfirm={() => {
                setGalleryConfirmOpen(false);
                setToastMsg('Gallery confirmation dialog completed.');
              }}
            />
          </main>
        </TooltipProvider>
      ) : null}
    </div>
  );
}
