import * as CheckboxPrimitive from '@radix-ui/react-checkbox';
import { Check, Minus } from 'lucide-react';
import { forwardRef, type ComponentPropsWithoutRef, type ElementRef } from 'react';
import { cn } from '../../lib/utils.js';

export const Checkbox = forwardRef<
  ElementRef<typeof CheckboxPrimitive.Root>,
  ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root>
>(({ className, ...props }, ref) => (
  <CheckboxPrimitive.Root
    ref={ref}
    className={cn(
      'peer flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border border-civic-border bg-white text-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-civic-sapphire data-[state=checked]:border-civic-sapphire data-[state=checked]:bg-civic-sapphire data-[state=indeterminate]:border-civic-sapphire data-[state=indeterminate]:bg-civic-sapphire disabled:cursor-not-allowed disabled:border-slate-300 disabled:bg-slate-100',
      className,
    )}
    {...props}
  >
    <CheckboxPrimitive.Indicator className="flex items-center justify-center">
      {props.checked === 'indeterminate' ? (
        <Minus className="h-3 w-3 stroke-[3]" aria-hidden="true" />
      ) : (
        <Check className="h-3 w-3 stroke-[3]" aria-hidden="true" />
      )}
    </CheckboxPrimitive.Indicator>
  </CheckboxPrimitive.Root>
));
Checkbox.displayName = CheckboxPrimitive.Root.displayName;
