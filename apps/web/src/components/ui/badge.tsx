import { cva, type VariantProps } from 'class-variance-authority';
import type { HTMLAttributes } from 'react';
import { cn } from '../../lib/utils.js';

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded border px-2.5 py-0.5 text-[11.5px] font-semibold leading-tight tracking-[0.01em] whitespace-nowrap',
  {
    variants: {
      tone: {
        neutral:
          'bg-status-neutral-bg border-status-neutral-border text-status-neutral-fg',
        success:
          'bg-status-success-bg border-status-success-border text-status-success-fg',
        warning:
          'bg-status-warning-bg border-status-warning-border text-status-warning-fg',
        danger:
          'bg-status-danger-bg border-status-danger-border text-status-danger-fg',
        info:
          'bg-status-info-bg border-status-info-border text-status-info-fg',
        teal:
          'bg-civic-teal-soft border-civic-teal/35 text-civic-teal-dark',
      },
    },
    defaultVariants: {
      tone: 'neutral',
    },
  },
);

export interface BadgeProps
  extends HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, tone, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}
