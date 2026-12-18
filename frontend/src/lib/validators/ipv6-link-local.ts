import { ipv6Groups } from "./ipv6-address";

/**
 * A VyOS `ipv6-link-local` value: an IPv6 address as `ipv6Groups` takes it inside fe80::/10, with
 * an optional `%<zone>` where the zone is a non-empty interface name without whitespace or `%`.
 * `fe8::1` is 0x0fe8, not link-local. A surrounding space is refused: pass the normalized value.
 */
export function isIPv6LinkLocal(value: string): boolean {
  const [address, zone, extra] = value.split("%");
  if (extra !== undefined) return false;
  if (zone !== undefined && !/^\S+$/.test(zone)) return false;
  const groups = ipv6Groups(address);
  return groups !== null && (groups[0] & 0xffc0) === 0xfe80;
}
