import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  conntrackLogBatch,
  conntrackModuleBatch,
  conntrackRuleBatch,
  conntrackRuleDraft,
  conntrackRuleReorderBatch,
  conntrackSettingsBatch,
  conntrackSettingsDraft,
  conntrackTimeoutsBatch,
  conntrackTimeoutsDraft,
  flowAccountingBatch,
  netflowBatch,
  netflowDraft,
  netflowServerBatch,
  netflowServerDeleteBatch,
  netflowServerDraft,
  sflowBatch,
  sflowDraft,
  sflowServerBatch,
  syslogFacilityRemoveBatch,
  syslogSettingsBatch,
  syslogSettingsDraft,
  syslogTargetBatch,
  syslogTargetDeleteBatch,
  syslogTargetDraft,
  type ConntrackTimeoutCustomRule,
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
  it("removing the last local facility deletes the local node only when nothing else sits below it", () => {
    const one = config({
      syslog: { ...config().syslog, local_facilities: [{ facility: "all", level: "info" }] },
    });
    assert.deepEqual(syslogFacilityRemoveBatch("local", "all", one), { item: "_", ops: [{ op: "delete_syslog_local" }] });
    const withFqdn = config({ syslog: { ...one.syslog, preserve_fqdn: true } });
    assert.deepEqual(syslogFacilityRemoveBatch("local", "all", withFqdn), {
      item: "all",
      ops: [{ op: "delete_syslog_local_facility" }],
    });
    const withMarker = config({ ...one, syslog_marker: { interval: 1200, disabled: false } });
    assert.equal(syslogFacilityRemoveBatch("local", "all", withMarker).ops[0].op, "delete_syslog_local_facility");
    assert.deepEqual(syslogFacilityRemoveBatch("console", "kern", one), {
      item: "kern",
      ops: [{ op: "delete_syslog_console_facility" }],
    });
  });

  it("settings send only changes, and the marker disable only where the node exists", () => {
    const loaded = syslogSettingsDraft(config({ syslog_marker: { interval: 1200, disabled: true } }));
    const after = { preserveFqdn: true, markerInterval: " ", markerDisabled: false };
    assert.deepEqual(syslogSettingsBatch(loaded, after, true).ops, [
      { op: "set_syslog_preserve_fqdn" },
      { op: "delete_syslog_marker_interval" },
      { op: "delete_syslog_marker_disable" },
    ]);
    assert.deepEqual(syslogSettingsBatch(loaded, after, false).ops, [
      { op: "set_syslog_preserve_fqdn" },
      { op: "delete_syslog_marker_interval" },
    ]);
    assert.deepEqual(syslogSettingsBatch(loaded, loaded, true).ops, []);
  });

  it("a remote host edit sets changed levels and leaves, deletes cleared ones, never the host", () => {
    const cfg = config({
      syslog: {
        ...config().syslog,
        remote_hosts: [
          {
            host: "192.0.2.1",
            facilities: [{ facility: "all", level: "info" }],
            port: 514,
            protocol: null,
            format_include_timezone: true,
            format_octet_counted: false,
          },
        ],
      },
    });
    const loaded = syslogTargetDraft("remote", cfg, "192.0.2.1");
    const after = {
      ...loaded,
      facilities: [{ facility: "all", level: "err" }, { facility: "kern", level: "debug" }],
      port: "",
      includeTimezone: false,
      octetCounted: true,
    };
    const batch = syslogTargetBatch("remote", loaded, after);
    assert.equal(batch.item, "192.0.2.1");
    assert.deepEqual(batch.ops, [
      { op: "set_syslog_remote_facility", value: "all,err" },
      { op: "set_syslog_remote_facility", value: "kern,debug" },
      { op: "delete_syslog_remote_port" },
      { op: "delete_syslog_remote_format_include_timezone" },
      { op: "set_syslog_remote_format_octet_counted" },
    ]);
    assert.ok(!batch.ops.some((op) => op.op === "delete_syslog_remote"));
    assert.deepEqual(syslogTargetDeleteBatch("remote", "192.0.2.1"), { item: "192.0.2.1", ops: [{ op: "delete_syslog_remote" }] });
  });

  it("file and user targets use their own ops and trim the name", () => {
    const draft = { name: " app ", facilities: [{ facility: "user", level: "info" }], port: "", includeTimezone: false, octetCounted: false };
    assert.deepEqual(syslogTargetBatch("file", null, draft), { item: "app", ops: [{ op: "set_syslog_file_facility", value: "user,info" }] });
    assert.deepEqual(syslogTargetBatch("user", null, draft).ops, [{ op: "set_syslog_user_facility", value: "user,info" }]);
    assert.deepEqual(syslogTargetDeleteBatch("file", "app").ops, [{ op: "delete_syslog_file" }]);
    assert.deepEqual(syslogTargetDeleteBatch("user", "app").ops, [{ op: "delete_syslog_user" }]);
  });

  it("removing a facility of a target deletes that facility only, the last one included", () => {
    const loaded = {
      name: "app",
      facilities: [{ facility: "user", level: "info" }, { facility: "kern", level: "err" }],
      port: "",
      includeTimezone: false,
      octetCounted: false,
    };
    assert.deepEqual(syslogTargetBatch("remote", loaded, { ...loaded, facilities: [{ facility: "kern", level: "err" }] }), {
      item: "app",
      ops: [{ op: "delete_syslog_remote_facility", value: "user" }],
    });
    assert.deepEqual(syslogTargetBatch("file", loaded, { ...loaded, facilities: [] }).ops, [
      { op: "delete_syslog_file_facility", value: "user" },
      { op: "delete_syslog_file_facility", value: "kern" },
    ]);
    assert.deepEqual(syslogTargetBatch("user", loaded, { ...loaded, facilities: [{ facility: "kern", level: "debug" }] }).ops, [
      { op: "delete_syslog_user_facility", value: "user" },
      { op: "set_syslog_user_facility", value: "kern,debug" },
    ]);
  });
});

describe("conntrack ops", () => {
  it("modules are global ops with the module as value", () => {
    assert.deepEqual(conntrackModuleBatch("ftp", true), { item: "_", ops: [{ op: "add_conntrack_module", value: "ftp" }] });
    assert.deepEqual(conntrackModuleBatch("ftp", false).ops, [{ op: "delete_conntrack_module", value: "ftp" }]);
  });

  it("settings set changed values and delete cleared ones", () => {
    const cfg = config({
      conntrack: { ...config().conntrack, table_size: 1000, tcp_loose: "enable", flow_accounting: true },
    });
    const loaded = conntrackSettingsDraft(cfg);
    const after = { ...loaded, tableSize: "", hashSize: "2048", tcpLoose: "", flowAccounting: false, tcpMaxRetrans: " 3 " };
    assert.deepEqual(conntrackSettingsBatch(loaded, after).ops, [
      { op: "delete_conntrack_table_size" },
      { op: "set_conntrack_hash_size", value: "2048" },
      { op: "delete_conntrack_flow_accounting" },
      { op: "delete_conntrack_tcp_loose" },
      { op: "set_conntrack_tcp_max_retrans", value: "3" },
    ]);
  });

  it("log settings", () => {
    const before = { level: "info", queueSize: "", timestamp: true };
    assert.deepEqual(conntrackLogBatch(before, { level: "", queueSize: "100", timestamp: false }).ops, [
      { op: "delete_conntrack_log_level" },
      { op: "set_conntrack_log_queue_size", value: "100" },
      { op: "delete_conntrack_log_timestamp" },
    ]);
  });

  it("global timeouts carry the state in the value", () => {
    const cfg = config({
      conntrack_global_timeouts: {
        icmp: 30,
        other: null,
        tcp: { close: null, close_wait: 60, established: null, fin_wait: null, last_ack: null, syn_recv: null, syn_sent: null, time_wait: null },
        udp: { other: null, stream: 180 },
      },
    });
    const loaded = conntrackTimeoutsDraft(cfg, ["close-wait", "established"], ["other", "stream"]);
    assert.equal(loaded.tcp["close-wait"], "60");
    const after = { ...loaded, icmp: "", tcp: { "close-wait": "", established: "100" }, udp: { other: "5", stream: "180" } };
    assert.deepEqual(conntrackTimeoutsBatch(loaded, after).ops, [
      { op: "delete_conntrack_timeout_icmp" },
      { op: "delete_conntrack_timeout_tcp", value: "close-wait" },
      { op: "set_conntrack_timeout_tcp", value: "established,100" },
      { op: "set_conntrack_timeout_udp", value: "other,5" },
    ]);
  });

  it("an ignore rule edit sends only changed leaves under the family", () => {
    const rule = {
      rule_id: 3,
      ip_version: "ipv6",
      description: "old",
      protocol: "tcp",
      source_address: null,
      source_port: null,
      destination_address: "2001:db8::/32",
      destination_port: "443",
      inbound_interface: "eth0",
    };
    const loaded = conntrackRuleDraft(rule, "ipv6", 3);
    const after = { ...loaded, description: "new, text", protocol: "", sourcePort: "80", inboundInterface: "" };
    assert.deepEqual(conntrackRuleBatch("ignore", loaded, after), {
      item: "ipv6",
      ops: [
        { op: "set_conntrack_ignore_rule_description", value: "3,new, text" },
        { op: "delete_conntrack_ignore_rule_protocol", value: "3" },
        { op: "set_conntrack_ignore_rule_src_port", value: "3,80" },
        { op: "delete_conntrack_ignore_rule_inbound_interface", value: "3" },
      ],
    });
  });

  it("a new timeout rule sets the tag, its leaves and states; an edit deletes a cleared state", () => {
    const fresh = { ...conntrackRuleDraft(null, "ipv4", 1), sourcePort: "53", timeoutProtocol: "udp" as const, states: { replied: "30" } };
    assert.deepEqual(conntrackRuleBatch("timeout", null, fresh).ops, [
      { op: "set_conntrack_timeout_custom_rule", value: "1" },
      { op: "set_conntrack_timeout_custom_rule_src_port", value: "1,53" },
      { op: "set_conntrack_timeout_custom_rule_udp_state", value: "1,replied,30" },
    ]);
    const rule: ConntrackTimeoutCustomRule = {
      rule_id: 2,
      ip_version: "ipv4",
      description: null,
      source_address: null,
      source_port: null,
      destination_address: null,
      destination_port: null,
      inbound_interface: null,
      tcp: { close: null, close_wait: 10, established: 20, fin_wait: null, last_ack: null, syn_recv: null, syn_sent: null, time_wait: null },
      udp: null,
    };
    const loaded = conntrackRuleDraft(rule, "ipv4", 2);
    assert.deepEqual(loaded.states, { "close-wait": "10", established: "20" });
    const after = { ...loaded, states: { "close-wait": "", established: "25" } };
    assert.deepEqual(conntrackRuleBatch("timeout", loaded, after).ops, [
      { op: "delete_conntrack_timeout_custom_rule_tcp_state", value: "2,close-wait" },
      { op: "set_conntrack_timeout_custom_rule_tcp_state", value: "2,established,25" },
    ]);
    // Switching tcp -> udp drops the tcp node and sets the udp states in the same batch.
    const switched = { ...loaded, timeoutProtocol: "udp" as const, states: { replied: "30", unreplied: "" } };
    assert.deepEqual(conntrackRuleBatch("timeout", loaded, switched), {
      item: "ipv4",
      ops: [
        { op: "delete_conntrack_timeout_custom_rule_protocol", value: "2,tcp" },
        { op: "set_conntrack_timeout_custom_rule_udp_state", value: "2,replied,30" },
      ],
    });
  });

  it("a reorder renumbers and carries every leaf", () => {
    const a = { ...conntrackRuleDraft(null, "ipv4", 10), description: "a", protocol: "udp" };
    const b = { ...conntrackRuleDraft(null, "ipv4", 20), inboundInterface: "eth1" };
    assert.deepEqual(conntrackRuleReorderBatch("ignore", "ipv4", [b, a]).ops, [
      { op: "delete_conntrack_ignore_rule", value: "20" },
      { op: "delete_conntrack_ignore_rule", value: "10" },
      { op: "set_conntrack_ignore_rule", value: "1" },
      { op: "set_conntrack_ignore_rule_inbound_interface", value: "1,eth1" },
      { op: "set_conntrack_ignore_rule", value: "2" },
      { op: "set_conntrack_ignore_rule_description", value: "2,a" },
      { op: "set_conntrack_ignore_rule_protocol", value: "2,udp" },
    ]);
  });
});

describe("flow accounting and sFlow ops", () => {
  it("interfaces add before they remove; egress and VRF are leaves", () => {
    const before = { interfaces: ["eth0"], enableEgress: true, vrf: "red" };
    assert.deepEqual(flowAccountingBatch(before, { interfaces: ["eth1"], enableEgress: false, vrf: "" }).ops, [
      { op: "set_flow_accounting_interface", value: "eth1" },
      { op: "delete_flow_accounting_interface", value: "eth0" },
      { op: "delete_flow_accounting_enable_egress" },
      { op: "delete_flow_accounting_vrf" },
    ]);
  });

  it("NetFlow version-only leaves follow the nodes", () => {
    const loaded = netflowDraft(config());
    const after = { ...loaded, version: "9", sourceAddress: "192.0.2.1", activeTimeout: "60", inactiveTimeout: "15" };
    assert.deepEqual(netflowBatch(loaded, after, { sourceAddress: true, timeouts: false }).ops, [
      { op: "set_flow_accounting_netflow_version", value: "9" },
      { op: "set_flow_accounting_netflow_source_address", value: "192.0.2.1" },
    ]);
    assert.deepEqual(netflowBatch(loaded, after, { sourceAddress: false, timeouts: true }).ops, [
      { op: "set_flow_accounting_netflow_version", value: "9" },
      { op: "set_flow_accounting_netflow_active_timeout", value: "60" },
      { op: "set_flow_accounting_netflow_inactive_timeout", value: "15" },
    ]);
  });

  it("NetFlow servers: create, edit, and the last one removes flow accounting", () => {
    const created = netflowServerBatch(null, { server: "192.0.2.9", port: "2055", sourceAddress: "", sourceInterface: "eth0" }, true);
    assert.deepEqual(created, {
      item: "192.0.2.9",
      ops: [
        { op: "set_flow_accounting_netflow_server" },
        { op: "set_flow_accounting_netflow_server_port", value: "2055" },
        { op: "set_flow_accounting_netflow_server_source_interface", value: "eth0" },
      ],
    });
    const loaded = netflowServerDraft({ server: "192.0.2.9", port: 2055, source_address: "192.0.2.1", source_interface: null });
    assert.deepEqual(netflowServerBatch(loaded, { ...loaded, port: "", sourceAddress: "" }, true).ops, [
      { op: "delete_flow_accounting_netflow_server_port" },
      { op: "delete_flow_accounting_netflow_server_source_address" },
    ]);
    const servers = (names: string[]) =>
      config({
        flow_accounting: {
          interfaces: ["eth0"],
          enable_egress: false,
          vrf: null,
          sflow: null,
          netflow: {
            engine_id: null,
            max_flows: null,
            sampling_rate: null,
            version: null,
            source_address: null,
            timeouts: null,
            active_timeout: null,
            inactive_timeout: null,
            servers: names.map((server) => ({ server, port: null, source_address: null, source_interface: null })),
          },
        },
      });
    assert.deepEqual(netflowServerDeleteBatch(servers(["a"]), "a"), { item: "_", ops: [{ op: "delete_flow_accounting" }] });
    assert.deepEqual(netflowServerDeleteBatch(servers(["a", "b"]), "a"), {
      item: "a",
      ops: [{ op: "delete_flow_accounting_netflow_server" }],
    });
  });

  it("sFlow reads the export leaves from flow accounting without standalone sFlow", () => {
    const cfg = config({
      flow_accounting: {
        interfaces: ["eth0"],
        enable_egress: false,
        vrf: null,
        netflow: null,
        sflow: { agent_address: "192.0.2.1", sampling_rate: 100, servers: [] },
      },
    });
    const loaded = sflowDraft(cfg, false);
    assert.equal(loaded.agentAddress, "192.0.2.1");
    assert.equal(sflowDraft(cfg, true).agentAddress, "");
    const after = { ...loaded, interfaces: ["eth1"], samplingRate: "", polling: "30", enableEgress: true };
    assert.deepEqual(sflowBatch(loaded, after, false).ops, [
      { op: "set_sflow_interface", value: "eth1" },
      { op: "set_sflow_polling", value: "30" },
      { op: "delete_sflow_sampling_rate" },
    ]);
    assert.ok(sflowBatch(loaded, after, true).ops.some((op) => op.op === "set_sflow_enable_egress"));
    assert.deepEqual(sflowServerBatch(null, { server: "x", port: "6343" }).ops, [
      { op: "set_sflow_server" },
      { op: "set_sflow_server_port", value: "6343" },
    ]);
  });
});

describe("form checks", () => {
  it("engine id and tokens", () => {
    assert.ok(validEngineId("255:0"));
    assert.ok(!validEngineId("256:0"));
    assert.ok(validEngineId("4294967295"));
    assert.ok(!validEngineId("4294967296"));
    assert.ok(validToken(""));
    assert.ok(!validToken("a b"));
    assert.ok(!validToken("a,b"));
  });
});
