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
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { ntpService } from "@/lib/api/ntp";
import { thrownMessage } from "@/lib/api-error";

interface DeleteNTPServerModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  serverName: string;
  onSuccess: () => void;
}

export function DeleteNTPServerModal({
  open,
  onOpenChange,
  serverName,
  onSuccess,
}: DeleteNTPServerModalProps) {
  const t = useTranslations("ntp");
  const tc = useTranslations("common");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOpenChange = (next: boolean) => {
    if (!next && deleting) return;
    onOpenChange(next);
  };

  const handleDelete = async (event: MouseEvent) => {
    event.preventDefault();
    setDeleting(true);
    setError(null);
    try {
      await ntpService.deleteServer(serverName);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(thrownMessage(err, tc("deleteFailed")));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("delete.title")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t.rich("delete.description", {
              name: serverName,
              mono: (chunks) => <span className="font-mono font-medium text-foreground">{chunks}</span>,
            })}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <FormErrorLine message={error} />

        <AlertDialogFooter>
          <AlertDialogCancel disabled={deleting}>{tc("cancel")}</AlertDialogCancel>
          <AlertDialogAction
            onClick={handleDelete}
            disabled={deleting}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            {deleting && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {tc("remove")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
