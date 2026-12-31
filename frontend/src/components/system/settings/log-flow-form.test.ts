import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { collectorValues } from "@/lib/api/system-save-ops";
import {
  collectorProblem,
  conntrackIgnoreProblem,
  faSflowProblem,
  nextConntrackRuleNumber,
  sflowProblem,
  syslogRemoteProblem,
  validEngineId,
  validPortList,
  validToken,
} from "./log-flow-form";

// Capabilities `ranges` of both labs (`flow-accounting netflow engine-id`).
const ENGINE_ID = { whole: { min: 0, max: 4294967295 }, part: { min: 0, max: 255 } };

describe("log and flow form checks", () => {
  it("collector dialog checks", () => {
    const blank = collectorValues(null);
    const server = { ...blank, server: "192.0.2.9" };
    assert.equal(collectorProblem(blank, null), "serverRequired");
    assert.equal(collectorProblem(server, null), null);
    // Setup: interfaces required; the server only where NetFlow is optional may stay blank.
    assert.equal(collectorProblem(server, { kind: "netflow", interfaces: [], serverOptional: false }), "interfaceRequired");
    assert.equal(collectorProblem(server, { kind: "sflow", interfaces: [], serverOptional: false }), "sflowInterfaceRequired");
    assert.equal(collectorProblem(blank, { kind: "netflow", interfaces: ["eth0"], serverOptional: false }), "serverRequired");
    assert.equal(collectorProblem(blank, { kind: "netflow", interfaces: ["eth0"], serverOptional: true }), null);
    // `system sflow` always needs a server, even where NetFlow is optional (1.4).
    assert.equal(collectorProblem(blank, { kind: "sflow", interfaces: ["eth0"], serverOptional: true }), "serverRequired");
    assert.equal(
      collectorProblem({ ...blank, port: "2055" }, { kind: "netflow", interfaces: ["eth0"], serverOptional: true }),
      "serverRequired",
    );
    // 1.5 NetFlow server: source-address or source-interface, not both; swapping one for the other is fine.
    assert.equal(collectorProblem({ ...server, sourceAddress: "192.0.2.1", sourceInterface: "eth0" }, null), "sourceExclusive");
    assert.equal(collectorProblem({ ...server, sourceInterface: "eth0" }, null), null);
  });

  it("1.4 flow-accounting sFlow leaves need a server", () => {
    assert.equal(faSflowProblem({ agentAddress: "192.0.2.1", samplingRate: "" }, 0), "faSflowNeedsCollector");
    assert.equal(faSflowProblem({ agentAddress: "", samplingRate: "100" }, 0), "faSflowNeedsCollector");
    assert.equal(faSflowProblem({ agentAddress: "", samplingRate: "100" }, 1), null);
    assert.equal(faSflowProblem({ agentAddress: "", samplingRate: "" }, 0), null);
  });

  it("system sFlow needs an interface and a server", () => {
    assert.equal(sflowProblem({ interfaces: [] }, 1), "lastSflowInterface");
    assert.equal(sflowProblem({ interfaces: ["eth0"] }, 0), "sflowNeedsCollector");
    assert.equal(sflowProblem({ interfaces: ["eth0"] }, 1), null);
  });

  it("a remote syslog host: the source address family and what TLS needs", () => {
    const host = {
      name: "192.0.2.9", protocol: "", sourceAddress: "", tls: false, tlsAuthMode: "", tlsCaCertificate: "", tlsPermittedPeers: [] as string[],
    };
    assert.equal(syslogRemoteProblem(host), null);
    assert.equal(syslogRemoteProblem({ ...host, sourceAddress: " 192.0.2.1 " }), null);
    assert.equal(syslogRemoteProblem({ ...host, sourceAddress: "eth0" }), "sourceAddressInvalid");
    assert.equal(syslogRemoteProblem({ ...host, sourceAddress: "2001:db8::1" }), "sourceAddressFamily");
    assert.equal(syslogRemoteProblem({ ...host, name: " 2001:db8::9 ", sourceAddress: "192.0.2.1" }), "sourceAddressFamily");
    // A host name can resolve to either family.
    assert.equal(syslogRemoteProblem({ ...host, name: "logs.example.com", sourceAddress: "2001:db8::1" }), null);

    const tls = { ...host, tls: true, protocol: "tcp" };
    assert.equal(syslogRemoteProblem(tls), null);
    assert.equal(syslogRemoteProblem({ ...tls, tlsAuthMode: "anon" }), null);
    for (const protocol of ["", "udp"]) assert.equal(syslogRemoteProblem({ ...tls, protocol }), "tlsNeedsTcp", protocol);
    for (const tlsAuthMode of ["certvalid", "fingerprint", "name"]) {
      const mode = { ...tls, tlsAuthMode };
      assert.equal(syslogRemoteProblem(mode), "tlsNeedsCa", tlsAuthMode);
      const peerOnly = tlsAuthMode === "certvalid" ? null : "tlsNeedsPeer";
      assert.equal(syslogRemoteProblem({ ...mode, tlsCaCertificate: "CA" }), peerOnly, tlsAuthMode);
      assert.equal(syslogRemoteProblem({ ...mode, tlsCaCertificate: "CA", tlsPermittedPeers: ["a"] }), null, tlsAuthMode);
      // With TLS off its leaves are not sent, so nothing is asked of them.
      assert.equal(syslogRemoteProblem({ ...mode, tls: false, protocol: "" }), null, tlsAuthMode);
    }
  });

  it("an ignore rule with a port needs protocol tcp or udp", () => {
    const rule = { protocol: "", sourcePort: "", destinationPort: "" };
    assert.equal(conntrackIgnoreProblem(rule), null);
    assert.equal(conntrackIgnoreProblem({ ...rule, destinationPort: "22" }), "portNeedsTcpOrUdp");
    assert.equal(conntrackIgnoreProblem({ ...rule, sourcePort: "53", protocol: "icmp" }), "portNeedsTcpOrUdp");
    assert.equal(conntrackIgnoreProblem({ ...rule, destinationPort: "22", protocol: "tcp" }), null);
    assert.equal(conntrackIgnoreProblem({ ...rule, sourcePort: "53", protocol: "udp" }), null);
    assert.equal(conntrackIgnoreProblem({ ...rule, protocol: "icmp" }), null);
  });

  it("engine id and tokens", () => {
    assert.equal(validEngineId("", ENGINE_ID), true);
    assert.equal(validEngineId("12", ENGINE_ID), true);
    assert.equal(validEngineId("4294967295", ENGINE_ID), true);
    assert.equal(validEngineId("4294967296", ENGINE_ID), false);
    assert.equal(validEngineId("1:2", ENGINE_ID), true);
    assert.equal(validEngineId("256:1", ENGINE_ID), false);
    assert.equal(validEngineId("0:0", ENGINE_ID), true);
    // The lab regex refuses a leading zero in either form.
    assert.equal(validEngineId("007", ENGINE_ID), false);
    assert.equal(validEngineId("01:2", ENGINE_ID), false);
    // The shared range check behind it: digits only, and no longer than the widest bound.
    assert.equal(validEngineId("1:256", ENGINE_ID), false);
    assert.equal(validEngineId("1e2", ENGINE_ID), false);
    assert.equal(validEngineId("42949672950", ENGINE_ID), false);
    assert.equal(validToken("192.0.2.1"), true);
    assert.equal(validToken("a b"), false);
    assert.equal(validToken("a,b"), false);
    // A port list keeps its commas (lab port-multi); only whitespace is refused.
    assert.equal(validPortList("!22,telnet,http,123,1001-1005"), true);
    assert.equal(validPortList(""), true);
    assert.equal(validPortList("22, 80"), false);
  });

  it("next conntrack rule number stays inside the rule range", () => {
    const range = { min: 1, max: 5 };
    const rule = (ip_version: string, rule_id: string) => ({ ip_version, rule_id });
    assert.equal(nextConntrackRuleNumber([], "ipv4", range), "1");
    assert.equal(nextConntrackRuleNumber([rule("ipv4", "2"), rule("ipv6", "4")], "ipv4", range), "3");
    // Past the max, the lowest free number; with no gap left, one past the max (the save check refuses it).
    assert.equal(nextConntrackRuleNumber([rule("ipv4", "1"), rule("ipv4", "5")], "ipv4", range), "2");
    const full = ["1", "2", "3", "4", "5"].map((id) => rule("ipv4", id));
    assert.equal(nextConntrackRuleNumber(full, "ipv4", range), "6");
    // A stored number below the range: the range starts.
    assert.equal(nextConntrackRuleNumber([rule("ipv4", "0")], "ipv4", range), "1");
    assert.equal(nextConntrackRuleNumber([rule("ipv4", "0"), rule("ipv4", "5")], "ipv4", range), "1");
  });
});
