import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { apiClient } from "@/lib/api/client";
import { dhcpServerService } from "@/lib/api/dhcp-server";
import { caughtMessage } from "@/lib/api-error";

const dir = dirname(fileURLToPath(import.meta.url));
const screens = readdirSync(dir).filter((file) => file.endsWith(".tsx"));
const read = (file: string) => readFileSync(join(dir, file), "utf8");

/** Stubs `apiClient.post` with one answer and records every call. */
function stubPost(answer: { success: boolean; error?: string | null }) {
  const posts: [string, unknown][] = [];
  const original = apiClient.post;
  apiClient.post = (async (endpoint: string, body?: unknown) => {
    posts.push([endpoint, body]);
    return answer;
  }) as typeof apiClient.post;
  return {
    posts,
    restore: () => {
      apiClient.post = original;
    },
  };
}

/** The text a screen's catch shows for the error a call rejected with. */
async function shown(call: Promise<unknown>): Promise<string> {
  try {
    await call;
  } catch (err) {
    return caughtMessage(err, "fallback");
  }
  throw new Error("the call should reject");
}

describe("DHCP server service", () => {
  it("rejects a refused batch with the device text, or the caller's fallback without one", async () => {
    const request = { network_name: "LAN", operations: [{ op: "set_shared_network_disable" }] };
    const refused = stubPost({ success: false, error: "x" });
    try {
      assert.equal(await shown(dhcpServerService.batchConfigure(request)), "x");
    } finally {
      refused.restore();
    }
    const silent = stubPost({ success: false, error: null });
    try {
      assert.equal(await shown(dhcpServerService.batchConfigure(request)), "fallback");
    } finally {
      silent.restore();
    }
    for (const { posts } of [refused, silent]) {
      assert.deepEqual(posts, [["/vyos/dhcp-server/batch", request]]);
    }
  });

  it("posts only the batch, without a config refresh", async () => {
    const { posts, restore } = stubPost({ success: true });
    try {
      await dhcpServerService.setGlobalDisable();
    } finally {
      restore();
    }
    assert.deepEqual(
      posts.map(([endpoint]) => endpoint),
      ["/vyos/dhcp-server/batch"],
    );
  });

  it("rejects a refused lease release with the device text, or the caller's fallback without one", async () => {
    const refused = stubPost({ success: false, error: "x" });
    try {
      assert.equal(await shown(dhcpServerService.clearLease("192.0.2.10")), "x");
    } finally {
      refused.restore();
    }
    const silent = stubPost({ success: false, error: null });
    try {
      assert.equal(await shown(dhcpServerService.clearLease("192.0.2.10")), "fallback");
    } finally {
      silent.restore();
    }
    for (const { posts } of [refused, silent]) {
      assert.deepEqual(posts, [["/vyos/dhcp-server/leases/clear", { ip_address: "192.0.2.10", vrf: null }]]);
    }
  });

  it("sends nothing for a save without changes", async () => {
    const { posts, restore } = stubPost({ success: false, error: "x" });
    try {
      const failover = { mode: "primary" };
      assert.deepEqual(await dhcpServerService.saveFailover(failover, failover, false), { success: true });
    } finally {
      restore();
    }
    assert.equal(posts.length, 0);
  });

  it("the client throws a refused commit and does not refresh the config", () => {
    const client = readFileSync(join(dir, "../../../lib/api/dhcp-server.ts"), "utf8");
    assert.doesNotMatch(client, /config\/refresh|refreshConfig|Failed to clear DHCP lease|return \{ success: true \}/);
    assert.equal(client.split("return throwIfFailed(result);").length, 3);
  });
});

describe("DHCP server screens", () => {
  it("the old save helper and delete modals are gone", () => {
    for (const file of ["dhcp-save.ts", "DeleteDHCPModal.tsx", "DeleteStaticMappingModal.tsx"]) {
      assert.equal(existsSync(join(dir, file)), false, file);
    }
  });

  for (const file of screens) {
    it(`${file} shows a refused commit through caughtMessage`, () => {
      const source = read(file);
      assert.doesNotMatch(source, /failedSaveMessage|\.\/dhcp-save|thrownMessage|as ApiError\)\.message/);
      for (const match of source.matchAll(/catch \(err\) \{|\.catch\(\(err\) => \{/g)) {
        const start = match.index + match[0].length;
        const body = source.slice(start, source.indexOf("}", start));
        assert.match(body, /caughtMessage\(err, (isEdit \? )?t[a-z]*\("/, `${file}: ${body}`);
      }
    });
  }
});
