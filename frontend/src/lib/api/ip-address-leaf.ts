import { isIPAddress } from "./bgp-ranges";

/**
 * A VyOS `ip-address` leaf value: an IPv4 or IPv6 address with no zone index
 * and no IPv6 dotted IPv4 tail (ipaddrcheck rejects `::ffff:192.0.2.1`).
 */
export function isIPAddressLeaf(value: string): boolean {
  return isIPAddress(value) && !(value.includes(":") && value.includes("."));
}
