import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { firewallSeparatorsService, type FirewallSeparator, type SeparatorBatchRequest } from "./api/firewall-separators";
import { chainSeparators, droppedPosition, positionPastRules, withSeparators } from "./firewall-separator-order";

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

  it("go one past the highest rule number, or to 1 when there is no rule", () => {
    assert.equal(positionPastRules([10, 30, 20]), 31);
    assert.equal(positionPastRules([]), 1);
  });

  it("follow their rule through a renumber, or trail the last kept rule", async () => {
    const renumbered = async (moves: [string, string | null][], more: FirewallSeparator[] = []) => {
      const service: typeof firewallSeparatorsService = Object.create(firewallSeparatorsService);
      let sent: SeparatorBatchRequest = {};
      service.list = async () => [bar("mid", 15), bar("last", 25), bar("other", 15, "WAN"), ...more];
      service.batch = async (request) => {
        sent = request;
        return [];
      };
      await service.applyRenumber("ipv4", "LAN", moves.map(([old_number, new_number]) => ({ old_number, new_number })));
      return sent.upserts?.map(({ id, position }) => [id, position]);
    };
    assert.deepEqual(await renumbered([["10", "1"], ["20", "2"], ["30", "3"]]), [["mid", 2], ["last", 3]]);
    assert.deepEqual(await renumbered([["10", "2"], ["20", "1"], ["30", null]]), [["mid", 1], ["last", 3]]);
    assert.deepEqual(await renumbered([["10", null], ["20", null], ["30", null]]), [["mid", 1], ["last", 1]]);
    // By number, not by text; and of 010 beside 10, the one listed first.
    assert.deepEqual(await renumbered([["9", "9"], ["100", "16"]]), [["mid", 16], ["last", 16]]);
    assert.deepEqual(await renumbered([["10", "010"], ["20", "10"], ["010", "20"]], [bar("top", 10)]), [["mid", 10], ["last", 21], ["top", 20]]);
  });
});
