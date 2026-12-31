"use client";

import { quickFilterValues, toggledFilter } from "@/lib/monitoring/quick-filter";
import { cn } from "@/lib/utils";

interface CountFilterButtonsProps<T extends string> {
  order: readonly T[];
  counts: Partial<Record<T, number>>;
  active: T | null;
  onChange: (value: T | null) => void;
  activeClassName: (value: T) => string;
  label?: (value: T) => string;
}

/** One button per value with rows, showing its count; pressing it filters on that value, pressing it again stops. */
export function CountFilterButtons<T extends string>({
  order,
  counts,
  active,
  onChange,
  activeClassName,
  label,
}: CountFilterButtonsProps<T>) {
  return (
    <>
      {quickFilterValues(order, counts, active).map((value) => (
        <button
          key={value}
          type="button"
          aria-pressed={active === value}
          onClick={() => onChange(toggledFilter(active, value))}
          className={cn(
            "inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors",
            active === value
              ? activeClassName(value)
              : "border-border text-muted-foreground hover:text-foreground hover:bg-muted"
          )}
        >
          {label ? label(value) : value} {counts[value] ?? 0}
        </button>
      ))}
    </>
  );
}
