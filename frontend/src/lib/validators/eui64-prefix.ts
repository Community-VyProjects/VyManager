import { isValidIPv6CIDR } from "./firewall";
import { ipv6Groups } from "./interface-address";

/**
 * An `ipv6 address eui64` prefix as both labs take it: an IPv6 /64 with the
 * interface-id bits all zero, no zone index and no dotted IPv4 tail. 1.4 also
 * accepts interface-id bits (`2001:db8::1/64`) and 1.5 rejects them, so the
 * stricter rule holds on both.
 */
export function isEui64Prefix(value: string): boolean {
  if (!value.endsWith("/64") || /[%.]/.test(value) || !isValidIPv6CIDR(value)) return false;
  return ipv6Groups(value.slice(0, -3)).slice(4).every((g) => g === 0);
}
