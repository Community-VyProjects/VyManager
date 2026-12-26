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
import { VrfSelect } from "@/components/ui/vrf-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { canonicalPrefix } from "@/lib/validators/ip-address";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { Loader2, X } from "lucide-react";
import { ntpService, type NTPCapabilities, type NTPConfig } from "@/lib/api/ntp";
import {
  ntpRange,
  ntpSettingsProblem,
  settingsDraftFromConfig,
  type NTPSettingsDraft,
  type NTPSettingsProblem,
} from "@/lib/api/ntp-save-ops";
import { thrownMessage } from "@/lib/api-error";
import { ALL_INTERFACES, useLeapSecondLabels, useTimestampLabels } from "./ntp-form";
import { listEditor, withPendingValue } from "@/lib/multi-value-pending";

interface NTPGlobalSettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: NTPConfig;
  capabilities: NTPCapabilities;
  onSuccess: () => void;
}

export function NTPGlobalSettingsModal({
  open,
  onOpenChange,
  config,
  capabilities,
  onSuccess,
}: NTPGlobalSettingsModalProps) {
  const t = useTranslations("ntp");
  const tc = useTranslations("common");
  const leapSecondLabels = useLeapSecondLabels();
  const timestampLabels = useTimestampLabels();
  const [draft, setDraft] = useState<NTPSettingsDraft>(() => settingsDraftFromConfig(config));
  // Add-box text typed but not added; saved too.
  const [listenDraft, setListenDraft] = useState("");
  const [allowDraft, setAllowDraft] = useState("");
  const [sourceDraft, setSourceDraft] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editList = listEditor(() => setError(null));

  const features = capabilities.features;
  const stratumRange = ntpRange(capabilities, "local_stratum");
  const portRange = ntpRange(capabilities, "ptp_port");
  const showTimestamp = features.timestamp.supported;
  const listedTimestamp = new Set(draft.timestampInterfaces.map((row) => row.interface));

  const update = (patch: Partial<NTPSettingsDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && submitting) return;
    onOpenChange(next);
  };

  const problemMessage = (problem: NTPSettingsProblem): string => {
    switch (problem.key) {
      case "range":
        return tc("rangeError", {
          field: problem.field === "localStratum" ? t("field.localStratum") : t("field.ptpPort"),
          min: problem.values.min,
          max: problem.values.max,
        });
      case "ptpInUse":
        return t("settings.ptpInUse", { servers: problem.servers.join(t("listSeparator")) });
      default:
        return t(`settings.${problem.key}`, problem.values);
    }
  };

  const handleSubmit = async () => {
    const next: NTPSettingsDraft = {
      ...draft,
      listenAddresses: withPendingValue(draft.listenAddresses, listenDraft, canonicalPrefix),
      allowClients: withPendingValue(draft.allowClients, allowDraft, canonicalPrefix),
      sourceAddresses: features.source_address.supported
        ? withPendingValue(draft.sourceAddresses, sourceDraft, canonicalPrefix)
        : draft.sourceAddresses,
    };
    const problem = ntpSettingsProblem(config, next, capabilities);
    if (problem) {
      setError(problemMessage(problem));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await ntpService.updateGlobalSettings(config, next, capabilities);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(thrownMessage(err, tc("saveFailed")));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("settings.title")}</DialogTitle>
          <DialogDescription>{t("settings.description")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-6 py-1">
          <MultiValueInput
            id="ntp-listen-address"
            label={t("field.listenAddresses")}
            placeholder={t("settings.addressPlaceholder")}
            values={draft.listenAddresses}
            onChange={(listenAddresses) => update({ listenAddresses })}
            draft={listenDraft}
            onDraftChange={editList(setListenDraft)}
            compareKey={canonicalPrefix}
          />

          <MultiValueInput
            id="ntp-allow-client"
            label={t("field.allowClients")}
            placeholder={t("settings.allowClientsPlaceholder")}
            values={draft.allowClients}
            onChange={(allowClients) => update({ allowClients })}
            draft={allowDraft}
            onDraftChange={editList(setAllowDraft)}
            compareKey={canonicalPrefix}
          />

          <Separator />

          <div className="space-y-1.5">
            <Label htmlFor="ntp-interface">{t("field.interface")}</Label>
            <InterfaceSelect
              id="ntp-interface"
              value={draft.interface}
              onValueChange={(value) => update({ interface: value })}
              noneOption={{ label: t("content.allInterfaces"), value: "" }}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ntp-leap-second">{t("field.leapSecond")}</Label>
            <NamedListSelect
              id="ntp-leap-second"
              value={draft.leapSecond}
              names={features.leap_second.values}
              onValueChange={(leapSecond) => update({ leapSecond })}
              noneLabel={t("defaultValue", {
                value: leapSecondLabels[features.leap_second.default] ?? features.leap_second.default,
              })}
              labels={leapSecondLabels}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ntp-vrf">{tc("vrf")}</Label>
            <VrfSelect
              id="ntp-vrf"
              noneLabel={t("settings.vrfPlaceholder")}
              value={draft.vrf}
              onValueChange={(vrf) => update({ vrf })}
              extraOptions={[{ label: tc("default"), value: "default" }]}
            />
          </div>

          {stratumRange && (
            <div className="space-y-1.5">
              <Label htmlFor="ntp-local-stratum">{t("field.localStratum")}</Label>
              <Input
                id="ntp-local-stratum"
                inputMode="numeric"
                className="font-mono"
                placeholder={tc("rangePlaceholder", { min: stratumRange.min, max: stratumRange.max })}
                value={draft.localStratum}
                onChange={(e) => update({ localStratum: e.target.value })}
              />
            </div>
          )}

          {features.ptp.supported && (
            <>
              <Separator />
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  <Checkbox
                    id="ntp-ptp"
                    checked={draft.ptp}
                    onCheckedChange={(checked) => update({ ptp: checked === true })}
                  />
                  <Label htmlFor="ntp-ptp" className="cursor-pointer">
                    {t("field.ptp")}
                  </Label>
                </div>
                {portRange && (
                  <div className="space-y-1.5">
                    <Label htmlFor="ntp-ptp-port">{t("field.ptpPort")}</Label>
                    <Input
                      id="ntp-ptp-port"
                      inputMode="numeric"
                      className="font-mono"
                      placeholder={tc("rangePlaceholder", { min: portRange.min, max: portRange.max })}
                      value={draft.ptpPort}
                      disabled={!draft.ptp}
                      onChange={(e) => update({ ptpPort: e.target.value })}
                    />
                  </div>
                )}
              </div>
            </>
          )}

          {(features.source_address.supported || features.source_interface.supported) && <Separator />}

          {features.source_address.supported && (
            <MultiValueInput
              id="ntp-source-address"
              label={t("field.sourceAddresses")}
              placeholder={t("settings.addressPlaceholder")}
              values={draft.sourceAddresses}
              onChange={(sourceAddresses) => update({ sourceAddresses })}
              draft={sourceDraft}
              onDraftChange={editList(setSourceDraft)}
              compareKey={canonicalPrefix}
            />
          )}

          {features.source_interface.supported && (
            <div className="space-y-1.5">
              <Label htmlFor="ntp-source-interface">{tc("sourceInterface")}</Label>
              <InterfaceSelect
                id="ntp-source-interface"
                value={draft.sourceInterface}
                onValueChange={(sourceInterface) => update({ sourceInterface })}
                noneOption={{ label: tc("none"), value: "" }}
              />
            </div>
          )}

          {showTimestamp && (
            <>
              <Separator />
              <div className="space-y-2">
                <Label htmlFor="ntp-timestamp-add">{t("field.timestampInterfaces")}</Label>
                {draft.timestampInterfaces.map((row, index) => (
                  <div key={row.interface} className="flex items-center gap-2">
                    <span
                      className="font-mono text-sm w-28 truncate"
                      title={timestampLabels.interface(row.interface)}
                    >
                      {timestampLabels.interface(row.interface)}
                    </span>
                    <Label htmlFor={`ntp-timestamp-filter-${index}`} className="sr-only">
                      {t("settings.receiveFilterFor", { name: timestampLabels.interface(row.interface) })}
                    </Label>
                    <div className="flex-1">
                      <NamedListSelect
                        id={`ntp-timestamp-filter-${index}`}
                        value={row.receiveFilter}
                        names={features.timestamp.values}
                        labels={timestampLabels.labels}
                        noneLabel={tc("default")}
                        onValueChange={(receiveFilter) =>
                          update({
                            timestampInterfaces: draft.timestampInterfaces.map((r) =>
                              r.interface === row.interface ? { ...r, receiveFilter } : r,
                            ),
                          })
                        }
                      />
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 shrink-0"
                      aria-label={tc("removeValue", { value: timestampLabels.interface(row.interface) })}
                      onClick={() =>
                        update({
                          timestampInterfaces: draft.timestampInterfaces.filter(
                            (r) => r.interface !== row.interface,
                          ),
                        })
                      }
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
                <InterfaceSelect
                  id="ntp-timestamp-add"
                  value=""
                  placeholder={tc("addInterface")}
                  filter={(iface) => !listedTimestamp.has(iface.name)}
                  extraOptions={
                    listedTimestamp.has(ALL_INTERFACES)
                      ? undefined
                      : [{ label: timestampLabels.interface(ALL_INTERFACES), value: ALL_INTERFACES }]
                  }
                  onValueChange={(name) => {
                    if (!name || listedTimestamp.has(name)) return;
                    update({
                      timestampInterfaces: [...draft.timestampInterfaces, { interface: name, receiveFilter: "" }],
                    });
                  }}
                />
              </div>
            </>
          )}
        </div>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={submitting}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {tc("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
