"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";

export interface CheckboxGroupProps {
  /** Id of the heading that names the group. */
  labelledBy: string;
  idPrefix: string;
  options: string[];
  selected: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
  labels?: Record<string, string>;
}

/** One checkbox per capability value; a stored value the list lacks stays shown. */
export function CheckboxGroup({ labelledBy, idPrefix, options, selected, onChange, disabled, labels }: CheckboxGroupProps) {
  const extra = selected.filter((value) => !options.includes(value));
  return (
    <div role="group" aria-labelledby={labelledBy} className="flex flex-wrap gap-x-4 gap-y-2">
      {[...options, ...extra].map((value) => {
        const id = `${idPrefix}-${value.replace(/ /g, "-")}`;
        return (
          <div key={value} className="flex items-center space-x-2">
            <Checkbox
              id={id}
              checked={selected.includes(value)}
              onCheckedChange={(checked) =>
                onChange(checked === true ? [...selected, value] : selected.filter((v) => v !== value))
              }
              disabled={disabled}
            />
            <Label htmlFor={id} className="text-sm font-normal cursor-pointer font-mono">
              {labels?.[value] ?? value}
            </Label>
          </div>
        );
      })}
    </div>
  );
}
