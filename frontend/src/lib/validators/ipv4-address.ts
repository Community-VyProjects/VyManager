/**
 * One IPv4 address the VyOS `ipv4-address` validator accepts: four decimal octets (0-255, no
 * leading zeros). The value is checked as given: a surrounding space is refused, so the caller
 * passes the same normalized text its emit sends. An empty value is not an address.
 */
export function isIPv4Address(value: string): boolean {
  const octets = value.split(".");
  return octets.length === 4 && octets.every((octet) => /^(0|[1-9]\d{0,2})$/.test(octet) && Number(octet) <= 255);
}

/** A dotted IPv4 address as one unsigned 32-bit number (pass a value `isIPv4Address` takes). */
export function ipv4ToNumber(value: string): number {
  return value.split(".").reduce((acc, octet) => acc * 256 + Number(octet), 0);
}

/**
 * An `ipv4-range` value: two IPv4 addresses joined by `-`, no spaces, the first not above the
 * second. The value is checked as given (a surrounding space is refused).
 */
export function isIPv4Range(value: string): boolean {
  const parts = value.split("-");
  if (parts.length !== 2 || !parts.every(isIPv4Address)) return false;
  return ipv4ToNumber(parts[0]) <= ipv4ToNumber(parts[1]);
}
