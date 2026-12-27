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
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { canonicalPrefix } from "@/lib/validators/ip-address";
import { caughtMessage } from "@/lib/api-error";
import { nhrpService, type NhrpCapabilities, type NhrpNhsEntry, type NhrpTunnel } from "@/lib/api/nhrp";
import { nhrpNhsDraft, nhrpNhsProblem, type NhrpNhsDraft } from "@/lib/api/nhrp-save-ops";
import { NhrpTextField } from "./NhrpFormFields";
import { nhrpProblemArgs } from "./nhrp-form";

interface NhrpNhsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The tunnel the NHS entry belongs to. */
  tunnel: NhrpTunnel;
  /** The stored entry for an edit, null for an Add. */
  existing: NhrpNhsEntry | null;
  capabilities: NhrpCapabilities;
  onSuccess: () => void;
}

export function NhrpNhsModal({ open, onOpenChange, tunnel, existing, capabilities, onSuccess }: NhrpNhsModalProps) {
  const t = useTranslations("nhrp");
  const tc = useTranslations("common");
  const isEdit = existing !== null;

  const [draft, setDraft] = useState<NhrpNhsDraft>(() => nhrpNhsDraft(existing));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<NhrpNhsDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && submitting) return;
    onOpenChange(next);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const problem = nhrpNhsProblem(tunnel, existing, draft, capabilities);
    if (problem) {
      setError(t(`validation.${problem.key}`, nhrpProblemArgs(problem, t("listSeparator"))));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await nhrpService.saveNhs(tunnel.name, existing, draft, capabilities);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, t("nhsModal.saveFailed")));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("nhsModal.editTitle") : t("nhsModal.addTitle")}</DialogTitle>
          <DialogDescription>{t("nhsModal.description", { tunnel: tunnel.name })}</DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="space-y-4">
          <FormErrorLine message={error} />

          <NhrpTextField
            id="nhs-tunnel-ip"
            label={t("shared.tunnelIp")}
            value={draft.tunnelIp}
            keywords={capabilities.values.nhs_tunnel_ip}
            placeholder={t("eg", { value: "10.0.0.1" })}
            disabled={isEdit}
            onChange={(tunnelIp) => update({ tunnelIp })}
          />

          <MultiValueInput
            id="nhs-nbma"
            label={t("shared.nbmaAddresses")}
            values={draft.nbmaAddresses}
            onChange={(nbmaAddresses) => update({ nbmaAddresses })}
            draft={draft.nbmaPending}
            onDraftChange={(nbmaPending) => update({ nbmaPending })}
            compareKey={canonicalPrefix}
            placeholder={t("eg", { value: "192.0.2.1" })}
            addLabel={tc("addValue", { label: t("shared.nbmaAddresses") })}
            removeLabel={(value) => tc("removeValue", { value })}
            disabled={submitting}
          />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={submitting}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {isEdit ? tc("saveChanges") : t("nhsModal.addTitle")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
