import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { FirewallSeparator } from "@/lib/api/firewall-separators";
import { SeparatorList } from "./firewall-separator-list";

const list = (...ids: string[]) => ids.map((id) => ({ id }) as FirewallSeparator);
const settled = () => new Promise<void>((resolve) => setImmediate(resolve));

/** A list with what it shows, and calls the test answers in its own order. */
function setup() {
  const shown: string[] = [];
  const sent: string[] = [];
  const calls: Record<string, { answer: (value: FirewallSeparator[]) => void; fail: (reason: Error) => void }> = {};
  const separators = new SeparatorList((entries) => shown.push(entries.map(({ id }) => id).join()));
  const call = (name: string) => () => {
    sent.push(name);
    return new Promise<FirewallSeparator[]>((answer, fail) => { calls[name] = { answer, fail }; });
  };
  return { separators, shown, sent, calls, call };
}

describe("the separator list", () => {
  it("sends the second of two quick saves once the first answered, so its list is shown last", async () => {
    const { separators, shown, sent, calls, call } = setup();
    const first = separators.write(call("first"));
    const second = separators.write(call("second"));
    await settled();
    assert.deepEqual(sent, ["first"]);
    calls.first.answer(list("a"));
    await first;
    await settled();
    calls.second.answer(list("a", "b"));
    await second;
    assert.deepEqual(shown, ["a", "a,b"]);
  });

  it("drops a read begun before a write answered", async () => {
    const { separators, shown, calls, call } = setup();
    const read = separators.read(call("read"));
    const write = separators.write(call("write"));
    await settled();
    calls.write.answer(list("new"));
    await write;
    calls.read.answer(list("old"));
    await read;
    assert.deepEqual(shown, ["new"]);
  });

  it("keeps an older read's list when the newer one failed, and throws only the newest failure", async () => {
    const { separators, shown, calls, call } = setup();
    const reads = ["first", "second", "third"].map((name) => separators.read(call(name)));
    calls.first.fail(new Error("first"));
    await reads[0]; // the reads after it answer for the list
    calls.third.fail(new Error("third"));
    await assert.rejects(reads[2], /third/);
    calls.second.answer(list("a"));
    await reads[1];
    assert.deepEqual(shown, ["a"]);
  });

  it("goes back to what is stored when a save is refused", async () => {
    const { separators, shown, calls, call } = setup();
    const first = separators.write(call("first"));
    const second = separators.write(call("second"));
    await settled();
    calls.first.answer(list("a"));
    await first;
    await settled();
    calls.second.fail(new Error("refused"));
    await assert.rejects(second, /refused/);
    separators.restore();
    assert.deepEqual(shown, ["a", "a"]);
  });
});
