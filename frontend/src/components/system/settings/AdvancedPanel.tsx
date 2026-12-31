"use client";

import { useTranslations } from "next-intl";
import {
  systemSettingsService,
  type SystemConfig,
  type SystemCapabilities,
} from "@/lib/api/system-settings";
import { ConfigManagementCard } from "./ConfigManagementCard";
import { EntryListCard } from "./EntryListCard";
import { HugepagesCard, KernelOptionsCard, SystemOptionsCard } from "./SystemOptionCards";
import { FrrCard, LcdCard, LogsCard, ProxyCard, UpdateCheckCard, WatchdogCard, WirelessCard } from "./AdvancedCards";

interface Props {
  config: SystemConfig;
  capabilities: SystemCapabilities;
  isReadOnly: boolean;
  onRefresh: () => Promise<void>;
}

export function AdvancedPanel({ config, capabilities, isReadOnly, onRefresh }: Props) {
  const t = useTranslations("systemAdvanced");
  const canEdit = !isReadOnly;
  const cardProps = { config, capabilities, canEdit, onRefresh };
  const { versioned_nodes: nodes } = capabilities;

  return (
    <div className="space-y-6">
      <ConfigManagementCard
        config={config}
        commitRevisionsRange={capabilities.ranges.commit_revisions}
        canEdit={canEdit}
        onRefresh={onRefresh}
      />

      <EntryListCard
        id="sysctl"
        title={t("sysctl.title")}
        emptyText={t("sysctl.empty")}
        nameLabel={t("sysctl.parameter")}
        valueLabel={t("sysctl.value")}
        entries={config.sysctl_parameters.map((p) => ({ name: p.parameter, value: p.value }))}
        canEdit={canEdit}
        nameField={{ kind: "text", placeholder: "net.ipv4.tcp_syncookies" }}
        valueField={{ kind: "text" }}
        checkAdd={(_param, value) => (value ? null : t("errors.required", { field: t("sysctl.value") }))}
        checkEdit={(_param, value) => (value ? null : t("errors.required", { field: t("sysctl.value") }))}
        onAdd={(param, value) => systemSettingsService.setSysctlParameter(param, value)}
        onEdit={(param, value) => systemSettingsService.setSysctlParameter(param, value)}
        onRemove={(param) => systemSettingsService.deleteSysctlParameter(param)}
        removeTitle={t("sysctl.removeTitle")}
        removeDescription={(name) => t("sysctl.removeConfirm", { name })}
        savedToast={t("sysctl.saved")}
        removedToast={t("sysctl.removed")}
        onChanged={onRefresh}
      />

      <EntryListCard
        id="console"
        title={t("console.title")}
        emptyText={t("console.empty")}
        nameLabel={t("device")}
        valueLabel={t("console.speed")}
        entries={config.console_devices.map((d) => ({ name: d.device, value: d.speed ?? "" }))}
        canEdit={canEdit}
        nameField={{ kind: "text", placeholder: "ttyS0" }}
        valueField={{ kind: "select", options: capabilities.values.console_speeds }}
        // A device exists only through its speed, so a new one needs it; an edit may clear it.
        checkAdd={(_device, speed) => (speed ? null : t("errors.required", { field: t("console.speed") }))}
        onAdd={(device, speed) => systemSettingsService.setConsoleSpeed(device, speed)}
        onEdit={(device, speed) =>
          speed ? systemSettingsService.setConsoleSpeed(device, speed) : systemSettingsService.deleteConsoleSpeed(device)
        }
        onRemove={(device) => systemSettingsService.deleteConsoleDevice(device)}
        removeTitle={t("console.removeTitle")}
        removeDescription={(name) => t("console.removeConfirm", { name })}
        savedToast={t("console.saved")}
        removedToast={t("console.removed")}
        onChanged={onRefresh}
      />

      {(nodes["watchdog"] || nodes["wireless"]) && (
        <div className="grid gap-6 grid-cols-1 md:grid-cols-2">
          {nodes["watchdog"] && <WatchdogCard {...cardProps} />}
          {nodes["wireless"] && <WirelessCard {...cardProps} />}
        </div>
      )}

      <FrrCard {...cardProps} />
      <SystemOptionsCard {...cardProps} />
      <KernelOptionsCard {...cardProps} />
      {nodes["option kernel memory"] && <HugepagesCard {...cardProps} />}
      <LogsCard {...cardProps} />

      <div className="grid gap-6 grid-cols-1 lg:grid-cols-2">
        <UpdateCheckCard {...cardProps} />
        <ProxyCard {...cardProps} />
      </div>
      <LcdCard {...cardProps} />
    </div>
  );
}
