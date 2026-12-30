import { texts } from "../save-ops";
import { isIPv4Address, isIPv4Range } from "./ipv4-address";
import { isIPv4Prefix, isIPv4WithLength } from "./ipv4-prefix";
import { ipv6Groups, isIPv6Address } from "./ipv6-address";
import { isIPv6LinkLocal } from "./ipv6-link-local";
import { isIPv6Prefix, isIPv6WithLength } from "./ipv6-prefix";

/**
 * A VyOS `ip-address` leaf value: one IPv4 address (no leading-zero octet) or one IPv6 address
 * (no zone index, no dotted IPv4 tail). A surrounding space is refused: pass the normalized value.
 */
export function isIPAddress(value: string): boolean {
  return isIPv4Address(value) || isIPv6Address(value);
}

/** A VyOS `ip-prefix` value: an `ipv4-prefix` or `ipv6-prefix` (no host bits set). */
export function isIPPrefix(value: string): boolean {
  return isIPv4Prefix(value) || isIPv6Prefix(value);
}

/** A value the lab `ip-address` or `ip-prefix` validator takes: an address, or a prefix with no host bits. */
export function isIPAddressOrPrefix(value: string): boolean {
  return isIPAddress(value) || isIPPrefix(value);
}

/**
 * A value the lab `ip-address` or `ip-cidr` validator takes (`allow-client address`): an address, or
 * one with a prefix length and any host bits. A surrounding space is refused.
 */
export function isIPAddressOrCidr(value: string): boolean {
  return isIPAddress(value) || isIPv4WithLength(value) || isIPv6WithLength(value);
}

/**
 * A value the lab `ip-address` or `ipv6-link-local` validator takes (`listen-address`): an address, or
 * a link-local one with an optional zone (`fe80::1%eth2`). A surrounding space is refused.
 */
export function isIPAddressOrLinkLocal(value: string): boolean {
  return isIPAddress(value) || isIPv6LinkLocal(value);
}

/** An `ip-address` value outside fe80::/10, for a daemon that cannot listen on a link-local address. */
export function isIPAddressNotLinkLocal(value: string): boolean {
  return isIPAddress(value) && !isIPv6LinkLocal(value);
}

/** An address family the family-scoped checks take. */
export type IPFamily = "ipv4" | "ipv6";

/** An `ipv4-address` or `ipv6-address` value of the given family. A surrounding space is refused. */
export function isFamilyAddress(value: string, family: IPFamily): boolean {
  return family === "ipv4" ? isIPv4Address(value) : isIPv6Address(value);
}

/** An `ipv4-prefix` or `ipv6-prefix` value (no host bits) of the given family. A surrounding space is refused. */
export function isFamilyPrefix(value: string, family: IPFamily): boolean {
  return family === "ipv4" ? isIPv4Prefix(value) : isIPv6Prefix(value);
}

/** An address, or a prefix with no host bits, of the given family. A surrounding space is refused. */
export function isFamilyAddressOrPrefix(value: string, family: IPFamily): boolean {
  return isFamilyAddress(value, family) || isFamilyPrefix(value, family);
}

/** An IPv4 address, prefix (no host bits) or `a-b` range. A surrounding space is refused. */
export function isIPv4AddressPrefixOrRange(value: string): boolean {
  return isFamilyAddressOrPrefix(value, "ipv4") || isIPv4Range(value);
}

const FQDN = /^[A-Za-z0-9][-.A-Za-z0-9]*$/;

/** Lab `fqdn` validator: a letter or digit, then letters, digits, `-` and `.`. */
export function isFqdn(value: string): boolean {
  return FQDN.test(value);
}

/** A value the lab `ipv4-address` or `fqdn` validator takes. A surrounding space is refused. */
export function isIPv4AddressOrFqdn(value: string): boolean {
  return isIPv4Address(value) || isFqdn(value);
}

/** A value the lab `ip-address` or `fqdn` validator takes. A surrounding space is refused. */
export function isIPAddressOrFqdn(value: string): boolean {
  return isIPAddress(value) || isFqdn(value);
}

/**
 * The compare key of an address: trimmed, lowercased, and an IPv6 address (as `ipv6Groups` takes
 * it) fully expanded without leading zeros, so `2001:DB8::1` and `2001:db8:0::1` are one address;
 * a `%zone` after it is kept, so `FE80::1%eth0` and `fe80:0::1%eth0` are one link-local address.
 * Text that is not such an IPv6 address keys as its lowercased trimmed self. Only duplicate checks
 * and diff maps use it; the emit sends the text the user typed.
 */
export function canonicalAddress(value: string): string {
  const text = value.trim().toLowerCase();
  const at = text.indexOf("%");
  const address = at < 0 ? text : text.slice(0, at);
  const groups = address.includes(":") ? ipv6Groups(address) : null;
  return groups ? groups.map((group) => group.toString(16)).join(":") + (at < 0 ? "" : text.slice(at)) : text;
}

/**
 * The compare key of a prefix: the canonical address plus the prefix length. A value with more
 * than one `/` keys as its lowercased trimmed self.
 */
export function canonicalPrefix(value: string): string {
  const text = value.trim();
  const parts = text.split("/");
  if (parts.length > 2) return text.toLowerCase();
  return parts.length === 1 ? canonicalAddress(text) : `${canonicalAddress(parts[0])}/${parts[1]}`;
}

/**
 * Compare key (`canonicalPrefix`) to the first text seen for it, for a list of addresses or
 * prefixes: values are trimmed, blanks skipped, and a later spelling of a kept key is dropped.
 */
export function keyed(values: (string | number | null | undefined)[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const value of texts(values)) {
    if (!map.has(canonicalPrefix(value))) map.set(canonicalPrefix(value), value);
  }
  return map;
}
