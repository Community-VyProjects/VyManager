import { test } from "node:test";
import assert from "node:assert/strict";
import { actionMessageKey, familyLabel, nextRuleNumber, reorderMoveCount, sectionType } from "./rule-list";

test("reorderMoveCount counts only the rules whose number changes", () => {
  assert.equal(reorderMoveCount([10, 20, 30]), 0);
  assert.equal(reorderMoveCount([20, 10, 30]), 2);
  assert.equal(reorderMoveCount([30, 10, 20]), 3);
  assert.equal(reorderMoveCount([10, 30, 20, 40]), 2);
  assert.equal(reorderMoveCount([]), 0);
});

test("nextRuleNumber starts at 100, or at the start of a range that does not hold 100", () => {
  assert.equal(nextRuleNumber([], { min: 1, max: 65535 }), "100");
  assert.equal(nextRuleNumber([], { min: 1, max: 50 }), "1");
  assert.equal(nextRuleNumber([], { min: 200, max: 300 }), "200");
});

test("nextRuleNumber follows the highest rule, then fills the lowest gap", () => {
  assert.equal(nextRuleNumber([10, 30], { min: 1, max: 65535 }), "31");
  assert.equal(nextRuleNumber([1, 2, 5], { min: 1, max: 5 }), "3");
  assert.equal(nextRuleNumber([2, 3], { min: 1, max: 3 }), "1");
});

test("nextRuleNumber is blank when every number of the range is taken", () => {
  assert.equal(nextRuleNumber([1, 2, 3], { min: 1, max: 3 }), "");
});

test("actionMessageKey names the two served actions and nothing else", () => {
  assert.equal(actionMessageKey("permit"), "permit");
  assert.equal(actionMessageKey("deny"), "deny");
  assert.equal(actionMessageKey("accept"), null);
  assert.equal(actionMessageKey(""), null);
  assert.equal(actionMessageKey(null), null);
});

test("familyLabel is the family of a list type or a policy type", () => {
  assert.equal(familyLabel("ipv4"), "IPv4");
  assert.equal(familyLabel("ipv6"), "IPv6");
  assert.equal(familyLabel("route"), "IPv4");
  assert.equal(familyLabel("route6"), "IPv6");
});

test("sectionType takes only a family of the page", () => {
  const lists = ["ipv4", "ipv6"] as const;
  const policies = ["route", "route6"] as const;
  assert.equal(sectionType("ipv6", lists), "ipv6");
  assert.equal(sectionType("ipv4", lists), "ipv4");
  assert.equal(sectionType("route", lists), null);
  assert.equal(sectionType(null, lists), null);
  assert.equal(sectionType("", lists), null);
  assert.equal(sectionType("route6", policies), "route6");
  assert.equal(sectionType("route", policies), "route");
  assert.equal(sectionType("ipv6", policies), null);
});
