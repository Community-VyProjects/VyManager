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
import { geneveService, type GeneveInterface } from "@/lib/api/geneve";
import { thrownMessage } from "@/lib/api-error";

interface DeleteGeneveModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  interfaceData: GeneveInterface | null;
}

/** The page passes a `key` that changes per open, so no error survives from the last open. */
export function DeleteGeneveModal({
  open,
  onOpenChange,
  onSuccess,
  interfaceData,
}: DeleteGeneveModalProps) {
  const t = useTranslations("geneve");
  const tc = useTranslations("common");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleDelete = async () => {
    if (!interfaceData) return;
    setLoading(true);
    setError(null);
    try {
      // A rejected commit throws, so the dialog stays open with the device error.
      await geneveService.deleteInterface(interfaceData.name);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(thrownMessage(err, t("delete.failed")));
    } finally {
      setLoading(false);
    }
  };

  if (!interfaceData) return null;

  const details = [
    interfaceData.addresses.length > 0 ? t("delete.addressCount", { count: interfaceData.addresses.length }) : null,
    interfaceData.remote ? t("delete.remote", { remote: interfaceData.remote }) : null,
    interfaceData.vni ? t("delete.vni", { vni: interfaceData.vni }) : null,
    interfaceData.description,
  ].filter((d): d is string => !!d);

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent className="max-h-[85vh] overflow-y-auto">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-destructive" />
            {t("delete.title", { name: interfaceData.name })}
          </AlertDialogTitle>
          <AlertDialogDescription className="space-y-2">
            <span className="block">{t("delete.confirm")}</span>
            {details.length > 0 && (
              <span className="block rounded-lg bg-muted/50 border p-3 mt-2 text-sm text-muted-foreground">
                {details.map((detail, i) => (
                  <span key={i}>
                    {i > 0 && <> &middot; </>}
                    {detail}
                  </span>
                ))}
              </span>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <FormErrorLine message={error} />

        <AlertDialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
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
