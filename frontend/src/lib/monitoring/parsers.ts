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
  proto: string; // TCP, UDP, ICMP, ICMPv6, ARP, other
  srcIp: string;
  srcPort: string;
  dstIp: string;
  dstPort: string;
  flags: string;
  length: string;
  info: string;
  raw: string;
}

// Service names tcpdump prints instead of a port number. Only used where the
// line itself does not say whether a port is there (see splitIpPort).
const KNOWN_SERVICES = new Set([
  "http", "https", "ftp", "ftps", "ssh", "telnet", "smtp", "smtps",
  "pop3", "pop3s", "imap", "imaps", "dns", "domain", "ntp", "snmp",
  "ldap", "ldaps", "bgp", "ospf", "rdp", "mysql", "postgres", "redis",
  "memcache", "syslog", "netbios", "smb", "vnc", "ipp", "dhcp",
  "dhcpv6", "bootpc", "bootps", "sunrpc", "rpcbind", "netstat",
]);

// IPv4 complete address: exactly 4 numeric octets
const IPV4_RE = /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;

// tcpdump prints "Flags [" (TCP) and "UDP," only after it has printed both
// ports, so on these lines each address is certain to end in one.
const PORTS_PRINTED_RE = /^(?:Flags\s*\[|UDP,)/;

// tcpdump writes the port after the address as ".port". `monitor traffic`
// resolves names unless the capture is numeric, so the address can be a
// hostname and the port a service name ("fileserver.lan.microsoft-ds").
function splitIpPort(addr: string, hasPort: boolean): { ip: string; port: string } {
  const whole = { ip: addr, port: "" };
  const lastDot = addr.lastIndexOf(".");
  const ip = addr.slice(0, lastDot);
  const port = addr.slice(lastDot + 1);
  if (lastDot < 1 || !port) return whole;

  const split = { ip, port };
  if (hasPort) return split;

  // The line does not say, so go by the shape of the address.
  // "192.168.1.1.80" has a full address before the last dot; "192.168.99.110" has not.
  if (IPV4_RE.test(ip)) return split;

  // IPv6 has no dot of its own ("2001:db8::1.https"), unless it ends in an
  // IPv4 address ("::ffff:192.168.1.10").
  if (ip.includes(":")) {
    return IPV4_RE.test(addr.slice(addr.lastIndexOf(":") + 1)) ? whole : split;
  }

  // A hostname ending in a service name cannot be told from a plain hostname
  // ("host.example.com"), so only a number or a listed service is a port.
  if (!/^\d{1,5}$/.test(port) && !KNOWN_SERVICES.has(port.toLowerCase())) return whole;

  // "192.168.99.110": the label before the last dot is an octet, not a host label.
  return /^\d+$/.test(ip.slice(ip.lastIndexOf(".") + 1)) ? whole : split;
}

function detectProto(netProto: string, info: string): string {
  if (/^Flags\s*\[/.test(info)) return "TCP";
  if (/^UDP/.test(info)) return "UDP";
  if (/^ICMP6/.test(info)) return "ICMPv6";
  if (/^ICMP/.test(info)) return "ICMP";
  if (netProto === "ARP") return "ARP";
  const firstWord = info.split(/[\s,]/)[0]?.toUpperCase();
  if (firstWord && ["TCP", "UDP", "ICMP"].includes(firstWord)) return firstWord;
  return netProto || "other";
}

// Handles standard tcpdump format and `any`-interface format:
//   "HH:MM:SS.µs IP src > dst: ..."          (single interface)
//   "HH:MM:SS.µs eth0  IP src > dst: ..."    (any interface, iface column)
//   "HH:MM:SS.µs In eth0 IP src > dst: ..."  (any interface with direction)
//   "HH:MM:SS.µs ARP, Request who-has ..."   (ARP is followed by a comma)
// The {0,2} optional-prefix group captures 0-2 non-proto tokens before IP/IP6/ARP.
const TCPDUMP_RE =
  /^(\d{1,2}:\d{2}:\d{2}[.,]\d+)\s+(?:(?!IP6?\b|ARP\b)\S+\s+){0,2}(IP6?|ARP),?\s+(.*)/;
const IP_TRAFFIC_RE = /^(\S+)\s+>\s+(\S+):\s*(.*)/;
// "Request who-has 10.0.0.1 tell 10.0.0.2", "Reply 10.0.0.1 is-at 52:54:00:..."
const ARP_REQUEST_RE = /^Request who-has (\S+)(?: \(\S+\))? tell ([^\s,]+)/;
const ARP_REPLY_RE = /^Reply (\S+) is-at /;
const FLAGS_RE = /Flags\s*\[([^\]]*)\]/;
const LENGTH_RE = /length\s+(\d+)/;

export function parseTrafficLine(line: string, id: number): TrafficEntry | null {
  const trimmed = clean(line);
  if (!trimmed) return null;

  const m = trimmed.match(TCPDUMP_RE);
  if (!m) return null;

  const [, timestamp, netProto, rest] = m;

  // Skip tcpdump header lines
  if (
    rest.startsWith("listening on") ||
    rest.startsWith("tcpdump:") ||
    rest.startsWith("verbose") ||
    rest.startsWith("capture size")
  ) {
    return null;
  }

  let srcIp = "", srcPort = "", dstIp = "", dstPort = "", info = "";

  if (netProto === "ARP") {
    info = rest;
    const request = rest.match(ARP_REQUEST_RE);
    const reply = rest.match(ARP_REPLY_RE);
    if (request) [, dstIp, srcIp] = request;
    else if (reply) srcIp = reply[1];
  } else {
    const tm = rest.match(IP_TRAFFIC_RE);
    if (!tm) return null;
    const [, srcAddr, dstAddr, infoStr] = tm;
    const hasPort = PORTS_PRINTED_RE.test(infoStr);
    const src = splitIpPort(srcAddr, hasPort);
    const dst = splitIpPort(dstAddr, hasPort);
    srcIp = src.ip;
    srcPort = src.port;
    dstIp = dst.ip;
    dstPort = dst.port;
    info = infoStr;
  }

  const proto = detectProto(netProto, info);
  const flagsM = info.match(FLAGS_RE);
  const lengthM = info.match(LENGTH_RE);

  return {
    id,
    timestamp,
    networkProto: netProto,
    proto,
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
const LOG_RE =
  /^(\w{3}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2})\s+(?:(\S+)\s+)??(?:(\w+\.\w+)\s+)?([\w.\-/@]+?)(?:\[(\d+)\])?:\s*(.*)/;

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
