import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Inbox,
  LogOut,
  Menu,
  UserCircle2,
  type LucideIcon,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { cn } from '../../lib/utils.js';
import { SignOutStatusScreen } from '../auth/sign-out-status-screen.js';
import type { SignOutState } from '../auth/use-sign-out.js';
import { Button } from '../ui/button.js';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu.js';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '../ui/tooltip.js';

export type PortalRole = 'student' | 'coordinator' | 'admin';

export interface NavItem {
  id: string;
  label: string;
  shortLabel?: string;
  icon: LucideIcon;
  badgeCount?: number;
  badgeLabel?: string;
}

export interface UrgentActionBanner {
  message: string;
  deadlineLabel: string;
  actionLabel: string;
  onAction: () => void;
}

export interface PortalShellProps {
  role: PortalRole;
  roleLabel: string;
  userName: string;
  userSubtitle: string;
  navItems: NavItem[];
  activeNavId: string;
  onSelectNav: (id: string) => void;
  breadcrumb?: ReactNode;
  pageTitle: string;
  pageSubtitle?: string;
  headerActions?: ReactNode;
  urgentAction?: UrgentActionBanner | null;
  unreadInboxCount?: number;
  onOpenInbox?: () => void;
  onSignOut?: () => void;
  signOutState?: SignOutState;
  onRetrySignOut?: () => void;
  children: ReactNode;
}

/**
 * Light-backed official NIT Delhi crest lockup preserving original colors and proportions.
 */
export function InstitutionalCrest({
  size = 'compact',
  className,
}: {
  size?: 'compact' | 'hero';
  className?: string;
}) {
  return (
    <div
      className={cn(
        'inline-flex shrink-0 items-center justify-center border border-civic-border-soft bg-white',
        size === 'hero'
          ? 'h-[60px] w-[60px] rounded-lg p-[5px] lg:h-[78px] lg:w-[78px] lg:rounded-lg lg:p-1.5'
          : 'h-9 w-9 rounded-md p-[3px]',
        className,
      )}
    >
      <img
        src="/assets/nitd-logo.png"
        alt="National Institute of Technology Delhi crest"
        className="h-full w-full object-contain"
      />
    </div>
  );
}

/**
 * Unified Civic Clarity+ application shell for Student, T&P Coordinator, and Administrator.
 * - Deep teal sidebar (`#0D4A4E`) for Student/Coordinator; governance slate (`#102A43`) for Admin
 * - Collapsible desktop rail (`232px` <-> `68px`, explicit toggle button) freeing space for dense tables
 * - Conditional urgent IST deadline strip (rendered ONLY when action is required)
 * - Mobile header with direct unread Inbox shortcut + 5-item touch-friendly bottom dock
 */
export function PortalShell({
  role,
  roleLabel,
  userName,
  userSubtitle,
  navItems,
  activeNavId,
  onSelectNav,
  breadcrumb,
  pageTitle,
  pageSubtitle,
  headerActions,
  urgentAction,
  unreadInboxCount = 0,
  onOpenInbox,
  onSignOut,
  signOutState,
  onRetrySignOut,
  children,
}: PortalShellProps) {
  const [collapsed, setCollapsed] = useState(false);

  // Hide all private workspace content immediately when sign-out is pending, completed, or failed (PM-11).
  if (signOutState && signOutState.phase !== 'idle') {
    return <SignOutStatusScreen state={signOutState} onRetry={onRetrySignOut} />;
  }

  const isAdmin = role === 'admin';
  const railBg = isAdmin ? 'bg-civic-admin' : 'bg-civic-teal';
  const railBorder = isAdmin ? 'border-civic-admin-dark' : 'border-civic-teal-dark';
  const railHover = isAdmin ? 'hover:bg-civic-admin-hover' : 'hover:bg-civic-teal-hover';

  const dockItems = navItems.slice(0, 5);
  const showMobileDock = dockItems.length >= 2;
  const dockGridClass =
    dockItems.length === 2
      ? 'grid-cols-2'
      : dockItems.length === 3
        ? 'grid-cols-3'
        : dockItems.length === 4
          ? 'grid-cols-4'
          : 'grid-cols-5';

  return (
    <TooltipProvider delayDuration={200}>
      <div className="flex min-h-screen w-full bg-civic-canvas text-civic-ink">
        <a href="#main-content" className="skip-link print:hidden">
          Skip to main content
        </a>

        {/* Desktop Collapsible Navigation Rail */}
        <aside
          aria-label={`${roleLabel} navigation`}
          className={cn(
            'sticky top-[var(--shell-top-offset,0px)] hidden h-[calc(100vh-var(--shell-top-offset,0px))] shrink-0 flex-col border-r text-white transition-[width] duration-150 lg:flex print:hidden',
            railBg,
            railBorder,
            collapsed ? 'w-[68px]' : 'w-[232px]',
          )}
        >
          {/* Institutional Header */}
          <div
            className={cn(
              'flex h-14 shrink-0 items-center border-b px-3.5',
              railBorder,
              collapsed ? 'justify-center px-2' : 'gap-2.5',
            )}
          >
            <InstitutionalCrest size="compact" />
            {!collapsed ? (
              <div className="min-w-0">
                <p className="truncate text-[13px] font-bold leading-tight tracking-tight text-white">
                  NIT Delhi
                </p>
                <p className="truncate text-[11px] font-medium text-white/80">
                  Placement Portal
                </p>
              </div>
            ) : null}
          </div>

          {/* Role Context Chip */}
          {!collapsed ? (
            <div className="px-3.5 pt-3.5 pb-1">
              <span className="inline-flex rounded border border-white/25 bg-white/10 px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wider text-white/95">
                {roleLabel}
              </span>
            </div>
          ) : null}

          {/* Primary Nav Links */}
          <nav
            aria-label={`${roleLabel} primary menu`}
            className="flex-1 space-y-1 overflow-y-auto px-2.5 py-3"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = item.id === activeNavId;
              const badgeUnit = item.badgeLabel ?? 'pending';
              const btn = (
                <button
                  key={item.id}
                  type="button"
                  aria-current={isActive ? 'page' : undefined}
                  aria-label={
                    collapsed
                      ? `${item.label}${item.badgeCount ? ` (${item.badgeCount} ${badgeUnit})` : ''}`
                      : undefined
                  }
                  onClick={() => onSelectNav(item.id)}
                  className={cn(
                    'flex w-full items-center rounded-md text-left text-[13.5px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-sky-300',
                    collapsed
                      ? 'h-10 justify-center px-0'
                      : 'h-10 gap-2.5 px-3',
                    isActive
                      ? 'bg-white/16 font-semibold text-white ring-1 ring-inset ring-white/25'
                      : cn('text-white/85', railHover, 'hover:text-white'),
                  )}
                >
                  <span className="relative flex shrink-0 items-center justify-center">
                    <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                    {collapsed && item.badgeCount && item.badgeCount > 0 ? (
                      <span
                        className="absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-400 px-1 text-[10px] font-extrabold text-slate-950 tabular-nums"
                        aria-hidden="true"
                      >
                        {item.badgeCount}
                      </span>
                    ) : null}
                  </span>
                  {!collapsed ? (
                    <>
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      {item.badgeCount && item.badgeCount > 0 ? (
                        <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-400 px-1.5 text-[11px] font-extrabold text-slate-950 tabular-nums">
                          {item.badgeCount}
                          <span className="sr-only"> {badgeUnit}</span>
                        </span>
                      ) : null}
                    </>
                  ) : null}
                </button>
              );

              if (collapsed) {
                return (
                  <Tooltip key={item.id}>
                    <TooltipTrigger asChild>{btn}</TooltipTrigger>
                    <TooltipContent side="right">
                      {item.label}
                      {item.badgeCount ? ` (${item.badgeCount})` : ''}
                    </TooltipContent>
                  </Tooltip>
                );
              }
              return btn;
            })}
          </nav>

          {/* Collapse Toggle */}
          <div className={cn('border-t p-2.5', railBorder)}>
            <button
              type="button"
              onClick={() => setCollapsed((prev) => !prev)}
              aria-expanded={!collapsed}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className={cn(
                'flex h-9 w-full items-center rounded-md text-xs font-semibold text-white/85 transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-sky-300',
                railHover,
                collapsed ? 'justify-center' : 'justify-between px-3',
              )}
            >
              {!collapsed ? (
                <>
                  <span>Collapse Sidebar</span>
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </>
              ) : (
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </aside>

        {/* Main Workspace Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Mobile Institutional Top Bar */}
          <header
            className={cn(
              'sticky top-[var(--shell-top-offset,0px)] z-30 flex h-14 items-center justify-between gap-2 border-b px-3.5 text-white lg:hidden print:hidden',
              railBg,
              railBorder,
            )}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <InstitutionalCrest size="compact" className="h-8 w-8" />
              <div className="min-w-0">
                <p className="truncate text-[13px] font-bold leading-tight">
                  NIT Delhi
                </p>
                <p className="truncate text-[10.5px] font-medium text-white/80">
                  {roleLabel}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {onOpenInbox ? (
                <button
                  type="button"
                  onClick={onOpenInbox}
                  aria-label={`Open inbox${unreadInboxCount > 0 ? `, ${unreadInboxCount} unread` : ''}`}
                  className={cn(
                    'relative inline-flex h-10 min-w-10 items-center justify-center rounded-md border border-white/25 bg-white/10 px-2.5 text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300',
                    railHover,
                  )}
                >
                  <Inbox className="h-4 w-4" aria-hidden="true" />
                  {unreadInboxCount > 0 ? (
                    <span className="ml-1.5 inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-amber-400 px-1 text-[10.5px] font-extrabold text-slate-950 tabular-nums">
                      {unreadInboxCount}
                    </span>
                  ) : null}
                </button>
              ) : null}

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="Navigation and account menu"
                    className={cn(
                      'inline-flex h-10 w-10 items-center justify-center rounded-md border border-white/25 bg-white/10 text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300',
                      railHover,
                    )}
                  >
                    <Menu className="h-4.5 w-4.5" aria-hidden="true" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuLabel className="normal-case tracking-normal text-civic-ink">
                    <p className="text-sm font-semibold">{userName}</p>
                    <p className="text-xs font-normal text-civic-subtle-text">
                      {userSubtitle}
                    </p>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {navItems.map((item) => {
                    const Icon = item.icon;
                    const badgeUnit = item.badgeLabel ?? 'pending';
                    return (
                      <DropdownMenuItem
                        key={item.id}
                        onSelect={() => onSelectNav(item.id)}
                        className="justify-between gap-3"
                      >
                        <span className="inline-flex items-center gap-2">
                          <Icon className="h-4 w-4 text-civic-muted" aria-hidden="true" />
                          <span>{item.label}</span>
                        </span>
                        {item.badgeCount && item.badgeCount > 0 ? (
                          <span className="inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-amber-400 px-1 text-[10.5px] font-extrabold text-slate-950 tabular-nums">
                            {item.badgeCount}
                            <span className="sr-only"> {badgeUnit}</span>
                          </span>
                        ) : null}
                      </DropdownMenuItem>
                    );
                  })}
                  {onSignOut ? (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onSelect={onSignOut}>
                        <LogOut className="h-4 w-4 text-red-700" aria-hidden="true" />
                        <span className="text-red-800">Sign out</span>
                      </DropdownMenuItem>
                    </>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </header>

          {/* Conditional Urgent IST Deadline Strip (shown ONLY when action is required) */}
          {urgentAction ? (
            <div
              role="region"
              aria-label="Action required deadline"
              className="border-b border-status-warning-border bg-status-warning-bg px-4 py-2.5 text-status-warning-fg sm:px-6"
            >
              <div className="mx-auto flex max-w-[1360px] flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-2.5 sm:items-center">
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0 text-amber-800 sm:mt-0"
                    aria-hidden="true"
                  />
                  <p className="text-[13px] font-medium leading-snug">
                    <strong className="font-bold">Action Required:</strong>{' '}
                    {urgentAction.message}{' '}
                    <span className="whitespace-nowrap font-mono text-[12px] font-semibold tabular-nums">
                      {urgentAction.deadlineLabel}
                    </span>
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="teal"
                  onClick={urgentAction.onAction}
                  className="self-start sm:self-auto"
                >
                  {urgentAction.actionLabel}
                </Button>
              </div>
            </div>
          ) : null}

          {/* Desktop Top Utility Bar */}
          <div className="hidden h-14 items-center justify-between gap-4 border-b border-civic-border-soft bg-white px-6 lg:flex print:hidden">
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-civic-ink">
                Training &amp; Placement Cell — National Institute of Technology Delhi
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-3">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="inline-flex h-9 items-center gap-2.5 rounded-md border border-civic-border-soft bg-civic-surface-subtle px-3 text-left transition-colors hover:border-civic-border hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-civic-sapphire"
                  >
                    <UserCircle2 className="h-5 w-5 text-civic-teal" aria-hidden="true" />
                    <span className="leading-tight">
                      <span className="block text-[13px] font-semibold text-civic-ink">
                        {userName}
                      </span>
                      <span className="block text-[11px] font-medium text-civic-subtle-text">
                        {userSubtitle}
                      </span>
                    </span>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <DropdownMenuLabel>Signed in as</DropdownMenuLabel>
                  <div className="px-2.5 pb-2">
                    <p className="text-sm font-semibold text-civic-ink">{userName}</p>
                    <p className="text-xs text-civic-subtle-text">{roleLabel}</p>
                  </div>
                  {onSignOut ? (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onSelect={onSignOut}>
                        <LogOut className="h-4 w-4 text-red-700" aria-hidden="true" />
                        <span className="text-red-800">Sign out</span>
                      </DropdownMenuItem>
                    </>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          {/* Main Scrollable Content */}
          <main
            id="main-content"
            tabIndex={-1}
            className={cn(
              'mx-auto w-full max-w-[1360px] flex-1 px-4 pt-3.5 focus:outline-none sm:px-6 lg:pt-4 print:p-0',
              showMobileDock ? 'pb-dock-safe' : 'pb-6 lg:pb-6',
            )}
          >
            <div className="mb-3.5 flex flex-col gap-2.5 border-b border-civic-border-soft pb-3 sm:flex-row sm:items-end sm:justify-between print:hidden">
              <div className="min-w-0">
                {breadcrumb ? <div className="mb-1">{breadcrumb}</div> : null}
                <h1 className="text-[21px] font-bold leading-tight tracking-tight text-civic-ink sm:text-[23px]">
                  {pageTitle}
                </h1>
                {pageSubtitle ? (
                  <p className="mt-0.5 text-[13.5px] text-civic-muted">{pageSubtitle}</p>
                ) : null}
              </div>
              {headerActions ? (
                <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-nowrap">
                  {headerActions}
                </div>
              ) : null}
            </div>

            {children}
          </main>
        </div>

        {/* Mobile Sticky Bottom Dock (hidden when 0-1 destination exists) */}
        {showMobileDock ? (
          <nav
            aria-label="Primary mobile navigation"
            className="fixed bottom-0 left-0 right-0 z-30 border-t border-civic-border-soft bg-white lg:hidden print:hidden"
            style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
          >
            <div className={cn('grid', dockGridClass)}>
              {dockItems.map((item) => {
                const Icon = item.icon;
                const isActive = item.id === activeNavId;
                const badgeUnit = item.badgeLabel ?? 'pending';
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => onSelectNav(item.id)}
                    className={cn(
                      'relative flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-civic-sapphire',
                      isActive
                        ? 'text-civic-sapphire-dark'
                        : 'text-civic-subtle-text hover:text-civic-ink',
                    )}
                  >
                    {isActive ? (
                      <span
                        aria-hidden="true"
                        className="absolute left-3 right-3 top-0 h-[3px] rounded-b bg-civic-sapphire"
                      />
                    ) : null}
                    <span className="relative">
                      <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                      {item.badgeCount && item.badgeCount > 0 ? (
                        <span className="absolute -right-2 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-400 px-1 text-[10px] font-extrabold text-slate-950 tabular-nums">
                          {item.badgeCount}
                          <span className="sr-only"> {badgeUnit}</span>
                        </span>
                      ) : null}
                    </span>
                    <span className="max-w-full truncate">
                      {item.shortLabel ?? item.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </nav>
        ) : null}
      </div>
    </TooltipProvider>
  );
}
