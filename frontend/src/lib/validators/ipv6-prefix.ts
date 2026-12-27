import { ipv6Groups, isIPv6Address } from "./ipv6-address";

/**
 * An `ipv6net` value the VyOS `ipv6-prefix` validator accepts: an IPv6 address as `ipv6Groups`
 * takes it, a length of 0-128 with no leading zero (/032 is refused), and every bit past the
 * length zero (2001:db8::1/48 is refused).
 */
export function isIPv6Prefix(value: string): boolean {
  const match = /^([^/]+)\/(0|[1-9][0-9]{0,2})$/.exec(value);
  if (!match) return false;
  const length = Number(match[2]);
  const groups = ipv6Groups(match[1]);
  if (!groups || length > 128) return false;
  return groups.every((group, i) => {
    const kept = Math.min(16, Math.max(0, length - i * 16));
    const hostMask = kept === 16 ? 0 : 0xffff >> kept;
    return (group & hostMask) === 0;
  });
}

/**
 * An IPv6 address with a prefix length, host bits allowed (`2001:db8::1/64`), as the firewall address
 * leaves take it. A padded length (`/064`) is refused.
 */
export function isIPv6WithLength(value: string): boolean {
  const [address, length, ...rest] = value.split("/");
  return rest.length === 0 && /^(0|[1-9]\d{0,2})$/.test(length ?? "") && Number(length) <= 128 && isIPv6Address(address);
}
