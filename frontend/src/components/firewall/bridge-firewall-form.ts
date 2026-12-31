import { useTranslations } from "next-intl";
import {
  isNamedChain,
  type BridgeChainProblemKey,
  type BridgeRuleProblemKey,
} from "@/lib/api/firewall-bridge-save-ops";
import { isDescriptionProblem } from "@/lib/validators/description";
import { texts } from "@/lib/save-ops";

/** Rule and default actions the catalog has a label for (`actionOptions.<action>`). */
const ACTION_OPTIONS = ["accept", "continue", "drop", "jump", "queue", "reject", "return", "notrack"] as const;
export type BridgeActionOption = (typeof ACTION_OPTIONS)[number];

export function isActionOption(action: string): action is BridgeActionOption {
  return (ACTION_OPTIONS as readonly string[]).includes(action);
}

/** Label of a chain: a base chain's translated name, a named chain's own name. */
export function useChainLabel(): (chain: string) => string {
  const t = useTranslations("firewallBridge");
  const tc = useTranslations("common");
  return (chain) => {
    if (isNamedChain(chain)) return chain;
    switch (chain) {
      case "input":
        return tc("shown.input");
      case "output":
        return tc("shown.output");
      case "prerouting":
        return t("page.chainPrerouting");
      default:
        return t("page.chainForward");
    }
  };
}

/** Text of a save check's problem. */
export function useBridgeProblemText() {
  const t = useTranslations("firewallBridge");
  const tc = useTranslations("common");
  return (key: BridgeRuleProblemKey | BridgeChainProblemKey, values?: Record<string, string | number>): string =>
    isDescriptionProblem(key) ? tc(key, values) : t(`problems.${key}`, values);
}

/** Days the catalog has a label for (`ruleModal.weekdays.<day>`). */
const LABELLED_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
type Weekday = (typeof LABELLED_DAYS)[number];

export function isWeekday(item: string): item is Weekday {
  return (LABELLED_DAYS as readonly string[]).includes(item);
}

/** Items of a `time weekdays` value (day names, day numbers, a leading `!`). */
export function weekdayItems(value: string): string[] {
  return texts(value.split(","));
}

export function weekdaySelected(value: string, day: string): boolean {
  return weekdayItems(value).includes(day);
}

/** Toggle one day; the day names of `week` keep its order, other loaded items (day numbers, `!`) go first. */
export function toggleWeekday(value: string, day: string, week: readonly string[]): string {
  const items = weekdayItems(value);
  if (items.includes(day)) return items.filter((item) => item !== day).join(",");
  return [...items, day].sort((a, b) => week.indexOf(a) - week.indexOf(b)).join(",");
}

/** Units the catalog has a label for (`ruleModal.rateUnits.<unit>`). */
const LABELLED_RATE_UNITS = ["second", "minute", "hour", "day"] as const;

export function isLabelledRateUnit(unit: string): unit is (typeof LABELLED_RATE_UNITS)[number] {
  return (LABELLED_RATE_UNITS as readonly string[]).includes(unit);
}

/** `limit rate` split for the number box and the unit Select; text without one of `units` stays in the box. */
export function splitLimitRate(rate: string, units: readonly string[]): { amount: string; unit: string | null } {
  const slash = rate.lastIndexOf("/");
  const unit = rate.slice(slash + 1);
  if (slash >= 0 && units.includes(unit)) return { amount: rate.slice(0, slash), unit };
  return { amount: rate, unit: null };
}

export function joinLimitRate(amount: string, unit: string): string {
  return amount.trim() ? `${amount.trim()}/${unit}` : "";
}
