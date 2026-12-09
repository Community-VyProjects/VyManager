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
import { FormErrorLine } from "@/components/ui/form-error-line";
import { AlertTriangle, Loader2 } from "lucide-react";
import { vppService, type VppSubType } from "@/lib/api/vpp";
import { thrownMessage } from "@/lib/api-error";

interface DeleteVppModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  interfaceData: { name: string } | null;
  subType: VppSubType | null;
}

/** The page passes a `key` that changes per open, so no error survives from the last open. */
export function DeleteVppModal({
  open,
  onOpenChange,
  onSuccess,
  interfaceData,
  subType,
}: DeleteVppModalProps) {
  const t = useTranslations("vpp");
  const tc = useTranslations("common");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleDelete = async (event: MouseEvent) => {
    // The action would close the dialog at once; it closes only after the commit lands.
    event.preventDefault();
    if (!interfaceData || !subType) return;
    setLoading(true);
    setError(null);
    try {
      // A rejected commit throws, so the dialog stays open with the device error.
      await vppService.deleteInterface(subType, interfaceData.name);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(thrownMessage(err, t("delete.failed")));
    } finally {
      setLoading(false);
    }
  };

  if (!interfaceData || !subType) return null;

  const typeLabel = t(`subTypes.${subType}.label`);

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent className="max-h-[85vh] overflow-y-auto">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-destructive" />
            {t("delete.title", { type: typeLabel, name: interfaceData.name })}
          </AlertDialogTitle>
          <AlertDialogDescription className="space-y-2">
            <span className="block">{t("delete.confirm")}</span>
            <span className="block rounded-lg bg-muted/50 border p-3 mt-2 text-sm text-muted-foreground">
              {t("delete.type")} <span className="font-medium text-foreground">{typeLabel}</span>
              {" · "}
              {t("delete.name")} <span className="font-medium text-foreground font-mono">{interfaceData.name}</span>
            </span>
          </AlertDialogDescription>
        </AlertDialogHeader>

        <FormErrorLine message={error} />

        <AlertDialogFooter>
          <AlertDialogCancel disabled={loading}>{tc("cancel")}</AlertDialogCancel>
          <AlertDialogAction
            onClick={handleDelete}
            disabled={loading}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {tc("deleting")}
              </>
            ) : (
              tc("deleteInterface")
            )}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
