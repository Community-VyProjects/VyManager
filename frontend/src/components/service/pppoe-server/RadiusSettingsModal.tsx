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
import { SecretInput } from "@/components/ui/secret-input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { NumberField } from "@/components/ui/number-field";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2, Settings } from "lucide-react";
import { pppoeServerService, PPPoECapabilities, PPPoERadiusSettings } from "@/lib/api/pppoe-server";
import { radiusSettingsProblem, type PPPoERadiusSettingsDraft } from "@/lib/api/pppoe-server-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { isSecretMaskProblem } from "@/lib/save-ops";
import { isFieldRange } from "@/lib/save-issue";

interface RadiusSettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  currentSettings: PPPoERadiusSettings;
  capabilities: PPPoECapabilities;
}

/** Mounted with a fresh key on every open, so the fields start from the settings on screen. */
export function RadiusSettingsModal({ open, onOpenChange, onSuccess, currentSettings, capabilities }: RadiusSettingsModalProps) {
  const t = useTranslations("pppoeServerSettings");
  const tc = useTranslations("common");
  const rangeLabels = {
    timeoutRange: t("timeout"),
    maxTryRange: t("radiusSettings.maxTry"),
    interimIntervalRange: t("radiusSettings.interimInterval"),
    interimJitterRange: t("radiusSettings.interimJitter"),
    acctTimeoutRange: t("radiusSettings.acctTimeout"),
    daePortRange: t("radiusSettings.daePort"),
  };
  // The optional DAE key loads as the mask: the mask keeps it, blank deletes it.
  const [draft, setDraft] = useState<PPPoERadiusSettingsDraft>(() => ({
    source_address: currentSettings.source_address || "",
    timeout: currentSettings.timeout || "",
    max_try: currentSettings.max_try || "",
    nas_identifier: currentSettings.nas_identifier || "",
    nas_ip_address: currentSettings.nas_ip_address || "",
    preallocate_vif: currentSettings.preallocate_vif,
    accounting_interim_interval: currentSettings.accounting_interim_interval || "",
    acct_interim_jitter: currentSettings.acct_interim_jitter || "",
    acct_timeout: currentSettings.acct_timeout || "",
    called_sid_format: currentSettings.called_sid_format || "",
    dae_server: currentSettings.dynamic_author.server || "",
    dae_port: currentSettings.dynamic_author.port || "",
    dae_key: currentSettings.dynamic_author.key || "",
    rate_limit_enable: currentSettings.rate_limit.enable,
    rate_limit_attribute: currentSettings.rate_limit.attribute || "",
    rate_limit_vendor: currentSettings.rate_limit.vendor || "",
    rate_limit_multiplier: currentSettings.rate_limit.multiplier || "",
  }));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<PPPoERadiusSettingsDraft>) => setDraft((current) => ({ ...current, ...patch }));

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const issue = radiusSettingsProblem(currentSettings, draft, capabilities.ranges);
    if (issue) {
      setError(isSecretMaskProblem(issue.problem)
        ? tc(issue.problem, { field: t("radiusSettings.daeKey") })
        : issue.problem === "multiplierRange" ? tc("decimalRangeError", { field: t("radiusSettings.multiplier"), ...issue.params })
          : isFieldRange(rangeLabels, issue.problem) ? tc("rangeError", { field: rangeLabels[issue.problem], ...issue.params })
          : t(`radiusSettings.${issue.problem}`, issue.params));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await pppoeServerService.updateRadiusSettings(currentSettings, draft);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("radiusSettings.updateFailed")));
    } finally {
      setLoading(false);
    }
  };

  // The DAE port and key only serve a DAE server: clearing the server removes all three, so
  // without one their fields stay disabled, unless a value is stored there without a server
  // (left by a server-only delete), which the user may then clear.
  const daeOff = !draft.dae_server.trim();
  const dae = currentSettings.dynamic_author;
  const daePortLocked = daeOff && (!!dae.server || !dae.port);
  const daeKeyLocked = daeOff && (!!dae.server || !dae.key);

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Settings className="h-5 w-5 text-primary" />
            {t("radiusSettings.title")}
          </DialogTitle>
          <DialogDescription>{t("radiusSettings.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={loading} className="space-y-4">
          <h4 className="text-sm font-medium">{t("radiusSettings.general")}</h4>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="pppoe-radius-source">{tc("sourceAddress")}</Label>
              <Input
                id="pppoe-radius-source"
                value={draft.source_address}
                onChange={(e) => update({ source_address: e.target.value })}
                placeholder={t("examplePlaceholder", { example: "10.0.0.1" })}
              />
            </div>
            <NumberField
              id="pppoe-radius-timeout"
              label={t("timeout")}
              value={draft.timeout}
              onChange={(timeout) => update({ timeout })}
              range={capabilities.ranges.radius_timeout}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <NumberField
              id="pppoe-radius-max-try"
              label={t("radiusSettings.maxTry")}
              value={draft.max_try}
              onChange={(max_try) => update({ max_try })}
              range={capabilities.ranges.radius_max_try}
            />
            <div className="space-y-2">
              <Label htmlFor="pppoe-radius-nas-id">{t("radiusSettings.nasIdentifier")}</Label>
              <Input
                id="pppoe-radius-nas-id"
                value={draft.nas_identifier}
                onChange={(e) => update({ nas_identifier: e.target.value })}
                placeholder={t("examplePlaceholder", { example: "vyos-pppoe" })}
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="pppoe-radius-nas-ip">{t("radiusSettings.nasIpAddress")}</Label>
            <Input
              id="pppoe-radius-nas-ip"
              value={draft.nas_ip_address}
              onChange={(e) => update({ nas_ip_address: e.target.value })}
              placeholder={t("examplePlaceholder", { example: "10.0.0.1" })}
            />
          </div>
          <div className="flex items-center gap-2">
            <Checkbox
              id="preallocate-vif"
              checked={draft.preallocate_vif}
              onCheckedChange={(v) => update({ preallocate_vif: !!v })}
            />
            <Label htmlFor="preallocate-vif" className="cursor-pointer">{t("radiusSettings.preallocateVif")}</Label>
          </div>

          <Separator />
          <h4 className="text-sm font-medium">{t("radiusSettings.accounting")}</h4>
          <div className="grid grid-cols-3 gap-4">
            <NumberField
              id="pppoe-radius-interim"
              label={t("radiusSettings.interimInterval")}
              value={draft.accounting_interim_interval}
              onChange={(accounting_interim_interval) => update({ accounting_interim_interval })}
              range={capabilities.ranges.radius_acct_interim_interval}
            />
            <NumberField
              id="pppoe-radius-jitter"
              label={t("radiusSettings.interimJitter")}
              value={draft.acct_interim_jitter}
              onChange={(acct_interim_jitter) => update({ acct_interim_jitter })}
              range={capabilities.ranges.radius_acct_interim_jitter}
            />
            <NumberField
              id="pppoe-radius-acct-timeout"
              label={t("radiusSettings.acctTimeout")}
              value={draft.acct_timeout}
              onChange={(acct_timeout) => update({ acct_timeout })}
              range={capabilities.ranges.radius_acct_timeout}
            />
          </div>

          <Separator />
          <h4 className="text-sm font-medium">{t("radiusSettings.calledStation")}</h4>
          <div className="space-y-2">
            <Label htmlFor="pppoe-radius-called-sid">{t("radiusSettings.calledSidFormat")}</Label>
            <NamedListSelect
              id="pppoe-radius-called-sid"
              value={draft.called_sid_format}
              names={capabilities.values.called_sid_formats}
              onValueChange={(called_sid_format) => update({ called_sid_format })}
              noneLabel={tc("default")}
              disabled={loading}
            />
          </div>

          <Separator />
          <h4 className="text-sm font-medium">{t("radiusSettings.dynamicAuthorization")}</h4>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="pppoe-dae-server">{t("radiusSettings.daeServer")}</Label>
              <Input
                id="pppoe-dae-server"
                value={draft.dae_server}
                onChange={(e) => update({ dae_server: e.target.value })}
                placeholder={t("examplePlaceholder", { example: "10.0.0.100" })}
              />
            </div>
            <NumberField
              id="pppoe-dae-port"
              label={t("radiusSettings.daePort")}
              value={draft.dae_port}
              onChange={(dae_port) => update({ dae_port })}
              range={capabilities.ranges.port}
              disabled={daePortLocked}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="pppoe-dae-key">{t("radiusSettings.daeKey")}</Label>
            <SecretInput
              id="pppoe-dae-key"
              value={draft.dae_key}
              onChange={(e) => update({ dae_key: e.target.value })}
              placeholder={t("radiusSettings.daeKeyEnter")}
              disabled={daeKeyLocked}
            />
          </div>

          <Separator />
          <h4 className="text-sm font-medium">{t("radiusSettings.rateLimiting")}</h4>
          <div className="flex items-center gap-2">
            <Checkbox
              id="rate-limit-enable"
              checked={draft.rate_limit_enable}
              onCheckedChange={(v) => update({ rate_limit_enable: !!v })}
            />
            <Label htmlFor="rate-limit-enable" className="cursor-pointer">{t("radiusSettings.enableRateLimiting")}</Label>
          </div>
          <div className="grid grid-cols-3 gap-4">
            <div className="space-y-2">
              <Label htmlFor="pppoe-rate-attribute">{t("radiusSettings.attribute")}</Label>
              <Input
                id="pppoe-rate-attribute"
                value={draft.rate_limit_attribute}
                onChange={(e) => update({ rate_limit_attribute: e.target.value })}
                placeholder={t("examplePlaceholder", { example: "Filter-Id" })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="pppoe-rate-vendor">{t("radiusSettings.vendor")}</Label>
              <Input
                id="pppoe-rate-vendor"
                value={draft.rate_limit_vendor}
                onChange={(e) => update({ rate_limit_vendor: e.target.value })}
              />
            </div>
            <NumberField
              id="pppoe-rate-multiplier"
              label={t("radiusSettings.multiplier")}
              value={draft.rate_limit_multiplier}
              onChange={(rate_limit_multiplier) => update({ rate_limit_multiplier })}
              range={capabilities.ranges.radius_rate_limit_multiplier}
              decimal
            />
          </div>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{tc("saving")}</> : tc("saveChanges")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
