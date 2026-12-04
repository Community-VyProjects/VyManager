/**
 * Saving an L2TP RADIUS server is one batch with only the changed fields; a
 * blank key keeps the stored one and the mask is never written.
 * Run: npm run test:l2tp-radius-save
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { apiClient } from "./client";
import { l2tpService, type L2TPRadiusServer } from "./l2tp";
import {
  L2TP_RADIUS_SERVER_RANGES,
  MASKED_SECRET,
  radiusServerOps,
  radiusServerProblem,
  type L2TPRadiusServerDraft,
} from "./l2tp-radius-save-ops";

const A = "10.0.0.5";

function server(overrides: Partial<L2TPRadiusServer> = {}): L2TPRadiusServer {
  return {
    address: A,
    key: MASKED_SECRET,
    port: "1812",
    acct_port: "1813",
    priority: "5",
    fail_time: "30",
    disabled: false,
    backup: false,
    disable_accounting: false,
    ...overrides,
  };
}

/** The draft the modal seeds for `current`: every field loaded, key blank. */
function draftOf(current: L2TPRadiusServer | null, overrides: Partial<L2TPRadiusServerDraft> = {}): L2TPRadiusServerDraft {
  return {
    address: current?.address || "",
    key: "",
    port: current?.port || "",
    acct_port: current?.acct_port || "",
    priority: current?.priority || "",
    fail_time: current?.fail_time || "",
    disabled: current?.disabled || false,
    backup: current?.backup || false,
    disable_accounting: current?.disable_accounting || false,
    ...overrides,
  };
}

/** One field of a server by name. */
function serverWith(field: keyof L2TPRadiusServer, value: string | boolean | null): L2TPRadiusServer {
  return { ...server(), [field]: value };
}

/** One field of a draft by name. */
function change(field: keyof L2TPRadiusServerDraft, value: string | boolean): Partial<L2TPRadiusServerDraft> {
  return { [field]: value } as Partial<L2TPRadiusServerDraft>;
}

const TEXT_LEAVES = [
  { field: "port", set: "set_radius_server_port", del: "delete_radius_server_port" },
  { field: "acct_port", set: "set_radius_server_acct_port", del: "delete_radius_server_acct_port" },
  { field: "priority", set: "set_radius_server_priority", del: "delete_radius_server_priority" },
  { field: "fail_time", set: "set_radius_server_fail_time", del: "delete_radius_server_fail_time" },
] as const;

const FLAGS = [
  { field: "disabled", set: "set_radius_server_disable", del: "delete_radius_server_disable" },
  { field: "backup", set: "set_radius_server_backup", del: "delete_radius_server_backup" },
  {
    field: "disable_accounting",
    set: "set_radius_server_disable_accounting",
    del: "delete_radius_server_disable_accounting",
  },
] as const;

describe("L2TP radiusServerOps", () => {
  it("creates a server with every field", () => {
    const draft = draftOf(null, {
      address: "10.0.0.6",
      key: "s3cret",
      port: "1645",
      acct_port: "1646",
      priority: "2",
      fail_time: "0",
      disabled: true,
      backup: true,
      disable_accounting: true,
    });
    assert.equal(radiusServerProblem(null, draft, [A]), null);
    assert.deepEqual(radiusServerOps(null, draft), [
      { op: "create_radius_server", value: "10.0.0.6" },
      { op: "set_radius_server_key", value: "10.0.0.6|s3cret" },
      { op: "set_radius_server_port", value: "10.0.0.6|1645" },
      { op: "set_radius_server_acct_port", value: "10.0.0.6|1646" },
      { op: "set_radius_server_priority", value: "10.0.0.6|2" },
      { op: "set_radius_server_fail_time", value: "10.0.0.6|0" },
      { op: "set_radius_server_disable", value: "10.0.0.6" },
      { op: "set_radius_server_backup", value: "10.0.0.6" },
      { op: "set_radius_server_disable_accounting", value: "10.0.0.6" },
    ]);
  });

  it("creates a server with only its key", () => {
    assert.deepEqual(radiusServerOps(null, draftOf(null, { address: "10.0.0.6", key: "k" })), [
      { op: "create_radius_server", value: "10.0.0.6" },
      { op: "set_radius_server_key", value: "10.0.0.6|k" },
    ]);
  });

  it("emits nothing for an untouched edit", () => {
    const current = server();
    assert.equal(radiusServerProblem(current, draftOf(current), [A]), null);
    assert.deepEqual(radiusServerOps(current, draftOf(current)), []);
  });

  it("edits one changed field without a key op", () => {
    const current = server();
    assert.deepEqual(radiusServerOps(current, draftOf(current, { port: "1645" })), [
      { op: "set_radius_server_port", value: `${A}|1645` },
    ]);
  });

  for (const { field, set, del } of TEXT_LEAVES) {
    it(`sets, changes and clears ${field}`, () => {
      const empty = serverWith(field, null);
      assert.deepEqual(radiusServerOps(empty, draftOf(empty, change(field, "7"))), [{ op: set, value: `${A}|7` }]);
      const filled = serverWith(field, "7");
      assert.deepEqual(radiusServerOps(filled, draftOf(filled, change(field, "9"))), [{ op: set, value: `${A}|9` }]);
      assert.deepEqual(radiusServerOps(filled, draftOf(filled, change(field, ""))), [{ op: del, value: A }]);
      assert.deepEqual(radiusServerOps(filled, draftOf(filled, change(field, "   "))), [{ op: del, value: A }]);
    });
  }

  for (const { field, set, del } of FLAGS) {
    it(`sets and unsets ${field}`, () => {
      const off = serverWith(field, false);
      assert.deepEqual(radiusServerOps(off, draftOf(off, change(field, true))), [{ op: set, value: A }]);
      const on = serverWith(field, true);
      assert.deepEqual(radiusServerOps(on, draftOf(on, change(field, false))), [{ op: del, value: A }]);
      assert.deepEqual(radiusServerOps(on, draftOf(on)), []);
    });
  }

  it("treats a flag the response leaves out as off", () => {
    const current: L2TPRadiusServer = { address: A, key: MASKED_SECRET };
    assert.deepEqual(radiusServerOps(current, draftOf(current)), []);
  });

  it("sets a typed key, untrimmed, and keeps pipes in it", () => {
    const current = server();
    assert.deepEqual(radiusServerOps(current, draftOf(current, { key: "new key" })), [
      { op: "set_radius_server_key", value: `${A}|new key` },
    ]);
    assert.deepEqual(radiusServerOps(current, draftOf(current, { key: " a|b " })), [
      { op: "set_radius_server_key", value: `${A}| a|b ` },
    ]);
  });

  it("never writes the mask as a key", () => {
    const current = server();
    const draft = draftOf(current, { key: MASKED_SECRET });
    assert.deepEqual(radiusServerProblem(current, draft, [A]), { problem: "keyIsMask", params: {} });
    assert.deepEqual(radiusServerOps(current, draft), []);
    const added = draftOf(null, { address: "10.0.0.6", key: MASKED_SECRET });
    assert.deepEqual(radiusServerProblem(null, added, []), { problem: "keyIsMask", params: {} });
    assert.deepEqual(radiusServerOps(null, added), [{ op: "create_radius_server", value: "10.0.0.6" }]);
  });

  it("does not write a key of only spaces", () => {
    const current = server();
    const draft = draftOf(current, { key: "   " });
    // The stored key stays, so the edit is allowed and sends no key op.
    assert.equal(radiusServerProblem(current, draft, [A]), null);
    assert.deepEqual(radiusServerOps(current, draft), []);
    const added = draftOf(null, { address: "10.0.0.6", key: "   " });
    assert.deepEqual(radiusServerProblem(null, added, []), { problem: "keyRequired", params: {} });
    assert.deepEqual(radiusServerOps(null, added), [{ op: "create_radius_server", value: "10.0.0.6" }]);
  });

  it("trims padded values, and an unchanged padded value emits nothing", () => {
    const current = server();
    assert.deepEqual(radiusServerOps(current, draftOf(current, { port: " 1812 ", priority: " 9 " })), [
      { op: "set_radius_server_priority", value: `${A}|9` },
    ]);
    assert.deepEqual(radiusServerOps(null, draftOf(null, { address: " 10.0.0.6 ", key: "k", port: " 1645 " })), [
      { op: "create_radius_server", value: "10.0.0.6" },
      { op: "set_radius_server_key", value: "10.0.0.6|k" },
      { op: "set_radius_server_port", value: "10.0.0.6|1645" },
    ]);
  });

  it("names the configured server by its loaded address", () => {
    const current = server();
    assert.deepEqual(radiusServerOps(current, draftOf(current, { address: "10.9.9.9", backup: true })), [
      { op: "set_radius_server_backup", value: A },
    ]);
  });
});

describe("L2TP radiusServerProblem", () => {
  const ok = (overrides: Partial<L2TPRadiusServerDraft> = {}) =>
    draftOf(null, { address: "10.0.0.6", key: "k", ...overrides });

  it("requires an address", () => {
    assert.deepEqual(radiusServerProblem(null, ok({ address: "  " }), []), { problem: "addressRequired", params: {} });
  });

  it("rejects an address with a pipe when adding", () => {
    assert.deepEqual(radiusServerProblem(null, ok({ address: "10.0.0.6|x" }), []), {
      problem: "addressHasPipe",
      params: {},
    });
  });

  it("rejects an added address that is already configured, trimmed", () => {
    assert.deepEqual(radiusServerProblem(null, ok({ address: ` ${A} ` }), [A]), {
      problem: "addressExists",
      params: { address: A },
    });
    assert.equal(radiusServerProblem(null, ok(), [A]), null);
    // Editing a configured server is not a duplicate of itself.
    const current = server();
    assert.equal(radiusServerProblem(current, draftOf(current), [A]), null);
  });

  it("requires a key when adding, and when editing a server without a stored key", () => {
    assert.deepEqual(radiusServerProblem(null, ok({ key: "" }), []), { problem: "keyRequired", params: {} });
    for (const stored of [null, undefined, ""] as const) {
      const keyless = server({ key: stored });
      assert.deepEqual(radiusServerProblem(keyless, draftOf(keyless), [A]), { problem: "keyRequired", params: {} });
      assert.equal(radiusServerProblem(keyless, draftOf(keyless, { key: "k" }), [A]), null);
    }
    const current = server();
    assert.equal(radiusServerProblem(current, draftOf(current), [A]), null);
  });

  const RANGED = [
    { field: "port", problem: "portRange", range: L2TP_RADIUS_SERVER_RANGES.port },
    { field: "acct_port", problem: "acctPortRange", range: L2TP_RADIUS_SERVER_RANGES.acctPort },
    { field: "priority", problem: "priorityRange", range: L2TP_RADIUS_SERVER_RANGES.priority },
    { field: "fail_time", problem: "failTimeRange", range: L2TP_RADIUS_SERVER_RANGES.failTime },
  ] as const;

  it("carries the lab bounds", () => {
    assert.deepEqual(L2TP_RADIUS_SERVER_RANGES, {
      port: { min: 1, max: 65535 },
      acctPort: { min: 1, max: 65535 },
      priority: { min: 1, max: 255 },
      failTime: { min: 0, max: 600 },
    });
  });

  for (const { field, problem, range } of RANGED) {
    it(`checks the ${field} range`, () => {
      const bad = { problem, params: { min: range.min, max: range.max } };
      const outside = [String(range.max + 1), "-1", "1.5", "1e2", "abc"];
      if (range.min > 0) outside.push(String(range.min - 1));
      for (const value of outside) {
        assert.deepEqual(radiusServerProblem(null, ok(change(field, value)), []), bad, value);
      }
      for (const value of [String(range.min), String(range.max), ` ${range.max} `, ""]) {
        assert.equal(radiusServerProblem(null, ok(change(field, value)), []), null, value);
      }
    });
  }
});

describe("l2tpService.saveRadiusServer", () => {
  type Call = { endpoint: string; body: unknown };
  let calls: Call[] = [];
  let reply: { success: boolean; error?: string } = { success: true };
  const originalPost = apiClient.post;

  beforeEach(() => {
    calls = [];
    reply = { success: true };
    apiClient.post = (async (endpoint: string, body?: unknown) => {
      calls.push({ endpoint, body });
      return endpoint.endsWith("/batch") ? reply : { success: true };
    }) as typeof apiClient.post;
  });

  afterEach(() => {
    apiClient.post = originalPost;
  });

  const batches = () => calls.filter((c) => c.endpoint.endsWith("/batch"));

  it("edits in one batch on the L2TP batch endpoint, with only the changed fields", async () => {
    const current = server({ backup: true });
    const result = await l2tpService.saveRadiusServer(
      current,
      draftOf(current, { port: "1645", priority: "", fail_time: "60", backup: false, disable_accounting: true }),
    );
    assert.equal(result.success, true);
    assert.deepEqual(batches(), [
      {
        endpoint: "/vyos/vpn/l2tp/batch",
        body: {
          item_name: "l2tp",
          operations: [
            { op: "set_radius_server_port", value: `${A}|1645` },
            { op: "delete_radius_server_priority", value: A },
            { op: "set_radius_server_fail_time", value: `${A}|60` },
            { op: "delete_radius_server_backup", value: A },
            { op: "set_radius_server_disable_accounting", value: A },
          ],
        },
      },
    ]);
  });

  it("adds in one batch", async () => {
    await l2tpService.saveRadiusServer(null, draftOf(null, { address: " 10.0.0.6 ", key: "s3cret", backup: true }));
    assert.deepEqual(batches(), [
      {
        endpoint: "/vyos/vpn/l2tp/batch",
        body: {
          item_name: "l2tp",
          operations: [
            { op: "create_radius_server", value: "10.0.0.6" },
            { op: "set_radius_server_key", value: "10.0.0.6|s3cret" },
            { op: "set_radius_server_backup", value: "10.0.0.6" },
          ],
        },
      },
    ]);
  });

  it("sends a typed key with the edit, in the same batch", async () => {
    const current = server();
    await l2tpService.saveRadiusServer(current, draftOf(current, { key: "rotated", port: "1645" }));
    assert.equal(batches().length, 1);
    assert.deepEqual((batches()[0].body as { operations: unknown[] }).operations, [
      { op: "set_radius_server_key", value: `${A}|rotated` },
      { op: "set_radius_server_port", value: `${A}|1645` },
    ]);
  });

  it("sends no request when nothing changed", async () => {
    const current = server();
    const result = await l2tpService.saveRadiusServer(current, draftOf(current));
    assert.deepEqual(result, { success: true });
    assert.equal(calls.length, 0);
  });

  it("returns the refused batch's error", async () => {
    reply = { success: false, error: "Commit failed" };
    const current = server();
    const result = await l2tpService.saveRadiusServer(current, draftOf(current, { port: "1645" }));
    assert.equal(result.success, false);
    assert.equal(result.error, "Commit failed");
  });
});
