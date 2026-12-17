"use client";

import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { NumberRange } from "@/lib/validators/number-range";

interface NumberFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** The served bounds; the placeholder shows them unless `placeholder` is given. */
  range: NumberRange | undefined;
  placeholder?: string;
  disabled?: boolean;
  /** Wrapper classes (default `space-y-2`). */
  className?: string;
  mono?: boolean;
}

/**
 * A numeric leaf as text (`inputMode="numeric"`). A number input reports "" for text it cannot parse,
 * which a save would read as a cleared leaf; the save check rejects bad text with the served range instead.
 */
export function NumberField({
  id,
  label,
  value,
  onChange,
  range,
  placeholder,
  disabled,
  className,
  mono,
}: NumberFieldProps) {
  const tc = useTranslations("common");
  return (
    <div className={className ?? "space-y-2"}>
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        inputMode="numeric"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder ?? (range ? tc("rangePlaceholder", { min: range.min, max: range.max }) : undefined)}
        disabled={disabled}
        className={mono ? "font-mono" : undefined}
      />
    </div>
  );
}
