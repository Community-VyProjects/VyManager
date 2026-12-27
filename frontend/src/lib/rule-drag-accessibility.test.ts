import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { Active, Over } from "@dnd-kit/core";
import { ruleDragAccessibility } from "./rule-drag-accessibility";

// The stub answers with the key and its values, so each text shows what was asked for.
const tc = (key: string, values?: Record<string, string>) => (values ? `${key} ${JSON.stringify(values)}` : key);
const active = { id: 10 } as Active;
const over = { id: 20 } as Over;
const move = { active, over, activatorEvent: new Event("keydown"), collisions: null, delta: { x: 0, y: 0 } };

describe("rule drag accessibility", () => {
  const { screenReaderInstructions, announcements } = ruleDragAccessibility(tc);

  const rule = (id: number) => tc("ruleDrag.rule", { number: String(id) });
  const item = tc("", { item: rule(10) }).trim();
  const both = tc("", { item: rule(10), target: rule(20) }).trim();

  it("gives the instructions and names the rules by number", () => {
    assert.deepEqual(screenReaderInstructions, { draggable: "ruleDrag.instructions" });
    assert.equal(announcements.onDragStart({ active }), `ruleDrag.start ${item}`);
    assert.equal(announcements.onDragOver(move), `ruleDrag.over ${both}`);
    assert.equal(announcements.onDragEnd(move), `ruleDrag.end ${both}`);
    assert.equal(announcements.onDragCancel(move), `ruleDrag.cancel ${item}`);
  });

  it("says so when the rule is over or dropped on nothing", () => {
    assert.equal(announcements.onDragOver({ ...move, over: null }), `ruleDrag.overNone ${item}`);
    assert.equal(announcements.onDragEnd({ ...move, over: null }), `ruleDrag.endNone ${item}`);
  });

  it("names rows by another reader when the ids are not rule numbers", () => {
    const named = ruleDragAccessibility(tc, (id) => `row ${id}`).announcements;
    assert.equal(named.onDragOver(move), 'ruleDrag.over {"item":"row 10","target":"row 20"}');
  });

  it("reads keys both locales have, with the values the texts use", () => {
    for (const locale of ["en", "zh-CN"]) {
      const { ruleDrag } = JSON.parse(readFileSync(`messages/${locale}/common.json`, "utf8"));
      for (const key of ["start", "overNone", "endNone", "cancel"]) assert.ok(ruleDrag[key].includes("{item}"), `${locale} ${key}`);
      for (const key of ["over", "end"]) {
        assert.ok(ruleDrag[key].includes("{item}") && ruleDrag[key].includes("{target}"), `${locale} ${key}`);
      }
      assert.ok(ruleDrag.instructions, locale);
      assert.ok(ruleDrag.rule.includes("{number}"), locale);
    }
  });
});
