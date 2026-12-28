/**
 * Monitoring Output Parsers
 *
 * Parse raw SSH output from VyOS monitoring commands into structured data.
 * All parsers are line-by-line and return null for unrecognised lines.
 */

// Strip ANSI/VT100 escape sequences (color codes, cursor movement, etc.)
// that vbash and some VyOS commands inject when running in interactive mode.
const ANSI_RE = /\x1b(?:[@-Z\\-_]|\[[0-9;]*[ -/]*[@-~])/g;

function clean(line: string): string {
  return line.replace(ANSI_RE, "").replace(/\r/g, "").trim();
}

// ============================================================================
// Traffic (tcpdump) Parser
// ============================================================================

export interface TrafficEntry {
  id: number;
  timestamp: string;
  networkProto: "IP" | "IP6" | "ARP" | string;
  proto: string; // TCP, UDP, ICMP, ICMPv6, ARP, SCTP, DCCP, else networkProto
  srcIp: string;
  srcPort: string;
  dstIp: string;
  dstPort: string;
  flags: string;
  length: string;
  info: string;
  raw: string;
}

// tcpdump writes a port after its address as ".port", and `monitor traffic`
// resolves names unless the capture is numeric: the address can be a hostname
// and the port a service name ("fileserver.lan.microsoft-ds"). A hostname that
// ends in a service name cannot be told from a plain hostname, so the rest of
// the line and the other address decide wherever they can.

// /etc/services names (the same file on VyOS 1.4 and 1.5) of the UDP services
// whose payload tcpdump decodes. A decoded line does not say it is UDP, so
// between two hostnames only these names are taken as a port.
const DECODED_SERVICES = new Set([
  "domain", "bootps", "bootpc", "tftp", "kerberos", "sunrpc", "ntp",
  "netbios-ns", "netbios-dgm", "snmp", "snmp-trap", "isakmp", "ldp", "syslog",
  "route", "dhcpv6-client", "dhcpv6-server", "l2f", "radius", "radius-acct",
  "nfs", "ipsec-nat-t", "sip", "mdns",
]);

// IPv4 complete address: exactly 4 numeric octets
const IPV4_RE = /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;

// Payloads tcpdump prints only after it has printed both ports.
const PORTS_PRINTED_RE = /^(?:Flags \[|UDP,|tcp \d|\[\|tcp\]|sctp )/;
// Payloads of packets that have no ports: other IP protocols, tunnels, and
// later fragments ("tcp", or "ip-proto-6" in a numeric capture).
const NO_PORTS_RE =
  /^(?:ICMP6?\b|(?:tcp|udp|icmp)$|ip-proto-\d|igmp\b|OSPFv\d|VRRPv\d|PIMv\d|GREv\d|ESP\(|AH\(|IP6? )/;

type PortSign = "port" | "none" | "unknown";

// What one address says by itself about a port after its last dot.
function portSign(addr: string): PortSign {
  const lastDot = addr.lastIndexOf(".");
  if (lastDot < 1) return "none";
  const host = addr.slice(0, lastDot);
  const port = addr.slice(lastDot + 1);

  // "192.168.1.1.80" has a full address before the last dot; "192.168.99.110" is one.
  if (IPV4_RE.test(host)) return "port";
  if (IPV4_RE.test(addr)) return "none";

  // IPv6 has no dot of its own ("2001:db8::1.https"), unless it ends in an
  // IPv4 address ("::ffff:192.168.1.10").
  if (host.includes(":")) {
    return IPV4_RE.test(addr.slice(addr.lastIndexOf(":") + 1)) ? "none" : "port";
  }

  if (/^\d{1,5}$/.test(port) || DECODED_SERVICES.has(port.toLowerCase())) return "port";
  return "unknown";
}

// tcpdump prints both ports or neither.
function linePorts(src: string, dst: string, payload: string): boolean {
  if (NO_PORTS_RE.test(payload)) return false;
  if (PORTS_PRINTED_RE.test(payload)) return true;
  const signs = [portSign(src), portSign(dst)];
  return !signs.includes("none") && signs.includes("port");
}

function splitIpPort(addr: string): { ip: string; port: string } {
  const lastDot = addr.lastIndexOf(".");
  if (lastDot < 1) return { ip: addr, port: "" };
  return { ip: addr.slice(0, lastDot), port: addr.slice(lastDot + 1) };
}

function detectProto(netProto: string, payload: string, hasPorts: boolean): string {
  if (netProto === "ARP") return "ARP";
  if (/^(?:Flags \[|tcp\b|\[\|tcp\]|ip-proto-6$)/.test(payload)) return "TCP";
  if (/^(?:UDP,|udp$|ip-proto-17$)/.test(payload)) return "UDP";
  if (/^(?:ICMP6\b|ip-proto-58$)/.test(payload)) return "ICMPv6";
  if (/^(?:ICMP\b|icmp$|ip-proto-1$)/.test(payload)) return "ICMP";
  if (/^sctp /.test(payload)) return "SCTP";
  if (/^DCCP/.test(payload)) return "DCCP";
  // TCP always says "Flags [": any other payload with ports is a decoded UDP
  // one (DNS, NTP, DHCP, SNMP, ...).
  if (hasPorts) return "UDP";
  return netProto;
}

// "HH:MM:SS.µs IP src > dst: ..."              (single interface)
// "HH:MM:SS.µs eth0  In  IP src > dst: ..."    (capture on every interface)
// "HH:MM:SS.µs ARP, Request who-has ..."
// "HH:MM:SS.µs PPPoE  [ses 0x1] IP src > dst: ..."  (PPPoE, MPLS and VLAN
// headers come before the packet; "ethertype ARP, ARP, ..." names ARP twice)
const TCPDUMP_RE =
  /^(\d{1,2}:\d{2}:\d{2}[.,]\d+)\s+(?:.*?\s)??(IP6?|ARP(?!, ARP)),?\s+(.*)/;
const IP_TRAFFIC_RE = /^(\S+)\s+>\s+(\S+):\s*(.*)/;
// After an IPv6 extension header the ports come after the addresses:
// "IP6 a > b: HBH https > 5000: Flags [P.], ..."; a later fragment is only "frag (1232|1232)".
const IP6_EXTENSION_RE = /^(?:(?:HBH|DSTOPT|frag \([^)]*\))\s*)+/;
const LATE_PORTS_RE = /^(\S+) > (\S+): (.*)/;
// "Request who-has 10.0.0.1 tell 10.0.0.2", "Request who-has 10.0.0.1 (Broadcast) tell 10.0.0.2",
// "Reply 10.0.0.1 is-at 52:54:00:11:22:33 (oui Unknown)"
const ARP_REQUEST_RE = /^Request who-has (\S+) (?:\(.*\) )?tell ([^\s,]+)/;
const ARP_REPLY_RE = /^Reply (\S+) is-at /;
const FLAGS_RE = /^Flags \[([^\]]*)\]/;
// "length 10", "length: 24" (RIP, syslog, RADIUS); not "bad length" or "bad hdr length".
const LENGTH_RE = /(?<!bad |hdr )length:? (\d+)/;
// DNS and mDNS end in the size alone: "... PTR? 4.64.64.100.in-addr.arpa. (42)"
const TRAILING_LENGTH_RE = / \((\d+)\)$/;

export function parseTrafficLine(line: string, id: number): TrafficEntry | null {
  const trimmed = clean(line);
  if (!trimmed) return null;

  // Lines that are not packets ("listening on ...") carry no timestamp.
  const m = trimmed.match(TCPDUMP_RE);
  if (!m) return null;

  const [, timestamp, netProto, rest] = m;

  let srcIp = "", srcPort = "", dstIp = "", dstPort = "", info = rest, payload = rest;

  if (netProto === "ARP") {
    const request = rest.match(ARP_REQUEST_RE);
    const reply = rest.match(ARP_REPLY_RE);
    if (request) [, dstIp, srcIp] = request;
    else if (reply) srcIp = reply[1];
  } else {
    const tm = rest.match(IP_TRAFFIC_RE);
    if (!tm) return null;
    [, srcIp, dstIp, info] = tm;
    payload = info;

    const extension = info.match(IP6_EXTENSION_RE);
    if (extension) {
      payload = info.slice(extension[0].length);
      const late = payload.match(LATE_PORTS_RE);
      if (late) [, srcPort, dstPort, payload] = late;
    } else if (linePorts(srcIp, dstIp, payload)) {
      ({ ip: srcIp, port: srcPort } = splitIpPort(srcIp));
      ({ ip: dstIp, port: dstPort } = splitIpPort(dstIp));
    }
  }

  const flagsM = payload.match(FLAGS_RE);
  const lengthM = info.match(LENGTH_RE) ?? info.match(TRAILING_LENGTH_RE);

  return {
    id,
    timestamp,
    networkProto: netProto,
    proto: detectProto(netProto, payload, srcPort !== ""),
    srcIp,
    srcPort,
    dstIp,
    dstPort,
    flags: flagsM ? flagsM[1] : "",
    length: lengthM ? lengthM[1] : "",
    info,
    raw: trimmed,
  };
}

// ============================================================================
// Log Parser (syslog)
// ============================================================================

export type LogSeverity =
  | "emergency" | "alert" | "critical" | "error"
  | "warning" | "notice" | "info" | "debug" | "unknown";

export interface LogEntry {
  id: number;
  timestamp: string;
  hostname: string;
  severity: LogSeverity;
  process: string;
  pid: string;
  message: string;
  raw: string;
}

function detectSeverity(facilityLevel: string, message: string): LogSeverity {
  const level = facilityLevel.split(".").pop()?.toLowerCase() ?? "";
  const map: Record<string, LogSeverity> = {
    emerg: "emergency", emergency: "emergency",
    alert: "alert",
    crit: "critical", critical: "critical",
    err: "error", error: "error",
    warn: "warning", warning: "warning",
    notice: "notice",
    info: "info",
    debug: "debug",
  };
  if (map[level]) return map[level];

  const lc = message.toLowerCase();
  if (/\berror\b|\bfail(ed|ure)?\b/.test(lc)) return "error";
  if (/\bwarn(ing)?\b/.test(lc)) return "warning";
  if (/\bdebug\b/.test(lc)) return "debug";

  return "info";
}

// "Jan 15 14:22:19 hostname [facility.level] process[pid]: message"
// "Jan 15 14:22:19 hostname process[pid]: message"
// "Jun 14 15:47:56 process[pid]: message"  (journald w/o hostname — `show log openvpn|vpn|l2tp`)
//
// The hostname group is optional AND lazy so the no-hostname form is preferred:
// this keeps messages that themselves contain a colon (e.g. "net_addr_v4_add: 10.8.0.1")
// from being mis-split into hostname/process. The process token excludes "[" so a
// "process[pid]:" prefix can never be swallowed as a hostname.
// The facility.level group names the levels, so a hostname with a dot ("vyos.lan")
// is not taken for one. systemd writes some process names in parentheses: "(udev-worker)[1234]:".
const LOG_RE =
  /^(\w{3}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2})\s+(?:(\S+)\s+)??(?:(\w+\.(?:emerg|emergency|alert|crit|critical|err|error|warn|warning|notice|info|debug))\s+)?([\w.\-/@()]+?)(?:\[(\d+)\])?:\s*(.*)/;

export function parseLogLine(line: string, id: number): LogEntry | null {
  const trimmed = clean(line);
  if (!trimmed) return null;

  const m = trimmed.match(LOG_RE);
  if (!m) return null;

  const [, timestamp, hostname = "", facilityLevel = "", process, pid = "", message] = m;

  return {
    id,
    timestamp,
    hostname,
    severity: detectSeverity(facilityLevel, message),
    process,
    pid,
    message,
    raw: trimmed,
  };
}

// ============================================================================
// Shared helpers
// ============================================================================

/** Parse all lines from a batch of WebSocket output chunks. */
export function parseChunks<T>(
  chunks: string[],
  parser: (line: string, id: number) => T | null,
  startId: number
): T[] {
  const entries: T[] = [];
  let id = startId;
  for (const chunk of chunks) {
    for (const line of chunk.split("\n")) {
      const entry = parser(line, id++);
      if (entry) entries.push(entry);
    }
  }
  return entries;
}
