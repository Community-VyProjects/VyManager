const MAC_RE = /^[0-9A-Fa-f]{2}(:[0-9A-Fa-f]{2}){5}$/;

/** One MAC address as the VyOS `mac`, `hw-id` and other MAC leaves take it. */
export function isMacAddress(value: string): boolean {
  return MAC_RE.test(value);
}
