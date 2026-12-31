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
// ends in a service name cannot be told from a plain hostname, so the payload
// and the other address decide wherever they can.

// The UDP services of /etc/services (the same file on VyOS 1.4 and 1.5) whose
// payload tcpdump 4.99.3 decodes instead of printing "UDP, length N": found by
// sending one packet per service through it, plus nfs, which it decodes by
// content. The port a payload was decoded for is one of these
// names, or a number where /etc/services has no name for it (VXLAN's 4789).
const DECODED_SERVICES = new Set([
  "afs3-bos", "afs3-callback", "afs3-fileserver", "afs3-kaserver",
  "afs3-prserver", "afs3-rmtsys", "afs3-update", "afs3-vlserver", "afs3-volser",
  "babel", "bootpc", "bootps", "datametrics", "dhcpv6-client", "dhcpv6-server",
  "domain", "ipsec-nat-t", "isakmp", "kerberos", "kerberos4", "l2f", "ldp",
  "mdns", "nfs", "ntp", "ptp-event", "ptp-general", "radius", "radius-acct",
  "route", "sa-msg-port", "sip", "snmp", "snmp-trap", "syslog",
  "tftp", "zephyr-clt", "zephyr-hm",
]);

// IPv4 complete address: exactly 4 numeric octets
const IPV4_RE = /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;

// Payloads tcpdump prints only after it has printed both ports. SCTP and DCCP
// ports are always numbers, which the addresses show by themselves; "[|tcp]"
// is also what is left of a packet cut off before its ports.
const PORTS_PRINTED_RE = /^(?:Flags \[|UDP,|truncated-udp|tcp \d)/;
// Payloads of the port-less packets a VyOS router sends or forwards: ICMP,
// routing protocols, tunnels, IPsec, and later fragments ("esp", or
// "ip-proto-50" in a numeric capture). Only consulted between two hostnames,
// where a last label can look like a port ("core.domain", "node.5").
const NO_PORTS_RE =
  /^(?:ICMP6?\b|IP6? |GREv\d|ESP\(|IPComp\(|OSPFv\d|VRRPv\d|PIMv\d|EIGRP |RSVP|igmp\b|l2tp \d|mobility:|no next header|ip-proto-\d|(?:tcp|udp|icmp|ipv6-icmp|sctp|dccp|esp|ah|gre|ipcomp|ipencap|ipv6|ospf|vrrp|pim|l2tp|eigrp|rsvp)$)/;

// What one address says by itself about a port after its last dot.
type PortSign = "port" | "none" | "likely" | "unknown";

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

  // A hostname: its last label may be a port or part of the name.
  return /^\d{1,5}$/.test(port) || DECODED_SERVICES.has(port) ? "likely" : "unknown";
}

// tcpdump prints both ports or neither.
function linePorts(src: string, dst: string, payload: string): boolean {
  const signs = [portSign(src), portSign(dst)];
  if (signs.includes("none")) return false;
  if (PORTS_PRINTED_RE.test(payload) || signs.includes("port")) return true;
  return !NO_PORTS_RE.test(payload) && signs.includes("likely");
}

function lastLabel(text: string): string {
  return text.slice(text.lastIndexOf(".") + 1);
}

function detectProto(netProto: string, payload: string, hasPorts: boolean): string {
  if (/^(?:Flags \[|tcp\b|\[\|tcp\]|ip-proto-6$)/.test(payload)) return "TCP";
  if (/^(?:udp$|\[\|udp\]|ip-proto-17$)/.test(payload)) return "UDP";
  if (/^(?:ICMP6\b|ipv6-icmp$)/.test(payload)) return "ICMPv6";
  if (/^(?:ICMP\b|icmp$|ip-proto-1$)/.test(payload)) return "ICMP";
  if (/^(?:sctp\b|ip-proto-132$)/.test(payload)) return "SCTP";
  if (/^(?:DCCP |dccp$|ip-proto-33$)/.test(payload)) return "DCCP";
  // Any other payload after ports is UDP: "UDP, length N", or one tcpdump decoded (DNS, NTP, ...).
  if (hasPorts) return "UDP";
  return netProto;
}

// "HH:MM:SS.µs IP src > dst: ..."              (single interface)
// "HH:MM:SS.µs eth0  In  IP src > dst: ..."    (capture on every interface)
// "HH:MM:SS.µs ARP, Request who-has ..."
// "HH:MM:SS.µs PPPoE  [ses 0x1] IP src > dst: ..."  (PPPoE, MPLS and VLAN
// headers come before the packet; "ethertype ARP, ARP, ..." names ARP twice)
// A packet that is not IP or ARP (LLDP, STP, PPPoE control) has no row.
const TCPDUMP_RE =
  /^(\d{1,2}:\d{2}:\d{2}[.,]\d+)\s+(?:.*?\s)??(IP6?|ARP(?!, ARP)),?\s+(.*)/;
// "truncated-ip - 1460 bytes missing! " comes before the addresses of a cut-off
// packet; IPv6 has no space after it ("truncated-ip6 - 1212 bytes missing!2001:db8::1...").
const IP_TRAFFIC_RE = /^(?:truncated-ip6? - \d+ bytes missing! ?)?(\S+)\s+>\s+(\S+):\s*(.*)/;
// After an IPv6 extension header or an AH header the ports come after the
// addresses: "IP6 a > b: HBH https > 5000: Flags [P.], ...",
// "IP a > b: AH(spi=0x00000100,seq=0x1,icv=0x...): 40000 > https: Flags [S], ...".
// SCTP repeats the addresses there ("HBH a.1000 > b.2000: sctp (1) ...").
// A later fragment is only "frag (1232|1232)".
const HEADERS_RE = /^(?:(?:HBH|DSTOPT|RT6 \([^)]*\)|frag \([^)]*\)|AH\([^)]*\):)\s*)+/;
const LATE_PORTS_RE = /^(\S+) > (\S+):\s*(.*)/;
// Where the packet a tunnel carries starts; what follows is not the outer
// packet's: "IP a > b: ..." (IP in IP), "GREv0, length 44: IP a > b: ...",
// "Geneve, Flags [none], vni 0x5: ARP, Request ...", "MPLS (label 21, ...) IP a > b: ...",
// "l2tp:[](1/2) {LCP, Echo-Request (0x09), id 1, length 11}". A cut-off one
// starts "IP truncated-ip - 80 bytes missing! a > b: ...".
const CARRIED_RE = /(?:^| )(?:IP6? (?:\S+ > |truncated-ip6? - )|ARP, )|^l2tp:\S* \{/;
// "Request who-has 10.0.0.1 tell 10.0.0.2", "Request who-has 10.0.0.1 (Broadcast) tell 10.0.0.2",
// "Reply 10.0.0.1 is-at 52:54:00:11:22:33 (oui Unknown)"
const ARP_REQUEST_RE = /^Request who-has (\S+) (?:\(.*\) )?tell ([^\s,]+)/;
const ARP_REPLY_RE = /^Reply (\S+) is-at /;
const FLAGS_RE = /^Flags \[([^\]]*)\]/;
// "length 10", "length: 24" (RIP, syslog, RADIUS), "length : 772" (PTP); not
// the size of a bad header ("bad length 392 > 3", "bad hdr length 8",
// "header length 8 is too small", "truncated-udplength 4").
const LENGTH_RE = /(?<![\w-])(?<!bad |hdr |header )length ?:? (\d+)/;
// DNS-style payloads (an id and its marks: "36470+ PTR? 4.64.64.100.in-addr.arpa. (42)",
// "7435*-|$ 1/0/0 A 192.0.2.9 (45)") and rx
// ("rx data (30)") end in the size. Elsewhere a last "(N)" is something else
// (RIPng ends in a route's metric), and in rx "length" is a call's argument.
const SIZE_LAST_RE = /^(?:\d+[+*%|$-]* |rx )/;
const TRAILING_LENGTH_RE = /\((\d+)\)$/;
// A protocol tcpdump does not decode is its name and size: "l2tp 12", "ip-proto-99 4".
const UNDECODED_RE = /^[a-z0-9][a-z0-9.+/-]* (\d+)$/;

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

    const headers = info.match(HEADERS_RE);
    if (headers) {
      payload = info.slice(headers[0].length);
      const late = payload.match(LATE_PORTS_RE);
      if (late) {
        srcPort = lastLabel(late[1]);
        dstPort = lastLabel(late[2]);
        payload = late[3];
      }
    } else if (linePorts(srcIp, dstIp, payload)) {
      srcPort = lastLabel(srcIp);
      dstPort = lastLabel(dstIp);
      srcIp = srcIp.slice(0, srcIp.lastIndexOf("."));
      dstIp = dstIp.slice(0, dstIp.lastIndexOf("."));
    }
  }

  const flagsM = payload.match(FLAGS_RE);
  const carried = payload.match(CARRIED_RE);
  const own = carried ? payload.slice(0, carried.index) : payload;
  const lengthM = SIZE_LAST_RE.test(own)
    ? own.match(TRAILING_LENGTH_RE)
    : own.match(LENGTH_RE) ?? (srcPort === "" ? own.match(UNDECODED_RE) : null);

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
