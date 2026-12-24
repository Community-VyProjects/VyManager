/**
 * The eight 16-bit groups of an IPv6 address as the VyOS `ipv6-address` validator takes it: hex
 * groups with at most one `::`, no zone index, no prefix length and no dotted IPv4 tail (both labs
 * refuse `::ffff:1.2.3.4`). Null when the text is not such an address.
 */
export function ipv6Groups(addr: string): number[] | null {
  if (!/^[0-9a-fA-F:]+$/.test(addr) || !addr.includes(":")) return null;
  const halves = addr.split("::");
  if (halves.length > 2) return null;
  const parse = (part: string): string[] | null => {
    if (part === "") return [];
    const groups = part.split(":");
    return groups.every((g) => /^[0-9a-fA-F]{1,4}$/.test(g)) ? groups : null;
  };
  const head = parse(halves[0]);
  const tail = halves.length === 2 ? parse(halves[1]) : [];
  if (!head || !tail) return null;
  if (halves.length === 1 && head.length !== 8) return null;
  if (halves.length === 2 && head.length + tail.length > 7) return null;
  const zeros = Array<string>(8 - head.length - tail.length).fill("0");
  return [...head, ...zeros, ...tail].map((g) => parseInt(g, 16));
}

/**
 * One IPv6 address the VyOS `ipv6-address` validator accepts (see `ipv6Groups`). The value is
 * checked as given: a surrounding space is refused, as in `isIPv4Address`, so the caller passes
 * the same normalized text its emit sends. An empty value is not an address.
 */
export function isIPv6Address(value: string): boolean {
  return ipv6Groups(value) !== null;
}

/**
 * An `ipv6-range` value: two IPv6 addresses joined by `-`, no spaces, the first not above the
 * second. The value is checked as given (a surrounding space is refused).
 */
export function isIPv6Range(value: string): boolean {
  const ends = value.split("-").map(ipv6Groups);
  if (ends.length !== 2) return false;
  const [first, last] = ends;
  if (!first || !last) return false;
  const at = first.findIndex((group, i) => group !== last[i]);
  return at === -1 || first[at] < last[at];
}
