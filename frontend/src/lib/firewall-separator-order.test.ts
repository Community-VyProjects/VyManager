import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { FirewallSeparator } from "./api/firewall-separators";
import { chainSeparators, droppedPosition, withSeparators } from "./firewall-separator-order";

const bar = (id: string, position: number, chain = "LAN"): FirewallSeparator => ({
  id, position, chain, family: "ipv4", label: id, color: "#ef4444",
});
const self = (rule: number) => rule;
const show = (entries: ReturnType<typeof withSeparators<number>>) =>
  entries.map((entry) => (entry.kind === "separator" ? entry.separator.id : entry.rule));

describe("separators between rules", () => {
  it("sit above the first rule at or past their position, the rest below the list", () => {
    const bars = chainSeparators([bar("end", 99), bar("top", 0), bar("mid", 15), bar("other", 5, "WAN")], "ipv4", "LAN");
    assert.deepEqual(show(withSeparators([10, 20, 30], bars, self)), ["top", 10, "mid", 20, 30, "end"]);
    assert.deepEqual(show(withSeparators<number>([], bars, self)), ["top", "mid", "end"]);
  });

  it("take the number of the rule they are dropped above, or one past the last", () => {
    const entries = withSeparators([10, 20], [bar("a", 5), bar("b", 6)], self);
    assert.equal(droppedPosition(entries, 0, self), 10);
    assert.equal(droppedPosition(withSeparators([10, 20], [bar("a", 50)], self), 2, self), 21);
    assert.equal(droppedPosition(withSeparators<number>([], [bar("a", 5)], self), 0, self), 1);
  });
});
