"use client";

import { useState, type MouseEvent } from "react";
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
import { AlertCircle, Loader2 } from "lucide-react";
import { tftpServerService } from "@/lib/api/tftp-server";
import type { ApiError } from "@/lib/types/api";

interface DeleteListenAddressModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  address: string;
  /** False for the last listen address, which verify will not let go on its own. */
  canDelete: boolean;
  onSuccess: () => void;
}

export function DeleteListenAddressModal({
  open,
  onOpenChange,
  address,
  canDelete,
  onSuccess,
}: DeleteListenAddressModalProps) {
  const t = useTranslations("tftpServer");
  const tc = useTranslations("common");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDelete = async (event: MouseEvent) => {
    event.preventDefault();
    if (!canDelete) return;
    setDeleting(true);
    setError(null);
    try {
      await tftpServerService.deleteListenAddress(address);
      onSuccess();
      onOpenChange(false);
    } catch (err: unknown) {
      setError((err as ApiError).message || t("delete.failed"));
    } finally {
      setDeleting(false);
    }
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && deleting) return;
    onOpenChange(next);
  };

  const shownError = canDelete ? error : t("delete.lastAddress");

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("delete.title")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t.rich("delete.description", {
              address,
              mono: (chunks) => <span className="font-mono font-medium text-foreground">{chunks}</span>,
            })}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {shownError && (
          <div className="flex items-start gap-2 rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <span className="whitespace-pre-wrap">{shownError}</span>
          </div>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel disabled={deleting}>{tc("cancel")}</AlertDialogCancel>
          <AlertDialogAction
            onClick={handleDelete}
            disabled={deleting || !canDelete}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            {deleting && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {t("delete.remove")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
