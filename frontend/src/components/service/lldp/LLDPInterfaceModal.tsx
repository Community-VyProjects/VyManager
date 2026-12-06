"use client";

import { useEffect, useState } from "react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { lldpService, type LLDPCapabilities, type LLDPInterface } from "@/lib/api/lldp";
import {
  interfaceDraftFromConfig,
  lldpInterfaceProblem,
  type LLDPInterfaceDraft,
} from "@/lib/api/lldp-save-ops";
import { showService, type InterfaceName } from "@/lib/api/show";
import type { ApiError } from "@/lib/types/api";

interface LLDPInterfaceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existing: LLDPInterface | null;
  capabilities: LLDPCapabilities;
  existingNames: string[];
  onSuccess: () => void;
}

export function LLDPInterfaceModal({
  open,
  onOpenChange,
  existing,
  capabilities,
  existingNames,
  onSuccess,
}: LLDPInterfaceModalProps) {
  const t = useTranslations("lldp");
  const tc = useTranslations("common");
  const isEdit = existing !== null;

  const [draft, setDraft] = useState<LLDPInterfaceDraft>(() => interfaceDraftFromConfig(existing));
  const [availableInterfaces, setAvailableInterfaces] = useState<InterfaceName[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || isEdit) return;
    let cancelled = false;
    showService
      .getAllInterfaces()
      .then((res) => {
        if (!cancelled) {
          setAvailableInterfaces([...res.interfaces].sort((a, b) => a.name.localeCompare(b.name)));
        }
      })
      .catch((err) => {
        if (!cancelled) setError((err as ApiError).message || t("modal.interfacesLoadFailed"));
      });
    return () => {
      cancelled = true;
    };
  }, [open, isEdit, t]);

  const update = (patch: Partial<LLDPInterfaceDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && submitting) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    const problem = lldpInterfaceProblem(draft, isEdit ? null : existingNames);
    if (problem) {
      setError(
        problem.key === "nameExists"
          ? t("modal.nameExists", problem.values)
          : t(`modal.${problem.key}`),
      );
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await lldpService.saveInterface(existing, draft, capabilities);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError((err as ApiError).message || t("modal.saveFailed"));
    } finally {
      setSubmitting(false);
    }
  };

  const defaults = capabilities.defaults;
  // An Add modal never offers an interface that is already configured.
  const selectableInterfaces: InterfaceName[] = [
    { name: "all", type: "", description: t("modal.allInterfaces") },
    ...availableInterfaces,
  ].filter((i) => !existingNames.includes(i.name));

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("modal.editTitle") : t("modal.addTitle")}</DialogTitle>
          <DialogDescription>{t("modal.description")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-1">
          <div className="space-y-1.5">
            <Label htmlFor="lldp-interface">{t("modal.interface")}</Label>
            {isEdit ? (
              <Input id="lldp-interface" value={draft.name} disabled />
            ) : (
              <InterfaceSelect
                id="lldp-interface"
                value={draft.name}
                onValueChange={(name) => update({ name })}
                interfaces={selectableInterfaces}
                placeholder={tc("selectInterface")}
              />
            )}
          </div>

          {capabilities.features.interface_mode && (
            <div className="space-y-1.5">
              <Label htmlFor="lldp-mode">{t("modal.mode")}</Label>
              <NamedListSelect
                id="lldp-mode"
                value={draft.mode}
                names={capabilities.values.modes || []}
                onValueChange={(mode) => update({ mode })}
                noneLabel={t("modal.defaultValue", { value: defaults.mode ?? "" })}
                labels={{
                  "rx-tx": t("mode.rxTx"),
                  rx: t("mode.rx"),
                  tx: t("mode.tx"),
                  disable: t("mode.disable"),
                }}
              />
            </div>
          )}

          {capabilities.features.interface_disable && (
            <div className="flex items-center gap-3">
              <Checkbox
                id="lldp-disable"
                checked={draft.disable}
                onCheckedChange={(checked) => update({ disable: checked === true })}
              />
              <Label htmlFor="lldp-disable" className="cursor-pointer">
                {t("modal.disableFlag")}
              </Label>
            </div>
          )}

          <Separator />

          <div className="space-y-3">
            <Label className="text-sm font-medium">{t("modal.coordinateBased")}</Label>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="lldp-latitude" className="text-xs">
                  {t("modal.latitude")}
                </Label>
                <Input
                  id="lldp-latitude"
                  placeholder={t("modal.latitudePlaceholder")}
                  value={draft.latitude}
                  onChange={(e) => update({ latitude: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lldp-longitude" className="text-xs">
                  {t("modal.longitude")}
                </Label>
                <Input
                  id="lldp-longitude"
                  placeholder={t("modal.longitudePlaceholder")}
                  value={draft.longitude}
                  onChange={(e) => update({ longitude: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lldp-altitude" className="text-xs">
                  {t("modal.altitude")}
                </Label>
                <Input
                  id="lldp-altitude"
                  inputMode="numeric"
                  placeholder={defaults.altitude ?? ""}
                  value={draft.altitude}
                  onChange={(e) => update({ altitude: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lldp-datum" className="text-xs">
                  {t("modal.datum")}
                </Label>
                <NamedListSelect
                  id="lldp-datum"
                  value={draft.datum}
                  names={capabilities.values.datums || []}
                  onValueChange={(datum) => update({ datum })}
                  noneLabel={t("modal.defaultValue", { value: defaults.datum ?? "" })}
                />
              </div>
            </div>
          </div>

          <Separator />

          <div className="space-y-1.5">
            <Label htmlFor="lldp-elin">{t("modal.elin")}</Label>
            <Input
              id="lldp-elin"
              inputMode="numeric"
              placeholder={t("modal.emergencyNumberPlaceholder")}
              value={draft.elin}
              onChange={(e) => update({ elin: e.target.value })}
            />
          </div>
        </div>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={submitting}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {isEdit ? tc("save") : tc("add")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
