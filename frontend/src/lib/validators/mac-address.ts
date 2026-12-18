const MAC_RE = /^[0-9A-Fa-f]{2}(:[0-9A-Fa-f]{2}){5}$/;

/** One MAC address as the VyOS `mac`, `hw-id` and other MAC leaves take it. */
export function isMacAddress(value: string): boolean {
  return MAC_RE.test(value);
}

/** A multicast (group) MAC address: the low bit of the first octet is set. Pass a value `isMacAddress` takes. */
export function isMulticastMac(value: string): boolean {
  return (parseInt(value.slice(0, 2), 16) & 1) === 1;
}
