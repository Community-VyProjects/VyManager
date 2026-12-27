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
