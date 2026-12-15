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
import { virtualEthernetService, type VirtualEthernetInterface } from "@/lib/api/virtual-ethernet";
import {
  configuredPeer,
  virtualEthernetDeleteProblem,
  type VirtualEthernetOther,
} from "@/lib/api/virtual-ethernet-save-ops";
import { thrownMessage } from "@/lib/api-error";

interface DeleteVirtualEthernetModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  interfaceData: VirtualEthernetInterface | null;
  /** The other configured virtual-ethernet interfaces: the peer end is deleted in the same commit. */
  others: VirtualEthernetOther[];
}

/** The page passes a `key` that changes per open, so no error survives from the last open. */
export function DeleteVirtualEthernetModal({
  open,
  onOpenChange,
  onSuccess,
  interfaceData,
  others,
}: DeleteVirtualEthernetModalProps) {
  const t = useTranslations("virtualEthernet");
  const te = useTranslations("ethernet");
  const tc = useTranslations("common");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  if (!interfaceData) return null;

  // One end cannot be deleted alone: the configured peer goes with it.
  const peer = configuredPeer(interfaceData, others);
  // The device fails the delete of a pair with an end in a network namespace.
  const refused = virtualEthernetDeleteProblem(interfaceData, others);

  const handleDelete = async () => {
    if (refused) return;
    setLoading(true);
    setError(null);
    try {
      // A rejected commit throws, so the dialog stays open with the device error.
      await virtualEthernetService.deleteInterface(interfaceData, others);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(thrownMessage(err, t("delete.failed")));
    } finally {
      setLoading(false);
    }
  };

  const vlanCount =
    interfaceData.vif.length +
    interfaceData.vif_s.reduce((count, vifS) => count + 1 + vifS.vif_c.length, 0);
  const details = [
    interfaceData.addresses.length > 0 ? te("delete.addressCount", { count: interfaceData.addresses.length }) : null,
    vlanCount > 0 ? te("delete.vlanCount", { count: vlanCount }) : null,
  ].filter((d): d is string => !!d);

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent className="max-h-[85vh] overflow-y-auto">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-destructive" />
            {peer
              ? t("delete.titlePair", { name: interfaceData.name, peer: peer.name })
              : t("delete.title", { name: interfaceData.name })}
          </AlertDialogTitle>
          <AlertDialogDescription className="space-y-2">
            <span className="block">{peer ? t("delete.confirmPair") : t("delete.confirm")}</span>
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

        <FormErrorLine message={refused ? t(`delete.${refused.key}`, refused.values) : error} />

        <AlertDialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
            {tc("cancel")}
          </Button>
          <Button variant="destructive" onClick={handleDelete} disabled={loading || !!refused}>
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
