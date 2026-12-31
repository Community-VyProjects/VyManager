/**
 * The VyOS `interface-address` validator (`ipaddrcheck --allow-loopback
 * --is-valid-intf-address`): an IPv4 or IPv6 address with a prefix length
 * that may sit on an interface. Rows checked against the 1.5 lab are in the
 * test file.
 *
 * Format: no IPv4 leading-zero octet, no IPv6 zone index or dotted IPv4 tail
 * (as `isIPAddress`; the lab refuses `::ffff:1.2.3.4` and `::1.2.3.4`),
 * prefix length in decimal without leading zeros (IPv4 0-32, IPv6 0-128).
 * Then refused:
 * - IPv4 in 0.0.0.0/8, multicast 224.0.0.0/4, and 255.255.255.255/32;
 * - IPv4 below /31, the network (host bits all zero) and broadcast (all one)
 *   address; /31 and /32 take any host;
 * - IPv6 multicast ff00::/8, `::/0` and `::1/128`.
 * Loopback 127.0.0.0/8, class E 240.0.0.0/4, link-local, `::/128`, other
 * `::` prefixes and the hex spelling `::ffff:102:304` pass.
 */
import { ipv4ToNumber, isIPv4Address } from "./ipv4-address";
import { isIPAddress } from "./ip-address";
import { isIPv4Prefix, isIPv4WithLength } from "./ipv4-prefix";
import { ipv6Groups } from "./ipv6-address";
import { isIPv6WithLength } from "./ipv6-prefix";

const PREFIX_RE = /^(0|[1-9]\d{0,2})$/;

function ipv4Allowed(ip: string, prefix: number): boolean {
  const n = ipv4ToNumber(ip);
  const first = Math.floor(n / 2 ** 24);
  if (first === 0 || (first >= 224 && first <= 239) || (n === 2 ** 32 - 1 && prefix === 32)) return false;
  if (prefix >= 31) return true;
  const hostBits = 2 ** (32 - prefix);
  const host = n % hostBits;
  return host !== 0 && host !== hostBits - 1;
}

function ipv6Allowed(g: number[], prefix: number): boolean {
  const zeroUpTo = (n: number) => g.slice(0, n).every((x) => x === 0);
  if (g[0] >= 0xff00) return false;
  if (zeroUpTo(8) && prefix === 0) return false;
  if (zeroUpTo(7) && g[7] === 1 && prefix === 128) return false;
  return true;
}

export function isInterfaceAddress(value: string): boolean {
  const slash = value.lastIndexOf("/");
  if (slash < 0) return false;
  const ip = value.slice(0, slash);
  const prefixText = value.slice(slash + 1);
  if (!PREFIX_RE.test(prefixText)) return false;
  const prefix = Number(prefixText);
  if (ip.includes(":")) {
    const groups = ipv6Groups(ip);
    return groups !== null && prefix <= 128 && ipv6Allowed(groups, prefix);
  }
  return isIPv4Address(ip) && prefix <= 32 && ipv4Allowed(ip, prefix);
}

/**
 * A value of a leaf the lab `ip-address` and `ip-host` validators check (a VRRP virtual address): an
 * address, or the address of a host with its prefix length. An IPv4 network address below /31 is
 * refused, and so is an IPv6 one below /127 unless `ipv6Networks` (1.5 takes it); `::/0` always is.
 */
export function isVirtualAddress(value: string, ipv6Networks: boolean): boolean {
  if (isIPv4WithLength(value)) return /\/3[12]$/.test(value) || !isIPv4Prefix(value);
  if (!isIPv6WithLength(value)) return isIPAddress(value);
  const net = ipv6Network(value);
  return net === null || net.prefix >= 127 || (ipv6Networks && net.prefix > 0);
}

/** An IPv6 `address/prefix` whose host bits are all zero (a network address). */
export function ipv6Network(value: string): { prefix: number } | null {
  const slash = value.lastIndexOf("/");
  const groups = slash < 0 ? null : ipv6Groups(value.slice(0, slash));
  if (!groups) return null;
  const prefix = Number(value.slice(slash + 1));
  for (let bit = prefix; bit < 128; bit += 1) {
    if ((groups[Math.floor(bit / 16)] >> (15 - (bit % 16))) & 1) return null;
  }
  return { prefix };
}

/**
 * An IPv6 network address (all-zero host bits) below /127. VyOS 1.4 (`ip-host`) refuses it as an
 * interface address; an all-zero-host /127 is a host pair and commits.
 */
export function ipv6NetworkBelowHostRoute(value: string): boolean {
  const net = ipv6Network(value);
  return net !== null && net.prefix < 127;
}
