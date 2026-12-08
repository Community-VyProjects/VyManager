import { LIMIT_RATE_UNITS } from "@/lib/api/firewall-bridge-save-ops";

/** Rule and default actions the catalog has a label for (`actionOptions.<action>`). */
const ACTION_OPTIONS = ["accept", "continue", "drop", "jump", "queue", "reject", "return", "notrack"] as const;
export type BridgeActionOption = (typeof ACTION_OPTIONS)[number];

export function isActionOption(action: string): action is BridgeActionOption {
  return (ACTION_OPTIONS as readonly string[]).includes(action);
}

/** Day names `time weekdays` takes, in week order. */
export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

function weekdayItems(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

export function weekdaySelected(value: string, day: Weekday): boolean {
  return weekdayItems(value).includes(day);
}

/** Toggle one day; other loaded items (day numbers, `!`) stay where they were. */
export function toggleWeekday(value: string, day: Weekday): string {
  const items = weekdayItems(value);
  if (items.includes(day)) return items.filter((item) => item !== day).join(",");
  const days = [...items, day];
  const order = (item: string) => (WEEKDAYS as readonly string[]).indexOf(item);
  return days.sort((a, b) => order(a) - order(b)).join(",");
}

export type LimitRateUnit = (typeof LIMIT_RATE_UNITS)[number];

/** `limit rate` split for the number box and the unit Select; unparsable text stays in the box. */
export function splitLimitRate(rate: string): { amount: string; unit: LimitRateUnit } {
  const match = rate.match(/^(.*)\/(second|minute|hour|day)$/);
  if (match) return { amount: match[1], unit: match[2] as LimitRateUnit };
  return { amount: rate, unit: "second" };
}

export function joinLimitRate(amount: string, unit: LimitRateUnit): string {
  return amount.trim() ? `${amount.trim()}/${unit}` : "";
}
