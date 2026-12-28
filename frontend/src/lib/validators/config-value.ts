/** A quote character; VyOS refuses either one in any config value at set. */
export type QuoteCharacter = "'" | '"';

/** The first quote character in a config value, or null. */
export function quoteIn(value: string): QuoteCharacter | null {
  const match = /['"]/.exec(value);
  return match ? (match[0] as QuoteCharacter) : null;
}

/** True when a name passed as one CLI word holds whitespace or a control character; the commit fails on such a name. */
export function hasWhitespaceOrControl(value: string): boolean {
  return /[\s\p{Cc}]/u.test(value);
}

/** Text the lab `[[:ascii:]]{1,max}` leaves take: ASCII characters only, at most `max` of them. */
export function isAsciiText(value: string, max = Number.POSITIVE_INFINITY): boolean {
  return /^[\x00-\x7f]*$/.test(value) && value.length <= max;
}

/** A RADIUS server key is `[[:ascii:]]{1,128}` in every tree that has one. */
export const RADIUS_KEY_MAX = 128;
