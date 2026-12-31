import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { collectorValues } from "@/lib/api/system-save-ops";
import {
  collectorProblem,
  configuredCollector,
  engineIdProblem,
  conntrackIgnoreProblem,
  toggledTcpFlags,
  faSflowProblem,
  flowAccountingProblem,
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
    // The router takes an address only, and a source address of the server's family (lab).
    for (const name of ["collector.example.net", "192.0.2.9/32", "auto"]) {
      assert.equal(collectorProblem({ ...blank, server: name }, null), "serverRequired", name);
    }
    assert.equal(collectorProblem({ ...blank, server: " 2001:db8::9 " }, null), null);
    assert.equal(collectorProblem({ ...server, sourceAddress: "eth0" }, null), "sourceAddressInvalid");
    assert.equal(collectorProblem({ ...server, sourceAddress: "2001:db8::1" }, null), "sourceFamily");
    assert.equal(collectorProblem({ ...server, sourceAddress: " 192.0.2.1 " }, null), null);
  });

  it("sFlow is set up with an interface, or with VPP sampling where the device has it", () => {
    const server = { ...collectorValues(null), server: "192.0.2.9" };
    const setup = { kind: "sflow" as const, interfaces: [] as string[], serverOptional: false };
    assert.equal(collectorProblem(server, { ...setup, vpp: false }), "sflowNeedsSource");
    assert.equal(collectorProblem(server, { ...setup, vpp: true }), null);
    assert.equal(collectorProblem(server, { ...setup, interfaces: ["eth0"], vpp: false }), null);
    assert.equal(collectorProblem(collectorValues(null), { ...setup, vpp: true }), "serverRequired");
  });

  it("1.4 flow-accounting sFlow collectors share one IP family with the agent address", () => {
    const v4 = { ...collectorValues(null), server: "192.0.2.9" };
    const v6 = { ...v4, server: "2001:db8::9" };
    assert.equal(collectorProblem(v6, null, { servers: [], agentAddress: "" }), null);
    assert.equal(collectorProblem(v6, null, { servers: ["2001:db8::8"], agentAddress: "" }), null);
    assert.equal(collectorProblem(v6, null, { servers: ["192.0.2.8"], agentAddress: "" }), "faSflowFamily");
    assert.equal(collectorProblem(v6, null, { servers: [], agentAddress: "192.0.2.1" }), "faSflowFamily");
    assert.equal(collectorProblem(v4, null, { servers: ["192.0.2.8"], agentAddress: "192.0.2.1" }), null);
  });

  it("a collector is configured already in any spelling of its address", () => {
    const existing = ["192.0.2.9", "2001:DB8:0::9"];
    assert.equal(configuredCollector(" 2001:db8::9 ", existing), "2001:DB8:0::9");
    assert.equal(configuredCollector("192.0.2.9", existing), "192.0.2.9");
    assert.equal(configuredCollector("2001:db8::8", existing), undefined);
    assert.equal(configuredCollector("", existing), undefined);
  });

  it("flow accounting needs an interface, and an export while the in-memory table is off", () => {
    assert.equal(flowAccountingProblem({ interfaces: [], disableImt: false }, true), "lastInterface");
    assert.equal(flowAccountingProblem({ interfaces: ["eth0"], disableImt: true }, false), "imtNeedsExport");
    assert.equal(flowAccountingProblem({ interfaces: ["eth0"], disableImt: true }, true), null);
    assert.equal(flowAccountingProblem({ interfaces: ["eth0"], disableImt: false }, false), null);
  });

  it("the engine ID form follows the NetFlow version", () => {
    const problem = (engineId: string, version: string) => engineIdProblem({ engineId, version }, ENGINE_ID);
    assert.equal(problem("", "5"), null);
    assert.equal(problem(" 1:2 ", "5"), null);
    assert.equal(problem("5", "5"), "engineIdNeedsPair");
    for (const version of ["", "9", "10"]) {
      assert.equal(problem("5", version), null, version);
      assert.equal(problem("1:2", version), "engineIdNeedsNumber", version);
    }
    assert.equal(problem("256:1", "5"), "engineIdInvalid");
  });

  it("1.4 flow-accounting sFlow leaves need a server", () => {
    const empty = { agentAddress: "", samplingRate: "", sourceAddress: "" };
    const one = ["192.0.2.9"];
    for (const draft of [{ ...empty, agentAddress: "192.0.2.1" }, { ...empty, samplingRate: "100" }, { ...empty, sourceAddress: "192.0.2.1" }]) {
      assert.equal(faSflowProblem(draft, []), "faSflowNeedsCollector");
      assert.equal(faSflowProblem(draft, one), null);
    }
    assert.equal(faSflowProblem(empty, []), null);
    // The agent address is IPv4 only, and `auto` is refused although the CLI completes it.
    for (const agentAddress of ["auto", "2001:db8::1"]) {
      assert.equal(faSflowProblem({ ...empty, agentAddress }, one), "agentAddressIPv4", agentAddress);
    }
    assert.equal(faSflowProblem({ ...empty, agentAddress: "192.0.2.1" }, ["2001:db8::9"]), "faSflowFamily");
    assert.equal(faSflowProblem({ ...empty, sourceAddress: "eth0" }, one), "sourceAddressInvalid");
    // A source address of the other family commits (lab).
    assert.equal(faSflowProblem({ ...empty, sourceAddress: "2001:db8::1" }, one), null);
  });

  it("system sFlow needs an interface and a server", () => {
    const draft = (interfaces: string[], vpp = false) => ({ interfaces, vpp });
    assert.equal(sflowProblem(draft([]), 1, false), "lastSflowInterface");
    assert.equal(sflowProblem(draft(["eth0"]), 0, false), "sflowNeedsCollector");
    assert.equal(sflowProblem(draft(["eth0"]), 1, false), null);
    // 1.5: VPP sampling takes the place of the interfaces.
    assert.equal(sflowProblem(draft([]), 1, true), "sflowNeedsSource");
    assert.equal(sflowProblem(draft([], true), 1, true), null);
    assert.equal(sflowProblem(draft([], true), 0, true), "sflowNeedsCollector");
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
    const rule = {
      protocol: "", sourceAddress: "", sourcePort: "", sourceGroups: {}, destinationAddress: "", destinationPort: "",
      destinationGroups: {}, tcpFlags: [],
    };
    assert.equal(conntrackIgnoreProblem(rule), null);
    assert.equal(conntrackIgnoreProblem({ ...rule, destinationPort: "22" }), "portNeedsTcpOrUdp");
    assert.equal(conntrackIgnoreProblem({ ...rule, sourcePort: "53", protocol: "icmp" }), "portNeedsTcpOrUdp");
    assert.equal(conntrackIgnoreProblem({ ...rule, destinationPort: "22", protocol: "tcp" }), null);
    assert.equal(conntrackIgnoreProblem({ ...rule, sourcePort: "53", protocol: "udp" }), null);
    assert.equal(conntrackIgnoreProblem({ ...rule, protocol: "icmp" }), null);
    for (const field of ["sourceGroups", "destinationGroups"]) {
      const grouped = { ...rule, [field]: { "port-group": "WEB" } };
      for (const protocol of ["", "tcp_udp", "6"]) assert.equal(conntrackIgnoreProblem({ ...grouped, protocol }), "portNeedsTcpOrUdp");
      assert.equal(conntrackIgnoreProblem({ ...grouped, protocol: "udp" }), null);
      assert.equal(conntrackIgnoreProblem({ ...rule, [field]: { "port-group": "" } }), null);
    }
  });

  it("an ignore rule with TCP flags needs protocol tcp by name, and a flag goes one way", () => {
    const rule = {
      sourceAddress: "", sourcePort: "", sourceGroups: {}, destinationAddress: "", destinationPort: "", destinationGroups: {},
      tcpFlags: ["not ack"],
    };
    for (const protocol of ["", "udp", "6"]) assert.equal(conntrackIgnoreProblem({ ...rule, protocol }), "tcpFlagsNeedTcp");
    assert.equal(conntrackIgnoreProblem({ ...rule, protocol: "tcp" }), null);
    assert.deepEqual(toggledTcpFlags(["syn", "not ack"], ["syn", "not ack", "ack"]), ["syn", "ack"]);
    assert.deepEqual(toggledTcpFlags(["syn", "ack"], ["syn", "ack", "not syn"]), ["ack", "not syn"]);
    assert.deepEqual(toggledTcpFlags(["syn", "ack"], ["syn"]), ["syn"]);
  });

  it("an ignore rule side takes one of an address and the address groups", () => {
    const rule = {
      protocol: "tcp", sourceAddress: "", sourcePort: "", sourceGroups: {}, destinationAddress: "", destinationPort: "",
      destinationGroups: {}, tcpFlags: [],
    };
    for (const side of ["source", "destination"]) {
      const groups = `${side}Groups`;
      const taken = `${side}Exclusive`;
      for (const group of ["address-group", "network-group", "domain-group"]) {
        const one = { ...rule, [groups]: { [group]: "A", "port-group": "WEB" } };
        assert.equal(conntrackIgnoreProblem(one), null, group);
        assert.equal(conntrackIgnoreProblem({ ...one, [`${side}Address`]: "192.0.2.1" }), taken, group);
      }
      assert.equal(conntrackIgnoreProblem({ ...rule, [groups]: { "address-group": "A", "domain-group": "B" } }), taken);
      assert.equal(conntrackIgnoreProblem({ ...rule, [groups]: { "address-group": "A", "domain-group": "" } }), null);
    }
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
