import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AccessListCapabilitiesResponse, AccessListRule } from "@/lib/api/access-list";
import type { PrefixListCapabilitiesResponse, PrefixListRule } from "@/lib/api/prefix-list";
import { PICKED_NAME_KEYS } from "@/lib/api/route-map-save-ops";
import { startingRuleForm } from "./prefix-list-rule-form";
import { PICKED_NAME_LABEL, problemTab, ruleIssueParams } from "./route-map-rule-form";
import { endpointParts, startingRuleForm as startingAccessRuleForm } from "./access-list-rule-form";
import { messageCatalog } from "@/lib/test-messages";

describe("prefix-list form helpers", () => {
  const caps = {
    values: { rule_actions: ["permit", "deny"] },
    ranges: {
      rule: { min: 1, max: 65535 },
      prefix_length_ipv4: { min: 0, max: 32 },
      prefix_length_ipv6: { min: 0, max: 128 },
    },
  } as PrefixListCapabilitiesResponse;
  const rule = (n: number): PrefixListRule => ({
    rule_number: String(n), action: "permit", description: null, prefix: "10.0.0.0/8", ge: null, le: null,
  });

  it("a new rule starts with a free number of the served range and the first served action", () => {
    assert.equal(startingRuleForm([], caps).rule_number, "100");
    assert.equal(startingRuleForm([rule(10), rule(20)], caps).rule_number, "21");
    assert.equal(startingRuleForm([rule(65535)], caps).rule_number, "1");
    assert.equal(startingRuleForm([], caps).action, "permit");
    assert.equal(startingRuleForm([], { ...caps, values: { rule_actions: [] } }).action, "");
  });
});

describe("access-list form helpers", () => {
  const caps = {
    values: { rule_actions: ["permit", "deny"] },
    ranges: { rule: { min: 1, max: 65535 }, ipv4_list: { min: 0, max: 4294967295 } },
  } as AccessListCapabilitiesResponse;
  const rule = (over: Partial<AccessListRule> = {}): AccessListRule => ({
    rule_number: "10",
    action: "permit",
    description: null,
    source_any: false,
    source_host: null,
    source_network: null,
    source_inverse_mask: null,
    source_exact_match: false,
    destination_any: false,
    destination_host: null,
    destination_network: null,
    destination_inverse_mask: null,
    ...over,
  });

  it("a new rule starts with a free number of the served range and the first served action", () => {
    assert.equal(startingAccessRuleForm([], caps).rule_number, "100");
    assert.equal(startingAccessRuleForm([rule({ rule_number: "10" }), rule({ rule_number: "20" })], caps).rule_number, "21");
    assert.equal(startingAccessRuleForm([rule({ rule_number: "65535" })], caps).rule_number, "1");
    assert.equal(startingAccessRuleForm([], caps).action, "permit");
  });

  it("shows every endpoint leaf the device holds", () => {
    assert.deepEqual(endpointParts(rule({ source_any: true, source_network: "10.0.0.0", source_inverse_mask: "0.0.0.255" }), "source"), [
      { key: "any" },
      { key: "networkMask", address: "10.0.0.0", mask: "0.0.0.255" },
    ]);
    assert.deepEqual(endpointParts(rule({ source_network: "2001:db8::/32", source_exact_match: true }), "source"), [
      { key: "network", address: "2001:db8::/32" },
      { key: "exactMatch" },
    ]);
    assert.deepEqual(endpointParts(rule({ destination_host: "10.0.0.1" }), "destination"), [
      { key: "host", address: "10.0.0.1" },
    ]);
    assert.deepEqual(endpointParts(rule(), "destination"), []);
  });
});

describe("route-map problem tab", () => {
  it("a refused name opens the tab of the field it names", () => {
    assert.equal(problemTab({ problem: "valueQuote", field: "call" }), "advanced");
    assert.equal(problemTab({ problem: "valueQuote", field: "set_community_delete" }), "set");
    assert.equal(problemTab({ problem: "valueQuote", field: "set_large_community_delete" }), "set");
    assert.equal(problemTab({ problem: "valueQuote", field: "match_as_path" }), "match");
    assert.equal(problemTab({ problem: "valueQuote", field: "match_source_vrf" }), "match");
  });

  it("every other problem opens the tab of its key", () => {
    assert.equal(problemTab({ problem: "ruleNumberRange" }), "basic");
    assert.equal(problemTab({ problem: "descriptionQuote" }), "basic");
    assert.equal(problemTab({ problem: "continueRange" }), "advanced");
    assert.equal(problemTab({ problem: "matchTagRange" }), "match");
    assert.equal(problemTab({ problem: "tableRange" }), "set");
  });

  it("every picked name has a label, and the message arguments carry it", () => {
    assert.deepEqual(Object.keys(PICKED_NAME_LABEL), [...PICKED_NAME_KEYS]);
    const { field } = messageCatalog("en", "routeMapRuleModal");
    for (const label of Object.values(PICKED_NAME_LABEL)) assert.ok(label.slice("field.".length) in field, label);
    assert.deepEqual(
      ruleIssueParams({ params: { rule: "10", value: "R'M", character: "'" }, field: "call" }, (label) => `<${label}>`),
      { rule: "10", value: "R'M", character: "'", field: "<field.callRouteMap>" },
    );
    assert.deepEqual(ruleIssueParams({ params: { rule: "10" } }, () => "unread"), { rule: "10" });
  });
});
