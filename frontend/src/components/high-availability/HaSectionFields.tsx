"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  HA_RANGES,
  type HAGarpDraft,
  type HAHealthCheckDraft,
  type HATransitionScriptDraft,
} from "@/lib/api/high-availability-save-ops";

function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  min: number;
  max: number;
  step?: string;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs text-muted-foreground">{label}</Label>
      <Input
        id={id}
        type="number"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

export function HealthCheckFields({
  value,
  onChange,
  timeoutSupported,
  disabled,
}: {
  value: HAHealthCheckDraft;
  onChange: (value: HAHealthCheckDraft) => void;
  timeoutSupported: boolean;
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
        disabled={disabled}
        label={t("intervalSeconds")}
        value={value.interval}
        onChange={set("interval")}
        {...HA_RANGES.health_check_interval}
      />
      <NumberField
        disabled={disabled}
        label={t("failureCount")}
        value={value.failure_count}
        onChange={set("failure_count")}
        {...HA_RANGES.health_check_failure_count}
      />
      {timeoutSupported && (
        <NumberField
          disabled={disabled}
          label={t("scriptTimeout")}
          value={value.timeout}
          onChange={set("timeout")}
          {...HA_RANGES.health_check_timeout}
        />
      )}
    </div>
  );
}

export function GarpFields({
  value,
  onChange,
  disabled,
}: {
  value: HAGarpDraft;
  onChange: (value: HAGarpDraft) => void;
  disabled?: boolean;
}) {
  const t = useTranslations("highAvailability");
  const set = (key: keyof HAGarpDraft) => (next: string) => onChange({ ...value, [key]: next });
  return (
    <div className="grid grid-cols-2 gap-3">
      <NumberField
        disabled={disabled}
        label={t("intervalSeconds")}
        value={value.interval}
        onChange={set("interval")}
        step="0.001"
        {...HA_RANGES.garp_interval}
      />
      <NumberField
        disabled={disabled}
        label={t("garpMasterDelay")}
        value={value.master_delay}
        onChange={set("master_delay")}
        {...HA_RANGES.garp_master_delay}
      />
      <NumberField
        disabled={disabled}
        label={t("garpMasterRefresh")}
        value={value.master_refresh}
        onChange={set("master_refresh")}
        {...HA_RANGES.garp_master_refresh}
      />
      <NumberField
        disabled={disabled}
        label={t("garpMasterRefreshRepeat")}
        value={value.master_refresh_repeat}
        onChange={set("master_refresh_repeat")}
        {...HA_RANGES.garp_master_refresh_repeat}
      />
      <NumberField
        disabled={disabled}
        label={t("garpMasterRepeat")}
        value={value.master_repeat}
        onChange={set("master_repeat")}
        {...HA_RANGES.garp_master_repeat}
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
