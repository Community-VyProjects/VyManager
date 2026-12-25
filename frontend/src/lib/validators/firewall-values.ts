/** Value checks the `firewall` rule leaves share (bridge, ipv4 and ipv6). */

import { isIPv4Address, isIPv4Range } from "./ipv4-address";
import { isIPv4Prefix } from "./ipv4-prefix";
import { isIPv6Address, isIPv6Range } from "./ipv6-address";
import { isIPv6WithLength } from "./ipv6-prefix";
import { inRange, type NumberRange } from "./number-range";

/** Description leaves (rule and chain) hold at most this many UTF-8 bytes. */
export const DESCRIPTION_MAX_BYTES = 255;

const CLOCK_TIME = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

/** `HH:MM` or `HH:MM:SS`. */
export function isClockTime(value: string): boolean {
  return CLOCK_TIME.test(value);
}

/** A `YYYY-MM-DD` day that exists: the device checks only the digits and then fails the commit. */
export function isDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(value);
}

/** Digits without a leading zero, in range: `inRange` alone passes a blank or padded value. */
export function isNumberIn(value: string, range: NumberRange): boolean {
  return /^(0|[1-9]\d*)$/.test(value) && inRange(value, range);
}

/** A number, or `a-b` that does not run backwards: set takes `9-5`, the commit refuses it. */
export function isNumberOrSpanIn(value: string, range: NumberRange): boolean {
  const ends = value.split("-");
  if (ends.length === 1) return isNumberIn(value, range);
  return ends.length === 2 && ends.every((end) => isNumberIn(end, range)) && Number(ends[0]) <= Number(ends[1]);
}

/** A `limit rate`: `<n>/<unit>`. */
export function isLimitRate(value: string, count: NumberRange, units: readonly string[]): boolean {
  const [amount, unit, ...rest] = value.split("/");
  return rest.length === 0 && isNumberIn(amount, count) && units.includes(unit);
}

/** `text` split at a leading `!` (match everything else). */
export function splitNegation(text: string): { negated: boolean; value: string } {
  return text.startsWith("!") ? { negated: true, value: text.slice(1) } : { negated: false, value: text };
}

/** A `source|destination address` match of one family: an address, prefix or range, with an optional `!`. */
export function isAddressMatch(text: string, family: "ipv4" | "ipv6"): boolean {
  const { value } = splitNegation(text);
  return family === "ipv4"
    ? isIPv4Address(value) || isIPv4Prefix(value) || isIPv4Range(value)
    : isIPv6Address(value) || isIPv6WithLength(value) || isIPv6Range(value);
}
