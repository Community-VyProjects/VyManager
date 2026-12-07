"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { nhrpService, type NhrpCapabilities, type NhrpDynamicMap, type NhrpTunnel } from "@/lib/api/nhrp";
import {
  nhrpDynamicMapDraft,
  nhrpDynamicMapProblem,
  type NhrpDynamicMapDraft,
} from "@/lib/api/nhrp-save-ops";
import type { ApiError } from "@/lib/types/api";
import { NhrpTextField } from "./NhrpFormFields";
import { nhrpProblemArgs } from "./nhrp-form";

interface NhrpDynamicMapModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The tunnel the dynamic map belongs to. */
  tunnel: NhrpTunnel;
  /** The stored dynamic map for an edit, null for an Add. */
  existing: NhrpDynamicMap | null;
  capabilities: NhrpCapabilities;
  onSuccess: () => void;
}

export function NhrpDynamicMapModal({
  open,
  onOpenChange,
  tunnel,
  existing,
  capabilities,
  onSuccess,
}: NhrpDynamicMapModalProps) {
  const t = useTranslations("nhrp");
  const tc = useTranslations("common");
  const isEdit = existing !== null;

  const [draft, setDraft] = useState<NhrpDynamicMapDraft>(() => nhrpDynamicMapDraft(existing));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<NhrpDynamicMapDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && submitting) return;
    onOpenChange(next);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const problem = nhrpDynamicMapProblem(tunnel, existing, draft);
    if (problem) {
      setError(t(`validation.${problem.key}`, nhrpProblemArgs(problem, t("listSeparator"))));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await nhrpService.saveDynamicMap(tunnel.name, existing, draft, capabilities);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError((err as ApiError).message || t("dynamicMapModal.saveFailed"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("dynamicMapModal.editTitle") : t("dynamicMapModal.addTitle")}</DialogTitle>
          <DialogDescription>{t("dynamicMapModal.description", { tunnel: tunnel.name })}</DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="space-y-4">
          <FormErrorLine message={error} />

          <NhrpTextField
            id="dynmap-network"
            label={t("shared.network")}
            value={draft.network}
            placeholder={t("eg", { value: "10.0.0.0/24" })}
            disabled={isEdit}
            onChange={(network) => update({ network })}
          />

          <NhrpTextField
            id="dynmap-nbma-domain"
            label={t("shared.nbmaDomainName")}
            value={draft.nbmaDomainName}
            placeholder={t("eg", { value: "nhrp.example.com" })}
            onChange={(nbmaDomainName) => update({ nbmaDomainName })}
          />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={submitting}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {isEdit ? tc("saveChanges") : t("dynamicMapModal.addTitle")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
