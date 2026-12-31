"use client";

import { useTranslations } from "next-intl";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import {
  BFD_DEFAULT_INTERVAL,
  BFD_DEFAULT_MULTIPLIER,
  BFD_RANGE_KEYS,
  type BfdNumberKey,
  type BfdTimerFields,
} from "@/lib/api/bfd-save-ops";
import type { BfdRanges } from "@/lib/api/bfd";
import { BFD_NUMBER_LABELS } from "./useBfdProblemText";

const DEFAULTS: Partial<Record<BfdNumberKey, number>> = {
  transmit: BFD_DEFAULT_INTERVAL,
  receive: BFD_DEFAULT_INTERVAL,
  multiplier: BFD_DEFAULT_MULTIPLIER,
};

interface BfdCheckProps {
  id: string;
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled: boolean;
}

/** One flag leaf (shutdown, passive, echo-mode, multihop) as a labelled checkbox. */
export function BfdCheck({ id, label, checked, onChange, disabled }: BfdCheckProps) {
  return (
    <div className="flex items-center space-x-3">
      <Checkbox id={id} checked={checked} onCheckedChange={(value) => onChange(value === true)} disabled={disabled} />
      <Label htmlFor={id} className="cursor-pointer">
        {label}
      </Label>
    </div>
  );
}

interface BfdNumberFieldProps {
  /** Element id prefix of the dialog (`bfd-peer`, `bfd-profile`). */
  idPrefix: string;
  field: BfdNumberKey;
  ranges: BfdRanges;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
}

/** One numeric peer or profile leaf; the bounds are served, the default comes from bfd-save-ops. */
export function BfdNumberField({ idPrefix, field, ranges, value, onChange, disabled }: BfdNumberFieldProps) {
  const t = useTranslations("bfd");
  const tc = useTranslations("common");
  const fallback = DEFAULTS[field];
  return (
    <NumberField
      id={`${idPrefix}-${field}`}
      label={t(BFD_NUMBER_LABELS[field])}
      value={value}
      onChange={onChange}
      range={ranges[BFD_RANGE_KEYS[field]]}
      placeholder={fallback !== undefined ? tc("defaultPlaceholder", { value: String(fallback) }) : undefined}
      disabled={disabled}
    />
  );
}

interface BfdTimerInputsProps {
  idPrefix: string;
  fields: BfdTimerFields;
  ranges: BfdRanges;
  onChange: (next: Partial<BfdTimerFields>) => void;
  disabled: boolean;
}

const TIMER_KEYS = ["transmit", "receive", "echoInterval", "multiplier"] as const;

/** The interval leaves shared by `peer` and `profile`. */
export function BfdTimerInputs({ idPrefix, fields, ranges, onChange, disabled }: BfdTimerInputsProps) {
  const t = useTranslations("bfd");
  return (
    <div className="space-y-3">
      <h4 className="text-sm font-medium">{t("form.timerIntervals")}</h4>
      <div className="grid grid-cols-2 gap-4">
        {TIMER_KEYS.map((key) => (
          <BfdNumberField
            key={key}
            idPrefix={idPrefix}
            field={key}
            ranges={ranges}
            value={fields[key]}
            onChange={(value) => onChange({ [key]: value })}
            disabled={disabled}
          />
        ))}
      </div>
    </div>
  );
}
