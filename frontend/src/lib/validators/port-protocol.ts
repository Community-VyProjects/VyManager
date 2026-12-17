/**
 * Protocols a rule must match before it can match or translate a port. VyOS verify on both labs:
 * "Protocol must be tcp, udp, or tcp_udp when specifying a port or port-group".
 */
export const PORT_PROTOCOLS: readonly string[] = ["tcp", "udp", "tcp_udp"];

/** Whether a rule's `protocol` lets it carry a port. Surrounding spaces are ignored, as the emit trims. */
export function isPortProtocol(protocol: string): boolean {
  return PORT_PROTOCOLS.includes(protocol.trim());
}
