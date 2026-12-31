"use client";

import { useTranslations } from "next-intl";
import { Checkbox } from "@/components/ui/checkbox";

interface MatchGroupSelectProps {
  id: string;
  label: string;
  /** Configured traffic-match-group names that may be referenced. */
  names: string[];
  selected: string[];
  onChange: (selected: string[]) => void;
  disabled?: boolean;
}

/**
 * Multi pick of traffic-match-groups as a checkbox list. A loaded reference
 * missing from `names` stays listed so it can be seen and cleared.
 */
export function MatchGroupSelect({ id, label, names, selected, onChange, disabled }: MatchGroupSelectProps) {
  const t = useTranslations("qos");
  const listed = [...names, ...selected.filter((name) => !names.includes(name))];
  return (
    <div className="space-y-2">
      <p id={`${id}-label`} className="text-xs font-medium">
        {label}
      </p>
      {listed.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t("matchGroupSelect.none")}</p>
      ) : (
        <div role="group" aria-labelledby={`${id}-label`} className="grid grid-cols-2 gap-2 rounded-md border p-3">
          {listed.map((name, index) => (
            <label key={name} htmlFor={`${id}-${index}`} className="flex items-center gap-2 text-sm">
              <Checkbox
                id={`${id}-${index}`}
                checked={selected.includes(name)}
                onCheckedChange={(on) =>
                  onChange(on ? [...selected, name] : selected.filter((x) => x !== name))
                }
                disabled={disabled}
              />
              <span className="font-mono">{name}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
