/**
 * Saving an L2TP client pool is one batch holding only what changed, never a
 * delete commit followed by a recreate commit.
 * Run: npm run test:l2tp-pool-save
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { apiClient } from "./client";
import { l2tpService, type L2TPClientIPPool, type L2TPClientIPv6Pool } from "./l2tp";
import {
  ipPoolOps,
  ipPoolProblem,
  ipv6PoolOps,
  ipv6PoolProblem,
  type L2TPIPPoolDraft,
  type L2TPIPv6PoolDraft,
} from "./l2tp-pool-save-ops";

const V4: L2TPClientIPPool = {
  name: "p1",
  ranges: ["10.0.0.0/24", "10.0.1.2-10.0.1.50", "10.0.2.0/24"],
  next_pool: "p2",
};

const V6: L2TPClientIPv6Pool = {
  name: "v6",
  prefixes: [
    { prefix: "2001:db8::/48", mask: "56" },
    { prefix: "2001:db8:1::/48", mask: null },
  ],
  delegates: [
    { prefix: "2001:db8:a::/48", delegation_prefix: "56" },
    { prefix: "2001:db8:b::/48", delegation_prefix: null },
  ],
};

function v4Draft(overrides: Partial<L2TPIPPoolDraft> = {}): L2TPIPPoolDraft {
  return { name: V4.name, ranges: [...(V4.ranges ?? [])], next_pool: V4.next_pool ?? "", ...overrides };
}

/** The draft the modal builds from a loaded pool: absent leaves are "". */
function v6Draft(overrides: Partial<L2TPIPv6PoolDraft> = {}): L2TPIPv6PoolDraft {
  return {
    name: V6.name,
    prefixes: (V6.prefixes ?? []).map((p) => ({ prefix: p.prefix, mask: p.mask ?? "" })),
    delegates: (V6.delegates ?? []).map((d) => ({ prefix: d.prefix, delegation_prefix: d.delegation_prefix ?? "" })),
    ...overrides,
  };
}

describe("ipPoolOps", () => {
  it("creates a pool with its ranges and next pool", () => {
    assert.deepEqual(ipPoolOps(null, { name: "p9", ranges: ["10.9.0.0/24", "10.9.1.0/24"], next_pool: "p1" }), [
      { op: "create_client_ip_pool" },
      { op: "set_client_ip_pool_range", value: "10.9.0.0/24" },
      { op: "set_client_ip_pool_range", value: "10.9.1.0/24" },
      { op: "set_client_ip_pool_next_pool", value: "p1" },
    ]);
  });

  it("creates a bare pool", () => {
    assert.deepEqual(ipPoolOps(null, { name: "p9", ranges: [], next_pool: "" }), [{ op: "create_client_ip_pool" }]);
  });

  it("sends nothing for an untouched pool", () => {
    assert.deepEqual(ipPoolOps(V4, v4Draft()), []);
    assert.deepEqual(ipPoolOps({ name: "bare" }, { name: "bare", ranges: [], next_pool: "" }), []);
  });

  it("adds one range and leaves the others alone", () => {
    assert.deepEqual(ipPoolOps(V4, v4Draft({ ranges: [...(V4.ranges ?? []), "10.0.3.0/24"] })), [
      { op: "set_client_ip_pool_range", value: "10.0.3.0/24" },
    ]);
  });

  it("removes one range by value and leaves the others alone", () => {
    assert.deepEqual(ipPoolOps(V4, v4Draft({ ranges: ["10.0.0.0/24", "10.0.2.0/24"] })), [
      { op: "delete_client_ip_pool_range_value", value: "10.0.1.2-10.0.1.50" },
    ]);
  });

  it("replaces one range among several", () => {
    assert.deepEqual(ipPoolOps(V4, v4Draft({ ranges: ["10.0.0.0/24", "10.0.9.0/24", "10.0.2.0/24"] })), [
      { op: "delete_client_ip_pool_range_value", value: "10.0.1.2-10.0.1.50" },
      { op: "set_client_ip_pool_range", value: "10.0.9.0/24" },
    ]);
  });

  it("sets, changes and clears the next pool", () => {
    const unset: L2TPClientIPPool = { name: "p1", ranges: ["10.0.0.0/24"], next_pool: null };
    assert.deepEqual(ipPoolOps(unset, { name: "p1", ranges: ["10.0.0.0/24"], next_pool: "p2" }), [
      { op: "set_client_ip_pool_next_pool", value: "p2" },
    ]);
    assert.deepEqual(ipPoolOps(V4, v4Draft({ next_pool: "p3" })), [
      { op: "set_client_ip_pool_next_pool", value: "p3" },
    ]);
    assert.deepEqual(ipPoolOps(V4, v4Draft({ next_pool: "" })), [{ op: "delete_client_ip_pool_next_pool" }]);
  });

  it("trims values and drops blank and repeated ranges", () => {
    assert.deepEqual(ipPoolOps(V4, v4Draft({ ranges: [" 10.0.0.0/24 ", "10.0.1.2-10.0.1.50", "10.0.2.0/24", " "], next_pool: " p2 " })), []);
    assert.deepEqual(ipPoolOps(null, { name: " p9 ", ranges: [" 10.9.0.0/24 ", "10.9.0.0/24", ""], next_pool: " p1 " }), [
      { op: "create_client_ip_pool" },
      { op: "set_client_ip_pool_range", value: "10.9.0.0/24" },
      { op: "set_client_ip_pool_next_pool", value: "p1" },
    ]);
  });
});

describe("ipPoolProblem", () => {
  it("requires a name", () => {
    assert.equal(ipPoolProblem(null, { name: " ", ranges: [], next_pool: "" }, []), "poolNameRequired");
  });

  it("rejects a new pool that takes a configured name, and lets an edit keep its own", () => {
    assert.equal(ipPoolProblem(null, { name: " p1 ", ranges: [], next_pool: "" }, ["p1"]), "poolExists");
    assert.equal(ipPoolProblem(V4, v4Draft(), ["p1", "p2"]), null);
  });

  it("rejects a pool that is its own next pool", () => {
    assert.equal(ipPoolProblem(null, { name: "p3", ranges: ["10.0.3.0/24"], next_pool: " p3 " }, []), "nextPoolSelf");
    assert.equal(ipPoolProblem(V4, v4Draft({ next_pool: "p1" }), ["p1", "p2"]), "nextPoolSelf");
  });

  it("rejects a next pool on a pool without a range", () => {
    assert.equal(ipPoolProblem(null, { name: "p3", ranges: [" "], next_pool: "p1" }, ["p1"]), "nextPoolWithoutRange");
    assert.equal(ipPoolProblem(V4, v4Draft({ ranges: [] }), ["p1", "p2"]), "nextPoolWithoutRange");
    assert.equal(ipPoolProblem(null, { name: "p3", ranges: ["10.0.3.0/24"], next_pool: "p1" }, ["p1"]), null);
  });

  it("accepts a bare pool", () => {
    assert.equal(ipPoolProblem(null, { name: "p3", ranges: [], next_pool: "" }, ["p1"]), null);
  });
});

describe("ipv6PoolOps", () => {
  it("creates a pool with prefixes and delegates, with and without the child leaf", () => {
    assert.deepEqual(ipv6PoolOps(null, v6Draft({ name: "new6" })), [
      { op: "create_client_ipv6_pool" },
      { op: "set_client_ipv6_pool_prefix_mask", value: "2001:db8::/48|56" },
      { op: "set_client_ipv6_pool_prefix", value: "2001:db8:1::/48" },
      { op: "set_client_ipv6_pool_delegate_prefix", value: "2001:db8:a::/48|56" },
      { op: "set_client_ipv6_pool_delegate", value: "2001:db8:b::/48" },
    ]);
  });

  it("creates a bare pool and drops rows never filled", () => {
    assert.deepEqual(ipv6PoolOps(null, { name: "new6", prefixes: [{ prefix: "", mask: "" }], delegates: [] }), [
      { op: "create_client_ipv6_pool" },
    ]);
  });

  it("sends nothing for an untouched pool", () => {
    assert.deepEqual(ipv6PoolOps(V6, v6Draft()), []);
    assert.deepEqual(ipv6PoolOps({ name: "bare" }, { name: "bare", prefixes: [], delegates: [] }), []);
  });

  it("changes one prefix mask and leaves the other prefix and the delegates alone", () => {
    const draft = v6Draft();
    draft.prefixes[0].mask = "60";
    assert.deepEqual(ipv6PoolOps(V6, draft), [{ op: "set_client_ipv6_pool_prefix_mask", value: "2001:db8::/48|60" }]);
  });

  it("sets a mask on a prefix that had none", () => {
    const draft = v6Draft();
    draft.prefixes[1].mask = "64";
    assert.deepEqual(ipv6PoolOps(V6, draft), [{ op: "set_client_ipv6_pool_prefix_mask", value: "2001:db8:1::/48|64" }]);
  });

  it("clears a mask without deleting its prefix", () => {
    const draft = v6Draft();
    draft.prefixes[0].mask = "";
    assert.deepEqual(ipv6PoolOps(V6, draft), [{ op: "delete_client_ipv6_pool_prefix_mask", value: "2001:db8::/48" }]);
  });

  it("adds and removes a prefix", () => {
    const added = v6Draft();
    added.prefixes.push({ prefix: "2001:db8:2::/48", mask: "" }, { prefix: "2001:db8:3::/48", mask: "64" });
    assert.deepEqual(ipv6PoolOps(V6, added), [
      { op: "set_client_ipv6_pool_prefix", value: "2001:db8:2::/48" },
      { op: "set_client_ipv6_pool_prefix_mask", value: "2001:db8:3::/48|64" },
    ]);
    const removed = v6Draft();
    removed.prefixes.shift();
    assert.deepEqual(ipv6PoolOps(V6, removed), [{ op: "delete_client_ipv6_pool_prefix", value: "2001:db8::/48" }]);
  });

  it("adds and removes a delegate", () => {
    const added = v6Draft();
    added.delegates.push({ prefix: "2001:db8:c::/48", delegation_prefix: "60" }, { prefix: "2001:db8:d::/48", delegation_prefix: "" });
    assert.deepEqual(ipv6PoolOps(V6, added), [
      { op: "set_client_ipv6_pool_delegate_prefix", value: "2001:db8:c::/48|60" },
      { op: "set_client_ipv6_pool_delegate", value: "2001:db8:d::/48" },
    ]);
    const removed = v6Draft();
    removed.delegates.shift();
    assert.deepEqual(ipv6PoolOps(V6, removed), [{ op: "delete_client_ipv6_pool_delegate", value: "2001:db8:a::/48" }]);
  });

  it("changes and clears a delegation length without deleting the delegate", () => {
    const changed = v6Draft();
    changed.delegates[0].delegation_prefix = "60";
    assert.deepEqual(ipv6PoolOps(V6, changed), [
      { op: "set_client_ipv6_pool_delegate_prefix", value: "2001:db8:a::/48|60" },
    ]);
    const cleared = v6Draft();
    cleared.delegates[0].delegation_prefix = "";
    assert.deepEqual(ipv6PoolOps(V6, cleared), [
      { op: "delete_client_ipv6_pool_delegate_prefix", value: "2001:db8:a::/48" },
    ]);
  });

  it("replaces a retyped prefix: the old one is deleted, the new one set", () => {
    const draft = v6Draft();
    draft.prefixes[0].prefix = "2001:db8:9::/48";
    assert.deepEqual(ipv6PoolOps(V6, draft), [
      { op: "delete_client_ipv6_pool_prefix", value: "2001:db8::/48" },
      { op: "set_client_ipv6_pool_prefix_mask", value: "2001:db8:9::/48|56" },
    ]);
  });

  it("trims prefixes and their child values", () => {
    assert.deepEqual(ipv6PoolOps(V6, v6Draft({
      prefixes: [{ prefix: " 2001:db8::/48 ", mask: " 56 " }, { prefix: "2001:db8:1::/48", mask: " " }],
      delegates: [{ prefix: " 2001:db8:a::/48", delegation_prefix: "56 " }, { prefix: "2001:db8:b::/48 ", delegation_prefix: "" }],
    })), []);
    assert.deepEqual(ipv6PoolOps(null, { name: " new6 ", prefixes: [{ prefix: " 2001:db8::/48 ", mask: " 56 " }], delegates: [] }), [
      { op: "create_client_ipv6_pool" },
      { op: "set_client_ipv6_pool_prefix_mask", value: "2001:db8::/48|56" },
    ]);
  });
});

describe("ipv6PoolProblem", () => {
  const draft = (overrides: Partial<L2TPIPv6PoolDraft>): L2TPIPv6PoolDraft => ({
    name: "new6",
    prefixes: [{ prefix: "2001:db8::/48", mask: "" }],
    delegates: [],
    ...overrides,
  });

  it("requires a name", () => {
    assert.deepEqual(ipv6PoolProblem(null, draft({ name: " " }), []), { problem: "poolNameRequired", prefix: "" });
  });

  it("rejects a new pool that takes a configured name, and lets an edit keep its own", () => {
    assert.deepEqual(ipv6PoolProblem(null, draft({ name: " v6 " }), ["v6"]), { problem: "poolExists", prefix: "" });
    assert.equal(ipv6PoolProblem(V6, v6Draft(), ["v6"]), null);
  });

  it("rejects a prefix row with a mask and no prefix", () => {
    assert.deepEqual(ipv6PoolProblem(null, draft({ prefixes: [{ prefix: " ", mask: "64" }] }), []),
      { problem: "prefixRequired", prefix: "" });
  });

  it("rejects a prefix listed twice and names it", () => {
    assert.deepEqual(ipv6PoolProblem(null, draft({
      prefixes: [{ prefix: "2001:db8::/48", mask: "" }, { prefix: " 2001:db8::/48 ", mask: "64" }],
    }), []), { problem: "duplicatePrefix", prefix: "2001:db8::/48" });
  });

  it("rejects a delegate in a pool without a prefix", () => {
    assert.deepEqual(ipv6PoolProblem(null, draft({
      prefixes: [{ prefix: "", mask: "" }],
      delegates: [{ prefix: "2001:db8:a::/48", delegation_prefix: "56" }],
    }), []), { problem: "delegateWithoutPrefix", prefix: "" });
    assert.deepEqual(ipv6PoolProblem(V6, v6Draft({ prefixes: [] }), ["v6"]), { problem: "delegateWithoutPrefix", prefix: "" });
  });

  it("rejects a delegate row with a length and no prefix", () => {
    assert.deepEqual(ipv6PoolProblem(null, draft({ delegates: [{ prefix: "", delegation_prefix: "56" }] }), []),
      { problem: "delegatePrefixRequired", prefix: "" });
  });

  it("rejects a delegate listed twice and names it", () => {
    assert.deepEqual(ipv6PoolProblem(null, draft({
      delegates: [{ prefix: "2001:db8:a::/48", delegation_prefix: "56" }, { prefix: "2001:db8:a::/48", delegation_prefix: "60" }],
    }), []), { problem: "duplicateDelegate", prefix: "2001:db8:a::/48" });
  });

  it("accepts a bare pool, a prefix without a mask and a delegate without a length", () => {
    assert.equal(ipv6PoolProblem(null, draft({ prefixes: [], delegates: [] }), []), null);
    assert.equal(ipv6PoolProblem(null, draft({ prefixes: [{ prefix: "", mask: "" }] }), []), null);
    assert.equal(ipv6PoolProblem(null, draft({ delegates: [{ prefix: "2001:db8:a::/48", delegation_prefix: "" }] }), []), null);
  });
});

describe("service saves", () => {
  type Call = { endpoint: string; body: unknown };
  let calls: Call[] = [];
  const originalPost = apiClient.post.bind(apiClient);

  beforeEach(() => {
    calls = [];
    apiClient.post = (async (endpoint: string, body?: unknown) => {
      calls.push({ endpoint, body });
      return { success: true };
    }) as typeof apiClient.post;
  });

  afterEach(() => {
    apiClient.post = originalPost;
  });

  const batches = () => calls.filter((c) => c.endpoint === "/vyos/vpn/l2tp/batch").map((c) => c.body);

  it("edits an IPv4 pool in one batch under the pool name", async () => {
    const result = await l2tpService.saveIPPool(V4, v4Draft({ ranges: ["10.0.0.0/24", "10.0.2.0/24", "10.0.3.0/24"], next_pool: "" }));
    assert.deepEqual(result, { success: true });
    assert.deepEqual(batches(), [{
      item_name: "p1",
      operations: [
        { op: "delete_client_ip_pool_range_value", value: "10.0.1.2-10.0.1.50" },
        { op: "set_client_ip_pool_range", value: "10.0.3.0/24" },
        { op: "delete_client_ip_pool_next_pool" },
      ],
    }]);
  });

  it("creates an IPv4 pool in one batch under the trimmed name", async () => {
    await l2tpService.saveIPPool(null, { name: " p9 ", ranges: ["10.9.0.0/24"], next_pool: "p1" });
    assert.deepEqual(batches(), [{
      item_name: "p9",
      operations: [
        { op: "create_client_ip_pool" },
        { op: "set_client_ip_pool_range", value: "10.9.0.0/24" },
        { op: "set_client_ip_pool_next_pool", value: "p1" },
      ],
    }]);
  });

  it("edits an IPv6 pool in one batch under the pool name", async () => {
    const draft = v6Draft();
    draft.prefixes[0].mask = "60";
    draft.prefixes[1] = { prefix: "2001:db8:2::/48", mask: "" };
    draft.delegates.shift();
    await l2tpService.saveIPv6Pool(V6, draft);
    assert.deepEqual(batches(), [{
      item_name: "v6",
      operations: [
        { op: "delete_client_ipv6_pool_prefix", value: "2001:db8:1::/48" },
        { op: "set_client_ipv6_pool_prefix_mask", value: "2001:db8::/48|60" },
        { op: "set_client_ipv6_pool_prefix", value: "2001:db8:2::/48" },
        { op: "delete_client_ipv6_pool_delegate", value: "2001:db8:a::/48" },
      ],
    }]);
  });

  it("creates an IPv6 pool in one batch under the trimmed name", async () => {
    await l2tpService.saveIPv6Pool(null, {
      name: " new6 ",
      prefixes: [{ prefix: "2001:db8::/48", mask: "64" }],
      delegates: [{ prefix: "2001:db8:a::/48", delegation_prefix: "56" }],
    });
    assert.deepEqual(batches(), [{
      item_name: "new6",
      operations: [
        { op: "create_client_ipv6_pool" },
        { op: "set_client_ipv6_pool_prefix_mask", value: "2001:db8::/48|64" },
        { op: "set_client_ipv6_pool_delegate_prefix", value: "2001:db8:a::/48|56" },
      ],
    }]);
  });

  it("posts nothing at all for an untouched pool", async () => {
    assert.deepEqual(await l2tpService.saveIPPool(V4, v4Draft()), { success: true });
    assert.deepEqual(await l2tpService.saveIPv6Pool(V6, v6Draft()), { success: true });
    assert.deepEqual(calls, []);
  });
});
