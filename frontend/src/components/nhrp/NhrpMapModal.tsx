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
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { nhrpService, type NhrpCapabilities, type NhrpMapEntry, type NhrpTunnel } from "@/lib/api/nhrp";
import { nhrpMapDraft, nhrpMapProblem, type NhrpMapDraft } from "@/lib/api/nhrp-save-ops";
import type { ApiError } from "@/lib/types/api";
import { NhrpTextField } from "./NhrpFormFields";
import { nhrpProblemArgs } from "./nhrp-form";

interface NhrpMapModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The tunnel the map belongs to. */
  tunnel: NhrpTunnel;
  /** The stored map for an edit, null for an Add. */
  existing: NhrpMapEntry | null;
  capabilities: NhrpCapabilities;
  onSuccess: () => void;
}

export function NhrpMapModal({ open, onOpenChange, tunnel, existing, capabilities, onSuccess }: NhrpMapModalProps) {
  const t = useTranslations("nhrp");
  const tc = useTranslations("common");
  const isEdit = existing !== null;

  const [draft, setDraft] = useState<NhrpMapDraft>(() => nhrpMapDraft(existing));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<NhrpMapDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && submitting) return;
    onOpenChange(next);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const problem = nhrpMapProblem(tunnel, existing, draft, capabilities);
    if (problem) {
      setError(t(`validation.${problem.key}`, nhrpProblemArgs(problem, t("listSeparator"))));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await nhrpService.saveMap(tunnel.name, existing, draft, capabilities);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError((err as ApiError).message || t("mapModal.saveFailed"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("mapModal.editTitle") : t("mapModal.addTitle")}</DialogTitle>
          <DialogDescription>{t("mapModal.description", { tunnel: tunnel.name })}</DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="space-y-4">
          <FormErrorLine message={error} />

          <NhrpTextField
            id="map-tunnel-ip"
            label={t("shared.tunnelIp")}
            value={draft.tunnelIp}
            placeholder={t("eg", { value: "10.0.0.1" })}
            disabled={isEdit}
            onChange={(tunnelIp) => update({ tunnelIp })}
          />

          <NhrpTextField
            id="map-nbma"
            label={t("shared.nbmaAddress")}
            value={draft.nbma}
            keywords={capabilities.values.map_nbma}
            placeholder={t("eg", { value: "192.0.2.1" })}
            onChange={(nbma) => update({ nbma })}
          />

          {capabilities.features.map_cisco.supported && (
            <div className="flex items-center gap-3">
              <Checkbox id="map-cisco" checked={draft.cisco} onCheckedChange={(c) => update({ cisco: c === true })} />
              <Label htmlFor="map-cisco" className="cursor-pointer">
                {t("shared.cisco")}
              </Label>
            </div>
          )}

          {capabilities.features.map_register.supported && (
            <div className="flex items-center gap-3">
              <Checkbox
                id="map-register"
                checked={draft.register}
                onCheckedChange={(c) => update({ register: c === true })}
              />
              <Label htmlFor="map-register" className="cursor-pointer">
                {t("shared.register")}
              </Label>
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={submitting}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {isEdit ? tc("saveChanges") : t("mapModal.addTitle")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
