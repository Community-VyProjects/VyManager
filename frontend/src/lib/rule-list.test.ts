import { test } from "node:test";
import assert from "node:assert/strict";
import {
  actionMessageKey,
  changedMoves,
  deleteAndRenumberMoves,
  familyLabel,
  firstFreeRuleNumber,
  isRuleNumberTaken,
  nextRuleNumber,
  renumberMoves,
  reorderMoveCount,
  reorderMoves,
  sortedRuleNumbers,
} from "./rule-list";

test("reorderMoveCount counts only the rules whose number changes", () => {
  assert.equal(reorderMoveCount(["10", "20", "30"]), 0);
  assert.equal(reorderMoveCount(["20", "10", "30"]), 2);
  assert.equal(reorderMoveCount(["30", "10", "20"]), 3);
  assert.equal(reorderMoveCount(["10", "30", "20", "40"]), 2);
  assert.equal(reorderMoveCount([]), 0);
});

test("a rule number is the stored text: read as a number only to sort", () => {
  assert.deepEqual(sortedRuleNumbers(["100", "10", "9", "010"]), ["9", "010", "10", "100"]);
  assert.equal(reorderMoveCount(["010", "20"]), 0);
  assert.equal(reorderMoveCount(["10", "010", "20"]), 2);
});

test("a new rule cannot take a number the list has in another padding", () => {
  assert.equal(isRuleNumberTaken("10", ["010"]), true);
  assert.equal(isRuleNumberTaken("10", ["10"]), true);
  assert.equal(isRuleNumberTaken("10", ["100", "1"]), false);
  assert.equal(nextRuleNumber(["010", "9"], { min: 1, max: 65535 }), "11");
});

test("nextRuleNumber starts at 100, or at the start of a range that does not hold 100", () => {
  assert.equal(nextRuleNumber([], { min: 1, max: 65535 }), "100");
  assert.equal(nextRuleNumber([], { min: 1, max: 50 }), "1");
  assert.equal(nextRuleNumber([], { min: 200, max: 300 }), "200");
});

test("nextRuleNumber follows the highest rule, then fills the lowest gap", () => {
  assert.equal(nextRuleNumber(["10", "30"], { min: 1, max: 65535 }), "31");
  assert.equal(nextRuleNumber(["1", "2", "5"], { min: 1, max: 5 }), "3");
  assert.equal(nextRuleNumber(["2", "3"], { min: 1, max: 3 }), "1");
});

test("nextRuleNumber is blank when every number of the range is taken", () => {
  assert.equal(nextRuleNumber(["1", "2", "3"], { min: 1, max: 3 }), "");
});

test("nextRuleNumber takes the first number of a list that starts elsewhere", () => {
  assert.equal(nextRuleNumber([], { min: 1, max: 99 }, 10), "10");
  assert.equal(nextRuleNumber(["010"], { min: 1, max: 99 }, 10), "11");
});

test("firstFreeRuleNumber fills the first gap from 100; null when every number is taken", () => {
  const range = { min: 1, max: 999999 };
  const free = (numbers: string[]) => firstFreeRuleNumber(numbers.map((rule_number) => ({ rule_number })), range);
  assert.equal(free([]), "100");
  assert.equal(free(["5"]), "100");
  assert.equal(free(["0100", "102"]), "101");
  assert.equal(free(["999999"]), "100");
  assert.equal(free(Array.from({ length: 999999 - 99 }, (_, i) => String(100 + i))), null);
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

test("a reorder hands out the list's own numbers again, or numbers the list from 100", () => {
  const ordered = [{ rule_number: "20" }, { rule_number: "010" }, { rule_number: "30" }];
  const moves = reorderMoves(ordered);
  assert.deepEqual(moves, [
    { old_number: "20", new_number: "010" },
    { old_number: "010", new_number: "20" },
    { old_number: "30", new_number: "30" },
  ]);
  assert.deepEqual(changedMoves(moves), moves.slice(0, 2));
  assert.equal(changedMoves(moves).length, reorderMoveCount(ordered.map((rule) => rule.rule_number)));
  assert.deepEqual(renumberMoves(ordered).map((move) => move.new_number), ["100", "101", "102"]);
});

test("a delete with a renumber removes the one stored text and closes the gaps", () => {
  const rules = [{ rule_number: "010" }, { rule_number: "10" }, { rule_number: "101" }];
  assert.deepEqual(deleteAndRenumberMoves(rules, "10"), [
    { old_number: "10", new_number: null },
    { old_number: "010", new_number: "100" },
    { old_number: "101", new_number: "101" },
  ]);
});
