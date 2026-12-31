"use client";

import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import type { NumberRange } from "@/lib/validators/number-range";
import { OptionalText } from "@/components/ui/optional-text";

interface NumberFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** The served bounds; the placeholder shows them unless `placeholder` is given. */
  range: NumberRange | null | undefined;
  placeholder?: string;
  disabled?: boolean;
  /** Wrapper classes (default `space-y-2`). */
  className?: string;
  labelClassName?: string;
  /** Extra input classes (compact height, max width, locked-identity background). */
  inputClassName?: string;
  mono?: boolean;
  /** The leaf takes a fraction (`inputMode="decimal"`). */
  decimal?: boolean;
  /** Says on the label that the field may stay empty. */
  optional?: boolean;
  /** Marks the label of a field the save check requires. */
  required?: boolean;
  /** The leaf takes a minus sign, which a numeric touch keypad does not have. */
  signed?: boolean;
  /** The browser's fill hint (a sign-in code: `one-time-code`). */
  autoComplete?: string;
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
  labelClassName,
  inputClassName,
  mono,
  decimal,
  signed,
  optional,
  required,
  autoComplete,
}: NumberFieldProps) {
  const tc = useTranslations("common");
  return (
    <div className={className ?? "space-y-2"}>
      <Label htmlFor={id} className={labelClassName}>
        {optional ? <OptionalText label={label} /> : label}
        {required && <span className="text-destructive"> *</span>}
      </Label>
      <Input
        id={id}
        inputMode={signed ? "text" : decimal ? "decimal" : "numeric"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder ?? (range ? tc("rangePlaceholder", { min: range.min, max: range.max }) : undefined)}
        disabled={disabled}
        autoComplete={autoComplete}
        className={cn(mono && "font-mono", inputClassName) || undefined}
      />
    </div>
  );
}
