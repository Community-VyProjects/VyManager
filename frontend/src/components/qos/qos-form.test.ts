import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { QoSLeafTable } from "@/lib/api/qos";
import { qosLeafLabelKey, qosMatchSection, qosOrderedLeaves } from "./qos-form";

describe("qos-form leaf labels", () => {
  it("labels ip/ and ipv6/ match leaves and flags by their suffix", () => {
    for (const family of ["ip", "ipv6"]) {
      assert.equal(qosLeafLabelKey(`${family}/source/address`), "sourceAddress");
      assert.equal(qosLeafLabelKey(`${family}/destination/port`), "destinationPort");
      assert.equal(qosLeafLabelKey(`${family}/dscp`), "dscp");
      assert.equal(qosLeafLabelKey(`${family}/protocol`), "protocol");
      assert.equal(qosLeafLabelKey(`${family}/max-length`), "maxLength");
      assert.equal(qosLeafLabelKey(`${family}/tcp/ack`), "tcpAck");
      assert.equal(qosLeafLabelKey(`${family}/tcp/syn`), "tcpSyn");
    }
  });

  it("shares keys where the text is the same, and leaves unknown leaves unlabeled", () => {
    assert.equal(qosLeafLabelKey("ether/protocol"), "protocol");
    assert.equal(qosLeafLabelKey("description"), "description");
    assert.equal(qosLeafLabelKey("ipx/dscp"), null);
    assert.equal(qosLeafLabelKey("future-leaf"), null);
  });

  it("orders the IPv4 section like the IPv6 one; unknown leaves go last", () => {
    const table = (family: string): QoSLeafTable => ({
      [`${family}/protocol`]: null,
      [`${family}/max-length`]: null,
      [`${family}/source/port`]: null,
      [`${family}/dscp`]: null,
      [`${family}/source/address`]: null,
      [`${family}/zzz`]: null,
      [`${family}/destination/address`]: null,
    });
    const expected = ["source/address", "source/port", "destination/address", "protocol", "dscp", "max-length", "zzz"];
    for (const family of ["ip", "ipv6"]) {
      assert.deepEqual(
        qosOrderedLeaves(table(family)),
        expected.map((leaf) => `${family}/${leaf}`),
        family,
      );
    }
    assert.deepEqual(qosOrderedLeaves({ mark: null, description: null, interface: null }), ["description", "interface", "mark"]);
  });

  it("puts each match leaf in its section", () => {
    assert.equal(qosMatchSection("ip/dscp"), "ip");
    assert.equal(qosMatchSection("ipv6/tcp/ack"), "ipv6");
    assert.equal(qosMatchSection("ether/source"), "ether");
    assert.equal(qosMatchSection("mark"), "general");
  });
});
