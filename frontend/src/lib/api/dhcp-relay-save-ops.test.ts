import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  dhcpRelayDeleteOps,
  dhcpRelayDisableOps,
  dhcpRelayDraft,
  dhcpRelayProblem,
  dhcpRelaySaveOps,
  dhcpRelayTypedCheck,
  normalizeDhcpRelayDraft,
  type DHCPRelayDraft,
} from "./dhcp-relay-save-ops";
import { dhcpRelayService, type BatchOperation, type DHCPRelayCapabilities, type DHCPRelayConfig } from "./dhcp-relay";
import { apiClient } from "./client";

const CAPS: Pick<DHCPRelayCapabilities, "features"> = {
  features: {
    dhcp_relay: { supported: true, description: "" },
    disable: { supported: true, description: "" },
    interface: { supported: true, description: "" },
    listen_interface: { supported: true, description: "" },
    upstream_interface: { supported: true, description: "" },
    server: { supported: true, description: "" },
    hop_count: { supported: true, description: "", range: { min: 1, max: 255 }, default: 10 },
    max_size: { supported: true, description: "", range: { min: 64, max: 1400 }, default: 576 },
    relay_agents_packets: {
      supported: true,
      description: "",
      options: ["append", "replace", "forward", "discard"],
      default: "forward",
    },
  },
};

/** Every op the backend builder takes (brief op list). */
const ALL_OPS = [
  "set_disable",
  "delete_disable",
  "delete_dhcp_relay",
  "set_interface",
  "delete_interface",
  "delete_interfaces",
  "set_listen_interface",
  "delete_listen_interface",
  "delete_listen_interfaces",
  "set_upstream_interface",
  "delete_upstream_interface",
  "delete_upstream_interfaces",
  "set_server",
  "delete_server",
  "delete_servers",
  "delete_relay_options",
  "set_hop_count",
  "delete_hop_count",
  "set_max_size",
  "delete_max_size",
  "set_relay_agents_packets",
  "delete_relay_agents_packets",
];

const emitted = new Set<string>();
function seen(ops: BatchOperation[]): BatchOperation[] {
  for (const op of ops) emitted.add(op.op);
  return ops;
}

const EMPTY: DHCPRelayConfig = {
  configured: false,
  disabled: false,
  interfaces: [],
  listen_interfaces: [],
  upstream_interfaces: [],
  servers: [],
  relay_options: { configured: false, hop_count: null, max_size: null, relay_agents_packets: null },
};

const STORED: DHCPRelayConfig = {
  configured: true,
  disabled: false,
  interfaces: [],
  listen_interfaces: ["eth1", "eth2"],
  upstream_interfaces: ["eth0"],
  servers: ["192.0.2.1", "192.0.2.2"],
  relay_options: { configured: true, hop_count: 8, max_size: 1000, relay_agents_packets: "append" },
};

function draft(original: DHCPRelayConfig, patch: Partial<DHCPRelayDraft>): DHCPRelayDraft {
  return { ...dhcpRelayDraft(original), ...patch };
}

function save(original: DHCPRelayConfig, patch: Partial<DHCPRelayDraft>): BatchOperation[] {
  return seen(dhcpRelaySaveOps(original, normalizeDhcpRelayDraft(draft(original, patch))));
}

function problem(original: DHCPRelayConfig, patch: Partial<DHCPRelayDraft>) {
  return dhcpRelayProblem(original, draft(original, patch), CAPS);
}

describe("save", () => {
  it("emits nothing for an untouched save", () => {
    assert.deepEqual(save(STORED, {}), []);
    assert.deepEqual(save(EMPTY, {}), []);
  });

  it("creates the service from empty with only sets", () => {
    assert.deepEqual(
      save(EMPTY, {
        servers: [" 192.0.2.1 "],
        listenInterfaces: ["eth1"],
        upstreamInterfaces: ["eth0"],
        hopCount: " 4 ",
        maxSize: "600",
        relayAgentsPackets: "discard",
      }),
      [
        { op: "set_listen_interface", value: "eth1" },
        { op: "set_upstream_interface", value: "eth0" },
        { op: "set_server", value: "192.0.2.1" },
        { op: "set_hop_count", value: "4" },
        { op: "set_max_size", value: "600" },
        { op: "set_relay_agents_packets", value: "discard" },
      ],
    );
  });

  it("adds and removes single list values without touching the rest", () => {
    assert.deepEqual(
      save(STORED, {
        servers: ["192.0.2.2", "192.0.2.3"],
        listenInterfaces: ["eth2", "eth3"],
        upstreamInterfaces: ["eth0", "eth4"],
      }),
      [
        { op: "delete_listen_interface", value: "eth1" },
        { op: "set_listen_interface", value: "eth3" },
        { op: "set_upstream_interface", value: "eth4" },
        { op: "delete_server", value: "192.0.2.1" },
        { op: "set_server", value: "192.0.2.3" },
      ],
    );
    const broadcast: DHCPRelayConfig = { ...EMPTY, configured: true, servers: ["192.0.2.1"], interfaces: ["eth1", "eth2"] };
    assert.deepEqual(save(broadcast, { interfaces: ["eth2"] }), [{ op: "delete_interface", value: "eth1" }]);
    const twoUp: DHCPRelayConfig = { ...STORED, upstream_interfaces: ["eth0", "eth4"] };
    assert.deepEqual(save(twoUp, { upstreamInterfaces: ["eth4"] }), [
      { op: "delete_upstream_interface", value: "eth0" },
    ]);
  });

  it("emits the bulk delete for an emptied list", () => {
    assert.deepEqual(save(STORED, { servers: [], disabled: true }), [
      { op: "delete_servers" },
      { op: "set_disable" },
    ]);
  });

  it("switches listen/upstream to broadcast in one batch with bulk deletes", () => {
    assert.deepEqual(save(STORED, { listenInterfaces: [], upstreamInterfaces: [], interfaces: ["eth1"] }), [
      { op: "set_interface", value: "eth1" },
      { op: "delete_listen_interfaces" },
      { op: "delete_upstream_interfaces" },
    ]);
    const broadcast: DHCPRelayConfig = { ...EMPTY, configured: true, servers: ["192.0.2.1"], interfaces: ["eth1"] };
    assert.deepEqual(save(broadcast, { interfaces: [], listenInterfaces: ["eth1"], upstreamInterfaces: ["eth0"] }), [
      { op: "delete_interfaces" },
      { op: "set_listen_interface", value: "eth1" },
      { op: "set_upstream_interface", value: "eth0" },
    ]);
  });

  it("deletes relay-options when every option is cleared", () => {
    assert.deepEqual(save(STORED, { hopCount: "", maxSize: " ", relayAgentsPackets: "" }), [
      { op: "delete_relay_options" },
    ]);
  });

  it("deletes a single cleared option leaf and replaces a changed one", () => {
    assert.deepEqual(save(STORED, { hopCount: "", maxSize: "1400" }), [
      { op: "delete_hop_count" },
      { op: "set_max_size", value: "1400" },
    ]);
    assert.deepEqual(save(STORED, { relayAgentsPackets: "" }), [{ op: "delete_relay_agents_packets" }]);
    assert.deepEqual(save(STORED, { maxSize: "", relayAgentsPackets: "replace" }), [
      { op: "delete_max_size" },
      { op: "set_relay_agents_packets", value: "replace" },
    ]);
  });

  it("clears the last leaf with a leaf delete when no relay-options node is stored", () => {
    // The parse never reports leaves without the node; this pins the guard on `configured`.
    const unflagged: DHCPRelayConfig = {
      ...STORED,
      relay_options: { configured: false, hop_count: 5, max_size: null, relay_agents_packets: null },
    };
    assert.deepEqual(save(unflagged, { hopCount: "" }), [{ op: "delete_hop_count" }]);
  });

  it("leaves a bare stored relay-options node alone on an unchanged save", () => {
    const bare: DHCPRelayConfig = {
      ...STORED,
      relay_options: { configured: true, hop_count: null, max_size: null, relay_agents_packets: null },
    };
    assert.deepEqual(save(bare, {}), []);
    assert.deepEqual(save(bare, { hopCount: "3" }), [{ op: "set_hop_count", value: "3" }]);
  });

  it("toggles disable from the modal", () => {
    const off: DHCPRelayConfig = { ...STORED, disabled: true };
    assert.deepEqual(save(off, { disabled: false }), [{ op: "delete_disable" }]);
  });
});

describe("page toggles", () => {
  it("disables, enables and deletes the service", () => {
    assert.deepEqual(seen(dhcpRelayDisableOps(true)), [{ op: "set_disable" }]);
    assert.deepEqual(seen(dhcpRelayDisableOps(false)), [{ op: "delete_disable" }]);
    assert.deepEqual(seen(dhcpRelayDeleteOps()), [{ op: "delete_dhcp_relay" }]);
  });
});

describe("save check", () => {
  it("does not block an unchanged save", () => {
    assert.equal(problem(EMPTY, {}), null);
  });

  it("requires a server while not disabled", () => {
    assert.deepEqual(problem(EMPTY, { listenInterfaces: ["eth1"], upstreamInterfaces: ["eth0"] }), {
      key: "serverRequired",
      values: {},
    });
    assert.deepEqual(problem(STORED, { servers: [] }), { key: "serverRequired", values: {} });
    assert.equal(problem(STORED, { servers: [], disabled: true }), null);
  });

  it("allows a server with no interfaces", () => {
    assert.equal(problem(EMPTY, { servers: ["192.0.2.1"] }), null);
  });

  it("requires listen and upstream together", () => {
    assert.deepEqual(problem(STORED, { upstreamInterfaces: [] }), { key: "listenUpstreamPair", values: {} });
    assert.deepEqual(problem(STORED, { listenInterfaces: [] }), { key: "listenUpstreamPair", values: {} });
    assert.equal(problem(STORED, { listenInterfaces: [], disabled: true }), null);
  });

  it("keeps broadcast interfaces apart from listen/upstream", () => {
    assert.deepEqual(problem(STORED, { interfaces: ["eth5"] }), { key: "broadcastExclusive", values: {} });
    assert.equal(problem(STORED, { interfaces: ["eth5"], disabled: true }), null);
  });

  it("takes strict IPv4 servers only, even while disabled", () => {
    for (const addr of ["192.0.2.01", "256.0.0.1", "192.0.2", "192.0.2.1/32", "2001:db8::1"]) {
      assert.deepEqual(problem(STORED, { servers: [addr] }), { key: "serverInvalid", values: { addr } });
      assert.deepEqual(problem(STORED, { servers: [addr], disabled: true }), {
        key: "serverInvalid",
        values: { addr },
      });
    }
  });

  it("rejects a duplicate server after trimming", () => {
    assert.deepEqual(problem(STORED, { servers: ["192.0.2.1", " 192.0.2.1 "] }), {
      key: "serverDuplicate",
      values: { addr: "192.0.2.1" },
    });
  });

  it("checks the option ranges from capabilities, digits only", () => {
    const hop = { key: "hopCountRange", values: { min: 1, max: 255 } };
    const size = { key: "maxSizeRange", values: { min: 64, max: 1400 } };
    assert.deepEqual(problem(STORED, { hopCount: "0" }), hop);
    assert.deepEqual(problem(STORED, { hopCount: "256" }), hop);
    assert.deepEqual(problem(STORED, { hopCount: "1e1" }), hop);
    assert.deepEqual(problem(STORED, { hopCount: "2.5" }), hop);
    assert.equal(problem(STORED, { hopCount: "255" }), null);
    assert.deepEqual(problem(STORED, { maxSize: "63" }), size);
    assert.deepEqual(problem(STORED, { maxSize: "1401" }), size);
    assert.equal(problem(STORED, { maxSize: "64" }), null);
  });

  it("takes each option at both bounds and refuses a sign, exponent, fraction or 11 digits", () => {
    const hop = { key: "hopCountRange", values: { min: 1, max: 255 } };
    const size = { key: "maxSizeRange", values: { min: 64, max: 1400 } };
    for (const typed of ["", "1", "255", " 9 ", "009"]) {
      assert.equal(problem(STORED, { hopCount: typed }), null, typed);
    }
    for (const typed of ["0", "256", "-9", "+9", "1e1", "64e", "9.0", "00000000009"]) {
      assert.deepEqual(problem(STORED, { hopCount: typed }), hop, typed);
    }
    for (const typed of ["", "64", "1400", " 1001 "]) {
      assert.equal(problem(STORED, { maxSize: typed }), null, typed);
    }
    for (const typed of ["63", "1401", "-1001", "1e3", "64e", "1001.5", "00000001001"]) {
      assert.deepEqual(problem(STORED, { maxSize: typed }), size, typed);
    }
  });
});

type Post = (path: string, body?: unknown) => Promise<unknown>;

function stubPost(result: unknown): { calls: [string, unknown][]; restore: () => void } {
  const calls: [string, unknown][] = [];
  const client = apiClient as unknown as { post: Post };
  const original = client.post;
  client.post = async (path: string, body?: unknown) => {
    calls.push([path, body]);
    return result;
  };
  return { calls, restore: () => (client.post = original) };
}

describe("server typed into the add box but not added", () => {
  const typed = (original: DHCPRelayConfig, patch: Partial<DHCPRelayDraft>, text: string) =>
    dhcpRelayTypedCheck(original, draft(original, patch), text, CAPS);

  it("is saved, trimmed, and counts as the required server", () => {
    const check = typed(EMPTY, { listenInterfaces: ["eth1"], upstreamInterfaces: ["eth0"] }, " 192.0.2.9 ");
    assert.deepEqual(check.submitted.servers, ["192.0.2.9"]);
    assert.equal(check.onSave, null);
    assert.equal(check.shown, null);
    assert.deepEqual(
      seen(dhcpRelaySaveOps(EMPTY, normalizeDhcpRelayDraft(check.submitted))).filter((op) => op.op === "set_server"),
      [{ op: "set_server", value: "192.0.2.9" }],
    );
  });

  it("shows its invalid address only on Save", () => {
    const check = typed(STORED, {}, "192.");
    assert.deepEqual(check.onSave, { key: "serverInvalid", values: { addr: "192." } });
    assert.equal(check.shown, null);
  });

  it("still shows the other problems while typing", () => {
    assert.deepEqual(typed(STORED, { servers: ["192.0.2.1", "bad"] }, "192.").shown, {
      key: "serverInvalid",
      values: { addr: "bad" },
    });
    assert.deepEqual(typed(STORED, { upstreamInterfaces: [] }, "192.0.2.9").shown, {
      key: "listenUpstreamPair",
      values: {},
    });
    assert.deepEqual(typed(STORED, { servers: [] }, "").shown, { key: "serverRequired", values: {} });
    // An emptied list whose add box holds unfinished text is not reported as missing a server,
    // and the checks after that one still run.
    assert.equal(typed(STORED, { servers: [] }, "192.").shown, null);
    assert.deepEqual(typed(EMPTY, { listenInterfaces: ["eth1"] }, "192.").shown, { key: "listenUpstreamPair", values: {} });
    assert.deepEqual(
      typed(EMPTY, { listenInterfaces: ["eth1"], upstreamInterfaces: ["eth0"], interfaces: ["eth2"] }, "192.").shown,
      { key: "broadcastExclusive", values: {} },
    );
    // Text equal to a listed server adds nothing, so that server keeps its own check.
    assert.deepEqual(typed(STORED, { servers: ["192.0.2.1", "bad"] }, "bad").shown, {
      key: "serverInvalid",
      values: { addr: "bad" },
    });
  });
});

describe("client", () => {
  it("posts the save, toggle and delete ops and skips an empty batch", async () => {
    const stub = stubPost({ success: true });
    try {
      await dhcpRelayService.updateConfig(STORED, normalizeDhcpRelayDraft(draft(STORED, { servers: ["192.0.2.2"] })));
      await dhcpRelayService.setDisabled(true);
      await dhcpRelayService.deleteRelay();
      assert.deepEqual(stub.calls, [
        ["/vyos/dhcp-relay/batch", { operations: [{ op: "delete_server", value: "192.0.2.1" }] }],
        ["/vyos/dhcp-relay/batch", { operations: [{ op: "set_disable" }] }],
        ["/vyos/dhcp-relay/batch", { operations: [{ op: "delete_dhcp_relay" }] }],
      ]);
      assert.deepEqual(await dhcpRelayService.updateConfig(STORED, normalizeDhcpRelayDraft(dhcpRelayDraft(STORED))), {
        success: true,
      });
      assert.equal(stub.calls.length, 3);
    } finally {
      stub.restore();
    }
  });

  it("throws an ApiError with the device text on a rejected commit", async () => {
    const stub = stubPost({ success: false, error: "Commit failed" });
    try {
      await assert.rejects(dhcpRelayService.deleteRelay(), (err: unknown) => {
        assert.ok(!(err instanceof Error));
        assert.deepEqual(err, { message: "Commit failed", status: 200, details: { detail: "Commit failed" } });
        return true;
      });
    } finally {
      stub.restore();
    }
  });
});

// Runs last: top-level suites run in file order.
describe("op coverage", () => {
  it("emits every builder op from some save, toggle or delete path above", () => {
    const missing = ALL_OPS.filter((op) => !emitted.has(op));
    const unknown = [...emitted].filter((op) => !ALL_OPS.includes(op));
    assert.deepEqual({ missing, unknown }, { missing: [], unknown: [] });
  });
});
