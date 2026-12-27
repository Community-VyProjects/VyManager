/**
 * The lab tag syntax most named objects share (pools, route-maps, PKI entries, DHCP networks and
 * classes): `[-_a-zA-Z0-9][\w\-\.\+]*`, ASCII only. A surrounding space is refused.
 */
export function isTagName(value: string): boolean {
  return /^[-_a-zA-Z0-9][\w\-.+]*$/.test(value);
}

/**
 * The lab tag syntax of a firewall zone, chain and flowtable and of a policy route:
 * `[a-zA-Z0-9][\w\-\.]*`, so no leading `-` or `_` and no `+`.
 */
export function isRulesetName(value: string): boolean {
  return /^[a-zA-Z0-9][\w\-.]*$/.test(value);
}

/** The narrower lab name syntax `[-_a-zA-Z0-9]+` (prefix lists, access concentrators, Telegraf tags). */
export function isPlainName(value: string): boolean {
  return /^[-_a-zA-Z0-9]+$/.test(value);
}
