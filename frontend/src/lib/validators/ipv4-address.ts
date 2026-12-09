/**
 * One IPv4 address the VyOS `ipv4-address` validator accepts: four decimal octets (0-255, no
 * leading zeros). Surrounding spaces are ignored, as every caller's normalizer trims before the
 * emit; an empty value is not an address.
 */
export function isIPv4Address(value: string): boolean {
  const octets = value.trim().split(".");
  return octets.length === 4 && octets.every((octet) => /^(0|[1-9]\d{0,2})$/.test(octet) && Number(octet) <= 255);
}
