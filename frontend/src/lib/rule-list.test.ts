import { test } from "node:test";
import assert from "node:assert/strict";
import { nextRuleNumber, reorderMoveCount } from "./rule-list";

test("reorderMoveCount counts only the rules whose number changes", () => {
  assert.equal(reorderMoveCount([10, 20, 30]), 0);
  assert.equal(reorderMoveCount([20, 10, 30]), 2);
  assert.equal(reorderMoveCount([30, 10, 20]), 3);
  assert.equal(reorderMoveCount([10, 30, 20, 40]), 2);
  assert.equal(reorderMoveCount([]), 0);
});

test("nextRuleNumber starts at 100, held inside the served range", () => {
  assert.equal(nextRuleNumber([], { min: 1, max: 65535 }), "100");
  assert.equal(nextRuleNumber([], { min: 1, max: 50 }), "50");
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
