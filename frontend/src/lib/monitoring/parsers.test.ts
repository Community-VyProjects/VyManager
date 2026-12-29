import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseChunks, parseLogLine, parseTrafficLine } from "./parsers";

// The packet lines are what tcpdump 4.99.3 on the VyOS labs prints for a
// packet of that kind, with names resolved (the default of `monitor traffic
// interface <name>`) or numeric (`-n`), or are built from such a line: the
// labs resolve no hostnames, so a hostname stands in for an address, and
// where a case needs it a service name ("openvpn") for an ephemeral port.
// Lines tcpdump cannot print are marked.

type Row = [proto: string, srcIp: string, srcPort: string, dstIp: string, dstPort: string];

function row(text: string, prefix = ""): Row | null {
  const e = parseTrafficLine(`14:22:19.123456 ${prefix}${text}`, 1);
  return e && [e.proto, e.srcIp, e.srcPort, e.dstIp, e.dstPort];
}

function field(text: string, name: "flags" | "length" | "info" | "networkProto"): string | undefined {
  return parseTrafficLine(`14:22:19.123456 ${text}`, 1)?.[name];
}

function check(cases: [string, Row][]) {
  for (const [text, expected] of cases) assert.deepEqual(row(text), expected, text);
}

describe("parseTrafficLine ports", () => {
  it("splits a number or a service name from a numeric address", () => {
    check([
      ["IP 192.168.1.10.445 > 10.0.0.1.52344: Flags [P.], seq 0:10, ack 0, win 8192, length 10",
        ["TCP", "192.168.1.10", "445", "10.0.0.1", "52344"]],
      ["IP 192.168.1.10.microsoft-ds > 10.0.0.1.52344: Flags [P.], seq 0:10, ack 0, win 8192, length 10",
        ["TCP", "192.168.1.10", "microsoft-ds", "10.0.0.1", "52344"]],
      ["IP6 2001:db8::1.https > 2001:db8::2.5000: Flags [P.], seq 0:3, ack 0, win 8192, length 3",
        ["TCP", "2001:db8::1", "https", "2001:db8::2", "5000"]],
      ["IP6 ::ffff:192.168.1.10.https > ::ffff:192.168.1.11.5000: Flags [S], seq 0, win 8192, length 0",
        ["TCP", "::ffff:192.168.1.10", "https", "::ffff:192.168.1.11", "5000"]],
      ["IP 192.168.1.10.40000 > 10.0.0.1.50000: UDP, length 4",
        ["UDP", "192.168.1.10", "40000", "10.0.0.1", "50000"]],
      // Whatever the payload (this pair cannot be printed: "ggp" has no ports):
      // the addresses are complete before their last dot.
      ["IP 192.0.2.1.sip-tls > 192.0.2.2.openvpn: ggp 40", ["UDP", "192.0.2.1", "sip-tls", "192.0.2.2", "openvpn"]],
      ["IP6 2001:db8::1.sip-tls > 2001:db8::2.openvpn: ggp 40", ["UDP", "2001:db8::1", "sip-tls", "2001:db8::2", "openvpn"]],
      ["IP truncated-ip - 1460 bytes missing! 192.0.2.1.40000 > 192.0.2.2.https: Flags [S], seq 0:1460, win 8192, length 1460",
        ["TCP", "192.0.2.1", "40000", "192.0.2.2", "https"]],
    ]);
  });

  it("splits any service name from a hostname when the payload shows ports were printed", () => {
    const hosts = (payload: string, proto: string): [string, Row] => [
      `IP fileserver.lan.microsoft-ds > nas.example.com.openvpn: ${payload}`,
      [proto, "fileserver.lan", "microsoft-ds", "nas.example.com", "openvpn"],
    ];
    check([
      hosts("Flags [S], seq 0, win 8192, length 0", "TCP"),
      hosts("tcp 12 [bad hdr length 8 - too short, < 20]", "TCP"),
      hosts("UDP, length 20", "UDP"),
      hosts("truncated-udplength 4", "UDP"),
      hosts("truncated-udp 4", "UDP"),
      ["IP gw.lan.40000 > peer.example.com.443: DCCP DCCP-Request (service=0)",
        ["DCCP", "gw.lan", "40000", "peer.example.com", "443"]],
      ["IP gw.lan.443 > peer.example.com.6000: sctp (1) [INIT] [init tag: 0] [rwnd: 0] [OS: 0] [MIS: 0] [init TSN: 0]",
        ["SCTP", "gw.lan", "443", "peer.example.com", "6000"]],
    ]);
  });

  // A decoded payload does not say whether ports were printed, but tcpdump
  // prints both or neither: an address that is complete before its last dot
  // settles the hostname on the other side.
  it("takes a port on a numeric address as proof of a port on the other side", () => {
    check([
      ["IP 192.168.1.10.40000 > dc.example.com.openvpn: 0+ A? example.com. (29)",
        ["UDP", "192.168.1.10", "40000", "dc.example.com", "openvpn"]],
      ["IP vpn.example.com.openvpn > 192.168.1.10.40000: isakmp: phase 1 I none",
        ["UDP", "vpn.example.com", "openvpn", "192.168.1.10", "40000"]],
      ["IP6 2001:db8::1.dhcpv6-client > all-dhcp.example.openvpn: dhcp6 solicit",
        ["UDP", "2001:db8::1", "dhcpv6-client", "all-dhcp.example", "openvpn"]],
    ]);
  });

  // Between two hostnames, the port a payload was decoded for is a listed
  // service or a number.
  it("takes a number or the service of a decoded payload as a port between two hostnames", () => {
    const decoded: [string, string][] = [
      ["afs3-bos", "rx type 0 (64)"], ["afs3-callback", "rx type 0 (64)"], ["afs3-fileserver", "rx type 0 (64)"],
      ["afs3-kaserver", "rx type 0 (64)"], ["afs3-prserver", "rx type 0 (64)"], ["afs3-rmtsys", "rx type 0 (64)"],
      ["afs3-update", "rx type 0 (64)"], ["afs3-vlserver", "rx type 0 (64)"], ["afs3-volser", "rx type 0 (64)"],
      ["babel", "babel 2 (8) hello"],
      ["bootpc", "BOOTP/DHCP, Request, length 64"], ["bootps", "BOOTP/DHCP, Request, length 64"],
      ["datametrics", "RADIUS, Access-Request (1), id: 0x02 length: 64"],
      ["dhcpv6-client", "dhcp6 solicit"], ["dhcpv6-server", "dhcp6 solicit"],
      ["domain", "36470+ PTR? 4.64.64.100.in-addr.arpa. (42)"],
      ["ipsec-nat-t", "isakmp-nat-keep-alive"], ["isakmp", "isakmp: phase 1 I none"],
      ["kerberos", "v5"], ["kerberos4", "v1"],
      ["l2f", "l2tp:[TLS](0/0)Ns=0,Nr=0 ZLB"], ["ldp", "LDP version 0 packet not supported"],
      ["mdns", "0 PTR (QM)? _x._tcp.local. (31)"],
      ["nfs", "NFS request xid 1 64 getattr fh /"],
      ["ntp", "NTPv4, Client, length 48"],
      ["ptp-event", "PTPv0"], ["ptp-general", "PTPv0"],
      ["radius", "RADIUS, Access-Request (1), id: 0x00 length: 20"], ["radius-acct", "[|radius]"],
      ["route", "RIPv1, Request, length: 24"],
      ["sa-msg-port", "RADIUS, Access-Request (1), id: 0x02 length: 64"],
      ["sip", "SIP"], ["snmp", "GetRequest(11)"], ["snmp-trap", "[P/U/U-0][!init SEQ]"],
      ["syslog", "SYSLOG user.notice, length: 9"], ["tftp", "TFTP, length 10, RRQ \"x\" octet"],
      ["zephyr-clt", "(invalid)"], ["zephyr-hm", "(invalid)"],
    ];
    for (const [service, payload] of decoded) {
      const expected: Row = ["UDP", "nas.lan", service, "host.example.com", "openvpn"];
      assert.deepEqual(row(`IP nas.lan.${service} > host.example.com.openvpn: ${payload}`), expected, service);
    }
    check([
      ["IP gw.lan.40000 > peer.example.com.4789: VXLAN, flags [I] (0x0c), vni 5",
        ["UDP", "gw.lan", "40000", "peer.example.com", "4789"]],
      ["IP localhost.42742 > localhost.domain: 36470+ PTR? 4.64.64.100.in-addr.arpa. (42)",
        ["UDP", "localhost", "42742", "localhost", "domain"]],
    ]);
  });

  it("keeps two hostnames whole when nothing shows a port", () => {
    check([
      ["IP gw.lan > host.example.com: ICMP echo request, id 0, seq 0, length 12",
        ["ICMP", "gw.lan", "", "host.example.com", ""]],
      ["IP localhost > localhost: ICMP localhost udp port domain unreachable, length 78",
        ["ICMP", "localhost", "", "localhost", ""]],
      ["IP6 fe80::1 > ip6-allnodes: ICMP6, router advertisement, length 16",
        ["ICMPv6", "fe80::1", "", "ip6-allnodes", ""]],
      ["IP gw.lan > ospf-all.mcast.net: OSPFv2, Hello, length 44", ["IP", "gw.lan", "", "ospf-all.mcast.net", ""]],
      ["IP gw.lan > host.example.com: ggp 40", ["IP", "gw.lan", "", "host.example.com", ""]],
      // "sip-tls" and "openvpn" are services, but not of a payload tcpdump decodes.
      ["IP gw.sip-tls > peer.openvpn: ggp 40", ["IP", "gw.sip-tls", "", "peer.openvpn", ""]],
    ]);
  });

  it("keeps the addresses whole when one of them cannot hold a port", () => {
    check([
      ["IP 192.168.99.110 > core.domain: ggp 40", ["IP", "192.168.99.110", "", "core.domain", ""]],
      ["IP6 ::ffff:192.168.1.10 > core.domain: ggp 40", ["IP6", "::ffff:192.168.1.10", "", "core.domain", ""]],
      ["IP6 fe80::1 > core.domain: ggp 40", ["IP6", "fe80::1", "", "core.domain", ""]],
      ["IP localhost > core.domain: ggp 40", ["IP", "localhost", "", "core.domain", ""]],
      ["IP6 ::ffff:192.168.1.10 > ::ffff:192.168.1.11: ICMP6, echo request, id 0, seq 0, length 8",
        ["ICMPv6", "::ffff:192.168.1.10", "", "::ffff:192.168.1.11", ""]],
    ]);
    // Not a line tcpdump prints: a name without a dot has no port to split off.
    assert.deepEqual(row("IP localhost > localhost: Flags [S], seq 0, win 8192, length 0"), ["TCP", "localhost", "", "localhost", ""]);
  });

  // The names end in a service and in a number, but these packets have no ports.
  it("keeps hostnames that look like a port whole on a packet without ports", () => {
    const whole = (payload: string, proto = "IP"): [string, Row] => [
      `IP core.domain > node.5: ${payload}`,
      [proto, "core.domain", "", "node.5", ""],
    ];
    check([
      whole("ICMP echo request, id 0, seq 0, length 12", "ICMP"),
      whole("OSPFv2, Hello, length 44"),
      whole("VRRPv2, Advertisement, vrid 1, prio 100, authtype none, intvl 1s, length 20"),
      whole("igmp v3 report [invalid len 8]"),
      whole("PIMv2, Hello, length 4"),
      whole("ESP(spi=0x00001000,seq=0x1), length 16"),
      whole("IPComp(cpi=0x0000)"),
      whole("EIGRP version 0 packet not supported"),
      whole("RSVPv1 Path Message, length: 8"),
      whole("l2tp 12"),
      whole("ip-proto-99 4"),
      whole("ip-proto-115 12"),
      // Tunnels: the ports and flags after the inner "IP" are not this packet's.
      whole("GREv0, length 44: IP one.one.one.one.http > 2.2.2.2.1234: Flags [S], seq 0, win 8192, length 0"),
      whole("IP one.one.one.one.http > 2.2.2.2.1234: Flags [S], seq 0, win 8192, length 0"),
      whole("IP6 2001:db8::1.40000 > 2001:db8::2.https: Flags [S], seq 0, win 8192, length 0"),
      // Later fragments, by the protocol's name or, numeric, its number.
      whole("tcp", "TCP"), whole("udp", "UDP"), whole("icmp", "ICMP"), whole("ipv6-icmp", "ICMPv6"),
      whole("sctp", "SCTP"), whole("dccp", "DCCP"),
      whole("esp"), whole("ah"), whole("gre"), whole("ipcomp"), whole("ipencap"), whole("ipv6"),
      whole("ospf"), whole("vrrp"), whole("pim"), whole("igmp"), whole("igmp-0"), whole("l2tp"), whole("eigrp"), whole("rsvp"),
      whole("ip-proto-6", "TCP"), whole("ip-proto-17", "UDP"), whole("ip-proto-1", "ICMP"),
      whole("ip-proto-132", "SCTP"), whole("ip-proto-33", "DCCP"), whole("ip-proto-50"),
    ]);
    // What is left of a TCP packet cut off before its ports says nothing about them.
    assert.deepEqual(row("IP gw.lan > host.example.com:  [|tcp]"), ["TCP", "gw.lan", "", "host.example.com", ""]);
    assert.deepEqual(row("IP 192.0.2.1.microsoft-ds > 192.0.2.2.52344:  [|tcp]"), ["TCP", "192.0.2.1", "microsoft-ds", "192.0.2.2", "52344"]);
    assert.deepEqual(row("IP 10.0.0.1 > 10.0.0.2:  [|udp]"), ["UDP", "10.0.0.1", "", "10.0.0.2", ""]);
    const v6: [string, Row][] = ["mobility: BRR", "no next header"].map((payload) => [
      `IP6 core.domain > node.5: ${payload}`,
      ["IP6", "core.domain", "", "node.5", ""],
    ]);
    check(v6);
  });

  it("reads the ports tcpdump prints after an IPv6 extension header or an AH header", () => {
    const late = (text: string, proto: string, src = "40000", dst = "https"): [string, Row] => [
      `IP6 2001:db8::1 > 2001:db8::2: ${text}`,
      [proto, "2001:db8::1", src, "2001:db8::2", dst],
    ];
    check([
      late("HBH 40000 > https: Flags [P.], seq 0:3, ack 1, win 8192, length 3", "TCP"),
      late("DSTOPT 40000 > https: UDP, length 3", "UDP"),
      late("HBH DSTOPT 40000 > https: Flags [S], seq 0, win 8192, length 0", "TCP"),
      late("HBH frag (0|20) 40000 > https: Flags [S], seq 0, win 8192, length 0", "TCP"),
      late("frag (0|1232) 40000 > https: UDP, length 3000", "UDP"),
      late("frag (0|1232) 40000 > domain: 7435+ A? example.com. (29)", "UDP", "40000", "domain"),
      late("RT6 (len=2, type=0 [Deprecated], segleft=1, [0]fc00::1) 40000 > https: Flags [S], seq 0, win 8192, length 0", "TCP"),
      late("RT6 (len=2, type=4, segleft=0, last-entry=0, tag=0, [0]fc00::1) 40000 > https: Flags [S], seq 0, win 8192, length 0", "TCP"),
      late("AH(spi=0x00000100,seq=0x1,icv=0x000000000000000000000000): 40000 > https: Flags [S], seq 0, win 8192, length 0", "TCP"),
      late("HBH 40000 > https:  tcp 12 [bad hdr length 8 - too short, < 20]", "TCP"),
      late("HBH 40000 > https:  [|tcp]", "TCP"),
      // SCTP repeats the addresses before its ports.
      late("HBH 2001:db8::1.1000 > 2001:db8::2.2000: sctp (1) [INIT] [init tag: 0] [rwnd: 0] [OS: 0] [MIS: 0] [init TSN: 0]", "SCTP", "1000", "2000"),
      ["IP6 truncated-ip6 - 1212 bytes missing!2001:db8::1.40000 > 2001:db8::2.https: Flags [S], seq 0:1212, win 8192, length 1212",
        ["TCP", "2001:db8::1", "40000", "2001:db8::2", "https"]],
      late("HBH ICMP6, multicast listener report v2, 0 group record(s), length 8", "ICMPv6", "", ""),
      late("frag (1232|1232)", "IP6", "", ""),
    ]);
    assert.deepEqual(
      row("IP 192.0.2.1 > gw.domain: AH(spi=0x00000100,seq=0x1,icv=0x000000000000000000000000): 40000 > domain: 0+ A? example.com. (29)"),
      ["UDP", "192.0.2.1", "40000", "gw.domain", "domain"],
    );
    const text = "IP6 2001:db8::1 > 2001:db8::2: frag (0|1232) https > 5000: Flags [P.], seq 0:1212, ack 1, win 8192, length 1212";
    assert.equal(field(text, "flags"), "P.");
    assert.equal(field(text, "info"), text.slice(text.indexOf("frag")));
  });
});

describe("parseTrafficLine protocol, flags and length", () => {
  it("reads a payload tcpdump decodes as UDP", () => {
    for (const text of [
      "IP 100.64.64.5.48674 > 172.20.0.10.domain: 7435+ PTR? 5.64.64.100.in-addr.arpa. (42)",
      "IP 192.168.1.10.ntp > 10.0.0.1.ntp: NTPv4, Client, length 48",
      "IP 0.0.0.0.bootpc > 255.255.255.255.bootps: BOOTP/DHCP, Request from 52:54:00:11:22:33 (oui Unknown), length 244",
      "IP 192.168.1.10.40000 > 10.0.0.1.snmp:  GetRequest(11)",
      "IP 192.168.1.10.ipsec-nat-t > 10.0.0.1.ipsec-nat-t: isakmp-nat-keep-alive",
      "IP 192.168.1.10.40000 > 10.0.0.1.kerberos:  v5",
      "IP 192.168.1.10.40000 > 10.0.0.1.kerberos4:",
      "IP6 2001:db8::1.546 > 2001:db8::2.547: dhcp6 solicit",
    ]) {
      assert.equal(row(text)?.[0], "UDP", text);
    }
  });

  it("reads TCP flags only from a TCP packet", () => {
    assert.equal(field("IP 192.168.1.10.445 > 10.0.0.1.52344: Flags [S.], seq 0, win 8192, length 0", "flags"), "S.");
    // Geneve and PTP have flags of their own, and a tunnel line shows the inner packet's.
    const geneve = "IP 192.168.1.10.40000 > 10.0.0.1.6081: Geneve, Flags [none], vni 0x5: IP 1.1.1.1 > 2.2.2.2: ICMP echo request, id 0, seq 0, length 8";
    assert.deepEqual([row(geneve)?.[0], field(geneve, "flags")], ["UDP", ""]);
    assert.equal(
      field("IP 192.168.1.10 > 10.0.0.1: GREv0, length 44: IP 1.1.1.1.80 > 2.2.2.2.1234: Flags [S], seq 0, win 8192, length 0", "flags"),
      "",
    );
  });

  it("reads the length in each form tcpdump prints it", () => {
    const lengths: [string, string][] = [
      ["IP 192.168.1.10.445 > 10.0.0.1.52344: Flags [P.], seq 0:10, ack 0, win 8192, length 10", "10"],
      ["IP 192.168.1.10.520 > 224.0.0.9.520: RIPv1, Request, length: 24", "24"],
      ["IP 192.168.1.10.40000 > 10.0.0.1.1812: RADIUS, Access-Request (1), id: 0x00 length: 20", "20"],
      ["IP 192.168.1.10.5353 > 224.0.0.251.5353: 0 PTR (QM)? _x._tcp.local. (31)", "31"],
      ["IP 192.168.1.10.5353 > 224.0.0.251.5353: 0*- [0q] 1/0/0 PTR HP LaserJet: Office Printer._ipp._tcp.local. (76)", "76"],
      ["IP 192.0.2.1.ptp-event > 192.0.2.2.40000: PTPv2, v1 compat : no, msg type : delay req msg, length : 772, domain : 5, reserved1 : 6, Flags [timescale]", "772"],
      // TCP options print braces and words before the length.
      ["IP 192.0.2.1.microsoft-ds > 192.0.2.2.52344: Flags [.], seq 0:100, ack 0, win 8192, options [nop,nop,sack 1 {1450:2898}], length 100", "100"],
      ["IP 192.168.1.10.445 > 10.0.0.1.52344: Flags [S], seq 0, win 8192, options [mptcp 12 capable v1 csum {0x202020202020202}], length 0", "0"],
      ["IP6 2001:db8::1 > 2001:db8::2: HBH 40000 > https: Flags [.], seq 0:100, ack 1, win 512, options [nop,nop,sack 1 {1449:2897}], length 100", "100"],
      // A protocol tcpdump does not decode: its name and size.
      ["IP 192.0.2.1 > 192.0.2.2:  l2tp 12", "12"],
      ["IP 192.0.2.1 > 192.0.2.2:  ip-proto-99 4", "4"],
      ["IP 192.0.2.1 > 192.0.2.2: ggp 40", "40"],
      ["IP 192.0.2.1 > 192.0.2.2:  3pc 40", "40"],
      ["IP 192.0.2.1 > 192.0.2.2: RSVPv1 Path Message, length: 8", "8"],
      ["IP 192.0.2.1 > 192.0.2.2: ip-proto-6", ""],
      // ...which a payload of that shape after ports is not.
      ["IP 192.0.2.1.40000 > 192.0.2.2.domain: truncated-udp 6", ""],
      // A count that is not the size, and the size of a bad header, are not a length.
      ["IP 192.168.1.10.40000 > 10.0.0.1.161:  GetRequest(11)", ""],
      ["IP 192.168.1.10.445 > 10.0.0.1.52344:  tcp 12 [bad hdr length 8 - too short, < 20]", ""],
      ["IP 192.168.1.10.40000 > 10.0.0.1.50000: UDP, bad length 392 > 3", ""],
      ["IP 192.0.2.1.40000 > 192.0.2.2.50000: truncated-udplength 4", ""],
      ["IP6 2001:db8::1 > 2001:db8::2: (header length 8 is too small for type 5) [|mobility]", ""],
      // A tunnel's own length if it prints one, not the length of the packet it carries.
      ["IP 192.168.1.10 > 10.0.0.1: GREv0, length 44: IP 1.1.1.1.80 > 2.2.2.2.1234: Flags [S], seq 0, win 8192, length 0", "44"],
      ["IP 192.168.1.10 > 10.0.0.1: IP 1.1.1.1.80 > 2.2.2.2.1234: Flags [S], seq 0, win 8192, length 0", ""],
      ["IP 192.0.2.1 > 192.0.2.2: IP 198.51.100.1.40000 > 198.51.100.2.domain: 0+ A? example.com. (29)", ""],
      ["IP 192.0.2.1 > 192.0.2.2: IP6 2001:db8::1.40000 > 2001:db8::2.https: Flags [S], seq 0, win 8192, length 0", ""],
      ["IP 192.0.2.1 > 192.0.2.2: IP6 2001:db8::1.40000 > 2001:db8::2.domain: 0+ A? example.com. (29)", ""],
      ["IP 192.168.1.10.40000 > 10.0.0.1.6081: Geneve, Flags [none], vni 0x5: IP 1.1.1.1 > 2.2.2.2: ICMP echo request, id 0, seq 0, length 8", ""],
      ["IP 192.168.1.10.40000 > 10.0.0.1.6081: Geneve, Flags [none], vni 0x5: ARP, Request who-has 10.0.0.1 tell 10.0.0.2, length 28", ""],
      ["IP 192.168.1.10.40000 > 10.0.0.1.l2f:  l2tp:[](1/2) {IP 10.0.0.1.443 > 10.0.0.2.40000: Flags [P.], seq 0:100, ack 1, win 8192, length 100}", ""],
      ["IP 192.0.2.1.40000 > 192.0.2.2.l2f:  l2tp:[](1/2) {LCP, Echo-Request (0x09), id 1, length 11}", ""],
      ["IP 192.0.2.1.40000 > 192.0.2.2.l2f:  l2tp:[](1/2) {IP 10.3.0.10 > 10.1.0.10: ICMP echo request, id 0, seq 0, length 16}", ""],
      ["IP 192.0.2.1.40000 > 192.0.2.2.4790: VXLAN-GPE, flags [IP], vni 5: IP 10.3.0.10 > 10.1.0.10: ICMP echo request, id 0, seq 0, length 16", ""],
      ["IP 192.0.2.1.40000 > 192.0.2.2.6635: MPLS (label 21, tc 0, [S], ttl 63) IP 10.3.0.10 > 10.1.0.10: ICMP echo request, id 0, seq 0, length 16", ""],
      // A last "(N)" that is not the size: a RIPng route's metric.
      ["IP6 fe80::1.521 > ff02::9.521:  ripng-resp 2: 2001:db8::/64 (1) 2001:db8:1::/64 (3)", ""],
      ["IP 192.0.2.1.babel > 192.0.2.2.babel: babel 2 (8) hello", ""],
      // rx ends in the size; "length" before it is an argument of the call.
      ["IP 192.0.2.1.afs3-callback > 192.0.2.2.afs3-fileserver:  rx data seq 1 ser 1614 fs call fetch-data fid 536977399/16/15 offset 0 length 65536 (52)", "52"],
      ["IP 192.0.2.1.afs3-fileserver > 192.0.2.2.40000:  rx type 0 (64)", "64"],
      ["IP 192.0.2.1.domain > 192.0.2.2.40000: 7435 NXDomain* 0/1/0 (92)", "92"],
      ["IP 192.0.2.1.domain > 192.0.2.2.40000: 7435*- 1/0/0 A 192.0.2.9 (45)", "45"],
      // Each mark tcpdump puts after a DNS id.
      ["IP 192.0.2.1.40000 > 192.0.2.2.domain: 36470+ PTR? 4.64.64.100.in-addr.arpa. (42)", "42"],
      ["IP 192.0.2.1.40000 > 192.0.2.2.domain: 7435% [1au] A? example.com. (40)", "40"],
      ["IP 192.0.2.1.domain > 192.0.2.2.40000: 7435* 1/0/0 A 192.0.2.9 (45)", "45"],
      ["IP 192.0.2.1.domain > 192.0.2.2.40000: 7435- 1/0/0 A 192.0.2.9 (45)", "45"],
      ["IP 192.0.2.1.domain > 192.0.2.2.40000: 7435| 0/0/0 (29)", "29"],
      ["IP 192.0.2.1.domain > 192.0.2.2.40000: 7435$ 1/0/1 A 192.0.2.9 (56)", "56"],
      ["IP 192.0.2.1.domain > 192.0.2.2.40000: 7435*-|$ 1/0/0 TXT \"length 255\" (45)", "45"],
      ["IP 192.0.2.1.mdns > 224.0.0.251.mdns: 0*- [0q] 1/0/0 TXT \"rev (2) model=x\" (53)", "53"],
      // Behind an IPv6 extension header, as ip6tnl sends it with an encapsulation limit.
      ["IP6 2001:db8::1 > 2001:db8::2: DSTOPT IP 10.0.0.1.443 > 10.0.0.2.40000: Flags [P.], seq 0:100, ack 1, win 8192, length 100", ""],
      ["IP6 2001:db8::1 > 2001:db8::2: RT6 (len=2, type=4, segleft=0, last-entry=0, tag=0, [0]fc00::1) IP6 fc00::2.443 > fc00::3.40000: Flags [P.], seq 0:100, ack 1, win 8192, length 100", ""],
      ["IP6 2001:db8::1 > 2001:db8::2: frag (0|1432) IP truncated-ip - 48 bytes missing! 10.0.0.1 > 10.0.0.2: ICMP echo request, id 0, seq 0, length 1460", ""],
      // The first fragment of a tunnel packet carries a cut-off one.
      ["IP 192.0.2.1 > 192.0.2.2: IP truncated-ip - 80 bytes missing! 10.0.0.1 > 10.0.0.2: ICMP echo request, id 0, seq 0, length 1460", ""],
      ["IP 192.0.2.1 > 192.0.2.2: IP6 truncated-ip6 - 80 bytes missing!2001:db8::1 > 2001:db8::2: ICMP6, echo request, id 0, seq 0, length 1460", ""],
      ["IP 192.168.1.10.40000 > 10.0.0.1.6081: Geneve, Flags [none], vni 0x5: IP truncated-ip - 80 bytes missing! 10.0.0.1 > 10.0.0.2: ICMP echo request, id 0, seq 0, length 1460", ""],
      ["IP6 2001:db8::1 > 2001:db8::2: frag (0|1232) 40000 > https: UDP, length 3000", "3000"],
      // One packet, not a carried one.
      ["IP 192.168.1.10.ipsec-nat-t > 10.0.0.1.ipsec-nat-t: UDP-encap: ESP(spi=0x01020304,seq=0x5060708), length 100", "100"],
      ["IP 192.168.1.10.40000 > 10.0.0.1.80: Flags [P.], seq 1:28, ack 1, win 512, length 27: HTTP: GET / HTTP/1.1", "27"],
      ["ARP, Request who-has 10.0.0.1 tell 192.168.1.10, length 28", "28"],
    ];
    for (const [text, expected] of lengths) assert.equal(field(text, "length"), expected, text);
  });
});

describe("parseTrafficLine lines", () => {
  it("reads what tcpdump puts before the packet", () => {
    const text = "IP 192.168.1.10.445 > 10.0.0.1.52344: Flags [S], seq 0, win 8192, length 0";
    const expected: Row = ["TCP", "192.168.1.10", "445", "10.0.0.1", "52344"];
    for (const prefix of [
      "",
      "eth2  Out ",
      "eth0  In  ",
      "PPPoE  [ses 0x1] ",
      "MPLS (label 100, tc 0, [S], ttl 64) ",
      "eth0  In  ethertype IPv4, ",
    ]) {
      assert.deepEqual(row(text, prefix), expected, prefix);
    }
    assert.equal(field("eth0  In  ethertype IPv6, IP6 fe80::1 > ff02::1: ICMP6, router advertisement, length 16", "networkProto"), "IP6");
    const e = parseTrafficLine(`\x1b[32m17:24:56.797377 eth2  Out ${text}\x1b[0m\r`, 7);
    assert.deepEqual(e && [e.id, e.timestamp, e.raw], [7, "17:24:56.797377", `17:24:56.797377 eth2  Out ${text}`]);
  });

  it("reads ARP lines, which tcpdump writes as \"ARP,\"", () => {
    const arp = (text: string, prefix = "") => {
      const e = parseTrafficLine(`23:24:39.050193 ${prefix}${text}`, 1);
      return e && [e.networkProto, e.proto, e.srcIp, e.srcPort, e.dstIp, e.dstPort, e.length, e.info];
    };
    const requests = [
      "ARP, Request who-has 10.0.0.1 tell 192.168.1.10, length 28",
      "ARP, Request who-has 10.0.0.1 (Broadcast) tell 192.168.1.10, length 28",
      "ARP, Request who-has 10.0.0.1 (52:54:00:44:55:66 (oui Unknown)) tell 192.168.1.10, length 28",
      "ARP, Request who-has 10.0.0.1 (ff:ff:ff:ff:ff:ff) tell 192.168.1.10, length 28",
    ];
    for (const text of requests) {
      for (const prefix of ["", "eth0  In  ", "eth0  In  ethertype ARP, "]) {
        assert.deepEqual(arp(text, prefix), ["ARP", "ARP", "192.168.1.10", "", "10.0.0.1", "", "28", text.slice(5)], prefix + text);
      }
    }
    assert.deepEqual(arp("ARP, Request who-has gw.lan tell nas.lan, length 46")?.slice(2, 6), ["nas.lan", "", "gw.lan", ""]);
    assert.deepEqual(
      arp("ARP, Reply 192.168.1.10 is-at 52:54:00:11:22:33 (oui Unknown), length 28")?.slice(2, 7),
      ["192.168.1.10", "", "", "", "28"],
    );
    // Neither a request nor a reply: still a row, with nothing for the address columns.
    for (const text of [
      "ARP, Reverse Request who-is 00:00:00:00:00:00 (oui Ethernet) tell de:d7:f1:d4:cf:0c (oui Unknown), length 28",
      "ARP, Unknown Hardware (99) (len 0), IPv4 (len 4), length 16",
    ]) {
      assert.deepEqual(arp(text)?.slice(1, 6), ["ARP", "", "", "", ""], text);
    }
  });

  it("gives no row to a line that is not an IP or ARP packet", () => {
    for (const text of [
      "",
      "listening on any, link-type LINUX_SLL2 (Linux cooked v2), snapshot length 262144 bytes",
      "tcpdump: verbose output suppressed, use -v[v]... for full protocol decode",
      "47 packets captured",
      // The second line tcpdump prints for a VXLAN packet: the inner packet, without a timestamp.
      "IP one.one.one.one.http > 2.2.2.2.1234: Flags [S], seq 0, win 8192, length 0",
      "14:22:19.123456 STP 802.1w, Rapid STP, Flags [Learn, Forward], bridge-id 8000.52:54:00:11:22:33.8001, length 36",
      "14:22:19.123456 LLDP, length 27: swA",
    ]) {
      assert.equal(parseTrafficLine(text, 1), null, text);
    }
  });
});

describe("parseLogLine", () => {
  const log = (text: string) => {
    const e = parseLogLine(text, 1);
    return e && [e.hostname, e.severity, e.process, e.pid, e.message];
  };

  it("reads the hostname, process and pid in each form the router logs", () => {
    assert.deepEqual(log("Dec 28 17:35:48 vyos systemd[1]: Started Session 4861 of User vyos."), [
      "vyos", "info", "systemd", "1", "Started Session 4861 of User vyos.",
    ]);
    assert.deepEqual(log("Jun 14 15:47:56 openvpn[1234]: net_addr_v4_add: 10.8.0.1/24 dev vtun0"), [
      "", "info", "openvpn", "1234", "net_addr_v4_add: 10.8.0.1/24 dev vtun0",
    ]);
    assert.deepEqual(log("\x1b[1mDec 28 17:35:48 vyos kernel: eth0:\r link up\x1b[0m\r"), [
      "vyos", "info", "kernel", "", "eth0: link up",
    ]);
  });

  it("reads the severity from a facility and level", () => {
    const levels: [string, string][] = [
      ["emerg", "emergency"], ["emergency", "emergency"], ["alert", "alert"], ["crit", "critical"],
      ["critical", "critical"], ["err", "error"], ["error", "error"], ["warn", "warning"],
      ["warning", "warning"], ["notice", "notice"], ["info", "info"], ["debug", "debug"],
    ];
    for (const [level, severity] of levels) {
      assert.deepEqual(log(`Jan 15 14:22:19 vyos daemon.${level} charon[2210]: no IKE config found`), [
        "vyos", severity, "charon", "2210", "no IKE config found",
      ], level);
    }
  });

  it("keeps a hostname with a dot apart from a facility and level", () => {
    assert.deepEqual(log("Dec 28 17:00:00 vyos.lan sshd[12]: Accepted publickey for vyos"), [
      "vyos.lan", "info", "sshd", "12", "Accepted publickey for vyos",
    ]);
    assert.deepEqual(log("Dec 28 17:00:00 vyos.lan auth.warning sshd[12]: hi"), [
      "vyos.lan", "warning", "sshd", "12", "hi",
    ]);
  });

  it("reads a process name systemd writes in parentheses", () => {
    assert.deepEqual(log("Dec 28 17:00:00 vyos (udev-worker)[1234]: eth0: Failed to rename"), [
      "vyos", "error", "(udev-worker)", "1234", "eth0: Failed to rename",
    ]);
    assert.deepEqual(log("Dec 28 17:00:00 (cron)[1100]: started"), ["", "info", "(cron)", "1100", "started"]);
  });
});

describe("parseChunks", () => {
  it("parses every line of every chunk and numbers the lines, parsed or not", () => {
    const tcp = "14:22:19.1 IP 192.168.1.10.445 > 10.0.0.1.52344: Flags [S], seq 0, win 8192, length 0";
    const entries = parseChunks([`${tcp}\nlistening on eth0\n${tcp}`, tcp], parseTrafficLine, 10);
    assert.deepEqual(entries.map((e) => e.id), [10, 12, 13]);
  });
});
