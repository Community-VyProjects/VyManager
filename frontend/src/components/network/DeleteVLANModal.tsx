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
import type { VlanBatchService } from "@/lib/api/types/ethernet";
import { vlanDeleteOps, type VlanLevel } from "@/lib/api/ethernet-save-ops";
import { caughtMessage } from "@/lib/api-error";

/** The VLAN a delete dialog was opened for. */
export interface VlanDeleteTarget {
  level: VlanLevel;
  parentInterface: string;
  vlanId: string;
  /** The vif-s of a vif-c. */
  sVlanId?: string;
  description: string | null;
  addresses: string[];
}

interface DeleteVLANModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  target: VlanDeleteTarget | null;
  /** The parent type's service: `ethernetService`, `bondingService`, `bridgeService`, `pseudoEthernetService` or `virtualEthernetService`. */
  service: VlanBatchService;
}

const LEVEL_KEY = { vif: "vif", "vif-s": "vifS", "vif-c": "vifC" } as const satisfies Record<VlanLevel, string>;

/** The page passes a `key` that changes per open, so no error survives from the last open. */
export function DeleteVLANModal({ open, onOpenChange, onSuccess, target, service }: DeleteVLANModalProps) {
  const t = useTranslations("vlan");
  const te = useTranslations("ethernet");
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
    if (!target) return;
    const ids = target.level === "vif-c" ? [target.sVlanId ?? "", target.vlanId] : [target.vlanId];
    setLoading(true);
    setError(null);
    try {
      // A rejected commit throws (every parent type's service), so the dialog stays open with the device error.
      await service.batchConfigure(target.parentInterface, vlanDeleteOps(target.level, ids));
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("delete.failed")));
    } finally {
      setLoading(false);
    }
  };

  if (!target) return null;
  const name =
    target.level === "vif-c"
      ? `${target.parentInterface}.${target.sVlanId}.${target.vlanId}`
      : `${target.parentInterface}.${target.vlanId}`;
  const details = [
    t(`delete.types.${LEVEL_KEY[target.level]}`),
    target.addresses.length > 0 ? te("delete.addressCount", { count: target.addresses.length }) : null,
    target.description,
  ].filter(Boolean);

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent className="max-h-[85vh] overflow-y-auto">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-destructive" />
            {t("delete.title", { name })}
          </AlertDialogTitle>
          <AlertDialogDescription className="space-y-2">
            <span className="block">{t("delete.confirm")}</span>
            <span className="mt-2 block rounded-lg border bg-muted/50 p-3 text-sm text-muted-foreground">
              {details.join(" · ")}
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
              tc("delete")
            )}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
