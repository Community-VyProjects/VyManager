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

/** The `address` keyword that, like a static IPv6 address, keeps IPv6 on. */
const DHCPV6_ADDRESS = "dhcpv6";

/** The part of an interface form the rule reads, normalized. */
export interface Ipv6MtuForm {
  mtu: string;
  addresses: string[];
  ipv6: {
    address_eui64: string[];
    address_autoconf: boolean;
    address_no_default_link_local: boolean;
    address_interface_identifier: string;
  };
}

function formState(form: Ipv6MtuForm): Ipv6MtuState {
  return {
    mtu: form.mtu,
    addresses: form.addresses,
    eui64: form.ipv6.address_eui64,
    autoconf: form.ipv6.address_autoconf,
    noDefaultLinkLocal: form.ipv6.address_no_default_link_local,
    interfaceIdentifier: Boolean(form.ipv6.address_interface_identifier),
  };
}

/**
 * `mtuBelowIpv6Minimum` of a form whose `address` takes `dhcpv6`, read only when the save changes a
 * leaf of the rule (`stored`: the loaded form, normalized; null on create), so a stored state does
 * not hold an unrelated edit up.
 */
export function saveNeedsIpv6Off(stored: Ipv6MtuForm | null, form: Ipv6MtuForm): boolean {
  const state = formState(form);
  if (stored && JSON.stringify(formState(stored)) === JSON.stringify(state)) return false;
  return mtuBelowIpv6Minimum(state, [DHCPV6_ADDRESS]);
}
