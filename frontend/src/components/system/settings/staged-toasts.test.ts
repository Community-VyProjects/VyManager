import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { refusedAmong } from "./save-results";

// A save from these panels is staged: it is a pending change until someone commits it. A green
// "updated" toast would say it is on the router, and a "pending" toast after a save that staged
// nothing (no change, or refused) would say something is waiting that is not.

const here = dirname(fileURLToPath(import.meta.url));
// Restoring a config archive is applied to the router itself, at once.
const ACTS_AT_ONCE = "ArchiveRestoreModal.tsx";
// `useSettingsSave`: the one save of every staged control.
const SAVE_HELPER = "EditableCard.tsx";
const panels = readdirSync(here)
  .filter((file) => file.endsWith(".tsx"))
  .map((name) => ({ name, source: readFileSync(join(here, name), "utf8") }));
const count = (source: string, text: string) => source.split(text).length - 1;

describe("system settings toasts", () => {
  it("never say done after a staged save", () => {
    const wrong = panels.filter(({ name, source }) => name !== ACTS_AT_ONCE && source.includes("toast.success("));
    assert.deepEqual(wrong.map(({ name }) => name), []);
  });

  it("say pending only when the backend staged something since the save began", () => {
    let staged = 0;
    for (const { name, source } of panels) {
      const all = count(source, "toast.staged(");
      assert.equal(count(source, "if (staged()) toast.staged("), all, name);
      staged += all;
    }
    // One save helper says it for every control.
    assert.equal(staged, 1);
  });

  it("send every staged save through the shared save helper", () => {
    const own = panels.filter(
      ({ name, source }) =>
        name !== SAVE_HELPER && name !== ACTS_AT_ONCE && (source.includes("beginSave(") || source.includes("toast.staged(")),
    );
    assert.deepEqual(own.map(({ name }) => name), []);
    const helper = panels.find(({ name }) => name === SAVE_HELPER);
    assert.ok(helper && count(helper.source, "if (staged()) toast.staged(") === 1);
  });

  it("mark where the save begins as the handler's first statement, before anything is sent", () => {
    let handlers = 0;
    for (const { name, source } of panels) {
      const lines = source.split("\n");
      let marked = 0;
      lines.forEach((line, start) => {
        if (!/^  const \w+ = async \(.*\) => \{$/.test(line)) {
          return;
        }
        const end = lines.indexOf("  };", start);
        assert.ok(end > start, `${name}:${start + 1}`);
        if (!lines.slice(start, end).some((inside) => inside.includes("toast.staged("))) {
          return;
        }
        assert.equal(lines[start + 1], "    const staged = beginSave();", `${name}:${start + 1} ${line.trim()}`);
        marked += 1;
      });
      // No mark anywhere else, and no "pending" toast outside a marked handler.
      assert.equal(count(source, "beginSave()"), marked, name);
      assert.ok(marked > 0 || count(source, "toast.staged(") === 0, name);
      handlers += marked;
    }
    assert.ok(handlers > 0);
  });

  it("keep done for what acts on the router at once", () => {
    const restore = panels.find(({ name }) => name === ACTS_AT_ONCE);
    assert.ok(restore);
    assert.equal(count(restore.source, "toast.success("), 1);
    assert.equal(count(restore.source, "toast.staged("), 0);
  });

  it("read every answer of saves sent together", () => {
    for (const { name, source } of panels) {
      assert.equal(count(source, "await Promise.all("), count(source, "refusedAmong(await Promise.all("), name);
    }
    assert.equal(refusedAmong([]), null);
    assert.equal(refusedAmong([{ success: true }, { success: true }]), null);
    assert.deepEqual(
      refusedAmong([{ success: true }, { success: false, error: "first" }, { success: false, error: "second" }]),
      { success: false, error: "first" },
    );
  });
});
