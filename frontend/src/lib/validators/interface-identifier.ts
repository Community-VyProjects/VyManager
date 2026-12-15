const INTERFACE_IDENTIFIER_RE = /^::[0-9A-Fa-f]{1,4}(:[0-9A-Fa-f]{1,4}){0,3}$/;

/**
 * An `ipv6 address interface-identifier` value the lab validator accepts: `::` followed by one to
 * four hex groups (`::h[:h[:h[:h]]]`). Surrounding spaces are ignored, as every caller's normalizer
 * trims before the emit; an empty value is not an identifier.
 */
export function isInterfaceIdentifier(value: string): boolean {
  return INTERFACE_IDENTIFIER_RE.test(value.trim());
}
