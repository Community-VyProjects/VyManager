import { useTranslations } from "next-intl";
import {
  LIMIT_RATE_UNITS,
  isNamedChain,
  type BridgeChainProblemKey,
  type BridgeRuleProblemKey,
} from "@/lib/api/firewall-bridge-save-ops";
import { isDescriptionProblem } from "@/lib/validators/description";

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

/** Text of a save check's problem; a description's is the one every firewall screen shows. */
export function useBridgeProblemText() {
  const t = useTranslations("firewallBridge");
  const td = useTranslations("firewallCommon");
  return (key: BridgeRuleProblemKey | BridgeChainProblemKey, values?: Record<string, string | number>): string =>
    isDescriptionProblem(key) ? td(`description.${key}`, values) : t(`problems.${key}`, values);
}

/** Day names `time weekdays` takes, in week order. */
export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export function isWeekday(item: string): item is Weekday {
  return (WEEKDAYS as readonly string[]).includes(item);
}

/** Items of a `time weekdays` value (day names, day numbers, a leading `!`). */
export function weekdayItems(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

export function weekdaySelected(value: string, day: Weekday): boolean {
  return weekdayItems(value).includes(day);
}

/** Toggle one day; day names keep week order, other loaded items (day numbers, `!`) go first. */
export function toggleWeekday(value: string, day: Weekday): string {
  const items = weekdayItems(value);
  if (items.includes(day)) return items.filter((item) => item !== day).join(",");
  const order = (item: string) => (WEEKDAYS as readonly string[]).indexOf(item);
  return [...items, day].sort((a, b) => order(a) - order(b)).join(",");
}

export type LimitRateUnit = (typeof LIMIT_RATE_UNITS)[number];

const LIMIT_RATE_PARTS = new RegExp(`^(.*)/(${LIMIT_RATE_UNITS.join("|")})$`);

/** `limit rate` split for the number box and the unit Select; text without a unit stays in the box. */
export function splitLimitRate(rate: string): { amount: string; unit: LimitRateUnit | null } {
  const match = rate.match(LIMIT_RATE_PARTS);
  if (match) return { amount: match[1], unit: match[2] as LimitRateUnit };
  return { amount: rate, unit: null };
}

export function joinLimitRate(amount: string, unit: LimitRateUnit): string {
  return amount.trim() ? `${amount.trim()}/${unit}` : "";
}
