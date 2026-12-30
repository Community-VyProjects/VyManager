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
import { ipoeServerService, IPoECapabilities, IPoERadiusSettings } from "@/lib/api/ipoe-server";
import { radiusSettingsProblem, type IPoERadiusSettingsDraft } from "@/lib/api/ipoe-server-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { isSecretMaskProblem } from "@/lib/save-ops";
import { isFieldRange } from "@/lib/save-issue";

interface RadiusSettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  capabilities: IPoECapabilities;
  currentSettings: IPoERadiusSettings;
}

/** Mounted with a fresh key on every open, so the fields start from the settings on screen. */
export function RadiusSettingsModal({ open, onOpenChange, onSuccess, capabilities, currentSettings }: RadiusSettingsModalProps) {
  const t = useTranslations("ipoeServer");
  const tc = useTranslations("common");
  const rangeLabels = {
    timeoutRange: t("radiusSettingsModal.timeout"),
    maxTryRange: t("radiusSettingsModal.maxTry"),
    interimIntervalRange: t("radiusSettingsModal.interimInterval"),
    interimJitterRange: t("radiusSettingsModal.interimJitter"),
    acctTimeoutRange: t("radiusSettingsModal.acctTimeout"),
    daePortRange: t("radiusSettingsModal.daePort"),
  };

  const [sourceAddress, setSourceAddress] = useState(currentSettings.source_address || "");
  const [radiusTimeout, setRadiusTimeout] = useState(currentSettings.timeout || "");
  const [maxTry, setMaxTry] = useState(currentSettings.max_try || "");
  const [nasIdentifier, setNasIdentifier] = useState(currentSettings.nas_identifier || "");
  const [nasIpAddress, setNasIpAddress] = useState(currentSettings.nas_ip_address || "");
  const [preallocateVif, setPreallocateVif] = useState(currentSettings.preallocate_vif || false);
  const [acctInterval, setAcctInterval] = useState(currentSettings.accounting_interim_interval || "");
  const [acctJitter, setAcctJitter] = useState(currentSettings.acct_interim_jitter || "");
  const [acctTimeout, setAcctTimeout] = useState(currentSettings.acct_timeout || "");
  const [daeServer, setDaeServer] = useState(currentSettings.dynamic_author?.server || "");
  const [daePort, setDaePort] = useState(currentSettings.dynamic_author?.port || "");
  // Blank keeps the stored key; the loaded mask is never put in the field.
  const [daeKey, setDaeKey] = useState("");
  const [rateLimitEnable, setRateLimitEnable] = useState(currentSettings.rate_limit?.enable || false);
  const [rateLimitAttribute, setRateLimitAttribute] = useState(currentSettings.rate_limit?.attribute || "");
  const [rateLimitVendor, setRateLimitVendor] = useState(currentSettings.rate_limit?.vendor || "");
  const [rateLimitMultiplier, setRateLimitMultiplier] = useState(currentSettings.rate_limit?.multiplier || "");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const draft: IPoERadiusSettingsDraft = {
      source_address: sourceAddress,
      timeout: radiusTimeout,
      max_try: maxTry,
      nas_identifier: nasIdentifier,
      nas_ip_address: nasIpAddress,
      preallocate_vif: preallocateVif,
      accounting_interim_interval: acctInterval,
      acct_interim_jitter: acctJitter,
      acct_timeout: acctTimeout,
      dae_server: daeServer,
      dae_port: daePort,
      dae_key: daeKey,
      rate_limit_enable: rateLimitEnable,
      rate_limit_attribute: rateLimitAttribute,
      rate_limit_vendor: rateLimitVendor,
      rate_limit_multiplier: rateLimitMultiplier,
    };
    const issue = radiusSettingsProblem(currentSettings, draft, capabilities.ranges);
    if (issue) {
      setError(isSecretMaskProblem(issue.problem)
        ? tc(issue.problem, { field: t("radiusSettingsModal.daeKey") })
        : issue.problem === "multiplierRange" ? tc("decimalRangeError", { field: t("radiusSettingsModal.multiplier"), ...issue.params })
          : isFieldRange(rangeLabels, issue.problem) ? tc("rangeError", { field: rangeLabels[issue.problem], ...issue.params })
          : t(`radiusSettingsModal.${issue.problem}`, issue.params));
      return;
    }

    setLoading(true);
    setError(null);
    try {
      await ipoeServerService.updateRadiusSettings(currentSettings, draft);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("radiusSettingsModal.updateFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Settings className="h-5 w-5 text-primary" />
            {t("radiusSettingsModal.title")}
          </DialogTitle>
          <DialogDescription>{t("radiusSettingsModal.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={loading} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="ipoe-radius-source-address">{tc("sourceAddress")}</Label>
              <Input
                id="ipoe-radius-source-address"
                value={sourceAddress}
                onChange={(e) => setSourceAddress(e.target.value)}
                placeholder={t("examplePlaceholder", { example: "10.0.0.1" })}
              />
            </div>
            <NumberField
              id="ipoe-radius-timeout"
              label={t("radiusSettingsModal.timeout")}
              value={radiusTimeout}
              onChange={setRadiusTimeout}
              range={capabilities.ranges.radius_timeout}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <NumberField
              id="ipoe-radius-max-try"
              label={t("radiusSettingsModal.maxTry")}
              value={maxTry}
              onChange={setMaxTry}
              range={capabilities.ranges.radius_max_try}
            />
            <div className="space-y-2">
              <Label htmlFor="ipoe-radius-nas-identifier">{t("radiusSettingsModal.nasIdentifier")}</Label>
              <Input
                id="ipoe-radius-nas-identifier"
                value={nasIdentifier}
                onChange={(e) => setNasIdentifier(e.target.value)}
                placeholder={t("examplePlaceholder", { example: "vyos-ipoe" })}
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="ipoe-radius-nas-ip">{t("radiusSettingsModal.nasIpAddress")}</Label>
            <Input
              id="ipoe-radius-nas-ip"
              value={nasIpAddress}
              onChange={(e) => setNasIpAddress(e.target.value)}
              placeholder={t("examplePlaceholder", { example: "10.0.0.1" })}
            />
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id="ipoe-radius-preallocate-vif" checked={preallocateVif} onCheckedChange={(v) => setPreallocateVif(!!v)} />
            <Label htmlFor="ipoe-radius-preallocate-vif" className="cursor-pointer">{t("radiusSettingsModal.preallocateVif")}</Label>
          </div>

          <Separator />
          <h4 className="text-sm font-medium">{t("radiusSettingsModal.accounting")}</h4>
          <div className="grid grid-cols-3 gap-4">
            <NumberField
              id="ipoe-radius-interim-interval"
              label={t("radiusSettingsModal.interimInterval")}
              value={acctInterval}
              onChange={setAcctInterval}
              range={capabilities.ranges.radius_acct_interim_interval}
            />
            <NumberField
              id="ipoe-radius-interim-jitter"
              label={t("radiusSettingsModal.interimJitter")}
              value={acctJitter}
              onChange={setAcctJitter}
              range={capabilities.ranges.radius_acct_interim_jitter}
            />
            <NumberField
              id="ipoe-radius-acct-timeout"
              label={t("radiusSettingsModal.acctTimeout")}
              value={acctTimeout}
              onChange={setAcctTimeout}
              range={capabilities.ranges.radius_acct_timeout}
            />
          </div>

          <Separator />
          <h4 className="text-sm font-medium">{t("radiusSettingsModal.dynamicAuthorization")}</h4>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="ipoe-radius-dae-server">{t("radiusSettingsModal.daeServer")}</Label>
              <Input
                id="ipoe-radius-dae-server"
                value={daeServer}
                onChange={(e) => setDaeServer(e.target.value)}
                placeholder={t("examplePlaceholder", { example: "10.0.0.100" })}
              />
            </div>
            <NumberField
              id="ipoe-radius-dae-port"
              label={t("radiusSettingsModal.daePort")}
              value={daePort}
              onChange={setDaePort}
              range={capabilities.ranges.port}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="ipoe-radius-dae-key">{t("radiusSettingsModal.daeKey")}</Label>
            <SecretInput
              id="ipoe-radius-dae-key"
              value={daeKey}
              onChange={(e) => setDaeKey(e.target.value)}
              placeholder={currentSettings.dynamic_author?.key && daeServer.trim() ? t("leaveBlankToKeep") : t("radiusSettingsModal.daeKeyEnter")}
            />
          </div>

          <Separator />
          <h4 className="text-sm font-medium">{t("radiusSettingsModal.rateLimiting")}</h4>
          <div className="flex items-center gap-2">
            <Checkbox id="ipoe-radius-rate-limit-enable" checked={rateLimitEnable} onCheckedChange={(v) => setRateLimitEnable(!!v)} />
            <Label htmlFor="ipoe-radius-rate-limit-enable" className="cursor-pointer">{t("radiusSettingsModal.enableRateLimiting")}</Label>
          </div>
          <div className="grid grid-cols-3 gap-4">
            <div className="space-y-2">
              <Label htmlFor="ipoe-radius-rate-limit-attribute">{t("radiusSettingsModal.attribute")}</Label>
              <Input
                id="ipoe-radius-rate-limit-attribute"
                value={rateLimitAttribute}
                onChange={(e) => setRateLimitAttribute(e.target.value)}
                placeholder={t("examplePlaceholder", { example: "Filter-Id" })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ipoe-radius-rate-limit-vendor">{t("radiusSettingsModal.vendor")}</Label>
              <Input
                id="ipoe-radius-rate-limit-vendor"
                value={rateLimitVendor}
                onChange={(e) => setRateLimitVendor(e.target.value)}
              />
            </div>
            <NumberField
              id="ipoe-radius-rate-limit-multiplier"
              label={t("radiusSettingsModal.multiplier")}
              value={rateLimitMultiplier}
              onChange={setRateLimitMultiplier}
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
