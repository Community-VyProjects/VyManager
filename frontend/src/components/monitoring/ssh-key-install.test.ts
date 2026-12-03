import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { noteStaged } from "@/lib/pending-signal";
import { awaitingSetup, installGenerated, installKey, keyIsPending } from "./ssh-key-install";

const marks = () => {
  const made: string[] = [];
  return { made, mark: async () => { made.push("marked"); } };
};

describe("installing a generated key", () => {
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
});

describe("what generating a key comes to", () => {
  it("is configured, and said to be, only when the key went to the device at once", async () => {
    const { made, mark } = marks();
    const saved: string[] = [];
    const save = async (parts: string) => { saved.push(parts); return { success: true }; };

    assert.deepEqual(await installGenerated("key", save, mark, "failed"), { pending: false, configured: true });
    assert.deepEqual([saved, made], [["key"], ["marked"]]);
  });

  it("waits for a commit, and is not said to be configured, when the key was staged", async () => {
    const { made, mark } = marks();
    const save = async () => { noteStaged(); return { success: true }; };

    assert.deepEqual(await installGenerated("key", save, mark, "failed"), { pending: true, configured: false });
    assert.deepEqual(made, []);
  });

  it("installs nothing and says nothing of a key that could not be read", async () => {
    const { made, mark } = marks();
    const save = async () => { throw new Error("not to be called"); };

    assert.deepEqual(await installGenerated(null, save, mark, "failed"), { pending: false, configured: false });
    assert.deepEqual(made, []);
  });

  it("fails as the save fails", async () => {
    const { mark } = marks();
    await assert.rejects(installGenerated("key", async () => ({ success: false }), mark, "failed"), /failed/);
  });
});

describe("a key among the pending changes", () => {
  const key = (user: string, name: string, leaf: string, op = "set") => ({
    operations: [{ op, path: ["system", "login", "user", user, "authentication", "public-keys", name, leaf, "x"] }],
  });

  it("is found for this user by its name", () => {
    assert.equal(keyIsPending([key("vyos", "vymanager", "key")], "vyos"), true);
    assert.equal(keyIsPending([{ operations: null }, key("vyos", "vymanager", "type")], "vyos"), true);
  });

  it("is not another user's, another key, a removal, or a change that cannot be read", () => {
    assert.equal(keyIsPending([], "vyos"), false);
    assert.equal(keyIsPending([key("admin", "vymanager", "key")], "vyos"), false);
    assert.equal(keyIsPending([key("vyos", "laptop", "key")], "vyos"), false);
    assert.equal(keyIsPending([key("vyos", "vymanager", "key", "delete")], "vyos"), false);
    assert.equal(keyIsPending([{ operations: null }], "vyos"), false);
    assert.equal(keyIsPending([{ operations: [{ op: "set", path: ["system", "login", "user", "vyos"] }] }], "vyos"), false);
  });
});

describe("the awaiting-setup step", () => {
  it("offers the commands to run by hand, or says the key waits for a commit, never both", () => {
    assert.deepEqual(awaitingSetup(false), { note: false, commands: true });
    assert.deepEqual(awaitingSetup(true), { note: true, commands: false });
  });

  it("has its words in every language, naming the button by its own label", () => {
    for (const language of ["en", "zh-CN"]) {
      const words = JSON.parse(readFileSync(`messages/${language}/monitoring.json`, "utf8")).sshKey;
      assert.deepEqual([...words.pendingCommit.matchAll(/\{(\w+)\}/g)].map((found) => found[1]), ["button"], language);
      assert.equal(words.pendingCommit.includes(words.markConfigured), false, language);
    }
  });
});
