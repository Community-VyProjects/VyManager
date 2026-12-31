import type { NumberRange } from "./number-range";
import { utf8Length } from "./utf8-length";

/** A quote character; VyOS refuses either one in any config value at set. */
export type QuoteCharacter = "'" | '"';

/** The first quote character in a config value, or null. */
export function quoteIn(value: string): QuoteCharacter | null {
  const match = /['"]/.exec(value);
  return match ? (match[0] as QuoteCharacter) : null;
}

/** A control character, or half of a surrogate pair, which has no UTF-8 form to send. */
const UNSENDABLE = /[\p{Cc}\p{Cs}]/u;

/** True when a name passed as one CLI word holds whitespace or a control character; the commit fails on such a name. */
export function hasWhitespaceOrControl(value: string): boolean {
  return /[\s\p{Cc}]/u.test(value);
}

/**
 * A password the lab `[^[:space:]]{1,maxBytes}` leaves take (OSPF, RIP), which count UTF-8 bytes, and that is
 * one CLI word: no whitespace, control character or quote.
 */
export function isPasswordWord(value: string, maxBytes: number): boolean {
  return value !== "" && !/\s/.test(value) && !UNSENDABLE.test(value) && quoteIn(value) === null && utf8Length(value) <= maxBytes;
}

/** Text the lab `.{1,maxBytes}` leaves take, which count UTF-8 bytes: spaces too, but no control character or quote. */
export function isLimitedText(value: string, maxBytes: number): boolean {
  return value !== "" && !UNSENDABLE.test(value) && quoteIn(value) === null && utf8Length(value) <= maxBytes;
}

/** Text the lab `[[:ascii:]]{1,max}` leaves take: ASCII characters only, at most `max` of them. */
export function isAsciiText(value: string, max = Number.POSITIVE_INFINITY): boolean {
  return /^[\x00-\x7f]*$/.test(value) && value.length <= max;
}

/** A RADIUS server key is `[[:ascii:]]{1,128}` in every tree that has one. */
export const RADIUS_KEY_MAX = 128;

/** Text the lab `[!-~]{min,max}` leaves take: printable ASCII characters with no space among them. */
export function isPrintableWord(value: string, { min, max }: NumberRange): boolean {
  return /^[\x21-\x7e]+$/.test(value) && value.length >= min && value.length <= max;
}
