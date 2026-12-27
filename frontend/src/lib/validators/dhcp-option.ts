/**
 * A DHCP client option text (`client-id`, `user-class`, `vendor-class-id`): letters, digits, `-`, `_`,
 * `.` and white space, or three or more colon-separated hex byte pairs.
 */
export function isDhcpOptionText(value: string): boolean {
  return /^[-_a-zA-Z0-9.\s]+$/.test(value) || /^([a-fA-F0-9]{2}:){2,}[a-fA-F0-9]{2}$/.test(value);
}

/** A `dhcpv6-options duid`: 1 to 128 colon-separated hex byte pairs. */
export function isDuid(value: string): boolean {
  return /^([0-9A-Fa-f]{2}:){0,127}[0-9A-Fa-f]{2}$/.test(value);
}
