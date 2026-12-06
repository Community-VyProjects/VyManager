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
import {
  openfabricService,
  type OpenfabricConfig,
  type OpenfabricDomainConfig,
} from "@/lib/api/openfabric";
import {
  openfabricDeleteDomainProblem,
  openfabricDeleteInterfaceProblem,
} from "@/lib/api/openfabric-save-ops";
import type { ApiError } from "@/lib/types/api";

/** A domain, or one interface of a domain. */
export type OpenfabricDeleteTarget =
  | { kind: "domain"; domain: OpenfabricDomainConfig }
  | { kind: "interface"; domain: OpenfabricDomainConfig; iface: string };

interface OpenfabricDeleteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: OpenfabricDeleteTarget;
  config: OpenfabricConfig;
  onSuccess: () => void;
}

export function OpenfabricDeleteDialog({ open, onOpenChange, target, config, onSuccess }: OpenfabricDeleteDialogProps) {
  const t = useTranslations("openfabric");
  const tc = useTranslations("common");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const domain = target.domain.name;
  const isDomain = target.kind === "domain";
  const blocked = isDomain
    ? openfabricDeleteDomainProblem(config)
    : openfabricDeleteInterfaceProblem(target.domain);
  const blockedMessage =
    blocked === "lastDomain"
      ? t("deleteDialog.lastDomain", { name: domain })
      : blocked === "lastInterface" && target.kind === "interface"
        ? t("deleteDialog.lastInterface", { name: target.iface, domain })
        : null;

  const handleOpenChange = (next: boolean) => {
    if (!next && deleting) return;
    onOpenChange(next);
  };

  const handleDelete = async (event: MouseEvent) => {
    event.preventDefault();
    if (blocked) return;
    setDeleting(true);
    setError(null);
    try {
      if (target.kind === "domain") await openfabricService.deleteDomain(domain);
      else await openfabricService.deleteInterface(domain, target.iface);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(
        (err as ApiError).message ||
          t(isDomain ? "deleteDialog.domainFailed" : "deleteDialog.interfaceFailed"),
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{isDomain ? t("shared.deleteDomain") : tc("deleteInterface")}</AlertDialogTitle>
          <AlertDialogDescription>
            {target.kind === "domain"
              ? t("deleteDialog.domainDescription", { name: domain })
              : t("deleteDialog.interfaceDescription", { name: target.iface, domain })}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <FormErrorLine message={error ?? blockedMessage} />

        <AlertDialogFooter>
          <AlertDialogCancel disabled={deleting}>{tc("cancel")}</AlertDialogCancel>
          <AlertDialogAction
            onClick={handleDelete}
            disabled={deleting || blocked !== null}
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
