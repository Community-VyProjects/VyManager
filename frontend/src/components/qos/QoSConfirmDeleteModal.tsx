"use client";

import type { MouseEvent, ReactNode } from "react";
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

interface QoSConfirmDeleteModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** The question, and any line about what else the delete removes. */
  children: ReactNode;
  actionLabel: string;
  /** The delete is running: the dialog cannot close and the buttons are disabled. */
  saving: boolean;
  /** The device error of the last attempt (the dialog stays open). */
  error: string | null;
  onConfirm: (event: MouseEvent) => void;
}

/** The page-level confirm for every QoS delete; the page runs the delete and keeps it open on failure. */
export function QoSConfirmDeleteModal({
  open,
  onOpenChange,
  title,
  children,
  actionLabel,
  saving,
  error,
  onConfirm,
}: QoSConfirmDeleteModalProps) {
  const tc = useTranslations("common");
  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };
  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{children}</AlertDialogDescription>
        </AlertDialogHeader>
        <FormErrorLine message={error} />
        <AlertDialogFooter>
          <AlertDialogCancel disabled={saving}>{tc("cancel")}</AlertDialogCancel>
          <AlertDialogAction
            onClick={onConfirm}
            disabled={saving}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {actionLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
