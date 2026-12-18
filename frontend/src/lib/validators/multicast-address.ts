import { isIPv4Address } from "./ipv4-address";
import { ipv6Groups } from "./ipv6-address";

/** An IPv4 multicast group address (224.0.0.0/4). */
export function isIPv4Multicast(value: string): boolean {
  if (!isIPv4Address(value)) return false;
  const octet = Number(value.split(".")[0]);
  return octet >= 224 && octet <= 239;
}

/** An IPv6 multicast address (inside ff00::/8; `ff::1` is 0x00ff, not multicast). */
export function isIPv6Multicast(value: string): boolean {
  const groups = ipv6Groups(value);
  return groups !== null && groups[0] >= 0xff00;
}
