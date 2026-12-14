import { isValidIPv6CIDR } from "./firewall";

/** The eight 16-bit groups of an IPv6 address, or null (no dotted tail). */
function ipv6Groups(ip: string): number[] | null {
  if (ip.includes(".")) return null;
  const halves = ip.split("::");
  if (halves.length > 2) return null;
  const part = (s: string) => (s ? s.split(":").map((g) => parseInt(g, 16)) : []);
  const head = part(halves[0]);
  const tail = halves.length === 2 ? part(halves[1]) : [];
  const fill = halves.length === 2 ? 8 - head.length - tail.length : 0;
  const groups = [...head, ...Array<number>(Math.max(fill, 0)).fill(0), ...tail];
  return groups.length === 8 && groups.every((g) => Number.isInteger(g)) ? groups : null;
}

/**
 * An `ipv6 address eui64` prefix as both labs take it: an IPv6 /64 with the
 * interface-id bits all zero. 1.4 also accepts host bits (`2001:db8::1/64`)
 * and 1.5 rejects them, so the stricter rule holds on both.
 */
export function isEui64Prefix(value: string): boolean {
  if (!value.endsWith("/64") || !isValidIPv6CIDR(value)) return false;
  const groups = ipv6Groups(value.slice(0, -3));
  return groups !== null && groups.slice(4).every((g) => g === 0);
}
