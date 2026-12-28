import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  dhcpv6RelayDeleteOps,
  dhcpv6RelayDisableOps,
  dhcpv6RelayDraft,
  dhcpv6RelayProblem,
  dhcpv6RelaySaveOps,
  dhcpv6RelayTypedCheck,
  normalizeDhcpv6RelayDraft,
  type DHCPv6RelayDraft,
} from "./dhcpv6-relay-save-ops";
import {
  dhcpv6RelayService,
  type BatchOperation,
  type DHCPv6RelayCapabilities,
  type DHCPv6RelayConfig,
} from "./dhcpv6-relay";
import { apiClient } from "./client";

const FLAG = { supported: true, description: "" };
const CAPS: Pick<DHCPv6RelayCapabilities, "features"> = {
  features: {
    dhcpv6_relay: FLAG,
    disable: FLAG,
    max_hop_count: { ...FLAG, range: { min: 1, max: 255 }, default: 10 },
    use_interface_id_option: FLAG,
    listen_interface: FLAG,
    listen_interface_address: FLAG,
    upstream_interface: FLAG,
    upstream_interface_address: FLAG,
  },
};

/** Every op the backend builder takes (brief op list). */
const ALL_OPS = [
  "set_disable",
  "delete_disable",
  "delete_dhcpv6_relay",
  "set_use_interface_id_option",
  "delete_use_interface_id_option",
  "set_max_hop_count",
  "delete_max_hop_count",
  "set_listen_interface",
  "delete_listen_interface",
  "delete_listen_interfaces",
  "set_listen_interface_address",
  "delete_listen_interface_address",
  "set_upstream_interface",
  "delete_upstream_interface",
  "delete_upstream_interfaces",
  "set_upstream_interface_address",
  "delete_upstream_interface_address",
  "delete_upstream_interface_addresses",
];

const emitted = new Set<string>();
function seen(ops: BatchOperation[]): BatchOperation[] {
  for (const op of ops) emitted.add(op.op);
  return ops;
}

const EMPTY: DHCPv6RelayConfig = {
  configured: false,
  disabled: false,
  max_hop_count: null,
  use_interface_id_option: false,
  listen_interfaces: [],
  upstream_interfaces: [],
};

const STORED: DHCPv6RelayConfig = {
  configured: true,
  disabled: false,
  max_hop_count: 5,
  use_interface_id_option: true,
  listen_interfaces: [
    { interface: "eth1", address: "2001:db8:1::1" },
    { interface: "eth2", address: null },
  ],
  upstream_interfaces: [
    { interface: "eth0", addresses: ["2001:db8::10", "2001:db8::11"] },
    { interface: "eth3", addresses: ["2001:db8:3::1"] },
  ],
};

function draft(original: DHCPv6RelayConfig, patch: Partial<DHCPv6RelayDraft>): DHCPv6RelayDraft {
  return { ...dhcpv6RelayDraft(original), ...patch };
}

function save(original: DHCPv6RelayConfig, patch: Partial<DHCPv6RelayDraft>): BatchOperation[] {
  return seen(dhcpv6RelaySaveOps(original, normalizeDhcpv6RelayDraft(draft(original, patch))));
}

function problem(original: DHCPv6RelayConfig, patch: Partial<DHCPv6RelayDraft>) {
  return dhcpv6RelayProblem(original, draft(original, patch), CAPS);
}

const storedUpstream = () => dhcpv6RelayDraft(STORED).upstream;
const storedListen = () => dhcpv6RelayDraft(STORED).listen;

describe("save", () => {
  it("emits nothing for an untouched save", () => {
    assert.deepEqual(save(STORED, {}), []);
    assert.deepEqual(save(EMPTY, {}), []);
  });

  it("creates the service from empty with only sets", () => {
    assert.deepEqual(
      save(EMPTY, {
        listen: [{ interface: "eth1", address: " 2001:db8:1::1 " }],
        upstream: [{ interface: "eth0", addresses: ["2001:db8::10"] }],
        maxHopCount: "4",
        useInterfaceIdOption: true,
      }),
      [
        { op: "set_listen_interface", value: "eth1" },
        { op: "set_listen_interface_address", value: "eth1,2001:db8:1::1" },
        { op: "set_upstream_interface", value: "eth0" },
        { op: "set_upstream_interface_address", value: "eth0,2001:db8::10" },
        { op: "set_max_hop_count", value: "4" },
        { op: "set_use_interface_id_option" },
      ],
    );
  });

  it("replaces and clears a listen address, adds and removes listen interfaces", () => {
    assert.deepEqual(
      save(STORED, {
        listen: [
          { interface: "eth1", address: "2001:db8:1::2" },
          { interface: "eth4", address: "" },
        ],
      }),
      [
        { op: "delete_listen_interface", value: "eth2" },
        { op: "set_listen_interface_address", value: "eth1,2001:db8:1::2" },
        { op: "set_listen_interface", value: "eth4" },
      ],
    );
    assert.deepEqual(save(STORED, { listen: [{ interface: "eth1", address: "" }, storedListen()[1]] }), [
      { op: "delete_listen_interface_address", value: "eth1" },
    ]);
  });

  it("adds and removes upstream addresses; the last one goes with the bulk delete", () => {
    const [eth0, eth3] = storedUpstream();
    assert.deepEqual(
      save(STORED, { upstream: [{ ...eth0, addresses: ["2001:db8::11", "2001:db8::12"] }, eth3] }),
      [
        { op: "delete_upstream_interface_address", value: "eth0,2001:db8::10" },
        { op: "set_upstream_interface_address", value: "eth0,2001:db8::12" },
      ],
    );
    assert.deepEqual(save(STORED, { disabled: true, upstream: [eth0, { ...eth3, addresses: [] }] }), [
      { op: "delete_upstream_interface_addresses", value: "eth3" },
      { op: "set_disable" },
    ]);
  });

  it("removes one upstream interface, or all with the bulk delete", () => {
    const [eth0] = storedUpstream();
    assert.deepEqual(save(STORED, { upstream: [eth0] }), [{ op: "delete_upstream_interface", value: "eth3" }]);
    assert.deepEqual(save(STORED, { upstream: [], listen: [], disabled: true }), [
      { op: "delete_listen_interfaces" },
      { op: "delete_upstream_interfaces" },
      { op: "set_disable" },
    ]);
  });

  it("treats padded or uppercase IPv6 spellings of a stored address as unchanged", () => {
    const [eth0, eth3] = storedUpstream();
    assert.deepEqual(
      save(STORED, {
        listen: [{ interface: "eth1", address: " 2001:DB8:1:0::1 " }, storedListen()[1]],
        upstream: [{ ...eth0, addresses: ["2001:0DB8::10", " 2001:db8:0::11 "] }, eth3],
      }),
      [],
    );
  });

  it("clears the hop count and the interface-id option", () => {
    assert.deepEqual(save(STORED, { maxHopCount: " ", useInterfaceIdOption: false }), [
      { op: "delete_max_hop_count" },
      { op: "delete_use_interface_id_option" },
    ]);
  });

  it("toggles disable from the modal", () => {
    assert.deepEqual(save({ ...STORED, disabled: true }, { disabled: false }), [{ op: "delete_disable" }]);
  });
});

describe("page toggles", () => {
  it("disables, enables and deletes the service", () => {
    assert.deepEqual(seen(dhcpv6RelayDisableOps(true)), [{ op: "set_disable" }]);
    assert.deepEqual(seen(dhcpv6RelayDisableOps(false)), [{ op: "delete_disable" }]);
    assert.deepEqual(seen(dhcpv6RelayDeleteOps()), [{ op: "delete_dhcpv6_relay" }]);
  });
});

describe("save check", () => {
  it("does not block an unchanged save", () => {
    assert.equal(problem(EMPTY, {}), null);
  });

  it("requires an upstream interface, each with an address, and a listen interface", () => {
    const [eth0, eth3] = storedUpstream();
    assert.deepEqual(problem(STORED, { upstream: [] }), { key: "upstreamRequired", values: {} });
    assert.deepEqual(problem(STORED, { upstream: [eth0, { ...eth3, addresses: [] }] }), {
      key: "upstreamAddressRequired",
      values: { iface: "eth3" },
    });
    assert.deepEqual(problem(STORED, { listen: [] }), { key: "listenRequired", values: {} });
    assert.equal(problem(STORED, { upstream: [], listen: [], disabled: true }), null);
    assert.equal(problem(EMPTY, { disabled: true }), null);
  });

  it("allows removing one of several upstream addresses", () => {
    const [eth0, eth3] = storedUpstream();
    assert.equal(problem(STORED, { upstream: [{ ...eth0, addresses: ["2001:db8::10"] }, eth3] }), null);
  });

  it("takes plain IPv6 addresses only, even while disabled", () => {
    const [eth0, eth3] = storedUpstream();
    for (const addr of ["2001:db8::1/64", "fe80::1%eth0", "192.0.2.1", "2001:db8::g"]) {
      assert.deepEqual(problem(STORED, { listen: [{ interface: "eth1", address: addr }] }), {
        key: "listenInvalid",
        values: { iface: "eth1", addr },
      });
      assert.deepEqual(problem(STORED, { disabled: true, upstream: [eth0, { ...eth3, addresses: [addr] }] }), {
        key: "upstreamInvalid",
        values: { iface: "eth3", addr },
      });
    }
  });

  it("rejects a duplicate upstream address in any spelling", () => {
    const [eth0, eth3] = storedUpstream();
    assert.deepEqual(problem(STORED, { upstream: [{ ...eth0, addresses: ["2001:db8::10", "2001:DB8:0::10"] }, eth3] }), {
      key: "duplicateAddress",
      values: { iface: "eth0", addr: "2001:DB8:0::10" },
    });
  });

  it("checks the hop count range from capabilities, digits only", () => {
    const range = { key: "hopCountRange", values: { min: 1, max: 255 } };
    assert.deepEqual(problem(STORED, { maxHopCount: "0" }), range);
    assert.deepEqual(problem(STORED, { maxHopCount: "256" }), range);
    assert.deepEqual(problem(STORED, { maxHopCount: "1e1" }), range);
    assert.equal(problem(STORED, { maxHopCount: "255" }), null);
  });

  it("takes the hop count at both bounds and refuses a sign, exponent, fraction or 11 digits", () => {
    const range = { key: "hopCountRange", values: { min: 1, max: 255 } };
    for (const typed of ["", "1", "255", " 10 ", "010"]) {
      assert.equal(problem(STORED, { maxHopCount: typed }), null, typed);
    }
    for (const typed of ["0", "256", "-10", "+10", "1e1", "64e", "10.5", "00000000010"]) {
      assert.deepEqual(problem(STORED, { maxHopCount: typed }), range, typed);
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

describe("upstream address typed into a row's add box but not added", () => {
  const typed = (original: DHCPv6RelayConfig, patch: Partial<DHCPv6RelayDraft>, text: Record<string, string>) =>
    dhcpv6RelayTypedCheck(original, draft(original, patch), text, CAPS);

  it("is saved, trimmed, and counts as the row's required address", () => {
    const check = typed(
      EMPTY,
      { listen: [{ interface: "eth1", address: "" }], upstream: [{ interface: "eth0", addresses: [] }] },
      { eth0: " 2001:db8::9 ", eth5: "2001:db8::5" },
    );
    assert.deepEqual(check.submitted.upstream, [{ interface: "eth0", addresses: ["2001:db8::9"] }]);
    assert.equal(check.onSave, null);
    assert.equal(check.shown, null);
  });

  it("shows its invalid address only on Save and ignores a listed address in another spelling", () => {
    const invalid = typed(STORED, {}, { eth0: "2001:db8:" });
    assert.deepEqual(invalid.onSave, { key: "upstreamInvalid", values: { iface: "eth0", addr: "2001:db8:" } });
    assert.equal(invalid.shown, null);
    const duplicate = typed(STORED, { maxHopCount: "6" }, { eth0: "2001:db8:0::10" });
    assert.deepEqual(duplicate.submitted.upstream, draft(STORED, {}).upstream);
    assert.equal(duplicate.onSave, null);
    assert.equal(duplicate.shown, null);
  });

  it("still shows the other problems while typing", () => {
    const [eth0, eth3] = storedUpstream();
    // A stored problem stays shown while another row's text is unfinished.
    assert.deepEqual(typed(STORED, { listen: [{ interface: "eth1", address: "bad" }] }, { eth0: "2001:db8:" }).shown, {
      key: "listenInvalid",
      values: { iface: "eth1", addr: "bad" },
    });
    // An empty row whose add box holds text is not reported as missing its address,
    // and the rows and checks after it still run, in any row order.
    assert.equal(typed(STORED, { upstream: [eth0, { ...eth3, addresses: [] }] }, { eth3: "2001:db8:" }).shown, null);
    const bareEth0 = { ...eth0, addresses: [] };
    const bareEth3 = { ...eth3, addresses: [] };
    for (const upstream of [[bareEth0, bareEth3], [bareEth3, bareEth0]]) {
      assert.deepEqual(typed(STORED, { upstream }, { eth0: "2001:db8:" }).shown, {
        key: "upstreamAddressRequired",
        values: { iface: "eth3" },
      });
    }
    assert.deepEqual(typed(STORED, { upstream: [bareEth0, eth3], listen: [] }, { eth0: "2001:db8:" }).shown, {
      key: "listenRequired",
      values: {},
    });
    // Text equal to an address already in its row adds nothing, so that address keeps its own check.
    assert.deepEqual(typed(STORED, { upstream: [{ ...eth0, addresses: ["bad"] }, eth3] }, { eth0: "bad" }).shown, {
      key: "upstreamInvalid",
      values: { iface: "eth0", addr: "bad" },
    });
    assert.deepEqual(typed(STORED, { upstream: [eth0, { ...eth3, addresses: [] }] }, {}).shown, {
      key: "upstreamAddressRequired",
      values: { iface: "eth3" },
    });
    assert.deepEqual(typed(STORED, { listen: [] }, { eth0: "2001:db8::12" }).shown, { key: "listenRequired", values: {} });
  });
});

describe("client", () => {
  it("posts the save, toggle and delete ops and skips an empty batch", async () => {
    const stub = stubPost({ success: true });
    try {
      await dhcpv6RelayService.updateConfig(
        STORED,
        normalizeDhcpv6RelayDraft(draft(STORED, { useInterfaceIdOption: false })),
      );
      await dhcpv6RelayService.setDisabled(false);
      await dhcpv6RelayService.deleteRelay();
      assert.deepEqual(stub.calls, [
        ["/vyos/dhcpv6-relay/batch", { operations: [{ op: "delete_use_interface_id_option" }] }],
        ["/vyos/dhcpv6-relay/batch", { operations: [{ op: "delete_disable" }] }],
        ["/vyos/dhcpv6-relay/batch", { operations: [{ op: "delete_dhcpv6_relay" }] }],
      ]);
      await dhcpv6RelayService.updateConfig(STORED, normalizeDhcpv6RelayDraft(dhcpv6RelayDraft(STORED)));
      assert.equal(stub.calls.length, 3);
    } finally {
      stub.restore();
    }
  });

  it("throws an ApiError with the device text on a rejected commit", async () => {
    const stub = stubPost({ success: false, error: null });
    try {
      await assert.rejects(dhcpv6RelayService.setDisabled(true), (err: unknown) => {
        assert.ok(!(err instanceof Error));
        assert.deepEqual(err, { message: "", status: 200, details: { detail: "" } });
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
