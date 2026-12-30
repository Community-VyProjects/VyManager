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
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { NumberField } from "@/components/ui/number-field";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2 } from "lucide-react";
import { caughtMessage } from "@/lib/api-error";
import { listedNames } from "@/lib/named-list-select-options";
import {
  consoleServerService,
  type ConsoleDevice,
  type ConsoleServerCapabilities,
  type ConsoleServerValueFeature,
} from "@/lib/api/console-server";
import {
  deviceDraftFrom,
  deviceProblem,
  deviceValuesFrom,
  normalizeDeviceDraft,
  type ConsoleDeviceDraft,
} from "@/lib/api/console-server-save-ops";
import { isDescriptionProblem } from "@/lib/validators/description";
import type { NumberRange } from "@/lib/validators/number-range";

interface ConsoleServerModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The device edited, or null to add one. */
  device: ConsoleDevice | null;
  devices: ConsoleDevice[];
  capabilities: ConsoleServerCapabilities;
  portRange: NumberRange;
  onSuccess: () => void;
}

export function ConsoleServerModal({
  open,
  onOpenChange,
  device,
  devices,
  capabilities,
  portRange,
  onSuccess,
}: ConsoleServerModalProps) {
  const t = useTranslations("consoleServer");
  const tc = useTranslations("common");
  const isEditing = device !== null;

  const [draft, setDraft] = useState<ConsoleDeviceDraft>(() => deviceDraftFrom(device));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<ConsoleDeviceDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    const others = devices.filter((item) => item.name !== device?.name);
    const problem = deviceProblem(draft, others, !isEditing, portRange);
    if (problem) {
      setError(
        isDescriptionProblem(problem.key) ? tc(problem.key, problem.values)
          : problem.key === "sshPortRange" ? tc("rangeError", { field: t("modal.sshPort"), ...problem.values })
          : t(`modal.${problem.key}`, problem.values),
      );
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await consoleServerService.saveDevice(device ? deviceValuesFrom(device) : null, normalizeDeviceDraft(draft));
      onSuccess();
      onOpenChange(false);
    } catch (err: unknown) {
      setError(caughtMessage(err, tc("saveFailed")));
    } finally {
      setSaving(false);
    }
  };

  /** The unset item names the value the device uses without the leaf. */
  const defaultLabel = (feature: ConsoleServerValueFeature | undefined) =>
    feature?.default ? tc("defaultPlaceholder", { value: feature.default }) : tc("notSet");

  const { speed, data_bits: dataBits, parity, stop_bits: stopBits } = capabilities.features;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEditing ? t("modal.editTitle") : t("modal.addTitle")}</DialogTitle>
          <DialogDescription>{t("modal.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={saving} className="space-y-6 py-2 min-w-0">
          <div className="space-y-4">
            <p className="text-sm font-medium">{t("modal.deviceIdentity")}</p>

            <div className="space-y-1.5">
              <Label htmlFor="device-name" className="text-xs">
                {t("modal.deviceName")}
              </Label>
              <Input
                id="device-name"
                placeholder={t("modal.deviceNamePlaceholder")}
                value={draft.name}
                onChange={(e) => update({ name: e.target.value })}
                disabled={isEditing}
                className="font-mono"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="device-alias" className="text-xs">
                {t("modal.alias")}
              </Label>
              <Input
                id="device-alias"
                placeholder={t("modal.aliasPlaceholder")}
                value={draft.alias}
                onChange={(e) => update({ alias: e.target.value })}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="device-description" className="text-xs">
                {tc("description")}
              </Label>
              <Input
                id="device-description"
                placeholder={t("modal.descriptionPlaceholder")}
                value={draft.description}
                onChange={(e) => update({ description: e.target.value })}
              />
            </div>
          </div>

          <Separator />

          <div className="space-y-4">
            <p className="text-sm font-medium">{t("modal.serialParameters")}</p>

            <div className="space-y-1.5">
              <Label htmlFor="device-speed" className="text-xs">
                {t("modal.speed")}
              </Label>
              {/* Verify requires speed, so this pick has no unset item. */}
              <Select value={draft.speed} onValueChange={(value) => update({ speed: value })} disabled={saving}>
                <SelectTrigger id="device-speed">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {listedNames(speed?.options || [], draft.speed).map((value) => (
                    <SelectItem key={value} value={value} className="font-mono">
                      {value}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="device-data-bits" className="text-xs">
                  {t("modal.dataBits")}
                </Label>
                <NamedListSelect
                  id="device-data-bits"
                  value={draft.dataBits}
                  names={dataBits?.options || []}
                  noneLabel={defaultLabel(dataBits)}
                  onValueChange={(value) => update({ dataBits: value })}
                  disabled={saving}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="device-parity" className="text-xs">
                  {t("modal.parity")}
                </Label>
                <NamedListSelect
                  id="device-parity"
                  value={draft.parity}
                  names={parity?.options || []}
                  noneLabel={defaultLabel(parity)}
                  onValueChange={(value) => update({ parity: value })}
                  disabled={saving}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="device-stop-bits" className="text-xs">
                  {t("modal.stopBits")}
                </Label>
                <NamedListSelect
                  id="device-stop-bits"
                  value={draft.stopBits}
                  names={stopBits?.options || []}
                  noneLabel={defaultLabel(stopBits)}
                  onValueChange={(value) => update({ stopBits: value })}
                  disabled={saving}
                />
              </div>
            </div>
          </div>

          <Separator />

          <div className="space-y-4">
            <p className="text-sm font-medium">{t("modal.remoteAccess")}</p>

            <NumberField
              id="ssh-port"
              className="space-y-1.5"
              labelClassName="text-xs"
              label={t("modal.sshPort")}
              range={portRange}
              value={draft.sshPort}
              onChange={(value) => update({ sshPort: value })}
              mono
            />
          </div>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {isEditing ? tc("saveChanges") : t("content.addDevice")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
