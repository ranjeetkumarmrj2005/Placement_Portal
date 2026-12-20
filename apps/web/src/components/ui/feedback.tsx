import { cva, type VariantProps } from 'class-variance-authority';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../../lib/utils.js';

const alertVariants = cva(
  'flex items-start gap-3 rounded-md border px-4 py-3 text-sm',
  {
    variants: {
      tone: {
        info: 'border-status-info-border bg-status-info-bg/70 text-status-info-fg',
        success:
          'border-status-success-border bg-status-success-bg/70 text-status-success-fg',
        warning:
          'border-status-warning-border bg-status-warning-bg/80 text-status-warning-fg',
        danger:
          'border-status-danger-border bg-status-danger-bg/80 text-status-danger-fg',
      },
    },
    defaultVariants: {
      tone: 'info',
    },
  },
);

const ICONS = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  danger: AlertCircle,
} as const;

export interface AlertBannerProps extends VariantProps<typeof alertVariants> {
  title?: string;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}

/**
 * Accessible feedback banner emitting polite status or assertive alert
 * announcements to assistive technology without layout jitter.
 */
export function AlertBanner({
  tone = 'info',
  title,
  children,
  action,
  className,
}: AlertBannerProps) {
  const safeTone = tone ?? 'info';
  const Icon = ICONS[safeTone];
  const isAssertive = safeTone === 'danger';

  return (
    <div
      role={isAssertive ? 'alert' : 'status'}
      aria-live={isAssertive ? 'assertive' : 'polite'}
      className={cn(alertVariants({ tone: safeTone }), className)}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-0.5">
        {title ? <p className="font-semibold leading-snug">{title}</p> : null}
        <div className="text-[13px] leading-relaxed">{children}</div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
