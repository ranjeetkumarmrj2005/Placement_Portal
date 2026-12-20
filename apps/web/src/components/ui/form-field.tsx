import { cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { cn } from '../../lib/utils.js';
import { Label } from './label.js';

export interface FormFieldProps {
  id: string;
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  className?: string;
  children: ReactNode;
}

/**
 * Accessible form field wrapper linking label, hint, and inline validation error
 * via `htmlFor`, `aria-invalid`, and `aria-describedby`.
 */
export function FormField({
  id,
  label,
  required = false,
  hint,
  error,
  className,
  children,
}: FormFieldProps) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;

  const enhancedChild = isValidElement(children)
    ? cloneElement(
        children as ReactElement<{
          id?: string;
          'aria-invalid'?: boolean;
          'aria-describedby'?: string;
          required?: boolean;
        }>,
        {
          id,
          'aria-invalid': error ? true : undefined,
          'aria-describedby': describedBy,
          required: required || undefined,
        },
      )
    : children;

  return (
    <div className={cn('space-y-1.5', className)}>
      <Label htmlFor={id}>
        {label}
        {required ? (
          <span className="ml-1 text-red-700" aria-hidden="true">
            *
          </span>
        ) : null}
      </Label>
      {enhancedChild}
      {hint ? (
        <p id={hintId} className="text-xs text-civic-subtle-text">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p
          id={errorId}
          role="alert"
          className="text-xs font-medium text-red-800"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
