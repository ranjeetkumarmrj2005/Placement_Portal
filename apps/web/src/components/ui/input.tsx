import { forwardRef, type InputHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { cn } from '../../lib/utils.js';

export const Input = forwardRef<
  HTMLInputElement,
  InputHTMLAttributes<HTMLInputElement>
>(({ className, type = 'text', ...props }, ref) => (
  <input
    ref={ref}
    type={type}
    className={cn(
      'flex h-9.5 w-full rounded-md border border-civic-border bg-white px-3 py-1.5 text-sm text-civic-ink placeholder:text-slate-500 transition-colors focus-visible:border-civic-sapphire focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-civic-sapphire/60 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-600 aria-[invalid=true]:border-red-700 aria-[invalid=true]:bg-red-50/40',
      className,
    )}
    {...props}
  />
));
Input.displayName = 'Input';

export const Textarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, rows = 3, ...props }, ref) => (
  <textarea
    ref={ref}
    rows={rows}
    className={cn(
      'flex min-h-20 w-full rounded-md border border-civic-border bg-white px-3 py-2 text-sm text-civic-ink placeholder:text-slate-500 transition-colors focus-visible:border-civic-sapphire focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-civic-sapphire/60 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-600 aria-[invalid=true]:border-red-700 aria-[invalid=true]:bg-red-50/40',
      className,
    )}
    {...props}
  />
));
Textarea.displayName = 'Textarea';
