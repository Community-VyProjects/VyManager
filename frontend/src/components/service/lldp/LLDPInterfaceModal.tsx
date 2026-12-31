"use client";

import { useState } from "react";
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
import { NumberField } from "@/components/ui/number-field";
import { lldpService, type LLDPCapabilities, type LLDPInterface } from "@/lib/api/lldp";
import {
  interfaceDraftFromConfig,
  lldpInterfaceProblem,
  type LLDPInterfaceDraft,
} from "@/lib/api/lldp-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { keywordOptions } from "@/lib/keyword-options";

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
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<LLDPInterfaceDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && submitting) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    const issue = lldpInterfaceProblem(draft);
    if (issue) {
      setError(t(`modal.${issue.problem}`));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await lldpService.saveInterface(existing, draft, capabilities);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, t("modal.saveFailed")));
    } finally {
      setSubmitting(false);
    }
  };

  const defaults = capabilities.defaults;
  const modeLabels: Record<string, string> = {
    "rx-tx": t("mode.rxTx"),
    rx: t("mode.rx"),
    tx: t("mode.tx"),
    disable: t("mode.disable"),
  };
  const defaultMode = defaults.mode ?? "";
  // An Add modal never offers an interface that is already configured, `all` included.
  const interfaceKeywords = keywordOptions(
    capabilities.values.interface_keywords.filter((keyword) => !existingNames.includes(keyword)),
    { all: t("modal.allInterfaces") },
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("modal.editTitle") : t("content.addOverride")}</DialogTitle>
          <DialogDescription>{t("modal.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={submitting} className="space-y-5 py-1 min-w-0">
          <div className="space-y-1.5">
            <Label htmlFor="lldp-interface">{t("content.colInterface")}</Label>
            {isEdit ? (
              <Input id="lldp-interface" value={draft.name} disabled />
            ) : (
              <InterfaceSelect
                id="lldp-interface"
                value={draft.name}
                onValueChange={(name) => update({ name })}
                filter={(iface) => !existingNames.includes(iface.name)}
                extraOptions={interfaceKeywords}
                placeholder={tc("selectInterface")}
                disabled={submitting}
              />
            )}
          </div>

          {capabilities.features.interface_mode && (
            <div className="space-y-1.5">
              <Label htmlFor="lldp-mode">{t("content.colMode")}</Label>
              <NamedListSelect
                id="lldp-mode"
                value={draft.mode}
                names={capabilities.values.modes || []}
                onValueChange={(mode) => update({ mode })}
                noneLabel={tc("defaultPlaceholder", { value: modeLabels[defaultMode] ?? defaultMode })}
                labels={modeLabels}
                disabled={submitting}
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
              <NumberField
                id="lldp-altitude"
                className="space-y-1.5"
                labelClassName="text-xs"
                label={t("modal.altitude")}
                range={null}
                placeholder={defaults.altitude ?? ""}
                value={draft.altitude}
                onChange={(altitude) => update({ altitude })}
              />
              <div className="space-y-1.5">
                <Label htmlFor="lldp-datum" className="text-xs">
                  {t("modal.datum")}
                </Label>
                <NamedListSelect
                  id="lldp-datum"
                  value={draft.datum}
                  names={capabilities.values.datums || []}
                  onValueChange={(datum) => update({ datum })}
                  noneLabel={tc("defaultPlaceholder", { value: defaults.datum ?? "" })}
                  disabled={submitting}
                />
              </div>
            </div>
          </div>

          <Separator />

          <NumberField
            id="lldp-elin"
            label={t("modal.elin")}
            value={draft.elin}
            onChange={(elin) => update({ elin })}
            range={null}
            className="space-y-1.5"
            placeholder={t("modal.emergencyNumberPlaceholder")}
          />
        </fieldset>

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
