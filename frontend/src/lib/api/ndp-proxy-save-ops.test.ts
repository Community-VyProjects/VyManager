import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  interfaceDraft,
  interfaceDeleteGroups,
  interfaceProblem,
  interfaceSaveGroups,
  ndpProxyDeleteGroups,
  normalizeInterfaceDraft,
  prefixDraft,
  prefixProblem,
  routeRefreshGroups,
  routeRefreshProblem,
  withPrefixMode,
  type InterfaceDraft,
} from "./ndp-proxy-save-ops";
import { ndpProxyService, type NdpProxyBatchGroup, type NdpProxyConfig, type NdpProxyInterface } from "./ndp-proxy";
import { apiClient } from "./client";
import { parseWhole } from "../validators/number-range";

const RANGES = {
  timeout: { min: 500, max: 120000 },
  ttl: { min: 10000, max: 120000 },
};
const ROUTE_REFRESH = { min: 10000, max: 120000 };

const STORED: NdpProxyInterface = {
  name: "eth0",
  disabled: false,
  enable_router_bit: true,
  timeout: 800,
  ttl: null,
  prefixes: [
    { prefix: "2001:db8::/64", disabled: false, mode: "interface", interface: "eth1" },
    { prefix: "2001:db8:1::/64", disabled: true, mode: null, interface: null },
    { prefix: "2001:db8:2::1", disabled: false, mode: "static", interface: null },
  ],
};

function draft(patch: Partial<InterfaceDraft> = {}): InterfaceDraft {
  return { ...interfaceDraft(STORED), ...patch };
}

function edit(patch: Partial<InterfaceDraft>): NdpProxyBatchGroup[] {
  return interfaceSaveGroups(STORED, normalizeInterfaceDraft(draft(patch)));
}

describe("numbers", () => {
  it("parses whole numbers only", () => {
    assert.equal(parseWhole(""), null);
    assert.equal(parseWhole("  "), null);
    assert.equal(parseWhole(" 800 "), 800);
    assert.ok(Number.isNaN(parseWhole("800ms") as number));
    assert.ok(Number.isNaN(parseWhole("1e3") as number));
    assert.ok(Number.isNaN(parseWhole("-1") as number));
  });

  it("checks route-refresh against the capability range; blank is the default", () => {
    assert.equal(routeRefreshProblem("", ROUTE_REFRESH), null);
    assert.equal(routeRefreshProblem("10000", ROUTE_REFRESH), null);
    assert.deepEqual(routeRefreshProblem("9999", ROUTE_REFRESH), { problem: "outOfRange", params: ROUTE_REFRESH });
    assert.deepEqual(routeRefreshProblem("120001", ROUTE_REFRESH), { problem: "outOfRange", params: ROUTE_REFRESH });
    assert.deepEqual(routeRefreshProblem("2e4", ROUTE_REFRESH), { problem: "outOfRange", params: ROUTE_REFRESH });
  });

  it("takes route-refresh at both bounds and refuses everything that is not a plain number inside them", () => {
    for (const typed of ["", "  ", "10000", "120000", " 20000 ", "020000", "00000020000"]) {
      assert.equal(routeRefreshProblem(typed, ROUTE_REFRESH), null, typed);
    }
    for (const typed of ["9999", "120001", "-20000", "+20000", "2e4", "20000.5", "00000120001", "2 0000"]) {
      assert.deepEqual(routeRefreshProblem(typed, ROUTE_REFRESH), { problem: "outOfRange", params: ROUTE_REFRESH }, typed);
    }
  });
});

describe("global", () => {
  it("sets, replaces and clears route-refresh", () => {
    assert.deepEqual(routeRefreshGroups(null, 20000), [
      { interface: null, prefix: null, operations: [{ op: "set_route_refresh", value: "20000" }] },
    ]);
    assert.deepEqual(routeRefreshGroups(20000, 30000), [
      { interface: null, prefix: null, operations: [{ op: "set_route_refresh", value: "30000" }] },
    ]);
    assert.deepEqual(routeRefreshGroups(20000, null), [
      { interface: null, prefix: null, operations: [{ op: "delete_route_refresh" }] },
    ]);
    assert.deepEqual(routeRefreshGroups(20000, 20000), []);
  });

  it("deletes the service through its root", () => {
    assert.deepEqual(ndpProxyDeleteGroups(), [
      { interface: null, prefix: null, operations: [{ op: "delete_ndp_proxy" }] },
    ]);
  });
});

describe("interface checks", () => {
  it("requires a new, unconfigured interface", () => {
    assert.deepEqual(interfaceProblem(draft({ name: " " }), [], RANGES), { problem: "interfaceRequired", params: {} });
    assert.deepEqual(interfaceProblem(draft({ name: " eth0 " }), ["eth0"], RANGES), { problem: "interfaceExists", params: { name: "eth0" } });
    assert.equal(interfaceProblem(draft(), null, RANGES), null);
  });

  it("checks timeout and ttl against the capability ranges", () => {
    assert.deepEqual(interfaceProblem(draft({ timeout: "499" }), null, RANGES), { problem: "timeoutRange", params: RANGES.timeout });
    assert.deepEqual(interfaceProblem(draft({ timeout: "800x" }), null, RANGES), { problem: "timeoutRange", params: RANGES.timeout });
    assert.deepEqual(interfaceProblem(draft({ ttl: "9999" }), null, RANGES), { problem: "ttlRange", params: RANGES.ttl });
    assert.equal(interfaceProblem(draft({ timeout: " 500 ", ttl: "120000" }), null, RANGES), null);
  });

  it("takes timeout and ttl at both bounds and refuses a sign, exponent or fraction", () => {
    for (const typed of ["", "500", "120000", " 800 ", "00000000800"]) {
      assert.equal(interfaceProblem(draft({ timeout: typed }), null, RANGES), null, typed);
    }
    for (const typed of ["499", "120001", "-800", "+800", "1e3", "800.5", "00000120001"]) {
      assert.deepEqual(
        interfaceProblem(draft({ timeout: typed }), null, RANGES),
        { problem: "timeoutRange", params: RANGES.timeout },
        typed,
      );
    }
    for (const typed of ["", "10000", "120000", " 20000 ", "00000020000"]) {
      assert.equal(interfaceProblem(draft({ ttl: typed }), null, RANGES), null, typed);
    }
    for (const typed of ["9999", "120001", "-20000", "2e4", "20000.5", "00000120001"]) {
      assert.deepEqual(interfaceProblem(draft({ ttl: typed }), null, RANGES), { problem: "ttlRange", params: RANGES.ttl }, typed);
    }
  });

  it("keeps a stored mode the screen does not know, and defaults to static", () => {
    const stored = { prefix: "2001:db8::/64", disabled: false, mode: "other", interface: null };
    assert.equal(prefixDraft(stored).mode, "other");
    assert.equal(prefixDraft({ ...stored, mode: null }).mode, "static");
  });

  it("checks prefix rows: address or prefix, unique after trim, forwarding interface in interface mode", () => {
    const row = prefixDraft(null);
    assert.deepEqual(prefixProblem({ ...row, prefix: " " }, []), { problem: "prefixRequired", params: {} });
    assert.deepEqual(prefixProblem({ ...row, prefix: "2001:db8::/129" }, []), { problem: "prefixInvalid", params: {} });
    assert.deepEqual(prefixProblem({ ...row, prefix: "10.0.0.0/8" }, []), { problem: "prefixInvalid", params: {} });
    // Lab `ipv6-prefix` / `ipv6-address`: no host bits, no zone, no dotted tail.
    for (const bad of ["2001:db8::1/64", "fe80::1%eth0", "::ffff:10.0.0.1"]) {
      assert.deepEqual(prefixProblem({ ...row, prefix: bad }, []), { problem: "prefixInvalid", params: {} }, bad);
    }
    assert.deepEqual(prefixProblem({ ...row, prefix: "2001:DB8::/64" }, ["2001:db8:0::/64"]), { problem: "prefixDuplicate", params: { prefix: "2001:DB8::/64" } });
    assert.equal(prefixProblem({ ...row, prefix: "2001:db8::1" }, []), null);
    assert.deepEqual(prefixProblem({ ...row, prefix: " 2001:db8::/64 " }, ["2001:db8::/64"]), { problem: "prefixDuplicate", params: { prefix: "2001:db8::/64" } });
    assert.deepEqual(prefixProblem({ ...row, prefix: "2001:db8::/64", mode: "interface", interface: " " }, []), { problem: "fwdInterfaceRequired", params: { prefix: "2001:db8::/64" } });
  });
});

describe("interface create", () => {
  it("sets the interface, its leaves and every prefix; a static mode is the default and not sent", () => {
    const created = normalizeInterfaceDraft({
      name: " eth2 ",
      disabled: true,
      enableRouterBit: false,
      timeout: " 600 ",
      ttl: "",
      prefixes: [
        { prefix: " 2001:db8:9::/64 ", disabled: false, mode: "static", interface: "" },
        { prefix: "2001:db8:a::/64", disabled: true, mode: "interface", interface: " eth3 " },
      ],
    });
    assert.deepEqual(interfaceSaveGroups(null, created), [
      {
        interface: "eth2",
        prefix: null,
        operations: [
          { op: "set_interface" },
          { op: "set_interface_disable" },
          { op: "set_interface_timeout", value: "600" },
        ],
      },
      { interface: "eth2", prefix: "2001:db8:9::/64", operations: [{ op: "set_prefix" }] },
      {
        interface: "eth2",
        prefix: "2001:db8:a::/64",
        operations: [
          { op: "set_prefix" },
          { op: "set_prefix_disable" },
          { op: "set_prefix_mode", value: "interface" },
          { op: "set_prefix_interface", value: "eth3" },
        ],
      },
    ]);
  });
});

describe("interface edit", () => {
  it("emits nothing for an untouched save, a loaded explicit static mode included", () => {
    assert.deepEqual(edit({}), []);
  });

  it("emits only the changed leaves and clears with deletes", () => {
    assert.deepEqual(edit({ enableRouterBit: false, timeout: "", ttl: "20000", disabled: true }), [
      {
        interface: "eth0",
        prefix: null,
        operations: [
          { op: "set_interface_disable" },
          { op: "delete_interface_enable_router_bit" },
          { op: "delete_interface_timeout" },
          { op: "set_interface_ttl", value: "20000" },
        ],
      },
    ]);
  });

  it("moves a prefix off interface mode and deletes its forwarding interface in the same batch", () => {
    const prefixes = interfaceDraft(STORED).prefixes.map((p) =>
      p.prefix === "2001:db8::/64" ? withPrefixMode(p, "auto") : p
    );
    assert.deepEqual(edit({ prefixes }), [
      {
        interface: "eth0",
        prefix: "2001:db8::/64",
        operations: [
          { op: "set_prefix_mode", value: "auto" },
          { op: "delete_prefix_interface" },
        ],
      },
    ]);
    const toStatic = interfaceDraft(STORED).prefixes.map((p) =>
      p.prefix === "2001:db8::/64" ? withPrefixMode(p, "static") : p
    );
    assert.deepEqual(edit({ prefixes: toStatic })[0].operations, [
      { op: "delete_prefix_mode" },
      { op: "delete_prefix_interface" },
    ]);
  });

  it("keeps a forwarding interface stored under a non-interface mode when the row is untouched", () => {
    const stored: NdpProxyInterface = {
      ...STORED,
      prefixes: [{ prefix: "2001:db8:7::/64", disabled: false, mode: "auto", interface: "eth1" }],
    };
    const draftOf = interfaceDraft(stored);
    assert.deepEqual(interfaceSaveGroups(stored, normalizeInterfaceDraft(draftOf)), []);
    assert.deepEqual(interfaceSaveGroups(stored, normalizeInterfaceDraft({ ...draftOf, disabled: true })), [
      { interface: "eth0", prefix: null, operations: [{ op: "set_interface_disable" }] },
    ]);
    assert.deepEqual(withPrefixMode(draftOf.prefixes[0], "interface").interface, "eth1");
    const toStatic = { ...draftOf, prefixes: [withPrefixMode(draftOf.prefixes[0], "static")] };
    assert.deepEqual(interfaceSaveGroups(stored, normalizeInterfaceDraft(toStatic)), [
      { interface: "eth0", prefix: "2001:db8:7::/64", operations: [{ op: "delete_prefix_mode" }] },
    ]);
  });

  it("deletes removed prefixes by id and keeps the others untouched", () => {
    const prefixes = interfaceDraft(STORED).prefixes.filter((p) => p.prefix !== "2001:db8:1::/64");
    prefixes.push({ prefix: "2001:db8:5::/64", disabled: false, mode: "auto", interface: "" });
    assert.deepEqual(edit({ prefixes }), [
      { interface: "eth0", prefix: "2001:db8:1::/64", operations: [{ op: "delete_prefix" }] },
      {
        interface: "eth0",
        prefix: "2001:db8:5::/64",
        operations: [{ op: "set_prefix" }, { op: "set_prefix_mode", value: "auto" }],
      },
    ]);
  });

  it("re-enables a disabled prefix", () => {
    const prefixes = interfaceDraft(STORED).prefixes.map((p) =>
      p.prefix === "2001:db8:1::/64" ? { ...p, disabled: false } : p
    );
    assert.deepEqual(edit({ prefixes }), [
      { interface: "eth0", prefix: "2001:db8:1::/64", operations: [{ op: "delete_prefix_disable" }] },
    ]);
  });

  it("deletes one interface", () => {
    assert.deepEqual(interfaceDeleteGroups("eth0"), [
      { interface: "eth0", prefix: null, operations: [{ op: "delete_interface" }] },
    ]);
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

const CONFIG: NdpProxyConfig = { configured: true, route_refresh: 20000, interfaces: [STORED] };

describe("client", () => {
  it("posts the groups and skips an empty batch", async () => {
    const stub = stubPost({ success: true });
    try {
      await ndpProxyService.saveInterface(STORED, normalizeInterfaceDraft(draft({ timeout: " " })));
      await ndpProxyService.setRouteRefresh(CONFIG, null);
      await ndpProxyService.deleteInterface("eth0");
      await ndpProxyService.deleteService();
      assert.deepEqual(stub.calls, [
        ["/vyos/ndp-proxy/batch", { groups: [{ interface: "eth0", prefix: null, operations: [{ op: "delete_interface_timeout" }] }] }],
        ["/vyos/ndp-proxy/batch", { groups: [{ interface: null, prefix: null, operations: [{ op: "delete_route_refresh" }] }] }],
        ["/vyos/ndp-proxy/batch", { groups: [{ interface: "eth0", prefix: null, operations: [{ op: "delete_interface" }] }] }],
        ["/vyos/ndp-proxy/batch", { groups: [{ interface: null, prefix: null, operations: [{ op: "delete_ndp_proxy" }] }] }],
      ]);
      assert.deepEqual(await ndpProxyService.saveInterface(STORED, normalizeInterfaceDraft(draft())), { success: true });
      assert.deepEqual(await ndpProxyService.setRouteRefresh(CONFIG, 20000), { success: true });
      assert.equal(stub.calls.length, 4);
    } finally {
      stub.restore();
    }
  });

  it("throws an ApiError with the device text on a rejected commit", async () => {
    const stub = stubPost({ success: false, error: "Commit failed" });
    try {
      await assert.rejects(ndpProxyService.deleteService(), (err: unknown) => {
        assert.ok(!(err instanceof Error));
        assert.deepEqual(err, { message: "Commit failed", status: 200, details: { detail: "Commit failed" } });
        return true;
      });
    } finally {
      stub.restore();
    }
    const empty = stubPost({ success: false, error: null });
    try {
      await assert.rejects(ndpProxyService.deleteInterface("eth0"), (err: unknown) => {
        assert.deepEqual(err, { message: "", status: 200, details: { detail: "" } });
        return true;
      });
    } finally {
      empty.restore();
    }
  });
});
