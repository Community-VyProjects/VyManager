"use client";

import { useState, type MouseEvent, type ReactNode } from "react";
import { useTranslations } from "next-intl";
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
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import type { ApiError } from "@/lib/types/api";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  /** The label of the confirm button. */
  confirmLabel: string;
  /** Shown when the device rejects the commit without a reason. */
  failedMessage: string;
  /** Throws an `ApiError` (a save check or a rejected commit) to keep the dialog open. */
  onConfirm: () => Promise<unknown>;
  onSuccess: () => void;
  destructive?: boolean;
}

/** A page-level confirm (Cancel/Apply): stays open with the error when the change fails. */
export function DHCPv6ServerConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  failedMessage,
  onConfirm,
  onSuccess,
  destructive = true,
}: Props) {
  const tc = useTranslations("common");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOpenChange = (next: boolean) => {
    if (!next && running) return;
    if (!next) setError(null);
    onOpenChange(next);
  };

  const handleConfirm = async (event: MouseEvent) => {
    event.preventDefault();
    setRunning(true);
    setError(null);
    try {
      await onConfirm();
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError((err as ApiError).message || failedMessage);
    } finally {
      setRunning(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>

        <FormErrorLine message={error} />

        <AlertDialogFooter>
          <AlertDialogCancel disabled={running}>{tc("cancel")}</AlertDialogCancel>
          <AlertDialogAction
            onClick={handleConfirm}
            disabled={running}
            className={destructive ? "bg-destructive text-destructive-foreground hover:bg-destructive/90" : undefined}
          >
            {running && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
