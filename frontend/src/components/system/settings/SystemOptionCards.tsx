"use client";

import { useTranslations } from "next-intl";
import { Label } from "@/components/ui/label";
import { InterfaceSelect } from "@/components/ui/interface-select";
import {
  systemSettingsService,
  kernelOps,
  kernelValues,
  leafText,
  systemOptionOps,
  systemOptionValues,
  type SystemCapabilities,
  type SystemConfig,
} from "@/lib/api/system-settings";
import { EditableCard, FlagField, ListField, TextField, useCardDraft } from "./EditableCard";
import { EntryListCard } from "./EntryListCard";
import {
  AUTO_LIMIT,
  HUGEPAGE_COUNT_BOUNDS,
  MAX_MAP_COUNT_BOUNDS,
  REBOOT_ON_UPGRADE_FAILURE_BOUNDS,
  SHMMAX_BOUNDS,
  optionalAutoOrRange,
  optionalCpuSet,
} from "./advanced-form";
import { inRange, rangeProblem } from "./settings-ranges";

export interface AdvancedCardProps {
  config: SystemConfig;
  capabilities: SystemCapabilities;
  canEdit: boolean;
  onRefresh: () => void;
}

/** An interface leaf: the shared picker while editing (its empty item clears the leaf). */
function InterfaceField({
  id,
  label,
  value,
  editing,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  editing: boolean;
  onChange: (value: string) => void;
}) {
  const tc = useTranslations("common");
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs">
        {label}
      </Label>
      {editing ? (
        <InterfaceSelect
          id={id}
          value={value}
          onValueChange={onChange}
          noneOption={{ label: tc("notSet"), value: "" }}
          className="font-mono text-sm"
        />
      ) : (
        <p id={id} className={value ? "text-sm font-medium font-mono" : "text-sm text-muted-foreground"}>
          {value || tc("notSet")}
        </p>
      )}
    </div>
  );
}

export function SystemOptionsCard({ config, capabilities, canEdit, onRefresh }: AdvancedCardProps) {
  const t = useTranslations("systemAdvanced");
  const tc = useTranslations("common");
  const { values, versioned_nodes: nodes } = capabilities;
  const card = useCardDraft({
    loaded: systemOptionValues(config),
    opsOf: systemOptionOps,
    save: (before, after) => systemSettingsService.saveSystemOptions(before, after),
    check: (draft) => {
      const range = rangeProblem([
        [t("opts.rebootOnUpgradeFailure"), draft.rebootOnUpgradeFailure, REBOOT_ON_UPGRADE_FAILURE_BOUNDS],
      ]);
      return range ? tc("rangeError", { ...range }) : null;
    },
    savedToast: t("opts.saved"),
    onRefresh,
  });
  const { shown, editing, update } = card;
  const flags = [
    { key: "startupBeep", label: t("opts.startupBeep") },
    { key: "disableUsbAutosuspend", label: t("opts.disableUsbAutosuspend") },
    { key: "rebootOnPanic", label: t("opts.rebootOnPanic") },
    { key: "rootPartitionAutoResize", label: t("opts.rootResize") },
    { key: "consolePowersave", label: t("opts.consolePowersave") },
    { key: "accelerationQat", label: t("opts.accelerationQat") },
  ] as const;

  return (
    <EditableCard title={t("opts.title")} card={card} canEdit={canEdit}>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <ListField
          id="opt-keyboard-layout"
          label={t("opts.keyboardLayout")}
          value={shown.keyboardLayout}
          names={values.keyboard_layouts}
          editing={editing}
          onChange={(keyboardLayout) => update({ keyboardLayout })}
        />
        <ListField
          id="opt-time-format"
          label={t("opts.timeFormat")}
          value={shown.timeFormat}
          names={values.time_formats}
          editing={editing}
          onChange={(timeFormat) => update({ timeFormat })}
        />
        <ListField
          id="opt-ctrl-alt-delete"
          label={t("opts.ctrlAltDelete")}
          value={shown.ctrlAltDelete}
          names={values.ctrl_alt_delete_actions}
          editing={editing}
          onChange={(ctrlAltDelete) => update({ ctrlAltDelete })}
        />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-3 gap-x-8">
        {flags.map(({ key, label }) => (
          <FlagField
            key={key}
            id={`opt-${key}`}
            label={label}
            checked={shown[key]}
            editing={editing}
            onChange={(checked) => update({ [key]: checked })}
          />
        ))}
      </div>
      {nodes["option reboot-on-upgrade-failure"] && (
        <div className="max-w-xs">
          <TextField
            id="opt-reboot-on-upgrade-failure"
            label={t("opts.rebootOnUpgradeFailure")}
            value={shown.rebootOnUpgradeFailure}
            editing={editing}
            numeric
            placeholder={t("rangePlaceholder", { ...REBOOT_ON_UPGRADE_FAILURE_BOUNDS })}
            onChange={(rebootOnUpgradeFailure) => update({ rebootOnUpgradeFailure })}
          />
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-2 rounded-lg border p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("opts.httpClient")}</p>
          <TextField
            id="opt-http-source-address"
            label={t("opts.sourceAddress")}
            value={shown.httpSourceAddress}
            editing={editing}
            onChange={(httpSourceAddress) => update({ httpSourceAddress })}
          />
          <InterfaceField
            id="opt-http-source-interface"
            label={t("opts.sourceInterface")}
            value={shown.httpSourceInterface}
            editing={editing}
            onChange={(httpSourceInterface) => update({ httpSourceInterface })}
          />
        </div>
        <div className="space-y-2 rounded-lg border p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("opts.sshClient")}</p>
          <TextField
            id="opt-ssh-source-address"
            label={t("opts.sourceAddress")}
            value={shown.sshSourceAddress}
            editing={editing}
            onChange={(sshSourceAddress) => update({ sshSourceAddress })}
          />
          <InterfaceField
            id="opt-ssh-source-interface"
            label={t("opts.sourceInterface")}
            value={shown.sshSourceInterface}
            editing={editing}
            onChange={(sshSourceInterface) => update({ sshSourceInterface })}
          />
        </div>
      </div>
    </EditableCard>
  );
}

export function KernelOptionsCard({ config, capabilities, canEdit, onRefresh }: AdvancedCardProps) {
  const t = useTranslations("systemAdvanced");
  const { values, versioned_nodes: nodes, features } = capabilities;
  const card = useCardDraft({
    loaded: kernelValues(config),
    opsOf: kernelOps,
    save: (before, after) => systemSettingsService.saveKernelOptions(before, after),
    check: (draft) => {
      const cpuFields = [
        [draft.isolateCpus, t("kernel.isolateCpus")],
        [draft.nohzFull, t("kernel.nohzFull")],
        [draft.rcuNoCbs, t("kernel.rcuNoCbs")],
      ] as const;
      for (const [text, field] of cpuFields) {
        if (!optionalCpuSet(text)) return t("errors.cpuSet", { field, max: 511 });
      }
      const limits = [
        [draft.maxMapCount, MAX_MAP_COUNT_BOUNDS, t("kernel.maxMapCount")],
        [draft.shmmax, SHMMAX_BOUNDS, t("kernel.shmmax")],
      ] as const;
      for (const [text, bounds, field] of limits) {
        if (!optionalAutoOrRange(text, bounds)) {
          return t("errors.autoOrRange", { field, min: bounds.min.toString(), max: bounds.max.toString() });
        }
      }
      return null;
    },
    savedToast: t("kernel.saved"),
    onRefresh,
  });
  const { shown, editing, update } = card;
  const flags = [
    { key: "quiet", label: t("kernel.quiet"), shown: true },
    { key: "disableMitigations", label: t("kernel.disableMitigations"), shown: true },
    { key: "disablePowerSaving", label: t("kernel.disablePowerSaving"), shown: true },
    { key: "debugWireguard", label: t("kernel.debugWireguard"), shown: true },
    { key: "disableHpet", label: t("kernel.disableHpet"), shown: nodes["option kernel disable-hpet"] },
    { key: "disableMce", label: t("kernel.disableMce"), shown: nodes["option kernel disable-mce"] },
    { key: "disableSoftlockup", label: t("kernel.disableSoftlockup"), shown: nodes["option kernel disable-softlockup"] },
  ] as const;

  return (
    <EditableCard title={t("kernel.title")} card={card} canEdit={canEdit}>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-y-3 gap-x-8">
        {flags
          .filter((flag) => flag.shown)
          .map(({ key, label }) => (
            <FlagField
              key={key}
              id={`kernel-${key}`}
              label={label}
              checked={shown[key]}
              editing={editing}
              onChange={(checked) => update({ [key]: checked })}
            />
          ))}
      </div>
      <div className="max-w-xs">
        <ListField
          id="kernel-amd-pstate-driver"
          label={t("kernel.amdPstateDriver")}
          value={shown.amdPstateDriver}
          names={values.amd_pstate_drivers}
          editing={editing}
          onChange={(amdPstateDriver) => update({ amdPstateDriver })}
        />
      </div>
      {nodes["option kernel cpu"] && (
        <div className="space-y-3">
          <p className="text-xs font-semibold uppercase text-muted-foreground">{t("kernel.cpu")}</p>
          <FlagField
            id="kernel-nmi-watchdog"
            label={t("kernel.disableNmiWatchdog")}
            checked={shown.disableNmiWatchdog}
            editing={editing}
            onChange={(disableNmiWatchdog) => update({ disableNmiWatchdog })}
          />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <TextField
              id="kernel-isolate-cpus"
              label={t("kernel.isolateCpus")}
              value={shown.isolateCpus}
              editing={editing}
              placeholder="1-3"
              onChange={(isolateCpus) => update({ isolateCpus })}
            />
            <TextField
              id="kernel-nohz-full"
              label={t("kernel.nohzFull")}
              value={shown.nohzFull}
              editing={editing}
              placeholder="1-3"
              onChange={(nohzFull) => update({ nohzFull })}
            />
            <TextField
              id="kernel-rcu-no-cbs"
              label={t("kernel.rcuNoCbs")}
              value={shown.rcuNoCbs}
              editing={editing}
              placeholder="1-3"
              onChange={(rcuNoCbs) => update({ rcuNoCbs })}
            />
          </div>
        </div>
      )}
      {nodes["option kernel memory"] && (
        <div className="space-y-3">
          <p className="text-xs font-semibold uppercase text-muted-foreground">{t("kernel.memory")}</p>
          <FlagField
            id="kernel-numa-balancing"
            label={t("kernel.disableNumaBalancing")}
            checked={shown.disableNumaBalancing}
            editing={editing}
            onChange={(disableNumaBalancing) => update({ disableNumaBalancing })}
          />
          <div className="max-w-xs">
            <ListField
              id="kernel-default-hugepage-size"
              label={t("kernel.defaultHugepageSize")}
              value={shown.defaultHugepageSize}
              names={values.hugepage_sizes}
              editing={editing}
              onChange={(defaultHugepageSize) => update({ defaultHugepageSize })}
            />
          </div>
        </div>
      )}
      {features.resource_limits.supported && (
        <div className="space-y-3">
          <p className="text-xs font-semibold uppercase text-muted-foreground">{t("kernel.resourceLimits")}</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <TextField
              id="kernel-max-map-count"
              label={t("kernel.maxMapCount")}
              value={shown.maxMapCount}
              editing={editing}
              placeholder={AUTO_LIMIT}
              onChange={(maxMapCount) => update({ maxMapCount })}
            />
            <TextField
              id="kernel-shmmax"
              label={t("kernel.shmmax")}
              value={shown.shmmax}
              editing={editing}
              placeholder={AUTO_LIMIT}
              onChange={(shmmax) => update({ shmmax })}
            />
          </div>
        </div>
      )}
    </EditableCard>
  );
}

/** ``option kernel memory hugepage-size <size> hugepage-count <n>``: one commit per entry. */
export function HugepagesCard({ config, capabilities, canEdit, onRefresh }: AdvancedCardProps) {
  const t = useTranslations("systemAdvanced");
  const tc = useTranslations("common");
  const countProblem = (count: string) =>
    !count
      ? t("errors.required", { field: t("hugepages.count") })
      : inRange(count, HUGEPAGE_COUNT_BOUNDS)
        ? null
        : tc("rangeError", { field: t("hugepages.count"), ...HUGEPAGE_COUNT_BOUNDS });
  return (
    <EntryListCard
      id="hugepages"
      title={t("hugepages.title")}
      emptyText={t("hugepages.empty")}
      nameLabel={t("hugepages.size")}
      valueLabel={t("hugepages.count")}
      entries={(config.options?.kernel?.memory?.hugepage_sizes ?? []).map((h) => ({
        name: h.size,
        value: leafText(h.count),
      }))}
      canEdit={canEdit}
      nameField={{ kind: "select", options: capabilities.values.hugepage_sizes }}
      valueField={{ kind: "text", numeric: true }}
      checkAdd={(_size, count) => countProblem(count)}
      checkEdit={(_size, count) => countProblem(count)}
      onAdd={(size, count) => systemSettingsService.addHugepageSize(size, count)}
      onEdit={(size, count) => systemSettingsService.setHugepageCount(size, count)}
      onRemove={(size) => systemSettingsService.deleteHugepageSize(size)}
      removeTitle={t("hugepages.removeTitle")}
      removeDescription={(size) => t("hugepages.removeConfirm", { size })}
      savedToast={t("hugepages.saved")}
      removedToast={t("hugepages.removed")}
      onChanged={onRefresh}
    />
  );
}
