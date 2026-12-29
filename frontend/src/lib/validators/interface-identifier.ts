const INTERFACE_IDENTIFIER_RE = /^::[0-9A-Fa-f]{1,4}(:[0-9A-Fa-f]{1,4}){0,3}$/;

/**
 * An `ipv6 address interface-identifier` value the lab validator accepts: `::` followed by one to
 * four hex groups (`::h[:h[:h[:h]]]`). The value is checked as given: a surrounding space is
 * refused, so the caller passes the same normalized text its emit sends. An empty value is not an
 * identifier.
 */
export function isInterfaceIdentifier(value: string): boolean {
  return INTERFACE_IDENTIFIER_RE.test(value);
}

/**
 * A `ppp-options ipv6-interface-id` or `ipv6-peer-interface-id` value (accel-ppp services): one of the
 * leaf's keywords, or four colon-separated digit groups.
 */
export function isPppInterfaceId(value: string, keywords: readonly string[]): boolean {
  return keywords.includes(value) || /^\d+(:\d+){3}$/.test(value);
}
