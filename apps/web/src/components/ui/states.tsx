import { AlertOctagon, Inbox, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../../lib/utils.js';
import { Skeleton } from './skeleton.js';

export interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-lg border border-dashed border-civic-border bg-white px-6 py-10 text-center',
        className,
      )}
    >
      <div className="flex h-11 w-11 items-center justify-center rounded-md border border-civic-border-soft bg-civic-surface-subtle text-civic-teal">
        <Icon className="h-5 w-5" aria-hidden="true" />
      </div>
      <h3 className="mt-3.5 text-sm font-bold text-civic-ink">{title}</h3>
      <p className="mt-1 max-w-md text-[13px] leading-relaxed text-civic-muted">
        {description}
      </p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function UnavailableState({
  title = 'Temporarily unavailable',
  description,
  action,
  className,
}: Omit<EmptyStateProps, 'icon' | 'title'> & { title?: string }) {
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col items-center justify-center rounded-lg border border-status-danger-border bg-status-danger-bg/40 px-6 py-10 text-center',
        className,
      )}
    >
      <div className="flex h-11 w-11 items-center justify-center rounded-md border border-status-danger-border bg-white text-red-700">
        <AlertOctagon className="h-5 w-5" aria-hidden="true" />
      </div>
      <h3 className="mt-3.5 text-sm font-bold text-status-danger-fg">{title}</h3>
      <p className="mt-1 max-w-md text-[13px] leading-relaxed text-red-900">
        {description}
      </p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function LoadingState({
  label = 'Loading records...',
  rows = 4,
  className,
}: {
  label?: string;
  rows?: number;
  className?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'space-y-3 rounded-lg border border-civic-border-soft bg-white p-5',
        className,
      )}
    >
      <span className="sr-only">{label}</span>
      <Skeleton className="h-5 w-48" />
      <div className="space-y-2.5 pt-1">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="grid grid-cols-12 gap-3">
            <Skeleton className="col-span-3 h-4" />
            <Skeleton className="col-span-4 h-4" />
            <Skeleton className="col-span-3 h-4" />
            <Skeleton className="col-span-2 h-4" />
          </div>
        ))}
      </div>
    </div>
  );
}
