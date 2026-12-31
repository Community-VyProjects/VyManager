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
import { NamedListSelect } from "@/components/ui/named-list-select";
import { NumberField } from "@/components/ui/number-field";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2, Settings } from "lucide-react";
import { ipoeServerService, IPoECapabilities, IPoEConfigResponse } from "@/lib/api/ipoe-server";
import { advancedProblem, type IPoEAdvancedDraft } from "@/lib/api/ipoe-server-save-ops";
import { caughtMessage } from "@/lib/api-error";

interface AdvancedSettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  config: IPoEConfigResponse;
  capabilities: IPoECapabilities;
}

/** Mounted with a fresh key on every open, so the fields start from the config on screen. */
export function AdvancedSettingsModal({ open, onOpenChange, onSuccess, config, capabilities }: AdvancedSettingsModalProps) {
  const t = useTranslations("ipoeServer");
  const tc = useTranslations("common");

  const [logLevel, setLogLevel] = useState(config.log.level || "");
  const [shaperEnabled, setShaperEnabled] = useState(config.shaper.enabled || false);
  const [shaperFwmark, setShaperFwmark] = useState(config.shaper.fwmark || "");
  const [snmpEnabled, setSnmpEnabled] = useState(config.snmp.enabled || false);
  const [snmpMasterAgent, setSnmpMasterAgent] = useState(config.snmp.master_agent || false);
  const [limitsEnabled, setLimitsEnabled] = useState(config.limits.enabled || false);
  const [limitsBurst, setLimitsBurst] = useState(config.limits.burst || "");
  const [limitsConnLimit, setLimitsConnLimit] = useState(config.limits.connection_limit || "");
  const [limitsTimeout, setLimitsTimeout] = useState(config.limits.timeout || "");
  const [scriptsEnabled, setScriptsEnabled] = useState(config.extended_scripts.enabled || false);
  const [scriptsOnChange, setScriptsOnChange] = useState(config.extended_scripts.on_change || "");
  const [scriptsOnDown, setScriptsOnDown] = useState(config.extended_scripts.on_down || "");
  const [scriptsOnPreUp, setScriptsOnPreUp] = useState(config.extended_scripts.on_pre_up || "");
  const [scriptsOnUp, setScriptsOnUp] = useState(config.extended_scripts.on_up || "");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOpenChange = (next: boolean) => {
    if (!loading) onOpenChange(next);
  };

  const handleSubmit = async () => {
    const draft: IPoEAdvancedDraft = {
      log_level: logLevel,
      shaper_enabled: shaperEnabled,
      shaper_fwmark: shaperFwmark,
      snmp_enabled: snmpEnabled,
      snmp_master_agent: snmpMasterAgent,
      limits_enabled: limitsEnabled,
      limits_burst: limitsBurst,
      limits_connection_limit: limitsConnLimit,
      limits_timeout: limitsTimeout,
      scripts_enabled: scriptsEnabled,
      scripts_on_change: scriptsOnChange,
      scripts_on_down: scriptsOnDown,
      scripts_on_pre_up: scriptsOnPreUp,
      scripts_on_up: scriptsOnUp,
    };
    const issue = advancedProblem(draft, capabilities.ranges);
    if (issue) {
      setError(
        issue.problem === "fwmarkRange" ? tc("rangeError", { field: t("advancedModal.shaperFwmark"), ...issue.params })
          : t(`advancedModal.${issue.problem}`, issue.params),
      );
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await ipoeServerService.updateAdvancedSettings(config, draft);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("advancedModal.updateFailed")));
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
            {t("advancedModal.title")}
          </DialogTitle>
          <DialogDescription>{t("advancedModal.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={loading} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="ipoe-log-level">{t("advancedModal.logLevel")}</Label>
            <NamedListSelect
              id="ipoe-log-level"
              value={logLevel}
              names={capabilities.values.log_levels}
              onValueChange={setLogLevel}
              noneLabel={tc("default")}
              disabled={loading}
            />
          </div>

          <Separator />
          <div className="flex items-center gap-2">
            <Checkbox id="ipoe-shaper-enabled" checked={shaperEnabled} onCheckedChange={(v) => setShaperEnabled(!!v)} />
            <Label htmlFor="ipoe-shaper-enabled" className="cursor-pointer">{t("advancedModal.shaper")}</Label>
          </div>
          <NumberField
            id="ipoe-shaper-fwmark"
            label={t("advancedModal.shaperFwmark")}
            value={shaperFwmark}
            onChange={setShaperFwmark}
            range={capabilities.ranges.shaper_fwmark}
            disabled={!shaperEnabled}
          />

          <Separator />
          <div className="flex items-center gap-2">
            <Checkbox id="ipoe-snmp-enabled" checked={snmpEnabled} onCheckedChange={(v) => setSnmpEnabled(!!v)} />
            <Label htmlFor="ipoe-snmp-enabled" className="cursor-pointer">{t("advancedModal.snmp")}</Label>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox
              id="ipoe-snmp-agent"
              checked={snmpMasterAgent}
              onCheckedChange={(v) => setSnmpMasterAgent(!!v)}
              disabled={!snmpEnabled}
            />
            <Label htmlFor="ipoe-snmp-agent" className="cursor-pointer">{t("advancedModal.snmpMasterAgent")}</Label>
          </div>

          <Separator />
          <div className="flex items-center gap-2">
            <Checkbox id="ipoe-limits-enabled" checked={limitsEnabled} onCheckedChange={(v) => setLimitsEnabled(!!v)} />
            <Label htmlFor="ipoe-limits-enabled" className="cursor-pointer">{t("advancedModal.connectionLimits")}</Label>
          </div>
          <div className="grid grid-cols-3 gap-4">
            <div className="space-y-2">
              <Label htmlFor="ipoe-limits-burst">{t("advancedModal.burst")}</Label>
              <Input
                id="ipoe-limits-burst"
                value={limitsBurst}
                onChange={(e) => setLimitsBurst(e.target.value)}
                placeholder={t("examplePlaceholder", { example: "10" })}
                disabled={!limitsEnabled}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ipoe-limits-conn-limit">{t("advancedModal.connLimit")}</Label>
              <Input
                id="ipoe-limits-conn-limit"
                value={limitsConnLimit}
                onChange={(e) => setLimitsConnLimit(e.target.value)}
                placeholder={t("examplePlaceholder", { example: "1/min" })}
                disabled={!limitsEnabled}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ipoe-limits-timeout">{t("advancedModal.timeout")}</Label>
              <Input
                id="ipoe-limits-timeout"
                value={limitsTimeout}
                onChange={(e) => setLimitsTimeout(e.target.value)}
                placeholder={t("examplePlaceholder", { example: "60" })}
                disabled={!limitsEnabled}
              />
            </div>
          </div>

          <Separator />
          <div className="flex items-center gap-2">
            <Checkbox id="ipoe-scripts-enabled" checked={scriptsEnabled} onCheckedChange={(v) => setScriptsEnabled(!!v)} />
            <Label htmlFor="ipoe-scripts-enabled" className="cursor-pointer">{t("advancedModal.extendedScripts")}</Label>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="ipoe-script-on-change">{t("advancedModal.onChange")}</Label>
              <Input
                id="ipoe-script-on-change"
                value={scriptsOnChange}
                onChange={(e) => setScriptsOnChange(e.target.value)}
                placeholder={t("examplePlaceholder", { example: "/config/scripts/on-change.sh" })}
                disabled={!scriptsEnabled}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ipoe-script-on-down">{t("advancedModal.onDown")}</Label>
              <Input
                id="ipoe-script-on-down"
                value={scriptsOnDown}
                onChange={(e) => setScriptsOnDown(e.target.value)}
                placeholder={t("examplePlaceholder", { example: "/config/scripts/on-down.sh" })}
                disabled={!scriptsEnabled}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="ipoe-script-on-pre-up">{t("advancedModal.onPreUp")}</Label>
              <Input
                id="ipoe-script-on-pre-up"
                value={scriptsOnPreUp}
                onChange={(e) => setScriptsOnPreUp(e.target.value)}
                placeholder={t("examplePlaceholder", { example: "/config/scripts/on-pre-up.sh" })}
                disabled={!scriptsEnabled}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ipoe-script-on-up">{t("advancedModal.onUp")}</Label>
              <Input
                id="ipoe-script-on-up"
                value={scriptsOnUp}
                onChange={(e) => setScriptsOnUp(e.target.value)}
                placeholder={t("examplePlaceholder", { example: "/config/scripts/on-up.sh" })}
                disabled={!scriptsEnabled}
              />
            </div>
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
