/**
 * A lab `host-name` value: `[A-Za-z0-9][-.A-Za-z0-9]*[A-Za-z0-9]`, so two characters or more with a
 * letter or digit at each end. A surrounding space is refused.
 */
export function isHostName(value: string): boolean {
  return /^[A-Za-z0-9][-.A-Za-z0-9]*[A-Za-z0-9]$/.test(value);
}
