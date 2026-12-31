import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { reorderMoves } from "../rule-list";
import { apiClient } from "./client";
import {
  deleteRuleMoves,
  FirewallFamilyService,
  ruleMatches,
  type FirewallCapabilitiesResponse,
  type FirewallChain,
  type FirewallRule,
  type RuleNodes,
} from "./firewall-family";
import {
  buildChainOps,
  buildRuleCreateOps,
  buildRuleOps,
  chainDraftFrom,
  chainNameProblem,
  chainProblem,
  groupNames,
  nextChainRuleNumber,
  ruleNumberProblem,
  normalizeRule,
  opStem,
  ruleProblem,
  withNode,
} from "./firewall-rule-save-ops";

const NUMBER = { min: 0, max: 65535 };
const OFFERED = [
  "action", "jump-target", "offload-target", "queue", "queue-options", "synproxy tcp mss", "synproxy tcp window-scale",
  "protocol", "description", "disable", "log", "log-options level", "log-options group", "log-options snapshot-length",
  "state", "tcp flags", "tcp mss", "dscp", "mark", "icmp type", "limit rate", "recent count", "recent time",
  "time startdate", "time starttime", "fib lookup", "fib match route-type", "gre key", "gre version", "gre flags checksum",
  "gre flags checksum unset", "gre flags key unset", "ttl eq", "set ttl", "inbound-interface name", "inbound-interface group",
  "add-address-to-group source-address address-group", "add-address-to-group source-address timeout",
  ...["source", "destination"].flatMap((side) =>
    ["address", "address-mask", "fqdn", "mac-address", "mac-address-mask", "port", "group address-group",
      "group network-group", "group port-group", "group dynamic-address-group", "geoip country-code", "geoip asn",
      "geoip inverse-match"].map((leaf) => `${side} ${leaf}`)),
];

const caps = (family: "ipv4" | "ipv6" = "ipv4") =>
  ({
    family,
    base_chains: ["forward", "input", "output", "output_raw"],
    rule_nodes: { forward: OFFERED, name: OFFERED },
    chain_nodes: { name: ["default-action", "default-jump-target", "default-log", "description"] },
    port_protocols: ["tcp", "udp", "tcp_udp", "6", "17"],
    tcp_protocols: ["tcp", "6"],
    icmp_protocols: family === "ipv4" ? ["icmp", "1"] : ["icmpv6", "ipv6-icmp", "58"],
    gre_protocols: ["gre", "47"],
    limit_rate_units: ["second", "minute"],
    timeout_ranges: { s: { min: 1, max: 99999999 }, d: { min: 1, max: 213503 }, h: { min: 1, max: 5124095 } },
    values: {},
    ranges: { rule_number: { min: 1, max: 999999 }, limit_rate_count: { min: 1, max: 4294967295 }, dscp: { min: 0, max: 63 }, mark: NUMBER, queue: NUMBER, "tcp mss": { min: 1, max: 16384 }, "recent count": { min: 1, max: 255 } },
    span_nodes: ["dscp", "mark", "queue", "tcp mss"],
    chain_name_pattern: "[a-zA-Z0-9][\\w\\-.]*",
  }) as unknown as FirewallCapabilitiesResponse;

const ops = (before: RuleNodes | null, after: RuleNodes) =>
  buildRuleOps(before, after, OFFERED).map(({ op, value }) => (value === undefined ? op : `${op}=${value}`));
const rule = (rule_number: string, nodes: RuleNodes = {}): FirewallRule => ({ rule_number, nodes });

describe("rule ops", () => {
  it("name each leaf the way the backend does", () => {
    const stems: Record<string, string> = {
      "source geoip country-code": "source_geoip_country",
      "destination geoip inverse-match": "destination_geoip_inverse",
      "source group dynamic-address-group": "source_group_dynamic_address",
      "add-address-to-group source-address address-group": "add_address_to_group_src_group",
      "add-address-to-group destination-address timeout": "add_address_to_group_dst_timeout",
      "hop-limit eq": "ttl_eq",
      "set hop-limit": "set_ttl",
      "icmpv6 type-name": "icmp_type_name",
      "inbound-interface name": "inbound_interface_name",
    };
    for (const [node, stem] of Object.entries(stems)) assert.equal(opStem(node), stem, node);
  });

  it("send nothing for an untouched rule, also with leaves the screen does not offer", () => {
    const nodes = { action: ["accept"], state: ["new", "related"], dscp: ["1", "2"], "future leaf": ["x"] };
    assert.deepEqual(ops(nodes, { ...nodes, state: ["related", "new"] }), []);
  });

  it("change only what changed, deletes first", () => {
    assert.deepEqual(
      ops(
        { action: ["accept"], "source address": ["10.0.0.1"], state: ["new"], dscp: ["1", "2"], log: [] },
        { action: ["drop"], "source address": ["10.0.0.2"], state: ["related"], dscp: ["2", "3"], log: [] },
      ),
      ["delete_rule_state_new", "delete_rule_dscp=1", "set_rule_action=drop", "set_rule_source_address=10.0.0.2",
        "set_rule_state_related", "set_rule_dscp=3"],
    );
  });

  it("delete the parent once its last leaf is gone, and only the leaf before that", () => {
    const before = { action: ["accept"], "source address": ["10.0.0.1"], "source port": ["80"], "source group port-group": ["P"] };
    assert.deepEqual(ops(before, { action: ["accept"] }), ["delete_rule_source"]);
    assert.deepEqual(ops(before, { action: ["accept"], "source port": ["80"] }), ["delete_rule_source_address", "delete_rule_source_group"]);
  });

  it("replace a dynamic group with an address group (#1250)", () => {
    assert.deepEqual(
      ops(
        { action: ["drop"], "source group dynamic-address-group": ["SEEN"] },
        { action: ["drop"], "source group address-group": ["HOSTS"] },
      ),
      ["delete_rule_source_group_dynamic_address", "set_rule_source_group_address=HOSTS"],
    );
  });

  it("send every TCP flag again when one moves", () => {
    assert.deepEqual(
      ops({ action: ["drop"], "tcp flags": ["syn", "not ack"] }, { action: ["drop"], "tcp flags": ["syn", "ack"] }),
      ["delete_rule_tcp_flags", "set_rule_tcp_flags=syn", "set_rule_tcp_flags=ack"],
    );
  });

  it("swap a GRE flag through its own node", () => {
    assert.deepEqual(
      ops({ action: ["drop"], "gre flags checksum unset": [] }, { action: ["drop"], "gre flags checksum": [] }),
      ["delete_rule_gre_flags_checksum", "set_rule_gre_flags_checksum"],
    );
  });

  it("drop what another action, or log being off, leaves behind", () => {
    const before = { action: ["jump"], "jump-target": ["LAN"], log: [], "log-options level": ["info"] };
    assert.deepEqual(ops(before, { ...before, action: ["accept"] }), ["delete_rule_jump_target", "set_rule_action=accept"]);
    assert.deepEqual(ops(before, withNode(before, "log", null)), ["delete_rule_log", "delete_rule_log_options"]);
  });

  it("create the rule node before its leaves", () => {
    assert.deepEqual(buildRuleCreateOps({ action: ["drop"], disable: [], description: ["  "] }, OFFERED, true), [
      { op: "set_custom_chain_rule" },
      { op: "set_rule_action", value: "drop" },
      { op: "set_rule_disable" },
    ]);
  });
});

describe("withNode", () => {
  it("clears what the device refuses beside the new leaf", () => {
    const draft = { "source address": ["10.0.0.1"], "source port": ["80"], "destination address": ["10.0.0.2"] };
    assert.deepEqual(withNode(draft, "source group address-group", ["HOSTS"]), {
      "source port": ["80"],
      "destination address": ["10.0.0.2"],
      "source group address-group": ["HOSTS"],
    });
    assert.deepEqual(Object.keys(withNode(draft, "source group port-group", ["WEB"])), [
      "source address", "destination address", "source group port-group",
    ]);
  });
});

describe("ruleProblem", () => {
  const problem = (draft: RuleNodes, original: RuleNodes | null = null, family: "ipv4" | "ipv6" = "ipv4") => {
    const found = ruleProblem({ action: ["accept"], ...draft }, original, OFFERED, caps(family));
    return found && `${found.problem} ${found.node}`;
  };

  it("accepts what both labs commit", () => {
    for (const draft of [
      {},
      { "source address": ["!10.0.0.0/24"], protocol: ["tcp"], "source port": ["!80,443,1000-2000,ssh"] },
      { mark: ["!1-5"], dscp: ["1-5", "63"], "limit rate": ["5/minute"] },
      { action: ["queue"], queue: ["0-3"], "queue-options": ["fanout"] },
      { protocol: ["gre"], "gre key": ["1"], "gre flags checksum unset": [] },
      { "add-address-to-group source-address address-group": ["S"], "add-address-to-group source-address timeout": ["1h"] },
    ] as RuleNodes[]) {
      assert.equal(problem(draft), null, JSON.stringify(draft));
    }
    assert.equal(problem({ "source address": ["2001:db8::1/64"] }, null, "ipv6"), null);
  });

  it("names the leaf the device would refuse", () => {
    const cases: [RuleNodes, string][] = [
      [{ action: [" "] }, "actionRequired action"],
      [{ action: ["jump"] }, "jumpTargetRequired jump-target"],
      [{ action: ["offload"] }, "offloadTargetRequired offload-target"],
      [{ "source address": ["10.0.0.1/24"] }, "addressFormat source address"],
      [{ "source address": ["::1"] }, "addressFormat source address"],
      [{ "source mac-address-mask": ["ff:ff:ff:00:00:00"] }, "macMaskNeedsMac source mac-address-mask"],
      [{ dscp: ["5-1"] }, "rangeOrSpan dscp"],
      [{ "recent count": ["0"], "recent time": ["minute"] }, "range recent count"],
      [{ "recent count": ["5"] }, "recentIncomplete recent time"],
      [{ "destination port": ["80"] }, "portNeedsProtocol destination port"],
      [{ "destination group port-group": ["P"], protocol: ["!tcp"] }, "portNeedsProtocol destination group port-group"],
      [{ "tcp flags": ["syn"], protocol: ["tcp_udp"] }, "tcpFlagsNeedTcp tcp flags"],
      [{ protocol: ["!all"] }, "protocolNotInvertible protocol"],
      [{ protocol: ["!6"] }, "protocolNotInvertible protocol"],
      [{ "limit rate": ["0/second"] }, "limitRateFormat limit rate"],
      [{ "limit rate": ["5/week"] }, "limitRateFormat limit rate"],
      [{ "time startdate": ["2026-02-30"] }, "dateFormat time startdate"],
      [{ "time starttime": ["25:00"] }, "timeFormat time starttime"],
      [{ "add-address-to-group source-address timeout": ["1h"] }, "timeoutNeedsGroup add-address-to-group source-address timeout"],
      [{ action: ["queue"], queue: ["1"], "queue-options": ["fanout"] }, "queueFanoutRange queue"],
      [{ action: ["synproxy"] }, "synproxyProtocol protocol"],
      [{ action: ["synproxy"], protocol: ["tcp"] }, "synproxyMss synproxy tcp mss"],
      [{ log: [], "log-options snapshot-length": ["100"] }, "logGroupRequired log-options snapshot-length"],
      [{ "fib lookup": ["source-address"] }, "fibIncomplete fib match route-type"],
      [{ "gre version": ["gre"] }, "greNeedsProtocol gre version"],
      [{ protocol: ["gre"], "gre key": ["1"] }, "greKeyChecksum gre key"],
      [{ protocol: ["tcp"], "icmp type": ["8"] }, "icmpNeedsProtocol icmp type"],
      [{ description: ["it's"] }, "descriptionQuote description"],
    ];
    for (const [draft, expected] of cases) assert.equal(problem(draft), expected, JSON.stringify(draft));
  });

  it("names the bounds and the protocols to pick from", () => {
    const params = (draft: RuleNodes) => ruleProblem({ action: ["accept"], ...draft }, null, OFFERED, caps())?.params;
    const timeout = (value: string) =>
      params({ "add-address-to-group source-address address-group": ["S"], "add-address-to-group source-address timeout": [value] });
    assert.deepEqual(timeout("213504d"), { value: "213504d", min: 1, max: 213503 });
    assert.deepEqual(timeout("5w"), { value: "5w", min: 1, max: 99999999 });
    assert.equal(timeout("213503d"), undefined);
    assert.deepEqual(params({ "limit rate": ["0/second"] }), { value: "0/second", min: 1, max: 4294967295 });
    assert.deepEqual(params({ "icmp type": ["8"], protocol: ["tcp"] }), { protocols: "icmp" });
    assert.deepEqual(params({ "gre version": ["gre"] }), { protocols: "gre" });
    assert.deepEqual(params({ "source port": ["80"] }), { protocols: "tcp, udp, tcp_udp" });
    assert.deepEqual(params({ "tcp flags": ["syn"] }), { protocols: "tcp" });
    assert.deepEqual(params({ action: ["synproxy"] }), { protocols: "tcp" });
    // The numbers the device takes pass, though no text offers them.
    assert.equal(params({ "source port": ["80"], protocol: ["17"] }), undefined);
  });

  it("does not check a stored value again", () => {
    const stored = { action: ["accept"], description: ["it's"], "time startdate": ["2026-02-30"] };
    assert.equal(problem(stored, stored), null);
  });
});

describe("rule numbers and moves", () => {
  const rules = [rule("10"), rule("20"), rule("21")];

  it("take the next number, else the first free one", () => {
    assert.equal(nextChainRuleNumber([], { min: 1, max: 99 }), "10");
    assert.equal(nextChainRuleNumber(rules, { min: 1, max: 99 }), "22");
    // Rules below the first number of an empty chain: one past the highest all the same.
    assert.equal(nextChainRuleNumber([rule("3"), rule("5")], { min: 1, max: 99 }), "6");
    assert.equal(nextChainRuleNumber(rules, { min: 1, max: 21 }), "1");
    assert.equal(nextChainRuleNumber([rule("1"), rule("2")], { min: 1, max: 2 }), "");
  });

  it("refuse a typed number that is taken or out of range", () => {
    const check = (text: string) => ruleNumberProblem(text, rules, { min: 1, max: 99 })?.problem ?? null;
    assert.deepEqual(["15", "20", "", "0", "100", "x"].map(check), [
      null, "ruleNumberExists", "ruleNumberRange", "ruleNumberRange", "ruleNumberRange", "ruleNumberRange",
    ]);
    assert.equal(ruleNumberProblem("10", [rule("010")], { min: 1, max: 99 })?.problem, "ruleNumberExists");
  });

  it("delete one rule and shift those below it", () => {
    assert.deepEqual(deleteRuleMoves(rules, "20"), [
      { old_number: "10", new_number: "10" },
      { old_number: "20", new_number: null },
      { old_number: "21", new_number: "20" },
    ]);
  });

  it("a stored 010 is another rule than 10, and a moved rule keeps its padding", () => {
    const moves = (numbers: string[], deleted: string) =>
      deleteRuleMoves(numbers.map((number) => rule(number)), deleted).map((move) => move.new_number);
    assert.deepEqual(moves(["010", "10", "11"], "10"), ["010", null, "11"]);
    assert.deepEqual(moves(["010", "20"], "010"), [null, "19"]);
    assert.deepEqual(moves(["9", "010", "10", "011"], "9"), [null, "009", "9", "010"]);
    assert.deepEqual(reorderMoves([rule("20"), rule("010")]), [
      { old_number: "20", new_number: "010" },
      { old_number: "010", new_number: "20" },
    ]);
  });

  it("reuse the chain's own numbers in a reorder", () => {
    assert.deepEqual(reorderMoves([rules[2], rules[0], rules[1]]), [
      { old_number: "21", new_number: "10" },
      { old_number: "10", new_number: "20" },
      { old_number: "20", new_number: "21" },
    ]);
  });
});

describe("chains", () => {
  const chain: FirewallChain = {
    name: "LAN", description: "it's", default_action: "jump", default_jump_target: "WAN", default_log: true,
    disable_conntrack: false, rules: [],
  };
  const offered = caps().chain_nodes.name;

  it("send only changed settings, and drop the target with the jump", () => {
    assert.deepEqual(buildChainOps(chain, chainDraftFrom(chain), offered, true), []);
    assert.deepEqual(
      buildChainOps(chain, { ...chainDraftFrom(chain), default_action: "drop", default_log: false }, offered, true),
      [
        { op: "set_custom_chain_default_action", value: "drop" },
        { op: "delete_custom_chain_default_jump_target" },
        { op: "delete_custom_chain_default_log" },
      ],
    );
    assert.deepEqual(buildChainOps(null, { ...chainDraftFrom(null), disable_conntrack: true }, offered, true), [
      { op: "set_custom_chain" },
    ]);
  });

  it("check a new name and a changed description", () => {
    assert.equal(chainProblem(chain, chainDraftFrom(chain)), null);
    assert.equal(chainProblem(null, chainDraftFrom(chain))?.problem, "descriptionQuote");
    assert.equal(chainProblem(null, { ...chainDraftFrom(null), default_action: "jump" })?.problem, "defaultJumpTargetRequired");
    const name = (value: string) => chainNameProblem(value, ["LAN"], caps())?.problem ?? null;
    assert.deepEqual([" ", "-x", "a b", "output_raw", "LAN", "lan"].map(name), [
      "nameRequired", "nameInvalid", "nameInvalid", "nameReserved", "nameExists", null,
    ]);
  });
});

it("group pickers offer the family's own lists (#1243)", () => {
  const groups = ["address-group", "ipv6-address-group", "dynamic-address-group", "dynamic-ipv6-address-group"].map(
    (type) => ({ name: type, type }),
  ) as Parameters<typeof groupNames>[0];
  assert.deepEqual(groupNames(groups, "address-group", "ipv6"), ["ipv6-address-group"]);
  assert.deepEqual(groupNames(groups, "dynamic-address-group", "ipv4"), ["dynamic-address-group"]);
  assert.deepEqual(groupNames(groups, "dynamic-address-group", "ipv6"), ["dynamic-ipv6-address-group"]);
});

it("the search reads the leaves the table shows", () => {
  const listed = rule("10", { action: ["accept"], description: ["Web"], "destination address": ["10.0.0.9"] });
  for (const query of ["", "web", "10.0.0", "ACC"]) assert.ok(ruleMatches(listed, query), query);
  assert.ok(!ruleMatches(listed, "udp"));
});

it("a normalized rule keeps nothing the chain lacks", () => {
  assert.deepEqual(normalizeRule({ action: [" drop "], state: ["new"], "source geoip inverse-match": [] }, ["action", "source geoip inverse-match"]), {
    action: ["drop"],
  });
});

describe("the service", () => {
  const stub = (reply: { success: boolean; error?: string }) => {
    const service = new FirewallFamilyService("ipv4");
    const sent: unknown[] = [];
    apiClient.post = async <T,>(_url: string, body?: unknown) => {
      sent.push(body);
      return reply as T;
    };
    return { service, sent };
  };
  const chain = { name: "forward", isCustom: false };
  const { post } = apiClient;
  afterEach(() => {
    apiClient.post = post;
  });

  it("throws a refused save instead of reporting it saved (#1220, #1253)", async () => {
    const { service, sent } = stub({ success: false, error: "refused" });
    await assert.rejects(service.reorderRules(chain, [{ old_number: "1", new_number: null }]), { message: "refused" });
    await assert.rejects(service.deleteCustomChain("LAN"), { message: "refused" });
    assert.deepEqual(sent, [
      { chain: "forward", is_custom_chain: false, rules: [{ old_number: "1", new_number: null }] },
      { chain: "LAN", is_custom_chain: true, operations: [{ op: "delete_custom_chain" }] },
    ]);
  });

  it("does not post an empty change", async () => {
    const { service, sent } = stub({ success: true });
    await service.reorderRules(chain, [{ old_number: "1", new_number: "1" }]);
    await service.updateRule(chain, rule("1", { action: ["drop"] }), { action: ["drop"] }, caps());
    assert.deepEqual(sent, []);
  });
});
