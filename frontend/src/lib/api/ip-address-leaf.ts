import { isIPAddress } from "./bgp-ranges";

/**
 * A VyOS `ip-address` leaf value: an IPv4 or IPv6 address with no zone index
 * and no IPv6 dotted IPv4 tail (ipaddrcheck rejects `::ffff:192.0.2.1`).
 */
export function isIPAddressLeaf(value: string): boolean {
  return isIPAddress(value) && !(value.includes(":") && value.includes("."));
}

/** Lab `fqdn` validator: a letter or digit, then letters, digits, `-` and `.`. */
const FQDN = /^[A-Za-z0-9][-.A-Za-z0-9]*$/;

/** A value the lab `ip-address` or `fqdn` validator takes (surrounding spaces ignored). */
export function isIPAddressOrFqdn(value: string): boolean {
  const text = value.trim();
  return isIPAddressLeaf(text) || FQDN.test(text);
}
