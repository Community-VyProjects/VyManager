import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseLogLine, parseTrafficLine } from "./parsers";

// The packet lines below are what tcpdump 4.99.3 on the VyOS 1.4 and 1.5 labs
// prints, with names resolved (the default of `monitor traffic interface
// <name>`) and numeric (`-n`); where a line needs a hostname, an address of
// the lab's line is replaced by one.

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
    ]);
  });

  it("splits any service name from a hostname on a line that says it is TCP or UDP", () => {
    check([
      ["IP fileserver.lan.microsoft-ds > laptop.52344: Flags [P.], seq 0:10, ack 0, win 8192, length 10",
        ["TCP", "fileserver.lan", "microsoft-ds", "laptop", "52344"]],
      ["IP fileserver.lan.microsoft-ds > nas.lan.afs3-fileserver: Flags [S], seq 0, win 8192, length 0",
        ["TCP", "fileserver.lan", "microsoft-ds", "nas.lan", "afs3-fileserver"]],
      ["IP nas.lan.ms-wbt-server > host.example.com.afs3-fileserver: UDP, length 20",
        ["UDP", "nas.lan", "ms-wbt-server", "host.example.com", "afs3-fileserver"]],
      ["IP fileserver.lan.microsoft-ds > laptop.lan.afs3-fileserver:  tcp 12 [bad hdr length 8 - too short, < 20]",
        ["TCP", "fileserver.lan", "microsoft-ds", "laptop.lan", "afs3-fileserver"]],
      ["IP fileserver.lan.microsoft-ds > laptop.lan.afs3-fileserver:  [|tcp]",
        ["TCP", "fileserver.lan", "microsoft-ds", "laptop.lan", "afs3-fileserver"]],
      ["IP a.lan.x11 > b.lan.afs3-fileserver: sctp (1) [INIT] [init tag: 0] [rwnd: 0] [OS: 0] [MIS: 0] [init TSN: 0]",
        ["SCTP", "a.lan", "x11", "b.lan", "afs3-fileserver"]],
    ]);
  });

  // A decoded payload does not say whether ports were printed, but tcpdump
  // prints both or neither: one address that shows a port settles the other.
  it("takes a port on one address as proof of a port on the other", () => {
    check([
      ["IP 192.168.1.10.mdns > mdns.mcast.net.afs3-fileserver: 0 PTR (QM)? _x._tcp.local. (31)",
        ["UDP", "192.168.1.10", "mdns", "mdns.mcast.net", "afs3-fileserver"]],
      ["IP vpn.example.com.afs3-fileserver > laptop.lan.52344: isakmp: phase 1 I none",
        ["UDP", "vpn.example.com", "afs3-fileserver", "laptop.lan", "52344"]],
      ["IP6 2001:db8::1.dhcpv6-client > all-dhcp.example.afs3-fileserver: dhcp6 solicit",
        ["UDP", "2001:db8::1", "dhcpv6-client", "all-dhcp.example", "afs3-fileserver"]],
      ["IP 192.168.1.10.afs3-fileserver > 10.0.0.1.afs3-callback: rx data (30)",
        ["UDP", "192.168.1.10", "afs3-fileserver", "10.0.0.1", "afs3-callback"]],
      ["IP localhost.42742 > localhost.afs3-fileserver: 36470+ PTR? 4.64.64.100.in-addr.arpa. (42)",
        ["UDP", "localhost", "42742", "localhost", "afs3-fileserver"]],
    ]);
  });

  it("takes the service of a decoded payload as a port between two hostnames", () => {
    check([
      ["IP nas.lan.mdns > mdns.mcast.net.mdns: 0 PTR (QM)? _x._tcp.local. (31)",
        ["UDP", "nas.lan", "mdns", "mdns.mcast.net", "mdns"]],
      ["IP gw.example.com.afs3-fileserver > peer.example.net.ISAKMP: isakmp: phase 1 I none",
        ["UDP", "gw.example.com", "afs3-fileserver", "peer.example.net", "ISAKMP"]],
      ["IP gw.lan.route > rip2-routers.mcast.net.route: RIPv1, Request, length: 24",
        ["UDP", "gw.lan", "route", "rip2-routers.mcast.net", "route"]],
    ]);
    // Neither address shows a port and neither name is such a service: these
    // could as well be two hostnames, so nothing is split.
    assert.deepEqual(row("IP dc.lan.afs3-fileserver > laptop.lan.afs3-callback: rx data (30)"), [
      "IP", "dc.lan.afs3-fileserver", "", "laptop.lan.afs3-callback", "",
    ]);
  });

  it("keeps the addresses whole on a packet that has no ports", () => {
    check([
      ["IP 192.168.99.110 > host.example.com: ICMP echo request, id 0, seq 0, length 12",
        ["ICMP", "192.168.99.110", "", "host.example.com", ""]],
      ["IP localhost > localhost: ICMP localhost udp port domain unreachable, length 78",
        ["ICMP", "localhost", "", "localhost", ""]],
      // The names end in a service and in a number, but ICMP has no ports.
      ["IP core.domain > node.5: ICMP echo request, id 0, seq 0, length 12",
        ["ICMP", "core.domain", "", "node.5", ""]],
      ["IP6 fe80::1 > ip6-allnodes: ICMP6, router advertisement, length 16",
        ["ICMPv6", "fe80::1", "", "ip6-allnodes", ""]],
      ["IP6 ::ffff:192.168.1.10 > ::ffff:192.168.1.11: ICMP6, echo request, id 0, seq 0, length 8",
        ["ICMPv6", "::ffff:192.168.1.10", "", "::ffff:192.168.1.11", ""]],
      ["IP gw.domain > ospf-all.mcast.net: OSPFv2, Hello, length 44",
        ["IP", "gw.domain", "", "ospf-all.mcast.net", ""]],
      ["IP gw.domain > vrrp.mcast.net: VRRPv2, Advertisement, vrid 1, prio 100, authtype none, intvl 1s, length 20",
        ["IP", "gw.domain", "", "vrrp.mcast.net", ""]],
      ["IP gw.domain > igmp.mcast.net: igmp v3 report [invalid len 8]", ["IP", "gw.domain", "", "igmp.mcast.net", ""]],
      ["IP gw.domain > pim-routers.mcast.net: PIMv2, Hello, length 4", ["IP", "gw.domain", "", "pim-routers.mcast.net", ""]],
      ["IP gw.domain > peer.domain: ESP(spi=0x00001000,seq=0x1), length 16", ["IP", "gw.domain", "", "peer.domain", ""]],
      ["IP gw.domain > peer.domain:  ip-proto-99 4", ["IP", "gw.domain", "", "peer.domain", ""]],
      // Tunnels: the ports and flags after the inner "IP" are not this packet's.
      ["IP gw.domain > peer.domain: GREv0, length 44: IP one.one.one.one.http > 2.2.2.2.1234: Flags [S], seq 0, win 8192, length 0",
        ["IP", "gw.domain", "", "peer.domain", ""]],
      ["IP gw.domain > peer.domain: IP one.one.one.one.http > 2.2.2.2.1234: Flags [S], seq 0, win 8192, length 0",
        ["IP", "gw.domain", "", "peer.domain", ""]],
      // An address that cannot hold a port (a full IPv4 address, an IPv6 address
      // ending in one, a name without a dot) says the other side has none either.
      ["IP 192.168.99.110 > core.domain: EIGRP Hello, length: 20", ["IP", "192.168.99.110", "", "core.domain", ""]],
      ["IP6 ::ffff:192.168.1.10 > core.domain: no next header", ["IP6", "::ffff:192.168.1.10", "", "core.domain", ""]],
      ["IP localhost > core.domain: EIGRP Hello, length: 20", ["IP", "localhost", "", "core.domain", ""]],
      ["IP localhost > localhost: Flags [S], seq 0, win 8192, length 0", ["TCP", "localhost", "", "localhost", ""]],
    ]);
  });

  it("reads a later fragment, which has no ports, as its protocol", () => {
    check([
      ["IP gw.domain > nas.domain: tcp", ["TCP", "gw.domain", "", "nas.domain", ""]],
      ["IP gw.domain > nas.domain: udp", ["UDP", "gw.domain", "", "nas.domain", ""]],
      ["IP gw.domain > nas.domain: icmp", ["ICMP", "gw.domain", "", "nas.domain", ""]],
      ["IP 192.168.1.10 > 10.0.0.1: ip-proto-6", ["TCP", "192.168.1.10", "", "10.0.0.1", ""]],
      ["IP 192.168.1.10 > 10.0.0.1: ip-proto-17", ["UDP", "192.168.1.10", "", "10.0.0.1", ""]],
      ["IP 192.168.1.10 > 10.0.0.1: ip-proto-1", ["ICMP", "192.168.1.10", "", "10.0.0.1", ""]],
      ["IP6 2001:db8::1 > 2001:db8::2: frag (1232|1232)", ["IP6", "2001:db8::1", "", "2001:db8::2", ""]],
    ]);
  });

  it("reads the ports tcpdump prints after an IPv6 extension header", () => {
    check([
      ["IP6 2001:db8::1 > 2001:db8::2: HBH https > 5000: Flags [P.], seq 0:3, ack 1, win 8192, length 3",
        ["TCP", "2001:db8::1", "https", "2001:db8::2", "5000"]],
      ["IP6 2001:db8::1 > 2001:db8::2: DSTOPT 40000 > 50000: UDP, length 3",
        ["UDP", "2001:db8::1", "40000", "2001:db8::2", "50000"]],
      ["IP6 2001:db8::1 > 2001:db8::2: frag (0|1232) 40000 > domain: 7435+ A? example.com. (29)",
        ["UDP", "2001:db8::1", "40000", "2001:db8::2", "domain"]],
      ["IP6 fe80::1 > ff02::16: HBH ICMP6, multicast listener report v2, 0 group record(s), length 8",
        ["ICMPv6", "fe80::1", "", "ff02::16", ""]],
    ]);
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
      "IP 192.168.1.10.tftp > 10.0.0.1.40000: TFTP, length 10, RRQ \"x\" octet",
      "IP 192.168.1.10.ipsec-nat-t > 10.0.0.1.ipsec-nat-t: isakmp-nat-keep-alive",
      "IP 192.168.1.10.40000 > 10.0.0.1.kerberos:  v5",
      "IP 192.168.1.10.40000 > 10.0.0.1.4789: VXLAN, flags [I] (0x0c), vni 5",
      "IP6 2001:db8::1.546 > 2001:db8::2.547: dhcp6 solicit",
    ]) {
      assert.equal(row(text)?.[0], "UDP", text);
    }
  });

  it("reads TCP flags only from a TCP packet", () => {
    assert.equal(field("IP 192.168.1.10.445 > 10.0.0.1.52344: Flags [S.], seq 0, win 8192, length 0", "flags"), "S.");
    // Geneve has flags of its own, and a tunnel line shows the inner packet's.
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
      // A count that is not the size, and the "bad length" forms, are not a length.
      ["IP 192.168.1.10.40000 > 10.0.0.1.161:  GetRequest(11)", ""],
      ["IP 192.168.1.10.445 > 10.0.0.1.52344:  tcp 12 [bad hdr length 8 - too short, < 20]", ""],
      ["IP 192.168.1.10.40000 > 10.0.0.1.50000: UDP, bad length 392 > 3", ""],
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
    const e = parseTrafficLine(`17:24:56.797377 eth2  Out ${text}`, 7);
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

  it("drops what is not a packet", () => {
    for (const text of [
      "",
      "listening on any, link-type LINUX_SLL2 (Linux cooked v2), snapshot length 262144 bytes",
      "tcpdump: verbose output suppressed, use -v[v]... for full protocol decode",
      "47 packets captured",
      "14:22:19.123456 STP 802.1w, Rapid STP, Flags [Learn, Forward], bridge-id 8000.52:54:00:11:22:33.8001, length 36",
      "14:22:19.123456 IP truncated",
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
    assert.deepEqual(log("Jan 15 14:22:19 vyos daemon.err charon[2210]: no IKE config found"), [
      "vyos", "error", "charon", "2210", "no IKE config found",
    ]);
    assert.deepEqual(log("Jun 14 15:47:56 openvpn[1234]: net_addr_v4_add: 10.8.0.1/24 dev vtun0"), [
      "", "info", "openvpn", "1234", "net_addr_v4_add: 10.8.0.1/24 dev vtun0",
    ]);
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
