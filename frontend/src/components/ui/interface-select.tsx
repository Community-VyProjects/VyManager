"use client";

import { useTranslations } from "next-intl";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { InterfaceName } from "@/lib/api/show";
import { usePickLists, usePickListText } from "@/hooks/usePickLists";
import {
  fromSelectValue,
  interfaceSelectOptions,
  toSelectValue,
} from "@/lib/interface-select-options";

const PICKS = ["interfaces"] as const;

export interface InterfaceSelectProps {
  /** Currently selected interface name (or sentinel `noneOption.value`). */
  value: string;
  /** Called with the newly selected value. */
  onValueChange: (value: string) => void;
  /**
   * Pre-filtered list of interfaces to display. When provided, the component
   * uses this list as-is and does NOT fetch — callers that need to filter
   * (e.g. ethernet-only, exclude already-used) pass their narrowed list here.
   * When omitted, the component fetches the full interface list itself.
   */
  interfaces?: InterfaceName[];
  /** Optional predicate applied on top of the resolved list. */
  filter?: (iface: InterfaceName) => boolean;
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  /** Accessible name, for a select no label points at (one in a table or list row). */
  ariaLabel?: string;
  /** Class applied to the trigger. */
  className?: string;
  /** Text for the disabled item shown when the list is empty. */
  emptyText?: string;
  /**
   * Optional sentinel option rendered at the top of the list (e.g. "None",
   * "Any", "All"). Use value "" for an optional field: picking it reports "",
   * and an empty `value` shows it as selected.
   */
  noneOption?: { label: string; value: string };
  /** Fixed values the leaf takes besides interface names (e.g. `any`), listed after `noneOption`. */
  extraOptions?: { label: string; value: string }[];
}

/**
 * Shared interface picker. Renders each interface as its name followed by a
 * muted description (nothing is shown when an interface has no description).
 * By default it fetches the full interface list; pass `interfaces` to supply a
 * pre-filtered list while keeping the same look.
 */
export function InterfaceSelect({
  value,
  onValueChange,
  interfaces,
  filter,
  placeholder,
  disabled,
  id,
  ariaLabel,
  className,
  emptyText,
  noneOption,
  extraOptions,
}: InterfaceSelectProps) {
  const t = useTranslations("sharedUi");
  const provided = interfaces !== undefined;
  const { lists, loading, error: loadError } = usePickLists(PICKS, !provided);
  const pickListText = usePickListText();

  let list = provided ? interfaces! : lists.interfaces;
  const loadFailed = !provided && loadError !== null;
  if (filter) list = list.filter(filter);
  // A fixed value is its own item, never a stray interface name.
  const fixed = extraOptions?.some((option) => option.value === value) ?? false;
  list = interfaceSelectOptions(list, fixed ? "" : value, noneOption?.value);

  return (
    <Select
      value={toSelectValue(value, noneOption?.value)}
      onValueChange={(v) => onValueChange(fromSelectValue(v))}
      disabled={disabled}
    >
      <SelectTrigger id={id} aria-label={ariaLabel} className={className}>
        <SelectValue
          placeholder={
            loading
              ? t("interfaceSelect.loading")
              : loadFailed
                ? pickListText("interfaces")
                : (placeholder ?? t("interfaceSelect.placeholder"))
          }
        />
      </SelectTrigger>
      <SelectContent>
        {loadFailed && (
          <div className="px-2 py-1.5 text-sm text-destructive whitespace-pre-wrap">{loadError}</div>
        )}
        {noneOption && (
          <SelectItem value={toSelectValue(noneOption.value, noneOption.value)}>{noneOption.label}</SelectItem>
        )}
        {extraOptions?.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
        {list.length === 0 && !noneOption && !extraOptions?.length && !loadFailed ? (
          <div className="px-2 py-1.5 text-sm text-muted-foreground whitespace-pre-wrap">{emptyText ?? t("interfaceSelect.empty")}</div>
        ) : (
          list.map((iface) => (
            <SelectItem key={iface.name} value={iface.name}>
              <span className="font-mono">{iface.name}</span>
              {iface.description && (
                <span className="text-muted-foreground ml-2 text-xs">{iface.description}</span>
              )}
            </SelectItem>
          ))
        )}
      </SelectContent>
    </Select>
  );
}
