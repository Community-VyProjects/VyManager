import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseTrafficLine } from "./parsers";

const line = (src: string, dst: string, info = "Flags [P.], length 10") =>
  `14:22:19.123456 IP ${src} > ${dst}: ${info}`;

function ends(text: string) {
  const e = parseTrafficLine(text, 1);
  return e && [e.srcIp, e.srcPort, e.dstIp, e.dstPort];
}

// `monitor traffic interface <name>` resolves names unless the capture is
// numeric, so a port can be a service name and an address a hostname.
describe("parseTrafficLine addresses", () => {
  it("splits a service name from a numeric address", () => {
    assert.deepEqual(ends(line("192.168.1.10.microsoft-ds", "10.0.0.1.52344")), [
      "192.168.1.10", "microsoft-ds", "10.0.0.1", "52344",
    ]);
    assert.deepEqual(ends(line("2001:db8::1.tftp", "2001:db8::2.ms-wbt-server", "UDP, length 20")), [
      "2001:db8::1", "tftp", "2001:db8::2", "ms-wbt-server",
    ]);
  });

  it("splits any service name from a hostname on a TCP or UDP line", () => {
    assert.deepEqual(ends(line("fileserver.lan.microsoft-ds", "laptop.52344")), [
      "fileserver.lan", "microsoft-ds", "laptop", "52344",
    ]);
    assert.deepEqual(ends(line("nas.lan.tftp", "host.example.com.49152", "UDP, length 20")), [
      "nas.lan", "tftp", "host.example.com", "49152",
    ]);
  });

  // A decoded payload ("36470+ PTR? ...") does not say whether a port was printed.
  it("goes by the address where the line does not say a port is there", () => {
    const dns = "36470+ PTR? 4.64.64.100.in-addr.arpa. (42)";
    assert.deepEqual(ends(line("100.64.64.5.48674", "172.20.0.10.domain", dns)), [
      "100.64.64.5", "48674", "172.20.0.10", "domain",
    ]);
    assert.deepEqual(ends(line("192.168.1.10.kerberos", "2001:db8::1.kerberos", "v5")), [
      "192.168.1.10", "kerberos", "2001:db8::1", "kerberos",
    ]);
    assert.deepEqual(ends(line("localhost.42742", "resolver.lan.domain", dns)), [
      "localhost", "42742", "resolver.lan", "domain",
    ]);
    // "kerberos" is not a listed service: this could as well be a hostname.
    assert.deepEqual(ends(line("dc.lan.kerberos", "laptop.lan.52344", "v5")), [
      "dc.lan.kerberos", "", "laptop.lan", "52344",
    ]);
  });

  it("keeps an address without a port whole", () => {
    const icmp = "ICMP echo request, id 1, seq 1, length 64";
    assert.deepEqual(ends(line("192.168.99.110", "host.example.com", icmp)), [
      "192.168.99.110", "", "host.example.com", "",
    ]);
    assert.deepEqual(ends(line("localhost", "10.0.0.1", icmp)), ["localhost", "", "10.0.0.1", ""]);
    assert.deepEqual(ends(line("fe80::1", "ff02::1", "ICMP6, router advertisement, length 64")), [
      "fe80::1", "", "ff02::1", "",
    ]);
    assert.deepEqual(ends(line("::ffff:192.168.1.10", "::ffff:192.168.1.11", "ICMP6, echo request, length 64")), [
      "::ffff:192.168.1.10", "", "::ffff:192.168.1.11", "",
    ]);
    // A later fragment is printed as "tcp <length>", without the ports.
    assert.deepEqual(ends(line("192.168.99.110", "10.0.0.20", "tcp 1448")), [
      "192.168.99.110", "", "10.0.0.20", "",
    ]);
  });

  it("splits the port from an IPv6 address that ends in an IPv4 address", () => {
    assert.deepEqual(ends(line("::ffff:192.168.1.10.443", "::ffff:192.168.1.11.52344", "v5")), [
      "::ffff:192.168.1.10", "443", "::ffff:192.168.1.11", "52344",
    ]);
  });
});

describe("parseTrafficLine lines", () => {
  it("reads a capture on every interface, with its interface and direction columns", () => {
    const e = parseTrafficLine(
      "17:24:56.797377 eth2  Out IP 100.64.64.5.48674 > 172.20.0.10.domain: UDP, length 42",
      7,
    );
    assert.deepEqual(e && [e.id, e.timestamp, e.networkProto, e.proto, e.srcPort, e.dstPort, e.length], [
      7, "17:24:56.797377", "IP", "UDP", "48674", "domain", "42",
    ]);
  });

  it("reads ARP lines, which tcpdump writes as \"ARP,\"", () => {
    const arp = (text: string) => {
      const e = parseTrafficLine(text, 1);
      return e && [e.networkProto, e.proto, e.srcIp, e.dstIp, e.length, e.info];
    };
    assert.deepEqual(arp("23:24:39.050193 eth0  In  ARP, Request who-has 100.64.64.4 tell 100.64.64.1, length 46"), [
      "ARP", "ARP", "100.64.64.1", "100.64.64.4", "46", "Request who-has 100.64.64.4 tell 100.64.64.1, length 46",
    ]);
    assert.deepEqual(arp("23:24:39.050238 ARP, Reply 100.64.64.4 is-at a6:88:5a:86:c1:e9 (oui Unknown), length 28"), [
      "ARP", "ARP", "100.64.64.4", "", "28", "Reply 100.64.64.4 is-at a6:88:5a:86:c1:e9 (oui Unknown), length 28",
    ]);
    assert.deepEqual(
      arp("23:24:39.050193 ARP, Request who-has 10.0.0.1 (ff:ff:ff:ff:ff:ff) tell 10.0.0.2, length 28")?.slice(2, 4),
      ["10.0.0.2", "10.0.0.1"],
    );
    // Not a request or a reply: still a row, with nothing to put in the columns.
    assert.deepEqual(arp("23:24:39.050193 ARP, Unknown Hardware (6), length 28")?.slice(2, 4), ["", ""]);
  });

  it("drops what is not a packet", () => {
    for (const text of [
      "",
      "listening on any, link-type LINUX_SLL2 (Linux cooked v2), snapshot length 262144 bytes",
      "tcpdump: verbose output suppressed, use -v[v]... for full protocol decode",
      "47 packets captured",
    ]) {
      assert.equal(parseTrafficLine(text, 1), null);
    }
  });
});
