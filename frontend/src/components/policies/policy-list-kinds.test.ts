import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PolicyListCapabilities } from "@/lib/api/policy-list";
import { actionMessageKey, startingRuleForm } from "./policy-list-kinds";

function caps(over: Partial<PolicyListCapabilities> = {}): PolicyListCapabilities {
  return {
    version: "1.5",
    values: { rule_actions: ["permit", "deny"] },
    ranges: { rule: { min: 1, max: 65535 } },
    description_max_length: 255,
    name_pattern: null,
    regex_format: null,
    ...over,
  };
}

describe("startingRuleForm", () => {
  it("opens with the next free number and the first served action", () => {
    assert.deepEqual(startingRuleForm([], caps()), { rule_number: "100", action: "permit", description: "", regex: "" });
    assert.deepEqual(startingRuleForm([10, 30], caps()), { rule_number: "31", action: "permit", description: "", regex: "" });
  });

  it("stays inside the served range", () => {
    assert.equal(startingRuleForm([], caps({ ranges: { rule: { min: 200, max: 300 } } })).rule_number, "200");
    assert.equal(startingRuleForm([65535, 1], caps()).rule_number, "2");
    assert.equal(startingRuleForm([1, 2], caps({ ranges: { rule: { min: 1, max: 2 } } })).rule_number, "");
  });

  it("takes whichever action the device serves first", () => {
    assert.equal(startingRuleForm([], caps({ values: { rule_actions: ["deny", "permit"] } })).action, "deny");
  });
});

describe("actionMessageKey", () => {
  it("names the catalog key of a served action and nothing else", () => {
    assert.equal(actionMessageKey("permit"), "permit");
    assert.equal(actionMessageKey("deny"), "deny");
    assert.equal(actionMessageKey("accept"), null);
  });
});
