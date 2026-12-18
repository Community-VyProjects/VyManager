"use client";

import { useTranslations } from "next-intl";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Check } from "lucide-react";

interface SSHAlgorithmSelectProps {
  label: string;
  /** The capability's allowed values. */
  options: string[];
  /** In preference order: a pick is appended. */
  selected: string[];
  onChange: (values: string[]) => void;
  /** While a save runs: the badges are not form controls, so a disabled fieldset does not stop them. */
  disabled?: boolean;
}

/**
 * Toggle-badge multi-select for a fixed list of algorithm options. A loaded
 * value missing from the options stays listed so it can be removed. Empty
 * selection means "use the VyOS defaults".
 */
export function SSHAlgorithmSelect({ label, options, selected, onChange, disabled = false }: SSHAlgorithmSelectProps) {
  const t = useTranslations("ssh");
  const listed = [...options, ...selected.filter((value) => !options.includes(value))];
  const toggle = (value: string) => {
    if (disabled) return;
    onChange(selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value]);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label className="text-sm font-medium">{label}</Label>
        {selected.length > 0 && (
          <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={() => onChange([])} disabled={disabled}>
            {t("algorithms.clear", { count: selected.length })}
          </Button>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {listed.map((option) => {
          const isSelected = selected.includes(option);
          return (
            <Badge
              key={option}
              variant={isSelected ? "default" : "outline"}
              className={`font-mono text-xs gap-1 select-none ${disabled ? "opacity-50" : "cursor-pointer"}`}
              role="checkbox"
              aria-checked={isSelected}
              aria-disabled={disabled}
              tabIndex={disabled ? -1 : 0}
              onClick={() => toggle(option)}
              onKeyDown={(e) => {
                if (e.key === " " || e.key === "Enter") {
                  e.preventDefault();
                  toggle(option);
                }
              }}
            >
              {isSelected && <Check className="h-3 w-3" />}
              {option}
            </Badge>
          );
        })}
      </div>
      {selected.length === 0 && (
        <p className="text-xs text-muted-foreground">{t("algorithms.noneSelected")}</p>
      )}
    </div>
  );
}
