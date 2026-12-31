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
import { l2tpService, L2TPConfigResponse, L2TPCapabilities } from "@/lib/api/l2tp";
import { advancedProblem, type L2TPAdvancedDraft } from "@/lib/api/l2tp-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { isSecretMaskProblem } from "@/lib/save-ops";

interface AdvancedSettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  config: L2TPConfigResponse;
  capabilities: L2TPCapabilities;
}

type LogLevelKey =
  | "advanced.logLevel0"
  | "advanced.logLevel1"
  | "advanced.logLevel2"
  | "advanced.logLevel3"
  | "advanced.logLevel4"
  | "advanced.logLevel5";

/** Labels for the `log level` values (0-5); the page's advanced card reads the same map. */
export function logLevelLabels(t: (key: LogLevelKey) => string): Record<string, string> {
  return {
    "0": t("advanced.logLevel0"),
    "1": t("advanced.logLevel1"),
    "2": t("advanced.logLevel2"),
    "3": t("advanced.logLevel3"),
    "4": t("advanced.logLevel4"),
    "5": t("advanced.logLevel5"),
  };
}

/** Mounted with a fresh key on every open, so the fields start from the config on screen. */
export function AdvancedSettingsModal({ open, onOpenChange, onSuccess, config, capabilities }: AdvancedSettingsModalProps) {
  const t = useTranslations("l2tp");
  const tc = useTranslations("common");
  // The optional LNS secret loads as the mask: the mask keeps it, blank deletes it.
  const [draft, setDraft] = useState<L2TPAdvancedDraft>(() => ({
    lns_host_name: config.lns.host_name || "",
    lns_shared_secret: config.lns.shared_secret || "",
    log_level: config.log.level || "",
    limits_enabled: config.limits.enabled,
    limits_burst: config.limits.burst || "",
    limits_connection_limit: config.limits.connection_limit || "",
    limits_timeout: config.limits.timeout || "",
    shaper_enabled: config.shaper.enabled,
    shaper_fwmark: config.shaper.fwmark || "",
    snmp_enabled: config.snmp.enabled,
    snmp_master_agent: config.snmp.master_agent,
    scripts_enabled: config.extended_scripts.enabled,
    scripts_on_change: config.extended_scripts.on_change || "",
    scripts_on_down: config.extended_scripts.on_down || "",
    scripts_on_pre_up: config.extended_scripts.on_pre_up || "",
    scripts_on_up: config.extended_scripts.on_up || "",
  }));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const logLabels = logLevelLabels(t);
  const update = (patch: Partial<L2TPAdvancedDraft>) => setDraft((current) => ({ ...current, ...patch }));

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const issue = advancedProblem(config, draft, capabilities.ranges);
    if (issue) {
      const { problem, params } = issue;
      setError(
        isSecretMaskProblem(problem) ? tc(problem, { field: t("advanced.sharedSecret") })
          : problem === "fwmarkRange" ? tc("rangeError", { field: t("advanced.fwmark"), ...params })
          : t(`advanced.${problem}`, params),
      );
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await l2tpService.updateAdvancedSettings(config, draft);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("advanced.updateFailed")));
    } finally {
      setLoading(false);
    }
  };

  const scriptExample = (event: string) => t("examplePlaceholder", { example: `/config/scripts/${event}.sh` });

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Settings className="h-5 w-5 text-primary" />
            {t("advanced.title")}
          </DialogTitle>
          <DialogDescription>{t("advanced.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={loading} className="space-y-4">
          <h4 className="text-sm font-medium">{t("advanced.lnsSettings")}</h4>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="l2tp-lns-host">{t("advanced.hostName")}</Label>
              <Input
                id="l2tp-lns-host"
                value={draft.lns_host_name}
                onChange={(e) => update({ lns_host_name: e.target.value })}
                placeholder={t("examplePlaceholder", { example: "l2tp-server" })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="l2tp-lns-secret">{t("advanced.sharedSecret")}</Label>
              <SecretInput
                id="l2tp-lns-secret"
                value={draft.lns_shared_secret}
                onChange={(e) => update({ lns_shared_secret: e.target.value })}
              />
            </div>
          </div>

          <Separator />
          <div className="space-y-2">
            <Label htmlFor="l2tp-log-level">{t("advanced.logLevel")}</Label>
            <NamedListSelect
              id="l2tp-log-level"
              value={draft.log_level}
              names={capabilities.values.log_levels}
              labels={logLabels}
              noneLabel={tc("default")}
              onValueChange={(log_level) => update({ log_level })}
              disabled={loading}
            />
          </div>

          <Separator />
          <div className="flex items-center gap-2">
            <Checkbox id="l2tp-limits" checked={draft.limits_enabled} onCheckedChange={(v) => update({ limits_enabled: !!v })} />
            <Label htmlFor="l2tp-limits" className="cursor-pointer font-medium">{t("advanced.connectionLimits")}</Label>
          </div>
          <div className="grid grid-cols-3 gap-4">
            <div className="space-y-2">
              <Label htmlFor="l2tp-limits-burst">{t("advanced.burst")}</Label>
              <Input
                id="l2tp-limits-burst"
                value={draft.limits_burst}
                onChange={(e) => update({ limits_burst: e.target.value })}
                placeholder={t("examplePlaceholder", { example: "10" })}
                disabled={!draft.limits_enabled}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="l2tp-limits-conn">{t("advanced.connLimit")}</Label>
              <Input
                id="l2tp-limits-conn"
                value={draft.limits_connection_limit}
                onChange={(e) => update({ limits_connection_limit: e.target.value })}
                placeholder={t("examplePlaceholder", { example: "60/sec" })}
                disabled={!draft.limits_enabled}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="l2tp-limits-timeout">{t("timeout")}</Label>
              <Input
                id="l2tp-limits-timeout"
                value={draft.limits_timeout}
                onChange={(e) => update({ limits_timeout: e.target.value })}
                placeholder={t("examplePlaceholder", { example: "60" })}
                disabled={!draft.limits_enabled}
              />
            </div>
          </div>

          <Separator />
          <div className="flex items-center gap-2">
            <Checkbox id="l2tp-shaper" checked={draft.shaper_enabled} onCheckedChange={(v) => update({ shaper_enabled: !!v })} />
            <Label htmlFor="l2tp-shaper" className="cursor-pointer font-medium">{t("advanced.shaper")}</Label>
          </div>
          <NumberField
            id="l2tp-shaper-fwmark"
            label={t("advanced.fwmark")}
            value={draft.shaper_fwmark}
            onChange={(shaper_fwmark) => update({ shaper_fwmark })}
            range={capabilities.ranges.shaper_fwmark}
            disabled={!draft.shaper_enabled}
          />

          <Separator />
          <div className="flex items-center gap-2">
            <Checkbox id="l2tp-snmp" checked={draft.snmp_enabled} onCheckedChange={(v) => update({ snmp_enabled: !!v })} />
            <Label htmlFor="l2tp-snmp" className="cursor-pointer font-medium">{t("advanced.snmp")}</Label>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox
              id="l2tp-snmp-agent"
              checked={draft.snmp_master_agent}
              onCheckedChange={(v) => update({ snmp_master_agent: !!v })}
              disabled={!draft.snmp_enabled}
            />
            <Label htmlFor="l2tp-snmp-agent" className="cursor-pointer">{t("advanced.snmpMasterAgent")}</Label>
          </div>

          <Separator />
          <div className="flex items-center gap-2">
            <Checkbox id="l2tp-scripts" checked={draft.scripts_enabled} onCheckedChange={(v) => update({ scripts_enabled: !!v })} />
            <Label htmlFor="l2tp-scripts" className="cursor-pointer font-medium">{t("advanced.extendedScripts")}</Label>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="l2tp-script-change">{t("advanced.onChange")}</Label>
              <Input
                id="l2tp-script-change"
                value={draft.scripts_on_change}
                onChange={(e) => update({ scripts_on_change: e.target.value })}
                placeholder={scriptExample("on-change")}
                disabled={!draft.scripts_enabled}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="l2tp-script-down">{t("advanced.onDown")}</Label>
              <Input
                id="l2tp-script-down"
                value={draft.scripts_on_down}
                onChange={(e) => update({ scripts_on_down: e.target.value })}
                placeholder={scriptExample("on-down")}
                disabled={!draft.scripts_enabled}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="l2tp-script-pre-up">{t("advanced.onPreUp")}</Label>
              <Input
                id="l2tp-script-pre-up"
                value={draft.scripts_on_pre_up}
                onChange={(e) => update({ scripts_on_pre_up: e.target.value })}
                placeholder={scriptExample("on-pre-up")}
                disabled={!draft.scripts_enabled}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="l2tp-script-up">{t("advanced.onUp")}</Label>
              <Input
                id="l2tp-script-up"
                value={draft.scripts_on_up}
                onChange={(e) => update({ scripts_on_up: e.target.value })}
                placeholder={scriptExample("on-up")}
                disabled={!draft.scripts_enabled}
              />
            </div>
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
