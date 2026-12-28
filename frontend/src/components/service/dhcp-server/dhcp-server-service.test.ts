import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { apiClient } from "@/lib/api/client";
import { dhcpServerService, type DHCPDdnsConfig, type DdnsForm, type DHCPGlobalConfig, type DHCPServerRanges } from "@/lib/api/dhcp-server";
import { caughtMessage } from "@/lib/api-error";

/** As the backend serves them on 1.5. */
const RANGES: DHCPServerRanges = {
  lease: { min: 0, max: 4294967295 },
  subnet_id: { min: 1, max: 4294967294 },
  client_prefix_length: { min: 0, max: 32 },
  ddns_ttl_percent: { min: 1, max: 100 },
  ddns_dns_server_id: { min: 1, max: 999999 },
  ddns_dns_server_port: { min: 1, max: 65535 },
};

const dir = dirname(fileURLToPath(import.meta.url));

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
      assert.deepEqual(posts, [["/vyos/dhcp-server/leases/clear", { ip_address: "192.0.2.10" }]]);
    }
  });

  it("sends nothing for a failover save without changes", async () => {
    const { posts, restore } = stubPost({ success: false, error: "x" });
    try {
      const failover = { mode: "primary" };
      assert.deepEqual(await dhcpServerService.saveFailover(failover, failover, false), { success: true });
    } finally {
      restore();
    }
    assert.equal(posts.length, 0);
  });

  it("sends nothing for a server settings save without changes", async () => {
    const { posts, restore } = stubPost({ success: false, error: "x" });
    const settings: DHCPGlobalConfig = {
      listen_addresses: ["192.0.2.1"],
      listen_interfaces: ["eth0"],
      hostfile_update: true,
      host_decl_name: false,
    };
    try {
      assert.deepEqual(await dhcpServerService.saveGlobalSettings(settings, { ...settings }), { success: true });
    } finally {
      restore();
    }
    assert.equal(posts.length, 0);
  });

  it("sends nothing for a dynamic DNS save without changes", async () => {
    const { posts, restore } = stubPost({ success: false, error: "x" });
    const ddns: DHCPDdnsConfig = {
      present: true,
      send_updates: "enable",
      tsig_keys: [{ name: "k1", algorithm: "hmac-sha256", secret: "***" }],
      forward_domains: [{ name: "example.com", key_name: "k1", dns_servers: [{ id: "1", address: "192.0.2.53", port: "" }] }],
      reverse_domains: [],
    };
    // The form loads the secret blank, which keeps the configured one.
    const form: DdnsForm = { ...ddns, tsig_keys: [{ ...ddns.tsig_keys[0], secret: "", loaded_name: "k1" }] };
    const problem = () => "problem";
    try {
      for (const [leaf, kea] of [[true, false], [false, true]]) {
        assert.deepEqual(await dhcpServerService.saveDdns(ddns, form, leaf, kea, RANGES, problem), { success: true });
      }
    } finally {
      restore();
    }
    assert.equal(posts.length, 0);
  });

  it("sends nothing for a static mapping update without changes", async () => {
    const { posts, restore } = stubPost({ success: false, error: "x" });
    try {
      assert.deepEqual(
        await dhcpServerService.updateStaticMapping("LAN", "192.0.2.0/24", "host1", { extra: [] }),
        { success: true },
      );
    } finally {
      restore();
    }
    assert.equal(posts.length, 0);
  });

  it("throws the translated save check text from the dynamic DNS save, without a post", async () => {
    const { posts, restore } = stubPost({ success: true });
    const original: DHCPDdnsConfig = { present: false, tsig_keys: [], forward_domains: [], reverse_domains: [] };
    const updated: DdnsForm = {
      ...original,
      present: true,
      tsig_keys: [{ name: "k1", algorithm: "", secret: "", loaded_name: null }],
    };
    try {
      assert.equal(
        await shown(dhcpServerService.saveDdns(original, updated, false, true, RANGES, ({ problem }) => `text:${problem}`)),
        "text:tsigKeyIncomplete",
      );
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
});
