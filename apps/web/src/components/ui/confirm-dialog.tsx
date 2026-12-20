import { useId, useState, type ReactNode, type RefObject } from 'react';
import { Button } from './button.js';
import { Checkbox } from './checkbox.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './dialog.js';

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  requireAcknowledgmentLabel?: string;
  disabledReason?: string;
  busy?: boolean;
  summary?: ReactNode;
  returnFocusRef?: RefObject<HTMLElement | null>;
  onConfirm: () => void;
}

/**
 * Consequential-action confirmation dialog supporting explicit acknowledgment
 * checkboxes and deterministic focus restoration on close/Escape.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancel',
  destructive = false,
  requireAcknowledgmentLabel,
  disabledReason,
  busy = false,
  summary,
  returnFocusRef,
  onConfirm,
}: ConfirmDialogProps) {
  const [acknowledged, setAcknowledged] = useState(false);
  const ackId = useId();
  const reasonId = useId();

  const needsAck = Boolean(requireAcknowledgmentLabel);
  const confirmBlocked = needsAck && !acknowledged;

  function handleOpenChange(next: boolean) {
    if (!next) {
      setAcknowledged(false);
    }
    onOpenChange(next);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        onCloseAutoFocus={(event) => {
          if (returnFocusRef?.current) {
            event.preventDefault();
            returnFocusRef.current.focus();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {summary ? (
          <div className="mt-4 rounded-md border border-civic-border-soft bg-civic-surface-subtle p-3.5 text-sm text-civic-ink">
            {summary}
          </div>
        ) : null}

        {requireAcknowledgmentLabel ? (
          <div className="mt-4 flex items-start gap-2.5 rounded-md border border-status-warning-border bg-status-warning-bg/60 p-3">
            <Checkbox
              id={ackId}
              checked={acknowledged}
              onCheckedChange={(v) => setAcknowledged(v === true)}
              className="mt-0.5"
            />
            <label
              htmlFor={ackId}
              className="cursor-pointer text-xs font-medium leading-relaxed text-status-warning-fg"
            >
              {requireAcknowledgmentLabel}
            </label>
          </div>
        ) : null}

        {confirmBlocked && disabledReason ? (
          <p id={reasonId} className="mt-2.5 text-xs text-civic-subtle-text">
            {disabledReason}
          </p>
        ) : null}

        <DialogFooter>
          <Button
            variant="secondary"
            onClick={() => handleOpenChange(false)}
            disabled={busy}
          >
            {cancelLabel}
          </Button>
          <Button
            variant={destructive ? 'destructive' : 'primary'}
            loading={busy}
            disabled={confirmBlocked}
            aria-describedby={confirmBlocked && disabledReason ? reasonId : undefined}
            onClick={() => {
              onConfirm();
              setAcknowledged(false);
            }}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
