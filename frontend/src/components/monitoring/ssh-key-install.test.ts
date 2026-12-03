import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { noteStaged } from "@/lib/pending-signal";
import {
  NO_KEY, awaitingSetup, installGenerated, installKey, keepKeyState, keyStateAfter, keyStateOf,
} from "./ssh-key-install";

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

const PENDING = { pending: true, configured: false };
const DIRECT = { pending: false, configured: true };
const UNREAD = { pending: false, configured: false };
const generated = (outcome: typeof PENDING, username = "vyos") => ({ kind: "generated" as const, outcome, username });

describe("what is known of the keys this dialog staged", () => {
  it("is that a key waits for a commit, for the user it was staged for", () => {
    assert.deepEqual(keyStateAfter(NO_KEY, generated(PENDING)), { pendingFor: "vyos", staleFor: null });
    assert.deepEqual(keyStateAfter(NO_KEY, generated(DIRECT)), NO_KEY);
    assert.deepEqual(keyStateAfter(NO_KEY, generated(UNREAD)), NO_KEY);
    assert.deepEqual(keyStateAfter(NO_KEY, { kind: "generating" }), NO_KEY);
  });

  it("holds a staged key to be stale once a new generate starts", () => {
    const staged = keyStateAfter(NO_KEY, generated(PENDING));
    assert.deepEqual(keyStateAfter(staged, { kind: "generating" }), { pendingFor: null, staleFor: "vyos" });
  });

  it("keeps it stale when the new key is not staged in its place: its save failed, it could not be read, or it went to the device at once", () => {
    const regenerating = keyStateAfter(keyStateAfter(NO_KEY, generated(PENDING)), { kind: "generating" });
    // A failed save ends with no event at all.
    assert.deepEqual(regenerating, { pendingFor: null, staleFor: "vyos" });
    assert.deepEqual(keyStateAfter(regenerating, generated(UNREAD)), { pendingFor: null, staleFor: "vyos" });
    assert.deepEqual(keyStateAfter(regenerating, generated(DIRECT)), { pendingFor: null, staleFor: "vyos" });
    assert.deepEqual(keyStateAfter(regenerating, { kind: "generating" }), { pendingFor: null, staleFor: "vyos" });
  });

  it("is no longer stale once a new key is staged for that user, but stays so when it is staged for another", () => {
    const regenerating = keyStateAfter(keyStateAfter(NO_KEY, generated(PENDING)), { kind: "generating" });
    assert.deepEqual(keyStateAfter(regenerating, generated(PENDING)), { pendingFor: "vyos", staleFor: null });
    assert.deepEqual(keyStateAfter(regenerating, generated(PENDING, "monitor")), { pendingFor: "monitor", staleFor: "vyos" });
  });

  it("waits for nothing once the key is marked configured, and keeps what is stale", () => {
    assert.deepEqual(keyStateAfter({ pendingFor: "vyos", staleFor: null }, { kind: "marked" }), NO_KEY);
    assert.deepEqual(keyStateAfter({ pendingFor: "monitor", staleFor: "vyos" }, { kind: "marked" }), { pendingFor: null, staleFor: "vyos" });
  });

  it("is kept by instance while the page lives, so another tab of the dialog does not lose it", () => {
    assert.deepEqual(keyStateOf("inst-a"), NO_KEY);
    assert.deepEqual(keepKeyState("inst-a", { pendingFor: "vyos", staleFor: null }), { pendingFor: "vyos", staleFor: null });
    assert.deepEqual(keyStateOf("inst-a"), { pendingFor: "vyos", staleFor: null });
    assert.deepEqual(keyStateOf("inst-b"), NO_KEY);
  });
});

describe("the awaiting-setup step", () => {
  it("offers the commands to run by hand, or says the key waits for a commit, never both", () => {
    assert.deepEqual(awaitingSetup(NO_KEY, "vyos"), { note: false, commands: true, stale: null });
    assert.deepEqual(awaitingSetup({ pendingFor: "vyos", staleFor: null }, "vyos"), { note: true, commands: false, stale: null });
  });

  it("holds a staged key to be pending only for the user it was staged for", () => {
    assert.deepEqual(awaitingSetup({ pendingFor: "vyos", staleFor: null }, "monitor"), { note: false, commands: true, stale: null });
  });

  it("names the user whose earlier staged key is to be removed, beside the commands for the new key", () => {
    assert.deepEqual(awaitingSetup({ pendingFor: null, staleFor: "vyos" }, "vyos"), { note: false, commands: true, stale: "vyos" });
  });

  it("has its words in every language, naming the button by its own label", () => {
    const placeholders = (message: string) => [...message.matchAll(/\{(\w+)\}/g)].map((found) => found[1]);
    for (const language of ["en", "zh-CN"]) {
      const words = JSON.parse(readFileSync(`messages/${language}/monitoring.json`, "utf8")).sshKey;
      assert.deepEqual(placeholders(words.pendingCommit), ["button"], language);
      assert.equal(words.pendingCommit.includes(words.markConfigured), false, language);
      assert.deepEqual(placeholders(words.stalePending), ["user"], language);
    }
  });
});
