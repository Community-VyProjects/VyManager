"use client";

import { useTranslations } from "next-intl";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  BFD_DEFAULT_INTERVAL,
  BFD_DEFAULT_MULTIPLIER,
  BFD_RANGES,
  type BfdNumberKey,
  type BfdTimerFields,
} from "@/lib/api/bfd-save-ops";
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
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
}

/** One numeric peer or profile leaf; bounds and the default come from bfd-save-ops. */
export function BfdNumberField({ idPrefix, field, value, onChange, disabled }: BfdNumberFieldProps) {
  const t = useTranslations("bfd");
  const tc = useTranslations("common");
  const range = BFD_RANGES[field];
  const fallback = DEFAULTS[field];
  const id = `${idPrefix}-${field}`;
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{t(BFD_NUMBER_LABELS[field])}</Label>
      <Input
        id={id}
        inputMode="numeric"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={
          fallback !== undefined
            ? t("form.defaultPlaceholder", { value: String(fallback) })
            : tc("rangePlaceholder", { min: String(range.min), max: String(range.max) })
        }
        disabled={disabled}
      />
    </div>
  );
}

interface BfdTimerInputsProps {
  idPrefix: string;
  fields: BfdTimerFields;
  onChange: (next: Partial<BfdTimerFields>) => void;
  disabled: boolean;
}

const TIMER_KEYS = ["transmit", "receive", "echoInterval", "multiplier"] as const;

/** The interval leaves shared by `peer` and `profile`. */
export function BfdTimerInputs({ idPrefix, fields, onChange, disabled }: BfdTimerInputsProps) {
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
            value={fields[key]}
            onChange={(value) => onChange({ [key]: value })}
            disabled={disabled}
          />
        ))}
      </div>
    </div>
  );
}
