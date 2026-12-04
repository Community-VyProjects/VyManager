/**
 * Changing the OpenFabric NET is one batch: `net` is a single-value leaf, so
 * the set replaces the old NET and nothing is deleted first.
 * Run: npm run test:openfabric-save
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { apiClient } from "./client";
import { openfabricService } from "./openfabric";

type Call = { endpoint: string; body: unknown };
let calls: Call[] = [];
let reply: { success: boolean; error?: string } = { success: true };
const originalPost = apiClient.post.bind(apiClient);

beforeEach(() => {
  calls = [];
  reply = { success: true };
  apiClient.post = (async (endpoint: string, body?: unknown) => {
    calls.push({ endpoint, body });
    return reply;
  }) as typeof apiClient.post;
});

afterEach(() => {
  apiClient.post = originalPost;
});

const OLD = "49.0001.1921.6800.1001.00";
const NEW = "49.0001.1921.6800.1002.00";
const sent = () => calls.map((c) => (c.body as { operations: unknown[] }).operations);

describe("OpenFabric updateNet", () => {
  it("replaces the NET in a single batch", async () => {
    await openfabricService.updateNet(OLD, NEW);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].endpoint, "/vyos/openfabric/batch");
    assert.deepEqual(sent(), [[{ op: "set_net", value: NEW }]]);
  });

  it("sets a first NET and clears an emptied one", async () => {
    await openfabricService.updateNet(null, NEW);
    await openfabricService.updateNet(OLD, "");
    assert.deepEqual(sent(), [[{ op: "set_net", value: NEW }], [{ op: "delete_net", value: OLD }]]);
  });

  it("posts nothing when the NET is unchanged or was never set", async () => {
    for (const [before, after] of [[OLD, OLD], [null, ""], [undefined, ""], ["", ""]] as const) {
      const result = await openfabricService.updateNet(before, after);
      assert.equal(result.success, true);
    }
    assert.equal(calls.length, 0);
  });

  it("rejects with the device error of a refused batch", async () => {
    reply = { success: false, error: "Commit failed" };
    await assert.rejects(openfabricService.updateNet(OLD, NEW), { message: "Commit failed" });
  });

  it("rejects with an empty message when the refusal has none, so the screen shows its own text", async () => {
    reply = { success: false };
    await assert.rejects(openfabricService.updateNet(OLD, NEW), { message: "" });
  });
});
