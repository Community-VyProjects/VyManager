"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { showService, InterfaceName } from "@/lib/api/show";
import {
  fromSelectValue,
  interfaceSelectOptions,
  toSelectValue,
} from "@/lib/interface-select-options";
import { answeredMessage } from "@/lib/api-error";
import { isRefused } from "@/lib/refused-reads";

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
  className,
  emptyText,
  noneOption,
  extraOptions,
}: InterfaceSelectProps) {
  const t = useTranslations("sharedUi");
  const provided = interfaces !== undefined;
  const [fetched, setFetched] = useState<InterfaceName[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (provided) return;
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- show loading while fetching interface options
    setLoading(true);
    showService
      .getAllInterfaces()
      .then((res) => {
        if (!active) return;
        setFetched(res.interfaces);
        setLoadError(null);
      })
      .catch((err) => {
        // A failed load is an error, not an empty interface list ("" when it gave no message). A 403
        // leaves the picker empty: the user may not read the interfaces.
        if (!active) return;
        setFetched([]);
        setLoadError(isRefused(err) ? null : answeredMessage(err, ""));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [provided]);

  let list = provided ? interfaces! : fetched;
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
      <SelectTrigger id={id} className={className}>
        <SelectValue
          placeholder={
            loading
              ? t("interfaceSelect.loading")
              : loadFailed
                ? t("interfaceSelect.loadFailed")
                : (placeholder ?? t("interfaceSelect.placeholder"))
          }
        />
      </SelectTrigger>
      <SelectContent>
        {loadFailed && (
          <div className="px-2 py-1.5 text-sm text-destructive whitespace-pre-wrap">{loadError || t("interfaceSelect.loadFailed")}</div>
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
          <div className="px-2 py-1.5 text-sm text-muted-foreground">{emptyText ?? t("interfaceSelect.empty")}</div>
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
