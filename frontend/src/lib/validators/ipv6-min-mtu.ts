/**
 * The MTU IPv6 needs on a link. The device commits a lower interface MTU only
 * with IPv6 off on the interface.
 */
export const IPV6_MIN_MTU = 1280;

/** The leaves of an interface the rule reads, as its save check normalized them. */
export interface Ipv6MtuState {
  mtu: string;
  /** The `address` values: static addresses and keywords. */
  addresses: string[];
  eui64: string[];
  autoconf: boolean;
  noDefaultLinkLocal: boolean;
  /** An `ipv6 address interface-identifier` is set (1.5). Unset: not read. */
  interfaceIdentifier?: boolean;
}

/**
 * True when the MTU is below the IPv6 minimum while IPv6 is on: no
 * `no-default-link-local`, or an IPv6 address, EUI-64 prefix, SLAAC or
 * interface identifier.
 * `ipv6Keywords`: the `address` keywords that count as an IPv6 address
 * (`dhcpv6` where the lab proved it); unset: static IPv6 addresses only.
 */
export function mtuBelowIpv6Minimum(state: Ipv6MtuState, ipv6Keywords: readonly string[] = []): boolean {
  if (!state.mtu || Number(state.mtu) >= IPV6_MIN_MTU) return false;
  return (
    !state.noDefaultLinkLocal ||
    state.addresses.some((a) => a.includes(":") || ipv6Keywords.includes(a)) ||
    state.eui64.length > 0 ||
    state.autoconf ||
    state.interfaceIdentifier === true
  );
}
