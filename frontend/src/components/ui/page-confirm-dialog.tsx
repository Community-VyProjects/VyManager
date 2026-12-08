"use client";

import { useState, type MouseEvent, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { thrownMessage } from "@/lib/api-error";

/** The change a page control asks to apply. */
export interface PageConfirmAction {
  title: string;
  description: ReactNode;
  confirmLabel: string;
  /** Shown when the change fails without a message of its own. */
  failedMessage: string;
  /** A red Apply button, for a delete or a removal. */
  destructive?: boolean;
  /** Commits the change. A throw (a save check, a rejected commit) keeps the dialog open with its message. */
  run: () => Promise<unknown>;
  /** Runs after the dialog closed on a successful `run`, such as a reload that should not hold it open. */
  onSuccess?: () => void;
}

interface PageConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Keep it set after close, so the text does not change while the dialog animates out. */
  action: PageConfirmAction | null;
}

/**
 * Cancel / Apply for a page control that changes router config. It closes only after the change
 * succeeds, stays open with the error when it fails, and ignores a close while the change runs.
 */
export function PageConfirmDialog({ open, onOpenChange, action }: PageConfirmDialogProps) {
  const tc = useTranslations("common");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Each open starts without the last attempt's error, also when the caller closed the dialog itself.
  const [shownOpen, setShownOpen] = useState(open);
  if (open !== shownOpen) {
    setShownOpen(open);
    if (open) setError(null);
  }

  const handleOpenChange = (next: boolean) => {
    if (!next && running) return;
    onOpenChange(next);
  };

  const handleConfirm = async (event: MouseEvent) => {
    event.preventDefault();
    if (!action) return;
    setRunning(true);
    setError(null);
    try {
      await action.run();
    } catch (err) {
      setError(thrownMessage(err, action.failedMessage));
      return;
    } finally {
      setRunning(false);
    }
    onOpenChange(false);
    action.onSuccess?.();
  };

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{action?.title}</AlertDialogTitle>
          <AlertDialogDescription>{action?.description}</AlertDialogDescription>
        </AlertDialogHeader>

        <FormErrorLine message={error} />

        <AlertDialogFooter>
          <AlertDialogCancel disabled={running}>{tc("cancel")}</AlertDialogCancel>
          <AlertDialogAction
            onClick={handleConfirm}
            disabled={running || !action}
            className={action?.destructive ? "bg-destructive text-destructive-foreground hover:bg-destructive/90" : undefined}
          >
            {running && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {action?.confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
