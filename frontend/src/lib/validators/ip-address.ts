import { isIPv4Address } from "./ipv4-address";
import { isIPv4Prefix } from "./ipv4-prefix";
import { isIPv6Address } from "./ipv6-address";
import { isIPv6Prefix } from "./ipv6-prefix";

/**
 * A VyOS `ip-address` leaf value: one IPv4 address (no leading-zero octet) or one IPv6 address
 * (no zone index, no dotted IPv4 tail). Surrounding spaces are ignored.
 */
export function isIPAddress(value: string): boolean {
  return isIPv4Address(value) || isIPv6Address(value);
}

/** A VyOS `ip-prefix` value: an `ipv4-prefix` or `ipv6-prefix` (no host bits set). */
export function isIPPrefix(value: string): boolean {
  return isIPv4Prefix(value) || isIPv6Prefix(value);
}

/** Lab `fqdn` validator: a letter or digit, then letters, digits, `-` and `.`. */
const FQDN = /^[A-Za-z0-9][-.A-Za-z0-9]*$/;

/** A value the lab `ip-address` or `fqdn` validator takes (surrounding spaces ignored). */
export function isIPAddressOrFqdn(value: string): boolean {
  const text = value.trim();
  return isIPAddress(text) || FQDN.test(text);
}

/**
 * The compare key of an address: trimmed, lowercased, and an IPv6 address fully expanded without
 * leading zeros, so `2001:DB8::1` and `2001:db8:0::1` are one address. Only duplicate checks and
 * diff maps use it; the emit sends the text the user typed.
 */
export function canonicalAddress(value: string): string {
  const text = value.trim().toLowerCase();
  if (!text.includes(":") || text.includes(".")) return text;
  const [head, tail] = text.includes("::") ? text.split("::") : [text, null];
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === null ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return groups.map((group) => group.replace(/^0+(?=.)/, "")).join(":");
}

/** The compare key of a prefix: the canonical address plus the prefix length. */
export function canonicalPrefix(value: string): string {
  const [address, length] = value.trim().split("/");
  return length === undefined ? canonicalAddress(address) : `${canonicalAddress(address)}/${length}`;
}
