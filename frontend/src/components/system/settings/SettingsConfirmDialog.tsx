"use client";

import type { ReactNode } from "react";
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
import { FormErrorLine } from "@/components/ui/form-error-line";

interface Props {
  open: boolean;
  title: string;
  description: ReactNode;
  actionLabel: string;
  busyLabel: string;
  busy: boolean;
  /** The refused or failed action's message; the dialog stays open with it. */
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

/**
 * Cancel / Apply confirm of a page-level control that deletes or turns off router config. Apply
 * keeps the dialog open until the caller closes it after success; closing is ignored while busy.
 */
export function SettingsConfirmDialog({
  open,
  title,
  description,
  actionLabel,
  busyLabel,
  busy,
  error,
  onCancel,
  onConfirm,
}: Props) {
  const tc = useTranslations("common");
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next: boolean) => {
        if (!next && !busy) onCancel();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <FormErrorLine message={error} />
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{tc("cancel")}</AlertDialogCancel>
          <AlertDialogAction
            onClick={(e) => {
              e.preventDefault();
              onConfirm();
            }}
            disabled={busy}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            {busy ? busyLabel : actionLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
