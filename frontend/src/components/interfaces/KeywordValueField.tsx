"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  CUSTOM_ITEM,
  CUSTOM_UNTYPED,
  UNSET_ITEM,
  customValue,
  itemOfValue,
  keywordItem,
  valueOfItem,
} from "@/lib/keyword-value-mode";

interface KeywordValueFieldProps {
  id: string;
  label: string;
  /** The leaf's keywords, one item each. */
  keywords: readonly { value: string; label: string }[];
  /** Item labels: unset, a typed value (also the value input's aria-label). */
  labels: Record<"none" | "custom", string>;
  /** Placeholder of the value input. */
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
  /** The denser control size the MACsec and VXLAN dialogs use. */
  compact?: boolean;
  /** Extra classes of the value input (`font-mono` for a hex value). */
  inputClassName?: string;
  /** `numeric` when the typed value is a number. */
  inputMode?: "numeric";
  /** Marks the label of a field the save check requires. */
  required?: boolean;
  disabled?: boolean;
}

/**
 * A leaf that takes a keyword or a typed value: unset, a keyword, or custom. Custom with nothing
 * typed reports `CUSTOM_UNTYPED`, which the save checks refuse; only the unset item reports "".
 */
export function KeywordValueField({
  id,
  label,
  keywords,
  labels,
  placeholder,
  value,
  onChange,
  compact,
  inputClassName,
  inputMode,
  required,
  disabled,
}: KeywordValueFieldProps) {
  const values = keywords.map((k) => k.value);
  const item = itemOfValue(value, values);
  const size = compact ? "h-8 text-sm" : "";
  return (
    <div className="space-y-2">
      <Label htmlFor={id} className={compact ? "text-xs" : undefined}>
        {label}
        {required && <span className="text-destructive"> *</span>}
      </Label>
      <Select
        value={item}
        onValueChange={(picked) => onChange(valueOfItem(picked, values))}
        disabled={disabled}
      >
        <SelectTrigger id={id} className={size || undefined}><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={UNSET_ITEM}>{labels.none}</SelectItem>
          {keywords.map((k) => (
            <SelectItem key={k.value} value={keywordItem(k.value)}>{k.label}</SelectItem>
          ))}
          <SelectItem value={CUSTOM_ITEM}>{labels.custom}</SelectItem>
        </SelectContent>
      </Select>
      {item === CUSTOM_ITEM && (
        <Input
          id={`${id}Value`}
          aria-label={labels.custom}
          value={value === CUSTOM_UNTYPED ? "" : value}
          onChange={(e) => onChange(customValue(e.target.value))}
          placeholder={placeholder}
          className={[size, inputClassName].filter(Boolean).join(" ") || undefined}
          inputMode={inputMode}
          disabled={disabled}
        />
      )}
    </div>
  );
}
