"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { AlertTriangle, Loader2 } from "lucide-react";
import { wireguardService, WireGuardInterface } from "@/lib/api/wireguard";
import { thrownMessage } from "@/lib/api-error";

interface DeleteInterfaceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  interfaceData: WireGuardInterface | null;
}

export function DeleteInterfaceModal({
  open,
  onOpenChange,
  onSuccess,
  interfaceData,
}: DeleteInterfaceModalProps) {
  const t = useTranslations("wireguard");
  const tc = useTranslations("common");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A close while the delete runs would drop a failed delete's error.
  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleDelete = async () => {
    if (!interfaceData) return;

    setLoading(true);
    setError(null);
    try {
      await wireguardService.deleteInterface(interfaceData.name);
    } catch (err) {
      setError(thrownMessage(err, t("deleteInterface.failed")));
      return;
    } finally {
      setLoading(false);
    }
    onOpenChange(false);
    onSuccess();
  };

  if (!interfaceData) return null;

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent className="max-h-[90vh] overflow-y-auto">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-destructive" />
            {t("deleteInterface.title", { name: interfaceData.name })}
          </AlertDialogTitle>
          <AlertDialogDescription className="space-y-2">
            <span className="block">
              {t("deleteInterface.confirm")}
            </span>
            {interfaceData.peer_count > 0 && (
              <span className="block rounded-lg bg-amber-500/10 border border-amber-500/20 p-3 mt-2">
                <span className="block text-sm text-amber-600 font-medium">
                  {t("deleteInterface.peerWarning", { count: interfaceData.peer_count })}
                </span>
                <span className="block text-xs text-amber-600/80 mt-1">
                  {t("deleteInterface.peerWarningHint")}
                </span>
              </span>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <FormErrorLine message={error} />

        <AlertDialogFooter>
          <Button
            variant="outline"
            onClick={() => handleOpenChange(false)}
            disabled={loading}
          >
            {tc("cancel")}
          </Button>
          <Button variant="destructive" onClick={handleDelete} disabled={loading}>
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {tc("deleting")}
              </>
            ) : (
              tc("deleteInterface")
            )}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
