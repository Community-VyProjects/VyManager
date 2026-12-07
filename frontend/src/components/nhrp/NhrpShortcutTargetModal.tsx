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
import { OpenfabricNumberField } from "@/components/openfabric/OpenfabricFormFields";
import { nhrpService, type NhrpCapabilities, type NhrpShortcutTarget, type NhrpTunnel } from "@/lib/api/nhrp";
import {
  nhrpShortcutTargetDraft,
  nhrpShortcutTargetProblem,
  type NhrpShortcutTargetDraft,
} from "@/lib/api/nhrp-save-ops";
import type { ApiError } from "@/lib/types/api";
import { NhrpTextField } from "./NhrpFormFields";
import { nhrpProblemArgs } from "./nhrp-form";

interface NhrpShortcutTargetModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The tunnel the shortcut target belongs to. */
  tunnel: NhrpTunnel;
  /** The stored target for an edit, null for an Add. */
  existing: NhrpShortcutTarget | null;
  capabilities: NhrpCapabilities;
  onSuccess: () => void;
}

export function NhrpShortcutTargetModal({
  open,
  onOpenChange,
  tunnel,
  existing,
  capabilities,
  onSuccess,
}: NhrpShortcutTargetModalProps) {
  const t = useTranslations("nhrp");
  const tc = useTranslations("common");
  const isEdit = existing !== null;

  const [draft, setDraft] = useState<NhrpShortcutTargetDraft>(() => nhrpShortcutTargetDraft(existing));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<NhrpShortcutTargetDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && submitting) return;
    onOpenChange(next);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const problem = nhrpShortcutTargetProblem(tunnel, existing, draft);
    if (problem) {
      setError(t(`validation.${problem.key}`, nhrpProblemArgs(problem, t("listSeparator"))));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await nhrpService.saveShortcutTarget(tunnel.name, existing, draft, capabilities);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError((err as ApiError).message || t("shortcutTargetModal.saveFailed"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("shortcutTargetModal.editTitle") : t("shortcutTargetModal.addTitle")}</DialogTitle>
          <DialogDescription>{t("shortcutTargetModal.description", { tunnel: tunnel.name })}</DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="space-y-4">
          <FormErrorLine message={error} />

          <NhrpTextField
            id="sctarget-target"
            label={t("shared.target")}
            value={draft.target}
            placeholder={t("eg", { value: "10.0.0.0/8" })}
            disabled={isEdit}
            onChange={(target) => update({ target })}
          />

          <OpenfabricNumberField
            id="sctarget-holding-time"
            label={t("shared.holdingTime")}
            value={draft.holdingTime}
            range={undefined}
            onChange={(holdingTime) => update({ holdingTime })}
          />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={submitting}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {isEdit ? tc("saveChanges") : t("shortcutTargetModal.addTitle")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
