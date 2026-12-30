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
import { NumberField } from "@/components/ui/number-field";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2, Settings } from "lucide-react";
import { l2tpService, L2TPCapabilities, L2TPRadiusSettings } from "@/lib/api/l2tp";
import { radiusSettingsProblem, type L2TPRadiusSettingsDraft } from "@/lib/api/l2tp-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { isSecretMaskProblem } from "@/lib/save-ops";
import { isFieldRange } from "@/lib/save-issue";

interface RadiusSettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: L2TPCapabilities;
  currentSettings: L2TPRadiusSettings;
}

/** Mounted with a fresh key on every open, so the fields start from the settings on screen. */
export function RadiusSettingsModal({ open, onOpenChange, onSuccess, capabilities, currentSettings }: RadiusSettingsModalProps) {
  const t = useTranslations("l2tp");
  const tc = useTranslations("common");
  const rangeLabels = {
    timeoutRange: t("timeout"),
    maxTryRange: t("radiusSettings.maxTry"),
    interimIntervalRange: t("radiusSettings.interimInterval"),
    interimJitterRange: t("radiusSettings.interimJitter"),
    acctTimeoutRange: t("radiusSettings.acctTimeout"),
    daePortRange: t("radiusSettings.daePort"),
  };
  // The DAE key loads as the mask: the mask keeps it, new text sets it.
  const [draft, setDraft] = useState<L2TPRadiusSettingsDraft>(() => ({
    source_address: currentSettings.source_address || "",
    timeout: currentSettings.timeout || "",
    max_try: currentSettings.max_try || "",
    nas_identifier: currentSettings.nas_identifier || "",
    nas_ip_address: currentSettings.nas_ip_address || "",
    preallocate_vif: currentSettings.preallocate_vif,
    accounting_interim_interval: currentSettings.accounting_interim_interval || "",
    acct_interim_jitter: currentSettings.acct_interim_jitter || "",
    acct_timeout: currentSettings.acct_timeout || "",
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

  const update = (patch: Partial<L2TPRadiusSettingsDraft>) => setDraft((current) => ({ ...current, ...patch }));

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const issue = radiusSettingsProblem(currentSettings, draft, capabilities.ranges);
    if (issue) {
      const { problem, params } = issue;
      setError(
        isSecretMaskProblem(problem) ? tc(problem, { field: t("radiusSettings.daeKey") })
          : problem === "multiplierRange" ? tc("decimalRangeError", { field: t("radiusSettings.multiplier"), ...params })
          : isFieldRange(rangeLabels, problem) ? tc("rangeError", { field: rangeLabels[problem], ...params })
          : t(`radiusSettings.${problem}`, params),
      );
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await l2tpService.updateRadiusSettings(currentSettings, draft);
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
  // (left by an older save), which the user may then clear.
  const dae = currentSettings.dynamic_author;
  const daeOff = !draft.dae_server.trim();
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
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="l2tp-radius-source">{tc("sourceAddress")}</Label>
              <Input
                id="l2tp-radius-source"
                value={draft.source_address}
                onChange={(e) => update({ source_address: e.target.value })}
                placeholder={t("examplePlaceholder", { example: "10.0.0.1" })}
              />
            </div>
            <NumberField
              id="l2tp-radius-timeout"
              label={t("timeout")}
              value={draft.timeout}
              onChange={(timeout) => update({ timeout })}
              range={capabilities.ranges.radius_timeout}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <NumberField
              id="l2tp-radius-max-try"
              label={t("radiusSettings.maxTry")}
              value={draft.max_try}
              onChange={(max_try) => update({ max_try })}
              range={capabilities.ranges.radius_max_try}
            />
            <div className="space-y-2">
              <Label htmlFor="l2tp-radius-nas-id">{t("radiusSettings.nasIdentifier")}</Label>
              <Input
                id="l2tp-radius-nas-id"
                value={draft.nas_identifier}
                onChange={(e) => update({ nas_identifier: e.target.value })}
                placeholder={t("examplePlaceholder", { example: "vyos-l2tp" })}
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="l2tp-radius-nas-ip">{t("radiusSettings.nasIpAddress")}</Label>
            <Input
              id="l2tp-radius-nas-ip"
              value={draft.nas_ip_address}
              onChange={(e) => update({ nas_ip_address: e.target.value })}
              placeholder={t("examplePlaceholder", { example: "10.0.0.1" })}
            />
          </div>
          <div className="flex items-center gap-2">
            <Checkbox
              id="l2tp-preallocate-vif"
              checked={draft.preallocate_vif}
              onCheckedChange={(v) => update({ preallocate_vif: !!v })}
            />
            <Label htmlFor="l2tp-preallocate-vif" className="cursor-pointer">{t("radiusSettings.preallocateVif")}</Label>
          </div>

          <Separator />
          <h4 className="text-sm font-medium">{t("radiusSettings.accounting")}</h4>
          <div className="grid grid-cols-3 gap-4">
            <NumberField
              id="l2tp-radius-interim"
              label={t("radiusSettings.interimInterval")}
              value={draft.accounting_interim_interval}
              onChange={(accounting_interim_interval) => update({ accounting_interim_interval })}
              range={capabilities.ranges.radius_acct_interim_interval}
            />
            <NumberField
              id="l2tp-radius-jitter"
              label={t("radiusSettings.interimJitter")}
              value={draft.acct_interim_jitter}
              onChange={(acct_interim_jitter) => update({ acct_interim_jitter })}
              range={capabilities.ranges.radius_acct_interim_jitter}
            />
            <NumberField
              id="l2tp-radius-acct-timeout"
              label={t("radiusSettings.acctTimeout")}
              value={draft.acct_timeout}
              onChange={(acct_timeout) => update({ acct_timeout })}
              range={capabilities.ranges.radius_acct_timeout}
            />
          </div>

          <Separator />
          <h4 className="text-sm font-medium">{t("radiusSettings.dae")}</h4>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="l2tp-dae-server">{t("radiusSettings.daeServer")}</Label>
              <Input
                id="l2tp-dae-server"
                value={draft.dae_server}
                onChange={(e) => update({ dae_server: e.target.value })}
                placeholder={t("examplePlaceholder", { example: "10.0.0.100" })}
              />
            </div>
            <NumberField
              id="l2tp-dae-port"
              label={t("radiusSettings.daePort")}
              value={draft.dae_port}
              onChange={(dae_port) => update({ dae_port })}
              range={capabilities.ranges.port}
              disabled={daePortLocked}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="l2tp-dae-key">{t("radiusSettings.daeKey")}</Label>
            <SecretInput
              id="l2tp-dae-key"
              value={draft.dae_key}
              onChange={(e) => update({ dae_key: e.target.value })}
              placeholder={t("radiusSettings.enterDaeKey")}
              disabled={daeKeyLocked}
            />
          </div>

          <Separator />
          <h4 className="text-sm font-medium">{t("radiusSettings.rateLimiting")}</h4>
          <div className="flex items-center gap-2">
            <Checkbox
              id="l2tp-rate-limit-enable"
              checked={draft.rate_limit_enable}
              onCheckedChange={(v) => update({ rate_limit_enable: !!v })}
            />
            <Label htmlFor="l2tp-rate-limit-enable" className="cursor-pointer">{t("radiusSettings.enableRateLimiting")}</Label>
          </div>
          <div className="grid grid-cols-3 gap-4">
            <div className="space-y-2">
              <Label htmlFor="l2tp-rate-attribute">{t("radiusSettings.attribute")}</Label>
              <Input
                id="l2tp-rate-attribute"
                value={draft.rate_limit_attribute}
                onChange={(e) => update({ rate_limit_attribute: e.target.value })}
                placeholder={t("examplePlaceholder", { example: "Filter-Id" })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="l2tp-rate-vendor">{t("radiusSettings.vendor")}</Label>
              <Input
                id="l2tp-rate-vendor"
                value={draft.rate_limit_vendor}
                onChange={(e) => update({ rate_limit_vendor: e.target.value })}
              />
            </div>
            <NumberField
              id="l2tp-rate-multiplier"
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
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>{tc("cancel")}</Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{tc("saving")}</> : tc("saveChanges")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
