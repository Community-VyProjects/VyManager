"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import type { HARanges } from "@/lib/api/high-availability";
import type {
  HAGarpDraft,
  HAHealthCheckDraft,
  HATransitionScriptDraft,
} from "@/lib/api/high-availability-save-ops";

/** HA field layout: compact muted labels. */
const FIELD_STYLE = { className: "space-y-1.5", labelClassName: "text-xs text-muted-foreground" } as const;

export function HealthCheckFields({
  value,
  onChange,
  timeoutSupported,
  ranges,
  disabled,
}: {
  value: HAHealthCheckDraft;
  onChange: (value: HAHealthCheckDraft) => void;
  timeoutSupported: boolean;
  ranges: HARanges;
  disabled?: boolean;
}) {
  const t = useTranslations("highAvailability");
  const id = useId();
  const set = (key: keyof HAHealthCheckDraft) => (next: string) => onChange({ ...value, [key]: next });
  return (
    <div className="grid grid-cols-2 gap-3">
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-ping`} className="text-xs text-muted-foreground">{t("pingTarget")}</Label>
        <Input
          id={`${id}-ping`}
          disabled={disabled}
          value={value.ping}
          onChange={(e) => set("ping")(e.target.value)}
          placeholder={t("pingPlaceholder")}
          className="font-mono"
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-script`} className="text-xs text-muted-foreground">{t("scriptPath")}</Label>
        <Input
          id={`${id}-script`}
          value={value.script}
          disabled={disabled}
          onChange={(e) => set("script")(e.target.value)}
          className="font-mono"
        />
      </div>
      <NumberField
        id={`${id}-interval`}
        {...FIELD_STYLE}
        disabled={disabled}
        label={t("intervalSeconds")}
        value={value.interval}
        onChange={set("interval")}
        range={ranges.health_check_interval}
      />
      <NumberField
        id={`${id}-failure-count`}
        {...FIELD_STYLE}
        disabled={disabled}
        label={t("failureCount")}
        value={value.failure_count}
        onChange={set("failure_count")}
        range={ranges.health_check_failure_count}
      />
      {timeoutSupported && (
        <NumberField
          id={`${id}-timeout`}
          {...FIELD_STYLE}
          disabled={disabled}
          label={t("scriptTimeout")}
          value={value.timeout}
          onChange={set("timeout")}
          range={ranges.health_check_timeout}
        />
      )}
    </div>
  );
}

export function GarpFields({
  value,
  onChange,
  ranges,
  disabled,
}: {
  value: HAGarpDraft;
  onChange: (value: HAGarpDraft) => void;
  ranges: HARanges;
  disabled?: boolean;
}) {
  const t = useTranslations("highAvailability");
  const id = useId();
  const set = (key: keyof HAGarpDraft) => (next: string) => onChange({ ...value, [key]: next });
  return (
    <div className="grid grid-cols-2 gap-3">
      <NumberField
        id={`${id}-interval`}
        {...FIELD_STYLE}
        disabled={disabled}
        label={t("intervalSeconds")}
        value={value.interval}
        onChange={set("interval")}
        range={ranges.garp_interval}
        decimal
      />
      <NumberField
        id={`${id}-master-delay`}
        {...FIELD_STYLE}
        disabled={disabled}
        label={t("garpMasterDelay")}
        value={value.master_delay}
        onChange={set("master_delay")}
        range={ranges.garp_master_delay}
      />
      <NumberField
        id={`${id}-master-refresh`}
        {...FIELD_STYLE}
        disabled={disabled}
        label={t("garpMasterRefresh")}
        value={value.master_refresh}
        onChange={set("master_refresh")}
        range={ranges.garp_master_refresh}
      />
      <NumberField
        id={`${id}-master-refresh-repeat`}
        {...FIELD_STYLE}
        disabled={disabled}
        label={t("garpMasterRefreshRepeat")}
        value={value.master_refresh_repeat}
        onChange={set("master_refresh_repeat")}
        range={ranges.garp_master_refresh_repeat}
      />
      <NumberField
        id={`${id}-master-repeat`}
        {...FIELD_STYLE}
        disabled={disabled}
        label={t("garpMasterRepeat")}
        value={value.master_repeat}
        onChange={set("master_repeat")}
        range={ranges.garp_master_repeat}
      />
    </div>
  );
}

export function TransitionScriptFields({
  value,
  onChange,
  disabled,
}: {
  value: HATransitionScriptDraft;
  onChange: (value: HATransitionScriptDraft) => void;
  disabled?: boolean;
}) {
  const t = useTranslations("highAvailability");
  const id = useId();
  const labels = {
    master: t("scriptMaster"),
    backup: t("scriptBackup"),
    fault: t("scriptFault"),
    stop: t("scriptStop"),
  } as const;
  return (
    <div className="grid grid-cols-2 gap-3">
      {(Object.keys(labels) as Array<keyof typeof labels>).map((key) => (
        <div key={key} className="space-y-1.5">
          <Label htmlFor={`${id}-${key}`} className="text-xs text-muted-foreground">{labels[key]}</Label>
          <Input
            id={`${id}-${key}`}
            disabled={disabled}
            value={value[key]}
            onChange={(e) => onChange({ ...value, [key]: e.target.value })}
            className="font-mono"
          />
        </div>
      ))}
    </div>
  );
}
