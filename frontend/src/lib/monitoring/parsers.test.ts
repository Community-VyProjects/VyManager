import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseTrafficLine } from "./parsers";

const line = (src: string, dst: string) =>
  `14:22:19.123456 IP ${src} > ${dst}: Flags [P.], length 10`;

function ends(src: string, dst: string) {
  const e = parseTrafficLine(line(src, dst), 1);
  return e && [e.srcIp, e.srcPort, e.dstIp, e.dstPort];
}

describe("parseTrafficLine addresses", () => {
  it("splits a service name from a numeric address", () => {
    assert.deepEqual(ends("192.168.1.10.microsoft-ds", "10.0.0.1.52344"), [
      "192.168.1.10", "microsoft-ds", "10.0.0.1", "52344",
    ]);
    assert.deepEqual(ends("2001:db8::1.tftp", "2001:db8::2.ms-wbt-server"), [
      "2001:db8::1", "tftp", "2001:db8::2", "ms-wbt-server",
    ]);
  });

  it("keeps an address without a port whole", () => {
    assert.deepEqual(ends("192.168.99.110", "host.example.com"), [
      "192.168.99.110", "", "host.example.com", "",
    ]);
  });
});
