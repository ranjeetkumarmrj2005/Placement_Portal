import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from 'lucide-react';
import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cn } from '../../lib/utils.js';

const buttonVariants = cva(
  'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-civic-sapphire disabled:cursor-not-allowed disabled:opacity-60 select-none',
  {
    variants: {
      variant: {
        primary:
          'bg-civic-sapphire text-white border border-civic-sapphire-dark hover:bg-civic-sapphire-dark disabled:bg-slate-200 disabled:border-slate-300 disabled:text-slate-600 disabled:opacity-100',
        secondary:
          'bg-white text-civic-ink border border-civic-border hover:bg-slate-50 disabled:bg-slate-100 disabled:border-slate-300 disabled:text-slate-500 disabled:opacity-100',
        teal:
          'bg-civic-teal text-white border border-civic-teal-dark hover:bg-civic-teal-hover disabled:bg-slate-200 disabled:border-slate-300 disabled:text-slate-600 disabled:opacity-100',
        ghost:
          'bg-transparent text-civic-ink-secondary border border-transparent hover:bg-slate-200/70 disabled:text-slate-400',
        destructive:
          'bg-red-700 text-white border border-red-800 hover:bg-red-800 disabled:bg-slate-200 disabled:border-slate-300 disabled:text-slate-600 disabled:opacity-100',
        link:
          'bg-transparent text-civic-sapphire underline-offset-4 hover:underline p-0 h-auto border-0',
      },
      size: {
        sm: 'h-8 px-3 text-xs',
        md: 'h-9.5 px-3.5 text-sm',
        lg: 'h-11 px-5 text-sm',
        icon: 'h-9 w-9 p-0',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'md',
    },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant,
      size,
      asChild = false,
      loading = false,
      disabled,
      children,
      type = 'button',
      ...props
    },
    ref,
  ) => {
    const isDisabled = Boolean(disabled || loading);
    if (asChild) {
      return (
        <Slot
          ref={ref}
          className={cn(buttonVariants({ variant, size, className }))}
          aria-disabled={isDisabled || undefined}
          {...props}
        >
          {children}
        </Slot>
      );
    }

    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        aria-disabled={isDisabled || undefined}
        aria-busy={loading || undefined}
        className={cn(buttonVariants({ variant, size, className }))}
        {...props}
      >
        {loading ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        ) : null}
        {children}
      </button>
    );
  },
);
Button.displayName = 'Button';
