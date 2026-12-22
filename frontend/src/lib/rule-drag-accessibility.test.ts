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

  it("gives the instructions and names the rules by number", () => {
    assert.deepEqual(screenReaderInstructions, { draggable: "ruleDrag.instructions" });
    assert.equal(announcements.onDragStart({ active }), 'ruleDrag.start {"number":"10"}');
    assert.equal(announcements.onDragOver(move), 'ruleDrag.over {"number":"10","target":"20"}');
    assert.equal(announcements.onDragEnd(move), 'ruleDrag.end {"number":"10","target":"20"}');
    assert.equal(announcements.onDragCancel(move), 'ruleDrag.cancel {"number":"10"}');
  });

  it("says so when the rule is over or dropped on nothing", () => {
    assert.equal(announcements.onDragOver({ ...move, over: null }), 'ruleDrag.overNone {"number":"10"}');
    assert.equal(announcements.onDragEnd({ ...move, over: null }), 'ruleDrag.endNone {"number":"10"}');
  });

  it("reads keys both locales have, with the values the texts use", () => {
    for (const locale of ["en", "zh-CN"]) {
      const { ruleDrag } = JSON.parse(readFileSync(`messages/${locale}/common.json`, "utf8"));
      for (const key of ["start", "overNone", "endNone", "cancel"]) assert.ok(ruleDrag[key].includes("{number}"), `${locale} ${key}`);
      for (const key of ["over", "end"]) {
        assert.ok(ruleDrag[key].includes("{number}") && ruleDrag[key].includes("{target}"), `${locale} ${key}`);
      }
      assert.ok(ruleDrag.instructions, locale);
    }
  });
});
