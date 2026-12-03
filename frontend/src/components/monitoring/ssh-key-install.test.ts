import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { noteStaged } from "@/lib/pending-signal";
import { installKey } from "./ssh-key-install";

describe("installing a generated key", () => {
  const marks = () => {
    const made: string[] = [];
    return { made, mark: async () => { made.push("marked"); } };
  };

  it("does not mark a key that was only staged: it is not on the device until it is committed", async () => {
    const { made, mark } = marks();
    const save = async () => { noteStaged(); return { success: true }; };

    assert.equal(await installKey(save, mark, "failed"), "pending");
    assert.deepEqual(made, []);
  });

  it("marks a key that went to the device at once", async () => {
    const { made, mark } = marks();

    assert.equal(await installKey(async () => ({ success: true }), mark, "failed"), "configured");
    assert.deepEqual(made, ["marked"]);
  });

  it("is not misled by a change staged before this save began", async () => {
    const { made, mark } = marks();
    noteStaged();

    assert.equal(await installKey(async () => ({ success: true }), mark, "failed"), "configured");
    assert.deepEqual(made, ["marked"]);
  });

  it("fails with the device's error, or the given words, and marks nothing", async () => {
    const { made, mark } = marks();

    await assert.rejects(installKey(async () => ({ success: false, error: "no such user" }), mark, "failed"), /no such user/);
    await assert.rejects(installKey(async () => ({ success: false }), mark, "failed"), /^Error: failed$/);
    await assert.rejects(installKey(async () => { noteStaged(); return { success: false }; }, mark, "failed"), /failed/);
    assert.deepEqual(made, []);
  });

  it("has its words in every language", () => {
    for (const language of ["en", "zh-CN"]) {
      const words = JSON.parse(readFileSync(`messages/${language}/monitoring.json`, "utf8")).sshKey;
      assert.equal(typeof words.pendingCommit, "string", language);
      assert.doesNotMatch(words.pendingCommit, /[{}]/, language);
    }
  });
});
