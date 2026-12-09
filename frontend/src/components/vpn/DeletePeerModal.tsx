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
import {
  wireguardService,
  type WireGuardCapabilities,
  type WireGuardInterface,
  type WireGuardPeer,
} from "@/lib/api/wireguard";
import { peerDeleteProblem } from "@/lib/api/wireguard-save-ops";
import { thrownMessage } from "@/lib/api-error";
import { useWireGuardProblemText } from "./wireguard-problem";

interface DeletePeerModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  interfaceData: WireGuardInterface;
  capabilities: WireGuardCapabilities | null;
  peerData: WireGuardPeer | null;
}

export function DeletePeerModal({
  open,
  onOpenChange,
  onSuccess,
  interfaceData,
  capabilities,
  peerData,
}: DeletePeerModalProps) {
  const t = useTranslations("wireguard");
  const tc = useTranslations("common");
  const problemText = useWireGuardProblemText();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 1.4 cannot commit an interface without peers, so its last peer stays.
  const blocked = peerDeleteProblem(interfaceData, capabilities);

  // A close while the delete runs would drop a failed delete's error.
  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleDelete = async () => {
    if (!peerData || blocked) return;

    setLoading(true);
    setError(null);
    try {
      await wireguardService.deletePeer(interfaceData.name, peerData.name);
    } catch (err) {
      setError(thrownMessage(err, t("deletePeer.failed")));
      return;
    } finally {
      setLoading(false);
    }
    onOpenChange(false);
    onSuccess();
  };

  if (!peerData) return null;

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent className="max-h-[90vh] overflow-y-auto">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-destructive" />
            {t("deletePeer.title", { name: peerData.name })}
          </AlertDialogTitle>
          <AlertDialogDescription className="space-y-2">
            <span className="block">
              {t("deletePeer.confirm", { interface: interfaceData.name })}
            </span>
            <span className="block rounded-lg bg-muted p-3 mt-2 space-y-1 text-sm">
              <span className="block">
                <span className="font-medium">{t("deletePeer.allowedIps")}</span>{" "}
                {peerData.allowed_ips.join(", ") || tc("none")}
              </span>
              {(peerData.address || peerData.host_name) && (
                <span className="block">
                  <span className="font-medium">{t("deletePeer.endpoint")}</span>{" "}
                  {peerData.address || peerData.host_name}
                  {peerData.port ? `:${peerData.port}` : ""}
                </span>
              )}
            </span>
          </AlertDialogDescription>
        </AlertDialogHeader>

        <FormErrorLine message={blocked ? problemText(blocked) : error} />

        <AlertDialogFooter>
          <Button
            variant="outline"
            onClick={() => handleOpenChange(false)}
            disabled={loading}
          >
            {tc("cancel")}
          </Button>
          <Button variant="destructive" onClick={handleDelete} disabled={loading || !!blocked}>
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {tc("deleting")}
              </>
            ) : (
              t("deletePeer.submit")
            )}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
