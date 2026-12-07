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
import { nhrpService, type NhrpConfig, type NhrpTunnel } from "@/lib/api/nhrp";
import type { ApiError } from "@/lib/types/api";

/** A tunnel, or one row (by its tag id) of a tunnel. */
export type NhrpDeleteTarget =
  | { kind: "tunnel"; tunnel: NhrpTunnel }
  | { kind: "map" | "nhs" | "dynamicMap" | "shortcutTarget"; tunnel: NhrpTunnel; id: string };

interface NhrpDeleteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: NhrpDeleteTarget;
  config: NhrpConfig;
  onSuccess: () => void;
}

export function NhrpDeleteDialog({ open, onOpenChange, target, config, onSuccess }: NhrpDeleteDialogProps) {
  const t = useTranslations("nhrp");
  const tc = useTranslations("common");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const tunnel = target.tunnel.name;
  const name = target.kind === "tunnel" ? tunnel : target.id;
  const lastTunnel = target.kind === "tunnel" && !config.tunnels.some((other) => other.name !== tunnel);

  const handleOpenChange = (next: boolean) => {
    if (!next && deleting) return;
    onOpenChange(next);
  };

  const handleDelete = async (event: MouseEvent) => {
    event.preventDefault();
    setDeleting(true);
    setError(null);
    try {
      if (target.kind === "tunnel") await nhrpService.deleteTunnel(config, tunnel);
      else if (target.kind === "map") await nhrpService.deleteMap(target.tunnel, target.id);
      else if (target.kind === "nhs") await nhrpService.deleteNhs(target.tunnel, target.id);
      else if (target.kind === "dynamicMap") await nhrpService.deleteDynamicMap(tunnel, target.id);
      else await nhrpService.deleteShortcutTarget(tunnel, target.id);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError((err as ApiError).message || t(`deleteDialog.${target.kind}Failed`));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t(`deleteDialog.${target.kind}Title`)}</AlertDialogTitle>
          <AlertDialogDescription>
            {t.rich(`deleteDialog.${target.kind}Description`, {
              name,
              tunnel,
              mono: (chunks) => <span className="font-mono font-semibold">{chunks}</span>,
            })}
            {lastTunnel && <span className="block mt-2">{t("deleteDialog.lastTunnel")}</span>}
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
            {tc("delete")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
