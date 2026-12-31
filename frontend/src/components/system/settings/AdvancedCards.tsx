"use client";

import { useTranslations } from "next-intl";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { systemSettingsService } from "@/lib/api/system-settings";
import {
  frrOps,
  frrValues,
  lcdOps,
  lcdValues,
  logsOps,
  logsValues,
  proxyOps,
  proxyValues,
  updateCheckOps,
  updateCheckValues,
  watchdogOps,
  watchdogValues,
  wirelessOps,
} from "@/lib/api/system-save-ops";
import { EditableCard, FlagField, ListField, TextField, useCardDraft } from "./EditableCard";
import type { AdvancedCardProps } from "./SystemOptionCards";
import { RouterUpdateStatus } from "./RouterUpdateStatus";
import { lcdProblem, proxyProblem } from "./advanced-form";
import { firstRangeIssue, rangeIssue } from "@/lib/save-issue";
import { isSecretMaskProblem } from "@/lib/save-ops";

export function WatchdogCard({ config, capabilities, canEdit, onRefresh }: AdvancedCardProps) {
  const { ranges } = capabilities;
  const t = useTranslations("systemAdvanced");
  const tc = useTranslations("common");
  const card = useCardDraft({
    loaded: watchdogValues(config),
    opsOf: watchdogOps,
    save: (before, after) => systemSettingsService.saveWatchdog(before, after),
    check: (draft) => {
      const bad = firstRangeIssue(
        { timeout: draft.timeout, rebootTimeout: draft.rebootTimeout, shutdownTimeout: draft.shutdownTimeout },
        {
          timeout: ranges.watchdog_timeout,
          rebootTimeout: ranges.watchdog_reboot_timeout,
          shutdownTimeout: ranges.watchdog_shutdown_timeout,
        },
      );
      if (!bad) return null;
      const labels = {
        timeout: tc("timeoutSeconds"),
        rebootTimeout: t("watchdog.rebootTimeout"),
        shutdownTimeout: t("watchdog.shutdownTimeout"),
      };
      return tc("rangeError", { field: labels[bad.field], ...bad.params });
    },
    savedToast: t("watchdog.saved"),
    onRefresh,
  });
  const { shown, editing, update } = card;
  return (
    <EditableCard title={t("watchdog.title")} card={card} canEdit={canEdit} className="flex flex-col">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <TextField
          id="watchdog-timeout"
          label={tc("timeoutSeconds")}
          value={shown.timeout}
          editing={editing}
          bounds={ranges.watchdog_timeout}
          onChange={(timeout) => update({ timeout })}
        />
        <TextField
          id="watchdog-module"
          label={t("watchdog.module")}
          value={shown.module}
          editing={editing}
          onChange={(module) => update({ module })}
        />
        <TextField
          id="watchdog-reboot-timeout"
          label={t("watchdog.rebootTimeout")}
          value={shown.rebootTimeout}
          editing={editing}
          bounds={ranges.watchdog_reboot_timeout}
          onChange={(rebootTimeout) => update({ rebootTimeout })}
        />
        <TextField
          id="watchdog-shutdown-timeout"
          label={t("watchdog.shutdownTimeout")}
          value={shown.shutdownTimeout}
          editing={editing}
          bounds={ranges.watchdog_shutdown_timeout}
          onChange={(shutdownTimeout) => update({ shutdownTimeout })}
        />
      </div>
    </EditableCard>
  );
}

export function WirelessCard({ config, capabilities, canEdit, onRefresh }: AdvancedCardProps) {
  const t = useTranslations("systemAdvanced");
  const card = useCardDraft({
    loaded: { countryCode: config.wireless_country_code ?? "" },
    opsOf: (before, after) => wirelessOps(before.countryCode, after.countryCode),
    save: (before, after) => systemSettingsService.saveWirelessCountryCode(before.countryCode, after.countryCode),
    check: () => null,
    savedToast: t("wireless.saved"),
    onRefresh,
  });
  return (
    <EditableCard title={t("wireless.title")} card={card} canEdit={canEdit} className="flex flex-col">
      <ListField
        id="wireless-country-code"
        label={t("wireless.countryCode")}
        value={card.shown.countryCode}
        names={capabilities.values.wireless_country_codes}
        editing={card.editing}
        onChange={(countryCode) => card.update({ countryCode })}
      />
    </EditableCard>
  );
}

export function FrrCard({ config, capabilities, canEdit, onRefresh }: AdvancedCardProps) {
  const t = useTranslations("systemAdvanced");
  const tc = useTranslations("common");
  const { features, values, versioned_nodes: nodes } = capabilities;
  const card = useCardDraft({
    loaded: frrValues(config),
    opsOf: frrOps,
    save: (before, after) => systemSettingsService.saveFrr(before, after),
    check: (draft) => {
      const bad = rangeIssue("rangeError", draft.descriptors, capabilities.ranges.frr_descriptors);
      return bad ? tc("rangeError", { field: t("frr.descriptors"), ...bad.params }) : null;
    },
    savedToast: t("frr.saved"),
    onRefresh,
  });
  const { shown, editing, update } = card;
  // A configured daemon missing from the lab list stays visible so it can be removed.
  const daemons = [...values.frr_snmp_daemons, ...shown.snmp.filter((d) => !values.frr_snmp_daemons.includes(d))];
  return (
    <EditableCard title={t("frr.title")} card={card} canEdit={canEdit}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {nodes["frr profile"] && (
          <ListField
            id="frr-profile"
            label={t("frr.profile")}
            value={shown.profile}
            names={features.frr_profile.profiles}
            editing={editing}
            onChange={(profile) => update({ profile })}
          />
        )}
        <TextField
          id="frr-descriptors"
          label={t("frr.descriptors")}
          value={shown.descriptors}
          editing={editing}
          bounds={capabilities.ranges.frr_descriptors}
          onChange={(descriptors) => update({ descriptors })}
        />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-3 gap-x-8">
        <FlagField id="frr-bmp" label={t("frr.bmp")} checked={shown.bmp} editing={editing} onChange={(bmp) => update({ bmp })} />
        <FlagField id="frr-irdp" label={t("frr.irdp")} checked={shown.irdp} editing={editing} onChange={(irdp) => update({ irdp })} />
      </div>
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase text-muted-foreground">{t("frr.snmp")}</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-2 gap-x-6">
          {daemons.map((daemon) => (
            <div key={daemon} className="flex items-center gap-2">
              <Checkbox
                id={`frr-snmp-${daemon}`}
                checked={shown.snmp.includes(daemon)}
                disabled={!editing}
                onCheckedChange={(v) =>
                  update({ snmp: v === true ? [...shown.snmp, daemon] : shown.snmp.filter((d) => d !== daemon) })
                }
              />
              <Label htmlFor={`frr-snmp-${daemon}`} className="font-mono font-normal">
                {daemon}
              </Label>
            </div>
          ))}
        </div>
      </div>
    </EditableCard>
  );
}

export function LcdCard({ config, capabilities, canEdit, onRefresh }: AdvancedCardProps) {
  const t = useTranslations("systemAdvanced");
  const card = useCardDraft({
    loaded: lcdValues(config),
    opsOf: lcdOps,
    save: (before, after) => systemSettingsService.saveLcd(before, after),
    check: (draft) => {
      const problem = lcdProblem(draft);
      return problem ? t(`lcd.${problem}`) : null;
    },
    savedToast: t("lcd.saved"),
    onRefresh,
  });
  const { shown, editing, update } = card;
  return (
    <EditableCard title={t("lcd.title")} card={card} canEdit={canEdit} className="flex flex-col">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <ListField
          id="lcd-model"
          label={t("lcd.model")}
          value={shown.model}
          names={capabilities.values.lcd_models}
          editing={editing}
          onChange={(model) => update({ model })}
        />
        <TextField
          id="lcd-device"
          label={t("device")}
          value={shown.device}
          editing={editing}
          placeholder="ttyS1"
          onChange={(device) => update({ device })}
        />
      </div>
    </EditableCard>
  );
}

export function LogsCard({ config, capabilities, canEdit, onRefresh }: AdvancedCardProps) {
  const { ranges } = capabilities;
  const t = useTranslations("systemAdvanced");
  const tc = useTranslations("common");
  const card = useCardDraft({
    loaded: logsValues(config),
    opsOf: logsOps,
    save: (before, after) => systemSettingsService.saveLogs(before, after),
    check: (draft) => {
      const bad = firstRangeIssue(
        {
          atopMaxSize: draft.atopMaxSize,
          atopRotate: draft.atopRotate,
          messagesMaxSize: draft.messagesMaxSize,
          messagesRotate: draft.messagesRotate,
        },
        {
          atopMaxSize: ranges.logrotate_atop_max_size,
          atopRotate: ranges.logrotate_atop_rotate,
          messagesMaxSize: ranges.logrotate_messages_max_size,
          messagesRotate: ranges.logrotate_messages_rotate,
        },
      );
      if (!bad) return null;
      const labels = {
        atopMaxSize: t("logs.field", { log: "atop", field: t("logs.maxSize") }),
        atopRotate: t("logs.field", { log: "atop", field: t("logs.rotateCount") }),
        messagesMaxSize: t("logs.field", { log: "messages", field: t("logs.maxSize") }),
        messagesRotate: t("logs.field", { log: "messages", field: t("logs.rotateCount") }),
      };
      return tc("rangeError", { field: labels[bad.field], ...bad.params });
    },
    savedToast: t("logs.saved"),
    onRefresh,
  });
  const { shown, editing, update } = card;
  const logs = [
    { log: "atop", size: "atopMaxSize", rotate: "atopRotate" },
    { log: "messages", size: "messagesMaxSize", rotate: "messagesRotate" },
  ] as const;
  return (
    <EditableCard title={t("logs.title")} card={card} canEdit={canEdit}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {logs.map(({ log, size, rotate }) => (
          <div key={log} className="rounded-lg border p-3 space-y-2">
            <p className="text-xs font-semibold tracking-wide text-muted-foreground font-mono">{log}</p>
            <div className="grid grid-cols-2 gap-3">
              <TextField
                id={`logs-${log}-max-size`}
                label={t("logs.maxSize")}
                value={shown[size]}
                editing={editing}
                bounds={ranges[`logrotate_${log}_max_size`]}
                onChange={(value) => update({ [size]: value })}
              />
              <TextField
                id={`logs-${log}-rotate`}
                label={t("logs.rotateCount")}
                value={shown[rotate]}
                editing={editing}
                bounds={ranges[`logrotate_${log}_rotate`]}
                onChange={(value) => update({ [rotate]: value })}
              />
            </div>
          </div>
        ))}
      </div>
    </EditableCard>
  );
}

export function UpdateCheckCard({ config, canEdit, onRefresh }: AdvancedCardProps) {
  const t = useTranslations("systemAdvanced");
  const card = useCardDraft({
    loaded: updateCheckValues(config),
    opsOf: updateCheckOps,
    save: (before, after) => systemSettingsService.saveUpdateCheck(before, after),
    // The lab refuses auto-check without a URL ("URL is required!").
    check: (draft) => (draft.autoCheck && !draft.url.trim() ? t("uc.urlRequired") : null),
    savedToast: t("uc.saved"),
    onRefresh,
  });
  const { shown, editing, update } = card;
  return (
    <EditableCard title={t("uc.title")} card={card} canEdit={canEdit} className="flex flex-col">
      <TextField
        id="uc-url"
        label={t("uc.checkUrl")}
        value={shown.url}
        editing={editing}
        onChange={(url) => update({ url })}
      />
      <FlagField
        id="uc-auto-check"
        label={t("uc.autoCheck")}
        checked={shown.autoCheck}
        editing={editing}
        onChange={(autoCheck) => update({ autoCheck })}
      />
      {/* Not beside a draft: it can read the config again. */}
      {!editing && config.update_check?.url && (
        <RouterUpdateStatus key={config.update_check.url} url={config.update_check.url} onUrlChanged={onRefresh} />
      )}
    </EditableCard>
  );
}

export function ProxyCard({ config, capabilities, canEdit, onRefresh }: AdvancedCardProps) {
  const t = useTranslations("systemAdvanced");
  const tc = useTranslations("common");
  const loaded = proxyValues(config);
  const card = useCardDraft({
    loaded,
    opsOf: proxyOps,
    save: (before, after) => systemSettingsService.saveProxy(before, after),
    check: (draft) => {
      const problem = proxyProblem(loaded.password, draft);
      if (problem) return isSecretMaskProblem(problem) ? tc(problem, { field: tc("password") }) : t(`proxy.${problem}`);
      const bad = rangeIssue("rangeError", draft.port, capabilities.ranges.proxy_port);
      return bad ? tc("rangeError", { field: tc("port"), ...bad.params }) : null;
    },
    savedToast: t("proxy.saved"),
    onRefresh,
  });
  const { shown, editing, update } = card;
  return (
    <EditableCard title={t("proxy.title")} card={card} canEdit={canEdit} className="flex flex-col">
      <div className="grid grid-cols-3 gap-3">
        <div className="col-span-2">
          <TextField id="proxy-url" label={t("proxy.url")} value={shown.url} editing={editing} onChange={(url) => update({ url })} />
        </div>
        <TextField
          id="proxy-port"
          label={tc("port")}
          value={shown.port}
          editing={editing}
          bounds={capabilities.ranges.proxy_port}
          onChange={(port) => update({ port })}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <TextField
          id="proxy-username"
          label={tc("username")}
          value={shown.username}
          editing={editing}
          onChange={(username) => update({ username })}
        />
        <TextField
          id="proxy-password"
          label={tc("password")}
          value={shown.password}
          editing={editing}
          secret
          onChange={(password) => update({ password })}
        />
      </div>
    </EditableCard>
  );
}
