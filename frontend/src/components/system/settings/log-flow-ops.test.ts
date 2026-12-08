import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  collectorValues,
  conntrackLogOps,
  conntrackLogValues,
  conntrackRuleOps,
  conntrackRuleValues,
  conntrackSettingsOps,
  conntrackSettingsValues,
  conntrackTimeoutsOps,
  conntrackTimeoutsValues,
  flowAccountingOps,
  flowAccountingSflowOps,
  flowAccountingSflowServerOps,
  flowAccountingSflowValues,
  flowAccountingValues,
  netflowOps,
  netflowServerOps,
  netflowServerRemovesFlow,
  netflowValues,
  sflowOps,
  sflowServerOps,
  sflowValues,
  syslogLocalRemovesNode,
  syslogSettingsOps,
  syslogSettingsValues,
  syslogTargetOps,
  syslogTargetValues,
  type SystemConfig,
} from "../../../lib/api/system-settings";
import { validEngineId, validToken } from "./log-flow-form";

function config(overrides: Partial<SystemConfig> = {}): SystemConfig {
  return {
    syslog: { local_facilities: [], preserve_fqdn: false, remote_hosts: [], console_facilities: [], files: [], users: [] },
    syslog_marker: null,
    conntrack: {
      modules: [],
      table_size: null,
      hash_size: null,
      expect_table_size: null,
      tcp_loose: null,
      tcp_half_open_connections: null,
      tcp_max_retrans: null,
      flow_accounting: false,
    },
    conntrack_log: null,
    conntrack_ignore: [],
    conntrack_global_timeouts: null,
    conntrack_timeout_custom: [],
    flow_accounting: null,
    sflow: null,
    ...overrides,
  } as SystemConfig;
}

describe("syslog ops", () => {
  it("removing the last local facility removes the local node only when nothing else sits below it", () => {
    const one = config({ syslog: { ...config().syslog, local_facilities: [{ facility: "all", level: "info" }] } });
    assert.equal(syslogLocalRemovesNode(one, "all"), true);
    assert.equal(syslogLocalRemovesNode(config({ ...one, syslog: { ...one.syslog, preserve_fqdn: true } }), "all"), false);
    assert.equal(syslogLocalRemovesNode(config({ ...one, syslog_marker: { interval: 60, disabled: false } } as Partial<SystemConfig>), "all"), false);
    const two = config({
      syslog: { ...config().syslog, local_facilities: [{ facility: "all", level: "info" }, { facility: "auth", level: "err" }] },
    });
    assert.equal(syslogLocalRemovesNode(two, "all"), false);
  });

  it("settings send only changes, and the marker disable only where the node exists", () => {
    const before = syslogSettingsValues(config());
    assert.deepEqual(syslogSettingsOps(before, before, true), []);
    const after = { preserveFqdn: true, markerInterval: "600", markerDisabled: true };
    assert.deepEqual(syslogSettingsOps(before, after, true), [
      { op: "set_syslog_preserve_fqdn" },
      { op: "set_syslog_marker_interval", value: "600" },
      { op: "set_syslog_marker_disable" },
    ]);
    assert.deepEqual(syslogSettingsOps(before, after, false), [
      { op: "set_syslog_preserve_fqdn" },
      { op: "set_syslog_marker_interval", value: "600" },
    ]);
    assert.deepEqual(syslogSettingsOps(after, before, true), [
      { op: "delete_syslog_preserve_fqdn" },
      { op: "delete_syslog_marker_interval" },
      { op: "delete_syslog_marker_disable" },
    ]);
  });

  it("a remote host edit sets changed levels and leaves, deletes cleared ones, never the host", () => {
    const loaded = config({
      syslog: {
        ...config().syslog,
        remote_hosts: [
          {
            host: "10.0.0.5",
            port: 514,
            protocol: null,
            facilities: [{ facility: "all", level: "info" }, { facility: "auth", level: "err" }],
            format_include_timezone: true,
            format_octet_counted: false,
          },
        ],
      },
    } as Partial<SystemConfig>);
    const before = syslogTargetValues("remote", loaded, "10.0.0.5");
    const after = {
      ...before,
      facilities: [{ facility: "all", level: "debug" }],
      port: "",
      includeTimezone: false,
      octetCounted: true,
    };
    assert.deepEqual(syslogTargetOps("remote", before, after), [
      { op: "delete_syslog_remote_facility", value: "auth" },
      { op: "set_syslog_remote_facility", value: "all,debug" },
      { op: "delete_syslog_remote_port" },
      { op: "delete_syslog_remote_format_include_timezone" },
      { op: "set_syslog_remote_format_octet_counted" },
    ]);
    assert.ok(!syslogTargetOps("remote", before, after).some((op) => op.op === "delete_syslog_remote"));
  });

  it("file and user targets use their own ops", () => {
    const fresh = syslogTargetValues("file", config(), null);
    const after = { ...fresh, name: "app", facilities: [{ facility: "daemon", level: "notice" }] };
    assert.deepEqual(syslogTargetOps("file", null, after), [{ op: "set_syslog_file_facility", value: "daemon,notice" }]);
    assert.deepEqual(syslogTargetOps("user", null, after), [{ op: "set_syslog_user_facility", value: "daemon,notice" }]);
  });

  it("removing a facility of a target deletes that facility only, the last one included", () => {
    const before = { name: "app", facilities: [{ facility: "daemon", level: "notice" }], port: "", includeTimezone: false, octetCounted: false };
    assert.deepEqual(syslogTargetOps("file", before, { ...before, facilities: [] }), [
      { op: "delete_syslog_file_facility", value: "daemon" },
    ]);
  });
});

describe("conntrack ops", () => {
  it("settings set changed values and delete cleared ones", () => {
    const before = conntrackSettingsValues(config());
    assert.deepEqual(conntrackSettingsOps(before, before), []);
    const after = { ...before, tableSize: "262144", flowAccounting: true, tcpMaxRetrans: "3" };
    assert.deepEqual(conntrackSettingsOps(before, after), [
      { op: "set_conntrack_table_size", value: "262144" },
      { op: "set_conntrack_flow_accounting" },
      { op: "set_conntrack_tcp_max_retrans", value: "3" },
    ]);
    assert.deepEqual(conntrackSettingsOps(after, before), [
      { op: "delete_conntrack_table_size" },
      { op: "delete_conntrack_flow_accounting" },
      { op: "delete_conntrack_tcp_max_retrans" },
    ]);
  });

  it("log settings", () => {
    const before = conntrackLogValues(config());
    const after = { level: "info", queueSize: "5000", timestamp: true };
    assert.deepEqual(conntrackLogOps(before, after), [
      { op: "set_conntrack_log_level", value: "info" },
      { op: "set_conntrack_log_queue_size", value: "5000" },
      { op: "set_conntrack_log_timestamp" },
    ]);
  });

  it("global timeouts carry the CLI state in the value", () => {
    const loaded = config({
      conntrack_global_timeouts: { icmp: 30, other: null, tcp: { close_wait: 60 }, udp: { stream: null } },
    } as Partial<SystemConfig>);
    const before = conntrackTimeoutsValues(loaded, ["close-wait", "established"], ["stream"]);
    assert.deepEqual(before.tcp, { "close-wait": "60", established: "" });
    const after = { ...before, icmp: "", tcp: { "close-wait": "", established: "7200" }, udp: { stream: "180" } };
    assert.deepEqual(conntrackTimeoutsOps(before, after), [
      { op: "delete_conntrack_timeout_icmp" },
      { op: "delete_conntrack_timeout_tcp", value: "close-wait" },
      { op: "set_conntrack_timeout_tcp", value: "established,7200" },
      { op: "set_conntrack_timeout_udp", value: "stream,180" },
    ]);
  });

  it("an ignore rule edit sends only changed leaves, the rule number first", () => {
    const before = { ...conntrackRuleValues(null, "ipv4", 10), protocol: "tcp", sourceAddress: "10.0.0.0/8" };
    const after = { ...before, protocol: "", destinationPort: "22", inboundInterface: "any" };
    assert.deepEqual(conntrackRuleOps("ignore", before, after), [
      { op: "delete_conntrack_ignore_rule_protocol", value: "10" },
      { op: "set_conntrack_ignore_rule_dst_port", value: "10,22" },
      { op: "set_conntrack_ignore_rule_inbound_interface", value: "10,any" },
    ]);
    const fresh = conntrackRuleValues(null, "ipv6", 5);
    assert.deepEqual(conntrackRuleOps("ignore", null, { ...fresh, description: "ssh, mgmt" }), [
      { op: "set_conntrack_ignore_rule", value: "5" },
      { op: "set_conntrack_ignore_rule_description", value: "5,ssh, mgmt" },
    ]);
  });

  it("a timeout rule sets its states; a protocol switch drops the old protocol", () => {
    const fresh = conntrackRuleValues(null, "ipv4", 20);
    const created = { ...fresh, states: { established: "600" } };
    assert.deepEqual(conntrackRuleOps("timeout", null, created), [
      { op: "set_conntrack_timeout_custom_rule", value: "20" },
      { op: "set_conntrack_timeout_custom_rule_tcp_state", value: "20,established,600" },
    ]);
    const switched = { ...created, timeoutProtocol: "udp" as const, states: { stream: "120" } };
    assert.deepEqual(conntrackRuleOps("timeout", created, switched), [
      { op: "delete_conntrack_timeout_custom_rule_protocol", value: "20,tcp" },
      { op: "set_conntrack_timeout_custom_rule_udp_state", value: "20,stream,120" },
    ]);
    assert.deepEqual(conntrackRuleOps("timeout", created, { ...created, states: {} }), [
      { op: "delete_conntrack_timeout_custom_rule_tcp_state", value: "20,established" },
    ]);
  });
});

describe("flow accounting and sFlow ops", () => {
  it("interfaces, egress and VRF are leaves of flow accounting", () => {
    const before = flowAccountingValues(config());
    const after = { interfaces: ["eth0", "eth1"], enableEgress: true, vrf: "mgmt" };
    const ops = flowAccountingOps(before, after);
    assert.deepEqual(ops, [
      { op: "set_flow_accounting_interface", value: "eth0" },
      { op: "set_flow_accounting_interface", value: "eth1" },
      { op: "set_flow_accounting_enable_egress" },
      { op: "set_flow_accounting_vrf", value: "mgmt" },
    ]);
    assert.deepEqual(flowAccountingOps(after, { ...after, interfaces: ["eth1"] }), [
      { op: "delete_flow_accounting_interface", value: "eth0" },
    ]);
  });

  it("NetFlow version-only leaves follow the device nodes", () => {
    const before = netflowValues(config());
    const after = { ...before, version: "10", sourceAddress: "192.0.2.1", activeTimeout: "60" };
    assert.deepEqual(netflowOps(before, after, { sourceAddress: true, timeouts: false }), [
      { op: "set_flow_accounting_netflow_version", value: "10" },
      { op: "set_flow_accounting_netflow_source_address", value: "192.0.2.1" },
    ]);
    assert.deepEqual(netflowOps(before, after, { sourceAddress: false, timeouts: true }), [
      { op: "set_flow_accounting_netflow_version", value: "10" },
      { op: "set_flow_accounting_netflow_active_timeout", value: "60" },
    ]);
  });

  it("NetFlow collectors: create, edit, and the last one removes flow accounting", () => {
    const fresh = { ...collectorValues(null), server: "192.0.2.9", port: "2055", sourceInterface: "eth0" };
    assert.deepEqual(netflowServerOps(null, fresh, true), [
      { op: "set_flow_accounting_netflow_server" },
      { op: "set_flow_accounting_netflow_server_port", value: "2055" },
      { op: "set_flow_accounting_netflow_server_source_interface", value: "eth0" },
    ]);
    assert.deepEqual(netflowServerOps(null, fresh, false), [
      { op: "set_flow_accounting_netflow_server" },
      { op: "set_flow_accounting_netflow_server_port", value: "2055" },
    ]);
    assert.deepEqual(netflowServerOps(fresh, { ...fresh, port: "" }, true), [{ op: "delete_flow_accounting_netflow_server_port" }]);
    const one = config({
      flow_accounting: { interfaces: ["eth0"], netflow: { servers: [{ server: "192.0.2.9", port: null }] } },
    } as Partial<SystemConfig>);
    assert.equal(netflowServerRemovesFlow(one, "192.0.2.9"), true);
  });

  it("1.4 flow-accounting sFlow has its own ops", () => {
    const loaded = config({
      flow_accounting: { interfaces: ["eth0"], netflow: null, sflow: { agent_address: "192.0.2.1", sampling_rate: 100, servers: [] } },
    } as Partial<SystemConfig>);
    const before = flowAccountingSflowValues(loaded);
    assert.deepEqual(before, { agentAddress: "192.0.2.1", samplingRate: "100" });
    assert.deepEqual(flowAccountingSflowOps(before, { agentAddress: "", samplingRate: "200" }), [
      { op: "delete_flow_accounting_sflow_agent_address" },
      { op: "set_flow_accounting_sflow_sampling_rate", value: "200" },
    ]);
    const server = { ...collectorValues(null), server: "192.0.2.7", port: "6343" };
    assert.deepEqual(flowAccountingSflowServerOps(null, server), [
      { op: "set_flow_accounting_sflow_server" },
      { op: "set_flow_accounting_sflow_server_port", value: "6343" },
    ]);
  });

  it("system sFlow writes `system sflow` on both versions; enable-egress only where it exists", () => {
    const before = sflowValues(config());
    const after = { ...before, interfaces: ["eth0"], agentInterface: "eth1", enableEgress: true, polling: "30" };
    assert.deepEqual(sflowOps(before, after, false), [
      { op: "set_sflow_interface", value: "eth0" },
      { op: "set_sflow_agent_interface", value: "eth1" },
      { op: "set_sflow_polling", value: "30" },
    ]);
    assert.ok(sflowOps(before, after, true).some((op) => op.op === "set_sflow_enable_egress"));
    const server = { ...collectorValues(null), server: "192.0.2.7", port: "6343" };
    assert.deepEqual(sflowServerOps(null, server), [{ op: "set_sflow_server" }, { op: "set_sflow_server_port", value: "6343" }]);
  });
});

describe("form checks", () => {
  it("engine id and tokens", () => {
    assert.equal(validEngineId(""), true);
    assert.equal(validEngineId("12"), true);
    assert.equal(validEngineId("1:2"), true);
    assert.equal(validEngineId("256:1"), false);
    assert.equal(validToken("192.0.2.1"), true);
    assert.equal(validToken("a b"), false);
    assert.equal(validToken("a,b"), false);
  });
});
