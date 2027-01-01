import assert from "node:assert/strict";
import { beforeEach, describe, it, mock } from "node:test";
import { CUSTOM_UNTYPED } from "../keyword-value-mode";
import { apiClient } from "./client";
import {
  lbService,
  type BatchOperation,
  type LBCapabilities,
  type WANConfig,
  type WANHealthTest,
  type WANInterfaceHealth,
  type WANRule,
} from "./load-balancing";
import {
  invertMatch,
  typedMatch,
  newWanTest,
  protocolTakesInvert,
  wanGlobalsDraft,
  wanGlobalsIssue,
  wanGlobalsSaveOps,
  wanHealthDraft,
  wanHealthIssue,
  wanHealthSaveOps,
  wanNeedsHealth,
  wanRuleDraft,
  wanRuleIssue,
  wanRuleSaveOps,
  wanTestTakes,
  type WanGlobalsDraft,
  type WanHealthDraft,
  type WanIssue,
  type WanRuleDraft,
  type WanSideDraft,
  type WanTestDraft,
} from "./load-balancing-wan-ops";

/** What the backend serves, as far as the WAN screen reads it. */
function capabilities(v15: boolean): LBCapabilities {
  const u32 = { min: 0, max: 4294967295 };
  return {
    features: { wan_rule_groups: { supported: v15 }, wan_only_default_route: { supported: v15 } },
    values: {
      wan_inbound_interface_keywords: ["any"],
      wan_nexthop_keywords: ["dhcp"],
      wan_test_types: ["ping", "ttl", "user-defined"], wan_protocols: ["all", "tcp_udp", "icmp", "tcp", "udp"],
      wan_port_protocols: v15 ? ["tcp", "udp", "tcp_udp"] : ["tcp", "udp"],
    },
    defaults: { wan_test_type: "ping" },
    ranges: {
      wan_failure_count: { min: 1, max: 10 }, wan_success_count: { min: 1, max: 10 }, wan_test_id: u32, wan_resp_time: { min: 1, max: 30 },
      wan_ttl_limit: { min: 1, max: 254 }, wan_rule_id: { min: 1, max: 9999 }, wan_protocol: { min: 0, max: 255 }, wan_weight: { min: 1, max: 255 }, wan_burst: u32, wan_rate: u32,
    },
  } as unknown as LBCapabilities;
}
const V14 = capabilities(false);
const V15 = capabilities(true);

const NO_GROUP = { address_group: null, network_group: null, domain_group: null, port_group: null };
const TEST: WANHealthTest = { test_id: "01", type: "ttl", target: "192.0.2.9", resp_time: "05", ttl_limit: "3", test_script: null };
const HEALTH: WANInterfaceHealth = { interface: "eth1", nexthop: "192.0.2.1", failure_count: "05", success_count: "3", tests: [TEST] };
const RULE: WANRule = {
  rule_id: "010", description: "d", inbound_interface: "eth0", exclude: false, failover: true, per_packet_balancing: true, protocol: "tcp",
  interfaces: [{ interface: "eth1", weight: "05" }, { interface: "eth2", weight: null }],
  limit: { burst: "010", period: "minute", rate: "0", threshold: "above" },
  source: { address: "!192.0.2.0/24", port: "1-5", group: null },
  destination: { address: null, port: null, group: { ...NO_GROUP, network_group: "!NETS", port_group: "WEB" } },
};
const EXCLUDED: WANRule = { ...RULE, exclude: true, failover: false, limit: null };
const WAN: WANConfig = {
  configured: true, disable_source_nat: false, enable_local_traffic: false, flush_connections: false, only_default_route: false, hook: null,
  sticky_connections: { inbound: false }, interface_health: [HEALTH], rules: [RULE],
};

const names = (ops: BatchOperation[]) => ops.map((item) => item.op);
const problem = (issue: WanIssue | null) => issue?.problem ?? null;
const field = (issue: WanIssue | null) => (issue && "field" in issue ? issue.field : null);

const healthForm = (over: Partial<WanHealthDraft> = {}, original: WANInterfaceHealth | null = HEALTH): WanHealthDraft =>
  ({ ...wanHealthDraft(original, V15), ...over });
const healthOps = (over: Partial<WanHealthDraft>, original: WANInterfaceHealth | null = HEALTH) =>
  wanHealthSaveOps(original, healthForm(over, original), V15);
const healthIssue = (over: Partial<WanHealthDraft>, original: WANInterfaceHealth | null = HEALTH) =>
  wanHealthIssue(original, healthForm(over, original), [HEALTH], V15);
const testOps = (over: Partial<WanTestDraft>, stored: WANHealthTest = TEST) => {
  const original = { ...HEALTH, tests: [stored] };
  return healthOps({ tests: [{ ...healthForm({}, original).tests[0], ...over }] }, original);
};
const testIssue = (over: Partial<WanTestDraft>, stored: WANHealthTest = TEST) => {
  const original = { ...HEALTH, tests: [stored] };
  return healthIssue({ tests: [{ ...healthForm({}, original).tests[0], ...over }] }, original);
};

const ruleForm = (over: Partial<WanRuleDraft> = {}, original: WANRule | null = RULE): WanRuleDraft =>
  ({ ...wanRuleDraft(original, [RULE], V15), ...over });
const ruleOps = (over: Partial<WanRuleDraft>, original: WANRule | null = RULE, caps = V15) => wanRuleSaveOps(original, ruleForm(over, original), caps);
const ruleIssue = (over: Partial<WanRuleDraft>, original: WANRule | null = RULE, wan = WAN, caps = V15) =>
  wanRuleIssue(original, ruleForm(over, original), wan, caps);
const newRule = (over: Partial<WanRuleDraft> = {}) => ({ inbound_interface: "eth0", interfaces: [{ interface: "eth1", weight: "" }], ...over });
const side = (name: "source" | "destination", over: Partial<WanSideDraft>, original: WANRule | null = RULE) =>
  ({ [name]: { ...ruleForm({}, original)[name], ...over } });

let posts: { item_name: string; operations: BatchOperation[] }[] = [];
mock.method(apiClient, "post", async (_url: string, body: { item_name: string; operations: BatchOperation[] }) => {
  posts.push(body);
  return { success: true };
});
beforeEach(() => {
  posts = [];
});

describe("WAN interface health save", () => {
  it("sends nothing for an untouched form, padded numbers included", async () => {
    assert.deepEqual(healthOps({}), []);
    assert.deepEqual(healthOps({ failure_count: "5", nexthop: " 192.0.2.1 " }), []);
    assert.deepEqual(testOps({ resp_time: "5" }), []);
    // A health check stored without a test does not gain one.
    assert.deepEqual(healthOps({}, { ...HEALTH, tests: [] }), []);
    await lbService.saveInterfaceHealth(HEALTH, healthForm(), V15);
    assert.deepEqual(posts, []);
  });

  it("creates every leaf of a full form", async () => {
    await lbService.saveInterfaceHealth(null, { ...healthForm(), interface: " eth3 " }, V15);
    assert.deepEqual(posts, [{
      item_name: "eth3",
      operations: [
        { op: "create_wan_interface_health" },
        { op: "set_wan_interface_health_nexthop", value: "192.0.2.1" },
        { op: "set_wan_interface_health_failure_count", value: "5" },
        { op: "set_wan_interface_health_success_count", value: "3" },
        { op: "create_wan_interface_health_test", value: "01" },
        { op: "set_wan_interface_health_test_type", value: "01|ttl" },
        { op: "set_wan_interface_health_test_target", value: "01|192.0.2.9" },
        { op: "set_wan_interface_health_test_resp_time", value: "01|5" },
        { op: "set_wan_interface_health_test_ttl_limit", value: "01|3" },
      ],
    }]);
    // The one test a new form starts with takes the router's defaults.
    assert.deepEqual(healthOps({ interface: "eth3", nexthop: "dhcp" }, null), [
      { op: "create_wan_interface_health" },
      { op: "set_wan_interface_health_nexthop", value: "dhcp" },
      { op: "create_wan_interface_health_test", value: "1" },
    ]);
  });

  it("deletes the cleared leaves and only the removed tests", () => {
    assert.deepEqual(healthOps({ failure_count: "", success_count: " " }), [
      { op: "delete_wan_interface_health_failure_count" },
      { op: "delete_wan_interface_health_success_count" },
    ]);
    assert.deepEqual(testOps({ target: "", resp_time: "", ttl_limit: "" }), [
      { op: "delete_wan_interface_health_test_target", value: "01" },
      { op: "delete_wan_interface_health_test_resp_time", value: "01" },
      { op: "delete_wan_interface_health_test_ttl_limit", value: "01" },
    ]);
    assert.deepEqual(healthOps({ tests: [] }), [{ op: "delete_wan_interface_health_test", value: "01" }]);
    assert.deepEqual(testOps({ target: "192.0.2.8" }), [{ op: "set_wan_interface_health_test_target", value: "01|192.0.2.8" }]);
  });

  it("clears a leaf the new type ignores and keeps a hidden one while the type stays", () => {
    assert.deepEqual(testOps({ type: "ping" }), [
      { op: "set_wan_interface_health_test_type", value: "01|ping" },
      { op: "delete_wan_interface_health_test_ttl_limit", value: "01" },
    ]);
    assert.deepEqual(names(testOps({ type: "user-defined", test_script: "/config/scripts/a b" })), [
      "set_wan_interface_health_test_type", "delete_wan_interface_health_test_target", "delete_wan_interface_health_test_resp_time",
      "delete_wan_interface_health_test_ttl_limit", "set_wan_interface_health_test_script",
    ]);
    const hidden = { ...TEST, type: null, test_script: "/config/scripts/a" };
    assert.deepEqual(testOps({ target: "192.0.2.8" }, hidden), [{ op: "set_wan_interface_health_test_target", value: "01|192.0.2.8" }]);
  });

  it("sets the default type when the user goes back to it, as the type has no delete", () => {
    const script = { ...TEST, type: "user-defined", target: null, resp_time: null, ttl_limit: null, test_script: "/config/scripts/a" };
    assert.deepEqual(testOps({ type: "" }, script), [
      { op: "set_wan_interface_health_test_type", value: "01|ping" },
      { op: "delete_wan_interface_health_test_script", value: "01" },
    ]);
    assert.deepEqual(testOps({ type: "" }, { ...TEST, type: "ping" }), []);
    assert.equal(wanTestTakes("target", "", V15), true);
  });

  it("numbers a new test past the current and the stored ones", () => {
    const range = V15.ranges.wan_test_id;
    assert.equal(newWanTest(null, [], range).test_id, "1");
    const stored = { ...HEALTH, tests: [TEST, { ...TEST, test_id: "010" }] };
    // Test 010 was removed in this edit: its number would keep its leaves.
    assert.equal(newWanTest(stored, healthForm({}, HEALTH).tests, range).test_id, "11");
    assert.equal(newWanTest(null, [{ ...healthForm().tests[0], test_id: "4294967295" }], range).test_id, "0");
  });
});

describe("WAN interface health check", () => {
  it("accepts the stored and a new health check", () => {
    assert.equal(healthIssue({}), null);
    assert.equal(healthIssue({ interface: "eth3", nexthop: "dhcp" }, null), null);
    assert.equal(testIssue({ type: "user-defined", test_script: "/config/scripts/a -v" }), null);
  });

  it("refuses what the router refuses", () => {
    assert.equal(problem(healthIssue({ nexthop: "dhcp" }, null)), "interfaceNameRequired");
    assert.equal(problem(healthIssue({ interface: "eth1", nexthop: "dhcp" }, null)), "alreadyConfigured");
    assert.equal(problem(healthIssue({ interface: "eth3" }, null)), "nexthopRequired");
    for (const nexthop of ["", CUSTOM_UNTYPED]) assert.equal(problem(healthIssue({ nexthop })), "nexthopRequired");
    assert.equal(problem(healthIssue({ nexthop: "2001:db8::1" })), "nexthopInvalid");
    const other = { ...V15, values: { ...V15.values, wan_nexthop_keywords: ["other"] } };
    assert.equal(wanHealthIssue(HEALTH, healthForm({ nexthop: "other" }), [HEALTH], other), null);
    assert.equal(problem(wanHealthIssue(HEALTH, healthForm({ nexthop: "dhcp" }), [HEALTH], other)), "nexthopInvalid");
    for (const bad of ["0", "11", "1e1", "-1", "2.5"]) {
      assert.equal(field(healthIssue({ failure_count: bad })), "failure_count", bad);
      assert.equal(field(healthIssue({ success_count: bad })), "success_count", bad);
    }
    assert.equal(problem(testIssue({ target: "example.com" })), "targetInvalid");
    assert.equal(field(testIssue({ resp_time: "31" })), "resp_time");
    assert.equal(field(testIssue({ ttl_limit: "255" })), "ttl_limit");
    assert.equal(problem(testIssue({ type: "user-defined" })), "scriptRequired");
    assert.equal(problem(testIssue({ type: "user-defined", test_script: "/a 'b'" })), "scriptInvalid");
    assert.deepEqual(testIssue({ target: "x" })?.row, { kind: "test", id: "01" });
  });

  it("does not hold a stored value against another change", () => {
    const odd = { ...HEALTH, nexthop: null, failure_count: "99", tests: [{ ...TEST, target: "x", type: "user-defined" }] };
    assert.equal(healthIssue({ success_count: "4" }, odd), null);
  });
});

describe("WAN rule save", () => {
  it("sends nothing for an untouched form, padded numbers included", async () => {
    for (const caps of [V14, V15]) assert.deepEqual(ruleOps({}, RULE, caps), []);
    assert.deepEqual(ruleOps({}, EXCLUDED), []);
    assert.deepEqual(ruleOps({ burst: "10", description: " d " }), []);
    await lbService.saveWANRule(RULE, ruleForm(), V15);
    assert.deepEqual(posts, []);
  });

  it("creates every leaf of a full form under its plain number", async () => {
    await lbService.saveWANRule(null, ruleForm({ rule_id: "020" }), V15);
    assert.deepEqual(posts, [{
      item_name: "20",
      operations: [
        { op: "create_wan_rule" },
        { op: "set_wan_rule_description", value: "d" },
        { op: "set_wan_rule_inbound_interface", value: "eth0" },
        { op: "set_wan_rule_protocol", value: "tcp" },
        { op: "set_wan_rule_failover" },
        { op: "set_wan_rule_per_packet_balancing" },
        { op: "set_wan_rule_interface", value: "eth1" },
        { op: "set_wan_rule_interface", value: "eth2" },
        { op: "set_wan_rule_interface_weight", value: "eth1|5" },
        { op: "set_wan_rule_limit_burst", value: "10" },
        { op: "set_wan_rule_limit_period", value: "minute" },
        { op: "set_wan_rule_limit_rate", value: "0" },
        { op: "set_wan_rule_limit_threshold", value: "above" },
        { op: "set_wan_rule_source_address", value: "!192.0.2.0/24" },
        { op: "set_wan_rule_source_port", value: "1-5" },
        { op: "set_wan_rule_destination_group_network", value: "!NETS" },
        { op: "set_wan_rule_destination_group_port", value: "WEB" },
      ],
    }]);
  });

  it("deletes every leaf of an emptied form, under the stored number", async () => {
    const empty = ruleForm({
      description: "", protocol: "", failover: false, per_packet_balancing: false, interfaces: [{ interface: "eth1", weight: "" }],
      burst: "", period: "", rate: "", threshold: "",
      ...side("source", { address: "", port: "" }), ...side("destination", { address_match: "address", port_match: "port" }),
    });
    await lbService.saveWANRule(RULE, empty, V15);
    assert.deepEqual(posts, [{
      item_name: "010",
      operations: [
        { op: "delete_wan_rule_description" },
        { op: "delete_wan_rule_protocol" },
        { op: "delete_wan_rule_failover" },
        { op: "delete_wan_rule_per_packet_balancing" },
        { op: "delete_wan_rule_interface", value: "eth2" },
        { op: "delete_wan_rule_interface_weight", value: "eth1" },
        { op: "delete_wan_rule_limit" },
        { op: "delete_wan_rule_source" },
        { op: "delete_wan_rule_destination" },
      ],
    }]);
  });

  it("changes a weight or a limit leaf without touching the rest", () => {
    const interfaces = [{ interface: "eth1", weight: "7" }, { interface: "eth2", weight: "" }, { interface: "eth3", weight: "2" }, { interface: "", weight: "" }];
    assert.deepEqual(ruleOps({ interfaces }), [
      { op: "set_wan_rule_interface", value: "eth3" },
      { op: "set_wan_rule_interface_weight", value: "eth1|7" },
      { op: "set_wan_rule_interface_weight", value: "eth3|2" },
    ]);
    assert.deepEqual(ruleOps({ burst: "", rate: "9" }), [
      { op: "delete_wan_rule_limit_burst" },
      { op: "set_wan_rule_limit_rate", value: "9" },
    ]);
  });

  it("drops failover and the limit of a rule that is excluded, an empty limit node included", () => {
    const excluded = [{ op: "set_wan_rule_exclude" }, { op: "delete_wan_rule_failover" }, { op: "delete_wan_rule_limit" }];
    assert.deepEqual(ruleOps({ exclude: true }), excluded);
    const bare = { ...RULE, limit: { burst: null, period: null, rate: null, threshold: null } };
    assert.deepEqual(ruleOps({ exclude: true }, bare), excluded);
    assert.deepEqual(ruleOps({}, bare), []);
    // The outbound interfaces stay stored, and turning it off brings the typed limit.
    assert.deepEqual(ruleOps({ exclude: false, burst: "3" }, EXCLUDED), [
      { op: "delete_wan_rule_exclude" },
      { op: "set_wan_rule_limit_burst", value: "3" },
    ]);
  });

  it("drops the ports when the protocol stops taking them", () => {
    assert.deepEqual(ruleOps({ protocol: "icmp" }), [
      { op: "set_wan_rule_protocol", value: "icmp" },
      { op: "delete_wan_rule_source_port" },
      { op: "delete_wan_rule_destination_group_port" },
    ]);
    assert.deepEqual(names(ruleOps({ protocol: "tcp_udp" })), ["set_wan_rule_protocol"]);
    assert.ok(names(ruleOps({ protocol: "tcp_udp" }, RULE, V14)).includes("delete_wan_rule_source_port"));
    // Stored with a protocol that takes none, they are not shown and not touched.
    assert.deepEqual(ruleOps({ protocol: "udp_x" }, { ...RULE, protocol: "udp_x" }), []);
  });

  it("replaces one match of a side with another", () => {
    assert.deepEqual(ruleOps(side("source", { address_match: "domain_group", domain_group: "!DOMS", port_match: "port_group", port_group: "WEB" })), [
      { op: "delete_wan_rule_source_address" },
      { op: "delete_wan_rule_source_port" },
      { op: "set_wan_rule_source_group_domain", value: "!DOMS" },
      { op: "set_wan_rule_source_group_port", value: "WEB" },
    ]);
    assert.deepEqual(ruleOps(side("destination", { address_match: "address", address: "192.0.2.7", port_match: "port" })), [
      { op: "set_wan_rule_destination_address", value: "192.0.2.7" },
      { op: "delete_wan_rule_destination_group" },
    ]);
    assert.deepEqual(ruleOps(side("destination", { address_match: "address_group", address_group: "A" })), [
      { op: "set_wan_rule_destination_group_address", value: "A" },
      { op: "delete_wan_rule_destination_group_network" },
    ]);
  });

  it("reads a lone ! as nothing", () => {
    assert.deepEqual(ruleOps({ protocol: "!" }).slice(0, 1), [{ op: "delete_wan_rule_protocol" }]);
    assert.deepEqual(ruleOps(side("source", { address: "!" })), [{ op: "delete_wan_rule_source_address" }]);
  });

  it("inverts no empty value and not the protocol all", () => {
    assert.deepEqual([invertMatch("", true), invertMatch("!", true), invertMatch("WEB", true), invertMatch("!WEB", false)], ["", "", "!WEB", "WEB"]);
    for (const protocol of ["", "!", "all", "!all"]) assert.equal(protocolTakesInvert(protocol), false, protocol);
    for (const protocol of ["tcp", "!tcp"]) assert.equal(protocolTakesInvert(protocol), true, protocol);
  });

  it("keeps the inversion of a text while it is typed", () => {
    const type = (start: string, keys: string) => [...keys].reduce((value, _key, i) => typedMatch(value, keys.slice(0, i + 1)), start);
    assert.equal(type("", "!10.0.0.0/8"), "!10.0.0.0/8");
    assert.equal(type("", "10.0.0.0/8"), "10.0.0.0/8");
    // Cleared and typed again: the input shows the value without its `!`.
    assert.equal(typedMatch("!10.0.0.0/8", ""), "!");
    assert.equal(type(typedMatch("!10.0.0.0/8", ""), "192.0.2.0/24"), "!192.0.2.0/24");
  });

  it("deletes a rule alone", async () => {
    await lbService.deleteWANRule("010");
    assert.deepEqual(posts, [{ item_name: "010", operations: [{ op: "delete_wan_rule" }] }]);
  });
});

describe("WAN rule check", () => {
  it("proposes a free number and refuses a taken one in any padding", () => {
    assert.equal(wanRuleDraft(null, [RULE, { ...RULE, rule_id: "12" }], V15).rule_id, "13");
    assert.equal(wanRuleDraft(null, [], V15).rule_id, "10");
    assert.equal(ruleIssue(newRule(), null), null);
    for (const rule_id of ["10", " 010 "]) assert.equal(problem(ruleIssue(newRule({ rule_id }), null)), "alreadyConfigured");
    assert.equal(problem(ruleIssue(newRule({ rule_id: "" }), null)), "ruleNumberRequired");
    for (const rule_id of ["0", "10000", "1e1", "x"]) assert.equal(field(ruleIssue(newRule({ rule_id }), null)), "rule_id", rule_id);
  });

  it("refuses what the router refuses", () => {
    assert.equal(ruleIssue({}), null);
    assert.equal(problem(ruleIssue(newRule(), null, { ...WAN, interface_health: [] })), "healthRequired");
    assert.equal(problem(ruleIssue({ inbound_interface: "" })), "inboundRequired");
    assert.equal(problem(ruleIssue(newRule({ interfaces: [{ interface: "", weight: "" }] }), null)), "outboundRequired");
    assert.equal(ruleIssue(newRule({ interfaces: [], exclude: true }), null), null);
    assert.equal(problem(ruleIssue({ interfaces: [] })), "outboundRequired");
    assert.equal(problem(ruleIssue({ description: "a\"b" })), "descriptionQuote");
    assert.equal(field(ruleIssue({ burst: "4294967296" })), "burst");
    assert.equal(field(ruleIssue({ rate: "-1" })), "rate");
    // Hidden by the exclusion, so not sent and not checked.
    assert.equal(ruleIssue({ burst: "x", exclude: true }), null);
  });

  it("names the outbound row at fault", () => {
    const issue = ruleIssue({ interfaces: [{ interface: "eth1", weight: "256" }] });
    assert.equal(field(issue), "weight");
    assert.deepEqual(issue?.row, { kind: "outbound", n: 1, name: "eth1" });
    assert.deepEqual(ruleIssue({ interfaces: [{ interface: "eth1", weight: "" }, { interface: "", weight: "3" }] })?.row, { kind: "outbound", n: 2, name: "" });
    assert.equal(problem(ruleIssue({ interfaces: [{ interface: "eth1", weight: "" }, { interface: "eth1", weight: "" }] })), "duplicateName");
  });

  it("takes a listed protocol, its inversion or a number", () => {
    for (const protocol of ["all", "!tcp", "0", "255", "006", ""]) assert.equal(ruleIssue({ protocol }), null, protocol);
    assert.deepEqual(ruleIssue({ protocol: "!all" }), { problem: "protocolNotInvertible", params: { value: "all" } });
    assert.equal(ruleIssue({ description: "new" }, { ...RULE, protocol: "!all" }), null);
    for (const protocol of ["256", "!6", "nope"]) assert.equal(field(ruleIssue({ protocol })), "protocol", protocol);
  });

  it("checks the addresses, ports and groups of each side", () => {
    for (const address of ["192.0.2.5", "!192.0.2.0/24", "192.0.2.1-192.0.2.9"]) assert.equal(ruleIssue(side("source", { address })), null, address);
    for (const address of ["192.0.2.5/24", "192.0.2.9-192.0.2.1", "2001:db8::1", "x"]) {
      assert.equal(problem(ruleIssue(side("source", { address }))), "addressInvalid", address);
    }
    assert.equal(ruleIssue(side("source", { port: "!22,http,1001-1005" })), null);
    for (const port of ["0", "22,!23", "22, 23", "5-1"]) assert.equal(problem(ruleIssue(side("source", { port }))), "portInvalid", port);
    const group = ruleIssue(side("destination", { network_group: "!" }));
    assert.equal(problem(group), "groupRequired");
    assert.deepEqual(group?.row, { kind: "destination" });
    assert.equal(problem(ruleIssue(side("source", { port_match: "port_group" }))), "groupRequired");
    // No port of a protocol without them is checked.
    assert.equal(ruleIssue({ ...side("source", { port: "x" }), protocol: "icmp" }), null);
  });

  it("does not hold a stored value against another change", () => {
    const odd: WANRule = {
      ...RULE, inbound_interface: null, interfaces: [], protocol: "nope", limit: { ...RULE.limit!, burst: "x" },
      source: { address: "192.0.2.5/24", port: "x", group: null },
    };
    assert.equal(ruleIssue({ description: "new" }, odd), null);
  });
});

describe("WAN global settings", () => {
  const ON: WANConfig = {
    ...WAN, disable_source_nat: true, enable_local_traffic: true, flush_connections: true, only_default_route: true,
    sticky_connections: { inbound: true }, hook: "/config/scripts/a",
  };
  const all = wanGlobalsDraft(ON);
  const none: WanGlobalsDraft = wanGlobalsDraft(WAN);

  it("sends only what changed", async () => {
    assert.deepEqual(wanGlobalsSaveOps(ON, all, V15), []);
    assert.deepEqual(wanGlobalsSaveOps(ON, { ...all, hook: "/config/scripts/b" }, V15), [{ op: "set_wan_hook", value: "/config/scripts/b" }]);
    await lbService.saveWANGlobals(WAN, all, V15);
    await lbService.saveWANGlobals(ON, none, V15);
    assert.deepEqual(posts.map((post) => names(post.operations)), [
      ["set_wan_disable_source_nat", "set_wan_enable_local_traffic", "set_wan_flush_connections", "set_wan_only_default_route",
        "set_wan_sticky_connections_inbound", "set_wan_hook"],
      ["delete_wan_disable_source_nat", "delete_wan_enable_local_traffic", "delete_wan_flush_connections", "delete_wan_only_default_route",
        "delete_wan_sticky_connections", "delete_wan_hook"],
    ]);
    assert.ok(!names(wanGlobalsSaveOps(WAN, all, V14)).includes("set_wan_only_default_route"));
  });

  it("needs a health check once anything is set", () => {
    const empty = { ...WAN, interface_health: [], rules: [] };
    assert.equal(problem(wanGlobalsIssue(empty, { ...none, hook: "/a" })), "healthRequired");
    assert.equal(wanGlobalsIssue(empty, none), null);
    assert.equal(wanGlobalsIssue(WAN, all), null);
    assert.equal(problem(wanGlobalsIssue(WAN, { ...none, hook: "/a \"b\"" })), "scriptInvalid");
    assert.equal(wanNeedsHealth(empty), false);
    assert.equal(wanNeedsHealth({ ...empty, rules: [RULE] }), true);
    assert.equal(wanNeedsHealth({ ...ON, rules: [] }), true);
  });
});
