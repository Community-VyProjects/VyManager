import { isIPv6Prefix } from "./ipv6-prefix";

/**
 * An `ipv6 address eui64` prefix as both labs take it: an IPv6 /64 with the
 * interface-id bits all zero, no zone index and no dotted IPv4 tail. 1.4 also
 * accepts interface-id bits (`2001:db8::1/64`) and 1.5 rejects them, so the
 * stricter rule holds on both.
 */
export function isEui64Prefix(value: string): boolean {
  return value.endsWith("/64") && isIPv6Prefix(value);
}
