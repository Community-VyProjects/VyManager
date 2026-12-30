"use client";

/** Small controls the interface dialogs share: a labelled value picker and a multi-pick of fixed values. */

import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { NamedListSelect } from "@/components/ui/named-list-select";

/** Shown in an empty secret input while the device holds a value for it. */
export const STORED_SECRET_DOTS = "••••••••";

/** A leaf with a fixed value list; the empty item (`noneLabel`) clears it. */
export function SelectField({
  id,
  label,
  value,
  names,
  onChange,
  noneLabel,
  labels,
  required,
  disabled,
}: {
  id: string;
  label: string;
  value: string;
  names: string[];
  onChange: (value: string) => void;
  noneLabel: string;
  labels?: Record<string, string>;
  /** Marks the label of a pick the save check requires. */
  required?: boolean;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>
        {label}
        {required && <span className="text-destructive"> *</span>}
      </Label>
      <NamedListSelect
        id={id}
        value={value}
        names={names}
        onValueChange={onChange}
        noneLabel={noneLabel}
        labels={labels}
        disabled={disabled}
      />
    </div>
  );
}

/** A `multi:` leaf with a fixed value list: one checkbox per value, shown as the CLI takes it. */
export function ValueChecks({
  id,
  label,
  values,
  selected,
  onChange,
  disabled,
  emptyText,
}: {
  id: string;
  label: string;
  values: string[];
  selected: string[];
  onChange: (selected: string[]) => void;
  disabled?: boolean;
  /** Shown when there is nothing to tick. */
  emptyText?: string;
}) {
  // A stored value missing from the served list stays visible so it can be removed.
  const options = [...values, ...selected.filter((v) => !values.includes(v))];
  return (
    <div role="group" aria-labelledby={`${id}-label`} className="space-y-2">
      <p id={`${id}-label`} className="text-sm font-medium leading-none">
        {label}
      </p>
      {options.length === 0 && emptyText && <p className="text-xs text-muted-foreground">{emptyText}</p>}
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        {options.map((value, i) => (
          <div key={value} className="flex items-center gap-2">
            <Checkbox
              id={`${id}-${i}`}
              checked={selected.includes(value)}
              disabled={disabled}
              onCheckedChange={(c) => onChange(c === true ? [...selected, value] : selected.filter((v) => v !== value))}
            />
            <Label htmlFor={`${id}-${i}`} className="font-mono font-normal">
              {value}
            </Label>
          </div>
        ))}
      </div>
    </div>
  );
}
