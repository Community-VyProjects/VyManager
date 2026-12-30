import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  NO_DRAFTS,
  l2tpv3CreateOps,
  l2tpv3Default,
  l2tpv3DeleteOps,
  l2tpv3Form,
  l2tpv3Problem,
  l2tpv3UpdateOps,
  l2tpv3Values,
  withDrafts,
  type L2TPv3Form,
  type L2TPv3ProblemKey,
  type L2TPv3SaveContext,
} from "./l2tpv3-save-ops";
import { DESCRIPTION_MAX_BYTES, isDescriptionProblem } from "../validators/description";
import { isMirrorProblem } from "../mirror-redirect";
import { CUSTOM_UNTYPED } from "../keyword-value-mode";
import { IPV6_MIN_MTU } from "../validators/ipv6-min-mtu";
import { CLAMP_MSS_TO_PMTU } from "../validators/adjust-mss";
import { firstFreeName } from "../free-name";
import {
  l2tpv3Service,
  type L2TPv3BatchOperation,
  type L2TPv3Capabilities,
  type L2TPv3Ranges,
  type L2TPv3Interface,
} from "./l2tpv3";
import { apiClient } from "./client";
import { caughtMessage } from "../api-error";
import { rangeLabelKeys } from "@/lib/test-source";

/** The messages of the `ethernet` catalog every interface type with served bounds shares. */
const SHARED_KEYS: readonly string[] = ["ipAdjustMssInvalid", "ipv6AdjustMssInvalid"];

/** As the backend serves them. */
const RANGES: L2TPv3Ranges = {
  mtu: { min: 68, max: 16000 },
  tunnel_id: { min: 1, max: 429496729 },
  peer_tunnel_id: { min: 1, max: 429496729 },
  session_id: { min: 1, max: 429496729 },
  peer_session_id: { min: 1, max: 429496729 },
  destination_port: { min: 1, max: 65535 },
  source_port: { min: 1, max: 65535 },
  adjust_mss: { min: 536, max: 65534 },
  arp_cache_timeout: { min: 1, max: 86400 },
  base_reachable_time: { min: 1, max: 86400 },
  dup_addr_detect_transmits: { min: 0, max: 2147483647 },
};

function caps(v15: boolean): L2TPv3Capabilities {
  const f = (supported: boolean) => ({ supported, description: "" });
  return {
    version: v15 ? "1.5" : "1.4",
    features: {
      address: f(true),
      ipv6_address_interface_identifier: f(v15),
      address_ipv6_network: f(v15),
    },
    values: {
      encapsulation: ["udp", "ip"],
      source_validation: ["strict", "loose", "disable"],
      ipv6_accept_dad: ["0", "1", "2"],
      adjust_mss_keywords: [CLAMP_MSS_TO_PMTU],
    },
    defaults: { mtu: "1488", encapsulation: "udp", destination_port: "5000", source_port: "5000" },
    ranges: RANGES,
  };
}
const CAPS14 = caps(false);
const CAPS15 = caps(true);

/** A loaded interface with only the six required leaves. */
function bare(over: Partial<L2TPv3Interface> = {}): L2TPv3Interface {
  return {
    name: "l2tpeth0",
    type: "l2tpv3",
    addresses: [],
    description: null,
    vrf: null,
    mtu: null,
    disable: false,
    remote: "192.0.2.10",
    source_address: "192.0.2.1",
    tunnel_id: "10",
    peer_tunnel_id: "20",
    session_id: "30",
    peer_session_id: "40",
    encapsulation: null,
    destination_port: null,
    source_port: null,
    ip_adjust_mss: null,
    ip_arp_cache_timeout: null,
    ip_disable_arp_filter: false,
    ip_disable_forwarding: false,
    ip_enable_arp_accept: false,
    ip_enable_arp_announce: false,
    ip_enable_arp_ignore: false,
    ip_enable_directed_broadcast: false,
    ip_enable_proxy_arp: false,
    ip_proxy_arp_pvlan: false,
    ip_source_validation: null,
    ipv6_accept_dad: null,
    ipv6_adjust_mss: null,
    ipv6_base_reachable_time: null,
    ipv6_disable_forwarding: false,
    ipv6_dup_addr_detect_transmits: null,
    ipv6_source_validation: null,
    ipv6_address_autoconf: false,
    ipv6_address_eui64: [],
    ipv6_address_no_default_link_local: false,
    ipv6_address_interface_identifier: null,
    mirror_ingress: null,
    mirror_egress: null,
    ...over,
  };
}

/** Every optional leaf filled, on an IPv6 underlay. */
function full(): L2TPv3Interface {
  return bare({
    addresses: ["192.0.2.5/24", "2001:db8::5/64"],
    description: "pseudowire",
    vrf: "blue",
    mtu: "9000",
    disable: true,
    remote: "2001:db8::10",
    source_address: "2001:db8::1",
    encapsulation: "udp",
    destination_port: "5001",
    source_port: "5002",
    ip_adjust_mss: "clamp-mss-to-pmtu",
    ip_arp_cache_timeout: "300",
    ip_disable_arp_filter: true,
    ip_disable_forwarding: true,
    ip_enable_arp_accept: true,
    ip_enable_arp_announce: true,
    ip_enable_arp_ignore: true,
    ip_enable_directed_broadcast: true,
    ip_enable_proxy_arp: true,
    ip_proxy_arp_pvlan: true,
    ip_source_validation: "strict",
    ipv6_accept_dad: "1",
    ipv6_adjust_mss: "1400",
    ipv6_base_reachable_time: "30",
    ipv6_disable_forwarding: true,
    ipv6_dup_addr_detect_transmits: "2",
    ipv6_source_validation: "loose",
    ipv6_address_autoconf: true,
    ipv6_address_eui64: ["2001:db8:6::/64"],
    ipv6_address_no_default_link_local: true,
    ipv6_address_interface_identifier: "::1",
    mirror_ingress: "eth0",
    mirror_egress: "eth1",
  });
}

function edit(loaded: L2TPv3Interface | null, change: (f: L2TPv3Form) => void): L2TPv3Form {
  const f = l2tpv3Form(loaded);
  change(f);
  return f;
}

/** A create form with the six required leaves filled. */
function newForm(change: (f: L2TPv3Form) => void = () => {}): L2TPv3Form {
  return edit(null, (f) => {
    f.remote = "192.0.2.10";
    f.source_address = "192.0.2.1";
    f.tunnel_id = "10";
    f.peer_tunnel_id = "20";
    f.session_id = "30";
    f.peer_session_id = "40";
    change(f);
  });
}

const REQUIRED_SETS = [
  "set_source_address",
  "set_remote",
  "set_tunnel_id",
  "set_peer_tunnel_id",
  "set_session_id",
  "set_peer_session_id",
];

const names = (ops: L2TPv3BatchOperation[]) => ops.map((o) => o.op);

describe("l2tpv3Form", () => {
  it("defaults the name to the next free l2tpethN", () => {
    assert.equal(firstFreeName("l2tpeth", []), "l2tpeth0");
    assert.equal(firstFreeName("l2tpeth", ["l2tpeth0", "l2tpeth2"]), "l2tpeth1");
    assert.equal(l2tpv3Form(null, ["l2tpeth0"]).name, "l2tpeth1");
  });

  it("reads every loaded leaf", () => {
    const f = l2tpv3Form(full());
    assert.equal(f.remote, "2001:db8::10");
    assert.equal(f.source_address, "2001:db8::1");
    assert.equal(f.peer_session_id, "40");
    assert.equal(f.encapsulation, "udp");
    assert.deepEqual(f.ipv6_address_eui64, ["2001:db8:6::/64"]);
    assert.equal(f.ip_proxy_arp_pvlan, true);
    assert.equal(f.ipv6_address_interface_identifier, "::1");
  });
});

describe("capability reads", () => {
  it("reads value lists only from capabilities", () => {
    assert.deepEqual(l2tpv3Values(CAPS14, "encapsulation"), ["udp", "ip"]);
    assert.deepEqual(l2tpv3Values(null, "ipv6_accept_dad"), []);
    assert.deepEqual(l2tpv3Values({ ...CAPS14, values: undefined } as unknown as L2TPv3Capabilities, "source_validation"), []);
  });

  it("reads defaults only from capabilities", () => {
    assert.equal(l2tpv3Default(CAPS15, "mtu"), "1488");
    assert.equal(l2tpv3Default(CAPS15, "source_port"), "5000");
    assert.equal(l2tpv3Default(null, "encapsulation"), "");
    assert.equal(l2tpv3Default({ ...CAPS14, defaults: undefined } as unknown as L2TPv3Capabilities, "mtu"), "");
  });
});

describe("l2tpv3CreateOps", () => {
  it("sends the six required leaves plus the filled leaves, trimmed", () => {
    const form = newForm((f) => {
      f.name = "l2tpeth3";
      f.remote = " 192.0.2.10 ";
      f.tunnel_id = " 10 ";
      f.description = "  core ";
      f.addresses = [" 192.0.2.5/24 ", "192.0.2.5/24", " "];
      f.disable = true;
    });
    assert.deepEqual(l2tpv3CreateOps(form, CAPS14), [
      { op: "set_source_address", value: "192.0.2.1" },
      { op: "set_remote", value: "192.0.2.10" },
      { op: "set_tunnel_id", value: "10" },
      { op: "set_peer_tunnel_id", value: "20" },
      { op: "set_session_id", value: "30" },
      { op: "set_peer_session_id", value: "40" },
      { op: "set_interface_description", value: "core" },
      { op: "set_interface_address", value: "192.0.2.5/24" },
      { op: "set_interface_disable" },
    ]);
  });

  it("sends the interface identifier only where the device has it", () => {
    const form = newForm((f) => (f.ipv6_address_interface_identifier = "::1"));
    assert.deepEqual(names(l2tpv3CreateOps(form, CAPS14)), REQUIRED_SETS);
    assert.deepEqual(names(l2tpv3CreateOps(form, null)), REQUIRED_SETS);
    assert.deepEqual(l2tpv3CreateOps(form, CAPS15).at(-1), { op: "set_ipv6_address_interface_identifier", value: "::1" });
  });
});

describe("l2tpv3UpdateOps", () => {
  it("emits nothing for an untouched form", () => {
    assert.deepEqual(l2tpv3UpdateOps(full(), l2tpv3Form(full()), CAPS15), []);
    assert.deepEqual(l2tpv3UpdateOps(full(), l2tpv3Form(full()), CAPS14), []);
    assert.deepEqual(l2tpv3UpdateOps(bare(), l2tpv3Form(bare()), null), []);
  });

  it("changes a required leaf with a set, never a delete", () => {
    const loaded = bare();
    assert.deepEqual(l2tpv3UpdateOps(loaded, edit(loaded, (f) => {
      f.remote = "192.0.2.11";
      f.source_address = "192.0.2.2";
      f.peer_tunnel_id = "21";
      f.peer_session_id = "41";
    }), CAPS14), [
      { op: "set_source_address", value: "192.0.2.2" },
      { op: "set_remote", value: "192.0.2.11" },
      { op: "set_peer_tunnel_id", value: "21" },
      { op: "set_peer_session_id", value: "41" },
    ]);
    // A cleared required leaf is a save problem; the emit never deletes it.
    const cleared = edit(loaded, (f) => {
      f.remote = "";
      f.source_address = "";
      f.tunnel_id = "";
      f.peer_tunnel_id = "";
      f.session_id = "";
      f.peer_session_id = "";
    });
    assert.equal(l2tpv3Problem(loaded, cleared, CAPS14)?.key, "remoteRequired");
    assert.deepEqual(l2tpv3UpdateOps(loaded, cleared, CAPS14), []);
  });

  it("never sends tunnel-id or session-id for an existing interface", () => {
    const loaded = bare();
    const form = edit(loaded, (f) => {
      f.tunnel_id = "11";
      f.session_id = "31";
      f.description = "x";
    });
    assert.equal(l2tpv3Problem(loaded, form, CAPS14), null);
    assert.deepEqual(l2tpv3UpdateOps(loaded, form, CAPS14), [{ op: "set_interface_description", value: "x" }]);
    const emitted = names(l2tpv3UpdateOps(full(), { ...l2tpv3Form(bare()), tunnel_id: "99", session_id: "98" }, CAPS15));
    assert.equal(emitted.includes("set_tunnel_id"), false);
    assert.equal(emitted.includes("set_session_id"), false);
  });

  it("diffs multi leaves by value and never re-sets kept values", () => {
    const loaded = bare({ addresses: ["192.0.2.5/24", "192.0.2.6/24"], ipv6_address_eui64: ["2001:db8::/64"] });
    const form = edit(loaded, (f) => {
      f.addresses = ["192.0.2.6/24", "192.0.2.7/24"];
      f.ipv6_address_eui64 = [];
    });
    assert.deepEqual(l2tpv3UpdateOps(loaded, form, CAPS14), [
      { op: "delete_interface_address", value: "192.0.2.5/24" },
      { op: "set_interface_address", value: "192.0.2.7/24" },
      { op: "delete_ipv6_address_eui64", value: "2001:db8::/64" },
    ]);
  });

  it("sets a changed leaf without deleting it first, deletes a cleared one", () => {
    const loaded = bare({
      mtu: "1500",
      vrf: "blue",
      ip_source_validation: "loose",
      encapsulation: "ip",
      destination_port: "5001",
      source_port: "5002",
    });
    const form = edit(loaded, (f) => {
      f.mtu = "9000";
      f.vrf = "";
      f.ip_source_validation = "";
      f.encapsulation = "";
      f.destination_port = " ";
      f.source_port = "5003";
    });
    assert.deepEqual(l2tpv3UpdateOps(loaded, form, CAPS14), [
      { op: "delete_encapsulation" },
      { op: "delete_destination_port" },
      { op: "set_source_port", value: "5003" },
      { op: "set_interface_mtu", value: "9000" },
      { op: "delete_interface_vrf" },
      { op: "delete_ip_source_validation" },
    ]);
  });

  it("keeps the port leaves when the encapsulation becomes ip", () => {
    const loaded = bare({ destination_port: "5001", source_port: "5002" });
    const form = edit(loaded, (f) => (f.encapsulation = "ip"));
    assert.equal(l2tpv3Problem(loaded, form, CAPS15), null);
    assert.deepEqual(l2tpv3UpdateOps(loaded, form, CAPS15), [{ op: "set_encapsulation", value: "ip" }]);
  });

  it("deletes the whole mirror node when it ends empty", () => {
    const loaded = bare({ mirror_ingress: "eth0", mirror_egress: "eth1" });
    const form = edit(loaded, (f) => {
      f.mirror_ingress = "";
      f.mirror_egress = "";
    });
    assert.deepEqual(l2tpv3UpdateOps(loaded, form, CAPS14), [{ op: "delete_mirror" }]);
    const one = bare({ mirror_egress: "eth1" });
    assert.deepEqual(l2tpv3UpdateOps(one, edit(one, (f) => (f.mirror_egress = "")), CAPS14), [{ op: "delete_mirror" }]);
  });

  it("deletes one mirror leaf while the other stays", () => {
    const loaded = bare({ mirror_ingress: "eth0", mirror_egress: "eth1" });
    assert.deepEqual(l2tpv3UpdateOps(loaded, edit(loaded, (f) => (f.mirror_egress = "")), CAPS14), [
      { op: "delete_mirror_egress" },
    ]);
    assert.deepEqual(l2tpv3UpdateOps(loaded, edit(loaded, (f) => (f.mirror_ingress = "")), CAPS14), [
      { op: "delete_mirror_ingress" },
    ]);
  });

  it("clears every optional leaf of a full interface", () => {
    const loaded = full();
    const form = edit(loaded, (f) => {
      const empty = l2tpv3Form(null);
      Object.assign(f, empty, {
        name: "l2tpeth0",
        remote: f.remote,
        source_address: f.source_address,
        tunnel_id: f.tunnel_id,
        peer_tunnel_id: f.peer_tunnel_id,
        session_id: f.session_id,
        peer_session_id: f.peer_session_id,
      });
    });
    assert.equal(l2tpv3Problem(loaded, form, CAPS15), null);
    assert.deepEqual(l2tpv3UpdateOps(loaded, form, CAPS15), [
      { op: "delete_encapsulation" },
      { op: "delete_destination_port" },
      { op: "delete_source_port" },
      { op: "delete_interface_description" },
      { op: "delete_interface_address", value: "192.0.2.5/24" },
      { op: "delete_interface_address", value: "2001:db8::5/64" },
      { op: "delete_interface_mtu" },
      { op: "delete_interface_vrf" },
      { op: "delete_interface_disable" },
      { op: "delete_ip_adjust_mss" },
      { op: "delete_ip_arp_cache_timeout" },
      { op: "delete_ip_disable_arp_filter" },
      { op: "delete_ip_disable_forwarding" },
      { op: "delete_ip_enable_arp_accept" },
      { op: "delete_ip_enable_arp_announce" },
      { op: "delete_ip_enable_arp_ignore" },
      { op: "delete_ip_enable_directed_broadcast" },
      { op: "delete_ip_enable_proxy_arp" },
      { op: "delete_ip_proxy_arp_pvlan" },
      { op: "delete_ip_source_validation" },
      { op: "delete_ipv6_accept_dad" },
      { op: "delete_ipv6_adjust_mss" },
      { op: "delete_ipv6_base_reachable_time" },
      { op: "delete_ipv6_disable_forwarding" },
      { op: "delete_ipv6_dup_addr_detect_transmits" },
      { op: "delete_ipv6_source_validation" },
      { op: "delete_ipv6_address_autoconf" },
      { op: "delete_ipv6_address_eui64", value: "2001:db8:6::/64" },
      { op: "delete_ipv6_address_no_default_link_local" },
      { op: "delete_ipv6_address_interface_identifier" },
      { op: "delete_mirror" },
    ]);
  });

  it("leaves the hidden 1.5 interface identifier alone on 1.4 or with no capabilities", () => {
    const loaded = full();
    const form = edit(loaded, (f) => (f.ipv6_address_interface_identifier = ""));
    assert.deepEqual(l2tpv3UpdateOps(loaded, form, CAPS14), []);
    assert.deepEqual(l2tpv3UpdateOps(loaded, form, null), []);
  });
});

describe("withDrafts", () => {
  it("adds text typed but not added", () => {
    const f = withDrafts(newForm(), { addresses: " 192.0.2.9/24 ", ipv6_address_eui64: "" });
    assert.deepEqual(f.addresses, ["192.0.2.9/24"]);
    assert.deepEqual(l2tpv3CreateOps(f, CAPS14).at(-1), { op: "set_interface_address", value: "192.0.2.9/24" });
    assert.deepEqual(withDrafts(newForm(), NO_DRAFTS).addresses, []);
  });
});

describe("l2tpv3Problem", () => {
  const key = (
    original: L2TPv3Interface | null,
    form: L2TPv3Form,
    ctx: L2TPv3SaveContext = {},
    c: L2TPv3Capabilities | null = CAPS15,
  ): L2TPv3ProblemKey | null => l2tpv3Problem(original, form, c, ctx)?.key ?? null;

  /** Another configured interface on a different tunnel and source address. */
  const other = (over: Partial<L2TPv3Interface> = {}) =>
    bare({ name: "l2tpeth9", tunnel_id: "900", source_address: "192.0.2.99", ...over });

  it("checks the name on create only", () => {
    assert.equal(key(null, newForm((f) => (f.name = " "))), "nameRequired");
    assert.equal(key(null, newForm((f) => (f.name = "l2tp0"))), "namePattern");
    assert.equal(key(null, newForm((f) => (f.name = "l2tpeth"))), "namePattern");
    assert.deepEqual(
      l2tpv3Problem(null, newForm((f) => (f.name = " l2tpeth9 ")), CAPS15, { others: [other()] }),
      { key: "nameExists", values: { name: "l2tpeth9" } },
    );
    assert.equal(key(null, newForm((f) => (f.name = " l2tpeth1 ")), { others: [other()] }), null);
    assert.equal(key(bare(), l2tpv3Form(bare()), { others: [] }), null);
  });

  it("requires the six tunnel leaves", () => {
    const cases: [keyof L2TPv3Form, L2TPv3ProblemKey][] = [
      ["remote", "remoteRequired"],
      ["source_address", "sourceAddressRequired"],
      ["tunnel_id", "tunnelIdRequired"],
      ["session_id", "sessionIdRequired"],
      ["peer_tunnel_id", "peerTunnelIdRequired"],
      ["peer_session_id", "peerSessionIdRequired"],
    ];
    for (const [field, expected] of cases) {
      assert.equal(key(null, newForm((f) => Object.assign(f, { [field]: " " }))), expected, field);
    }
    // The four editable ones stay required on edit.
    const loaded = bare();
    for (const [field, expected] of cases.filter(([f]) => f !== "tunnel_id" && f !== "session_id")) {
      assert.equal(key(loaded, edit(loaded, (f) => Object.assign(f, { [field]: "" }))), expected, field);
    }
  });

  it("takes only IPv4 or IPv6 addresses of one family as source and remote", () => {
    for (const bad of ["192.0.2", "010.0.0.1", "2001:db8::1/64", "host.example", "fe80::1%eth0"]) {
      assert.equal(key(null, newForm((f) => (f.remote = bad))), "remoteInvalid", bad);
      assert.equal(key(null, newForm((f) => (f.source_address = bad))), "sourceAddressInvalid", bad);
    }
    assert.equal(key(null, newForm((f) => (f.remote = "2001:db8::10"))), "addressFamilyMixed");
    assert.equal(key(null, newForm((f) => (f.source_address = "2001:db8::1"))), "addressFamilyMixed");
    assert.equal(
      key(null, newForm((f) => {
        f.remote = "2001:db8::10";
        f.source_address = "2001:db8::1";
      })),
      null,
    );
    const loaded = bare();
    assert.equal(key(loaded, edit(loaded, (f) => (f.remote = "2001:db8::10"))), "addressFamilyMixed");
  });

  it("checks every range with {min}/{max} and digits only", () => {
    const cases: [keyof L2TPv3Form, L2TPv3ProblemKey, { min: number; max: number }, string[], string[]][] = [
      ["tunnel_id", "tunnelIdRange", RANGES.tunnel_id, ["0", "429496730", "1e3"], ["1", "429496729"]],
      ["peer_tunnel_id", "peerTunnelIdRange", RANGES.peer_tunnel_id, ["0", "429496730", "-1"], ["1", "429496729"]],
      ["session_id", "sessionIdRange", RANGES.session_id, ["0", "429496730", "1.5"], ["1", "429496729"]],
      ["peer_session_id", "peerSessionIdRange", RANGES.peer_session_id, ["0", "429496730", "x"], ["1", "429496729"]],
      ["destination_port", "destinationPortRange", RANGES.destination_port, ["0", "65536", "5000.0"], ["1", "65535"]],
      ["source_port", "sourcePortRange", RANGES.source_port, ["0", "65536"], ["1", "65535"]],
      ["mtu", "mtuRange", RANGES.mtu, ["67", "16001", "abc"], ["1280", "16000"]],
      ["ip_arp_cache_timeout", "arpCacheTimeoutRange", RANGES.arp_cache_timeout, ["0", "86401"], ["1", "86400"]],
      ["ipv6_base_reachable_time", "baseReachableTimeRange", RANGES.base_reachable_time, ["0", "86401"], ["1", "86400"]],
      ["ipv6_dup_addr_detect_transmits", "dadTransmitsRange", RANGES.dup_addr_detect_transmits, ["-1", "2147483648"], ["0", "2147483647"]],
    ];
    for (const [field, k, range, bad, good] of cases) {
      for (const value of bad) {
        assert.deepEqual(
          l2tpv3Problem(null, newForm((f) => Object.assign(f, { [field]: value })), CAPS15),
          { key: k, values: { min: range.min, max: range.max } },
          `${field}=${value}`,
        );
      }
      for (const value of good) {
        assert.equal(key(null, newForm((f) => Object.assign(f, { [field]: ` ${value} ` }))), null, `${field}=${value}`);
      }
    }
  });

  it("takes adjust-mss as a number up to 65534 or the clamp keyword, and names both in the problem", () => {
    for (const [field, k] of [["ip_adjust_mss", "ipAdjustMssInvalid"], ["ipv6_adjust_mss", "ipv6AdjustMssInvalid"]] as const) {
      for (const value of ["535", "65535", "clamp", "1e3", CUSTOM_UNTYPED]) {
        assert.deepEqual(
          l2tpv3Problem(null, newForm((f) => (f[field] = value)), CAPS15),
          { key: k, values: { ...RANGES.adjust_mss }, lists: { keywords: [CLAMP_MSS_TO_PMTU] } },
          `${field}=${value}`,
        );
      }
      for (const value of ["536", "65534", CLAMP_MSS_TO_PMTU]) {
        assert.equal(key(null, newForm((f) => (f[field] = ` ${value} `))), null, `${field}=${value}`);
      }
    }
  });

  it("rejects bad numeric text instead of deleting the leaf", () => {
    const loaded = bare({ mtu: "1500", source_port: "5001" });
    assert.equal(key(loaded, edit(loaded, (f) => (f.mtu = "64e"))), "mtuRange");
    assert.equal(key(loaded, edit(loaded, (f) => (f.source_port = "5e3"))), "sourcePortRange");
  });

  it("limits the description to DESCRIPTION_MAX_BYTES UTF-8 bytes after trim", () => {
    assert.deepEqual(l2tpv3Problem(null, newForm((f) => (f.description = "x".repeat(DESCRIPTION_MAX_BYTES + 1))), CAPS15), {
      key: "descriptionTooLong",
      values: { max: DESCRIPTION_MAX_BYTES },
    });
    assert.equal(key(null, newForm((f) => (f.description = ` ${"x".repeat(DESCRIPTION_MAX_BYTES)} `))), null);
    // 85 CJK characters are 255 bytes; 86 are 258 and the lab refuses them.
    assert.equal(key(null, newForm((f) => (f.description = "中".repeat(85)))), null);
    assert.equal(key(null, newForm((f) => (f.description = "中".repeat(86)))), "descriptionTooLong");
    assert.deepEqual(l2tpv3Problem(null, newForm((f) => (f.description = "it's")), CAPS15), {
      key: "descriptionQuote",
      values: { character: "'" },
    });
    assert.deepEqual(l2tpv3Problem(null, newForm((f) => (f.description = "a\nb")), CAPS15), {
      key: "descriptionMultiline",
      values: {},
    });
  });

  it("rejects a tunnel-id another interface uses, on create", () => {
    const others = [other({ tunnel_id: "10" })];
    assert.deepEqual(l2tpv3Problem(null, newForm(), CAPS15, { others }), {
      key: "tunnelIdInUse",
      values: { id: "10", name: "l2tpeth9" },
    });
    assert.equal(key(null, newForm((f) => (f.tunnel_id = "010")), { others }), "tunnelIdInUse");
    assert.equal(key(null, newForm((f) => (f.tunnel_id = "11")), { others }), null);
    // A pair already stored does not block an edit (the id cannot change anyway).
    const loaded = bare();
    assert.equal(key(loaded, edit(loaded, (f) => (f.description = "x")), { others }), null);
  });

  it("rejects a UDP source address and port another interface binds", () => {
    const sameSource = other({ source_address: "192.0.2.1" });
    // Both on the default port.
    assert.deepEqual(l2tpv3Problem(null, newForm(), CAPS15, { others: [sameSource] }), {
      key: "sourceEndpointInUse",
      values: { address: "192.0.2.1", port: "5000", name: "l2tpeth9" },
    });
    // The default spelled out on either side is the same port.
    assert.equal(key(null, newForm((f) => (f.source_port = "5000")), { others: [sameSource] }), "sourceEndpointInUse");
    assert.equal(key(null, newForm(), { others: [other({ source_address: "192.0.2.1", source_port: "5000" })] }), "sourceEndpointInUse");
    assert.equal(key(null, newForm((f) => (f.encapsulation = "udp")), { others: [sameSource] }), "sourceEndpointInUse");
    // A distinct port, a distinct address, or IP encapsulation on either side commits.
    assert.equal(key(null, newForm((f) => (f.source_port = "5001")), { others: [sameSource] }), null);
    assert.equal(key(null, newForm(), { others: [other({ source_address: "192.0.2.1", source_port: "5001" })] }), null);
    assert.equal(key(null, newForm(), { others: [other()] }), null);
    assert.equal(key(null, newForm((f) => (f.encapsulation = "ip")), { others: [sameSource] }), null);
    assert.equal(key(null, newForm(), { others: [other({ source_address: "192.0.2.1", encapsulation: "ip" })] }), null);
    // IPv6 spellings of one address are one address.
    const v6 = newForm((f) => {
      f.remote = "2001:db8::10";
      f.source_address = "2001:DB8:0::1";
    });
    assert.equal(key(null, v6, { others: [other({ source_address: "2001:db8::1" })] }), "sourceEndpointInUse");
  });

  it("skips the UDP endpoint check while the default source port is unknown", () => {
    const sameSource = other({ source_address: "192.0.2.1" });
    const explicitUdp = newForm((f) => (f.encapsulation = "udp"));
    // No served default: an unset port has no known value, on either side.
    const noDefault = { ...CAPS15, defaults: { ...CAPS15.defaults, source_port: "" } };
    assert.equal(l2tpv3Problem(null, explicitUdp, noDefault, { others: [sameSource] }), null);
    const explicitPort = other({ source_address: "192.0.2.1", source_port: "5000" });
    assert.equal(l2tpv3Problem(null, explicitUdp, noDefault, { others: [explicitPort] }), null);
    // Both ports typed: the clash is known without the defaults.
    const typed = newForm((f) => {
      f.encapsulation = "udp";
      f.source_port = "5000";
    });
    const typedOther = other({ source_address: "192.0.2.1", source_port: "5000", encapsulation: "udp" });
    assert.equal(l2tpv3Problem(null, typed, noDefault, { others: [typedOther] })?.key, "sourceEndpointInUse");
  });

  it("checks the source endpoint on edit only when the save changes it", () => {
    const sameSource = other({ source_address: "192.0.2.1" });
    // A clash already stored does not block an unrelated edit.
    const clashing = bare();
    assert.equal(key(clashing, edit(clashing, (f) => (f.description = "x")), { others: [sameSource] }), null);
    assert.equal(key(clashing, edit(clashing, (f) => (f.source_port = "5000")), { others: [sameSource] }), null);
    // Moving into a clash by address, port or encapsulation is refused.
    const apart = bare({ source_address: "192.0.2.2" });
    assert.equal(key(apart, edit(apart, (f) => (f.source_address = "192.0.2.1")), { others: [sameSource] }), "sourceEndpointInUse");
    const otherPort = bare({ source_port: "5001" });
    assert.equal(key(otherPort, edit(otherPort, (f) => (f.source_port = "")), { others: [sameSource] }), "sourceEndpointInUse");
    const overIp = bare({ encapsulation: "ip" });
    assert.equal(key(overIp, edit(overIp, (f) => (f.encapsulation = "")), { others: [sameSource] }), "sourceEndpointInUse");
    assert.equal(key(overIp, edit(overIp, (f) => (f.description = "x")), { others: [sameSource] }), null);
  });

  it("checks added addresses like the lab", () => {
    for (const bad of ["192.0.2.0/24", "192.0.2.5", "dhcp", "192.0.2.5/33", "x/24"]) {
      assert.equal(key(null, newForm((f) => (f.addresses = [bad]))), "addressInvalid", bad);
    }
    for (const good of ["192.0.2.5/24", "2001:db8::5/64", "192.0.2.0/31", "192.0.2.5/32"]) {
      for (const c of [CAPS14, CAPS15]) assert.equal(key(null, newForm((f) => (f.addresses = [good])), {}, c), null, good);
    }
  });

  it("refuses an IPv6 network address only where the device refuses it", () => {
    const at = (value: string, c: L2TPv3Capabilities) => key(null, newForm((f) => (f.addresses = [value])), {}, c);
    // 1.4 (`ip-host`): an all-zero host below /127; /127 and /128 commit.
    assert.equal(at("2001:db8:5::/64", CAPS14), "addressInvalid");
    assert.equal(at("2001:db8:5::/127", CAPS14), null);
    assert.equal(at("2001:db8:5::/128", CAPS14), null);
    assert.equal(at("2001:db8::5/64", CAPS14), null);
    // 1.5 takes the network address, a /127 one included.
    assert.equal(at("2001:db8:5::/64", CAPS15), null);
    assert.equal(at("2001:db8:5::/127", CAPS15), null);
    assert.deepEqual(l2tpv3Problem(null, newForm((f) => (f.addresses = ["2001:db8:5::/64"])), CAPS14), {
      key: "addressInvalid",
      values: { value: "2001:db8:5::/64" },
    });
    // A network address the device already stored does not block an edit.
    const loaded = bare({ addresses: ["2001:db8:5::/64"] });
    const form = edit(loaded, (f) => (f.description = "edited"));
    assert.equal(key(loaded, form, {}, CAPS14), null);
    assert.deepEqual(l2tpv3UpdateOps(loaded, form, CAPS14), [{ op: "set_interface_description", value: "edited" }]);
  });

  it("does not block an edit on a value the device already stored", () => {
    // 1.4 commits an eui64 prefix with host bits; 1.5 rejects it at set.
    const loaded = bare({ ipv6_address_eui64: ["2001:db8:6::1/64"] });
    for (const c of [CAPS14, CAPS15]) {
      const form = edit(loaded, (f) => (f.description = "edited"));
      assert.equal(key(loaded, form, {}, c), null);
      assert.deepEqual(l2tpv3UpdateOps(loaded, form, c), [{ op: "set_interface_description", value: "edited" }]);
    }
    assert.equal(key(loaded, edit(loaded, (f) => f.ipv6_address_eui64.push("2001:db8:7::1/64"))), "eui64Invalid");
  });

  it("accepts only an IPv6 /64 with no host bits as an added EUI-64 prefix", () => {
    for (const bad of ["2001:db8::/48", "2001:db8:6::1/64", "192.0.2.0/64", "2001:db8::"]) {
      assert.equal(key(null, newForm((f) => (f.ipv6_address_eui64 = [bad]))), "eui64Invalid", bad);
    }
    assert.equal(key(null, newForm((f) => (f.ipv6_address_eui64 = ["2001:db8:0:1::/64"]))), null);
  });

  it("checks the 1.5 interface identifier", () => {
    assert.equal(key(null, newForm((f) => (f.ipv6_address_interface_identifier = "1"))), "interfaceIdentifierInvalid");
    assert.equal(key(null, newForm((f) => (f.ipv6_address_interface_identifier = "::1:2:3:4"))), null);
    assert.equal(key(null, newForm((f) => (f.ipv6_address_interface_identifier = "1")), {}, CAPS14), null);
  });

  it("keeps an MTU below 1280 only with IPv6 off", () => {
    const low = String(IPV6_MIN_MTU - 1);
    assert.deepEqual(l2tpv3Problem(null, newForm((f) => (f.mtu = low)), CAPS15), {
      key: "mtuNeedsIpv6Off",
      values: { min: IPV6_MIN_MTU },
    });
    const off = (change: (f: L2TPv3Form) => void = () => {}) =>
      newForm((f) => {
        f.mtu = low;
        f.ipv6_address_no_default_link_local = true;
        change(f);
      });
    assert.equal(key(null, off()), null);
    assert.equal(key(null, off((f) => (f.mtu = String(RANGES.mtu.min)))), null);
    assert.equal(key(null, off((f) => (f.addresses = ["2001:db8::5/64"]))), "mtuNeedsIpv6Off");
    assert.equal(key(null, off((f) => (f.ipv6_address_eui64 = ["2001:db8::/64"]))), "mtuNeedsIpv6Off");
    assert.equal(key(null, off((f) => (f.ipv6_address_autoconf = true))), "mtuNeedsIpv6Off");
    assert.equal(key(null, off((f) => (f.ipv6_address_interface_identifier = "::1"))), "mtuNeedsIpv6Off");
    // 1.4 has no interface identifier, so a typed one is neither sent nor counted.
    assert.equal(key(null, off((f) => (f.ipv6_address_interface_identifier = "::1")), {}, CAPS14), null);
    assert.equal(key(null, off((f) => (f.addresses = ["192.0.2.5/24"]))), null);
    assert.equal(key(null, newForm((f) => (f.mtu = String(IPV6_MIN_MTU)))), null);
  });

  it("rejects mirror to itself", () => {
    assert.equal(key(null, newForm((f) => (f.mirror_egress = "l2tpeth0"))), "mirrorSelf");
    const loaded = bare();
    assert.equal(key(loaded, edit(loaded, (f) => (f.mirror_ingress = "l2tpeth0"))), "mirrorSelf");
    assert.equal(key(loaded, edit(loaded, (f) => (f.mirror_ingress = "l2tpeth1"))), null);
  });

  it("rejects a VRF or an address on a bridge member", () => {
    const loaded = bare();
    assert.equal(key(loaded, edit(loaded, (f) => (f.vrf = "blue")), { bridgeMember: true }), "bridgeMemberVrf");
    assert.equal(
      key(loaded, edit(loaded, (f) => (f.addresses = ["192.0.2.5/24"])), { bridgeMember: true }),
      "bridgeMemberAddress",
    );
    assert.equal(key(loaded, edit(loaded, (f) => (f.mtu = "1400")), { bridgeMember: true }), null);
  });

  it("returns every keyed problem, each with a message in both locales or the label of its range", () => {
    const loaded = bare();
    const sameSource = other({ source_address: "192.0.2.1" });
    const cases: [L2TPv3ProblemKey, L2TPv3Interface | null, (f: L2TPv3Form) => void, L2TPv3SaveContext?][] = [
      ["nameRequired", null, (f) => (f.name = "")],
      ["namePattern", null, (f) => (f.name = "eth0")],
      ["nameExists", null, (f) => (f.name = "l2tpeth9"), { others: [other()] }],
      ["descriptionQuote", null, (f) => (f.description = "it's")],
      ["descriptionTooLong", null, (f) => (f.description = "x".repeat(DESCRIPTION_MAX_BYTES + 1))],
      ["descriptionMultiline", null, (f) => (f.description = "a\nb")],
      ["remoteRequired", null, (f) => (f.remote = "")],
      ["remoteInvalid", null, (f) => (f.remote = "x")],
      ["sourceAddressRequired", null, (f) => (f.source_address = "")],
      ["sourceAddressInvalid", null, (f) => (f.source_address = "x")],
      ["addressFamilyMixed", null, (f) => (f.remote = "2001:db8::10")],
      ["tunnelIdRequired", null, (f) => (f.tunnel_id = "")],
      ["tunnelIdRange", null, (f) => (f.tunnel_id = "0")],
      ["tunnelIdInUse", null, (f) => (f.tunnel_id = "900"), { others: [other()] }],
      ["peerTunnelIdRequired", null, (f) => (f.peer_tunnel_id = "")],
      ["peerTunnelIdRange", null, (f) => (f.peer_tunnel_id = "0")],
      ["sessionIdRequired", null, (f) => (f.session_id = "")],
      ["sessionIdRange", null, (f) => (f.session_id = "0")],
      ["peerSessionIdRequired", null, (f) => (f.peer_session_id = "")],
      ["peerSessionIdRange", null, (f) => (f.peer_session_id = "0")],
      ["destinationPortRange", null, (f) => (f.destination_port = "0")],
      ["sourcePortRange", null, (f) => (f.source_port = "0")],
      ["sourceEndpointInUse", null, () => {}, { others: [sameSource] }],
      ["mtuRange", null, (f) => (f.mtu = "67")],
      ["bridgeMemberVrf", loaded, (f) => (f.vrf = "blue"), { bridgeMember: true }],
      ["addressInvalid", null, (f) => (f.addresses = ["192.0.2.0/24"])],
      ["bridgeMemberAddress", loaded, (f) => (f.addresses = ["192.0.2.5/24"]), { bridgeMember: true }],
      ["eui64Invalid", null, (f) => (f.ipv6_address_eui64 = ["2001:db8::1/64"])],
      ["interfaceIdentifierInvalid", null, (f) => (f.ipv6_address_interface_identifier = "x")],
      ["mtuNeedsIpv6Off", null, (f) => (f.mtu = "1200")],
      ["ipAdjustMssInvalid", null, (f) => (f.ip_adjust_mss = "1")],
      ["arpCacheTimeoutRange", null, (f) => (f.ip_arp_cache_timeout = "0")],
      ["ipv6AdjustMssInvalid", null, (f) => (f.ipv6_adjust_mss = "1")],
      ["baseReachableTimeRange", null, (f) => (f.ipv6_base_reachable_time = "0")],
      ["dadTransmitsRange", null, (f) => (f.ipv6_dup_addr_detect_transmits = "x")],
      ["mirrorSelf", null, (f) => (f.mirror_ingress = "l2tpeth0")],
    ];
    const ranged = rangeLabelKeys(readFileSync(new URL("../../components/interfaces/L2TPv3Modal.tsx", import.meta.url), "utf8"));
    const seen = new Set<L2TPv3ProblemKey>();
    for (const [expected, original, change, ctx] of cases) {
      const f = original ? l2tpv3Form(original) : newForm();
      change(f);
      assert.equal(key(original, f, ctx ?? {}), expected, expected);
      seen.add(expected);
    }
    for (const locale of ["en", "zh-CN"]) {
      const read = (name: string) =>
        JSON.parse(readFileSync(new URL(`../../../messages/${locale}/${name}`, import.meta.url), "utf8"));
      const catalog = read("l2tpv3.json");
      for (const k of seen) {
        // An empty name renders the shared common message.
        if (k === "nameRequired") assert.equal(typeof read("common.json").interfaceNameRequired, "string");
        else if (k === "capabilitiesMissing") assert.equal(typeof read("common.json")[k], "string", `${locale} ${k}`);
        else if (isDescriptionProblem(k) || isMirrorProblem(k)) assert.equal(typeof read("common.json")[k], "string", `${locale} ${k}`);
        else if (SHARED_KEYS.includes(k)) assert.equal(typeof read("ethernet.json").errors[k], "string", `${locale} ${k}`);
        else if (ranged.has(k)) assert.equal(catalog.modal.errors[k], undefined, `${locale} ${k}`);
        else assert.equal(typeof catalog.modal.errors[k], "string", `${locale} ${k}`);
      }
      // No message is left for a problem the check no longer returns.
      const extra = Object.keys(catalog.modal.errors).filter(
        (k) => (!seen.has(k as L2TPv3ProblemKey) || SHARED_KEYS.includes(k)) && k !== "createFailed" && k !== "updateFailed",
      );
      assert.deepEqual(extra, [], locale);
    }
    assert.equal(seen.size, cases.length);
  });

  it("refuses every save while the capabilities are missing", () => {
    assert.deepEqual(l2tpv3Problem(null, newForm(), null), { key: "capabilitiesMissing" });
    assert.equal(key(bare(), l2tpv3Form(bare()), {}, null), "capabilitiesMissing");
  });

  it("follows the served bounds", () => {
    const served = { ...CAPS15, ranges: { ...RANGES, mtu: { min: 1400, max: 1401 }, adjust_mss: { min: 600, max: 700 } }, values: { ...CAPS15.values, adjust_mss_keywords: ["other"] } };
    const at = (value: string) => l2tpv3Problem(null, newForm((f) => (f.mtu = value)), served);
    for (const value of ["1400", "1401"]) assert.equal(at(value), null, value);
    for (const value of ["1399", "1402"]) assert.deepEqual(at(value), { key: "mtuRange", values: { min: 1400, max: 1401 } }, value);
    const mss = (value: string) => l2tpv3Problem(null, newForm((f) => (f.ip_adjust_mss = value)), served);
    for (const value of ["600", "700", "other"]) assert.equal(mss(value), null, value);
    for (const value of ["599", "701", CLAMP_MSS_TO_PMTU]) {
      assert.deepEqual(
        mss(value),
        { key: "ipAdjustMssInvalid", values: { min: 600, max: 700 }, lists: { keywords: ["other"] } },
        value,
      );
    }
  });
});

describe("every field", () => {
  it("creates with every field set", () => {
    const form = { ...l2tpv3Form(full()), name: "l2tpeth5" };
    assert.equal(l2tpv3Problem(null, form, CAPS15), null);
    assert.deepEqual(l2tpv3CreateOps(form, CAPS15), [
      { op: "set_source_address", value: "2001:db8::1" },
      { op: "set_remote", value: "2001:db8::10" },
      { op: "set_tunnel_id", value: "10" },
      { op: "set_peer_tunnel_id", value: "20" },
      { op: "set_session_id", value: "30" },
      { op: "set_peer_session_id", value: "40" },
      { op: "set_encapsulation", value: "udp" },
      { op: "set_destination_port", value: "5001" },
      { op: "set_source_port", value: "5002" },
      { op: "set_interface_description", value: "pseudowire" },
      { op: "set_interface_address", value: "192.0.2.5/24" },
      { op: "set_interface_address", value: "2001:db8::5/64" },
      { op: "set_interface_mtu", value: "9000" },
      { op: "set_interface_vrf", value: "blue" },
      { op: "set_interface_disable" },
      { op: "set_ip_adjust_mss", value: "clamp-mss-to-pmtu" },
      { op: "set_ip_arp_cache_timeout", value: "300" },
      { op: "set_ip_disable_arp_filter" },
      { op: "set_ip_disable_forwarding" },
      { op: "set_ip_enable_arp_accept" },
      { op: "set_ip_enable_arp_announce" },
      { op: "set_ip_enable_arp_ignore" },
      { op: "set_ip_enable_directed_broadcast" },
      { op: "set_ip_enable_proxy_arp" },
      { op: "set_ip_proxy_arp_pvlan" },
      { op: "set_ip_source_validation", value: "strict" },
      { op: "set_ipv6_accept_dad", value: "1" },
      { op: "set_ipv6_adjust_mss", value: "1400" },
      { op: "set_ipv6_base_reachable_time", value: "30" },
      { op: "set_ipv6_disable_forwarding" },
      { op: "set_ipv6_dup_addr_detect_transmits", value: "2" },
      { op: "set_ipv6_source_validation", value: "loose" },
      { op: "set_ipv6_address_autoconf" },
      { op: "set_ipv6_address_eui64", value: "2001:db8:6::/64" },
      { op: "set_ipv6_address_no_default_link_local" },
      { op: "set_ipv6_address_interface_identifier", value: "::1" },
      { op: "set_mirror_ingress", value: "eth0" },
      { op: "set_mirror_egress", value: "eth1" },
    ]);
  });
});

describe("service", () => {
  function stub() {
    const sent: [string, L2TPv3BatchOperation[]][] = [];
    const service = Object.create(l2tpv3Service) as typeof l2tpv3Service;
    service.batchConfigure = async (name: string, operations: L2TPv3BatchOperation[]) => {
      sent.push([name, operations]);
      return { success: true };
    };
    return { service, sent };
  }

  it("sends the exact normalized diff", async () => {
    const { service, sent } = stub();
    const loaded = bare({ addresses: ["192.0.2.5/24"] });
    await service.updateInterface(loaded, l2tpv3Form(loaded), CAPS15);
    await service.updateInterface(
      loaded,
      edit(loaded, (f) => {
        f.description = "  uplink ";
        f.addresses = [" 192.0.2.5/24 ", " 192.0.2.6/24"];
        f.remote = " 192.0.2.10 ";
        f.source_port = " ";
      }),
      CAPS15,
    );
    await service.createInterface(newForm((f) => {
      f.name = " l2tpeth3 ";
      f.disable = true;
    }), CAPS14);
    await service.deleteInterface("l2tpeth0");
    assert.deepEqual(sent, [
      ["l2tpeth0", []],
      [
        "l2tpeth0",
        [
          { op: "set_interface_description", value: "uplink" },
          { op: "set_interface_address", value: "192.0.2.6/24" },
        ],
      ],
      [
        "l2tpeth3",
        [
          { op: "set_source_address", value: "192.0.2.1" },
          { op: "set_remote", value: "192.0.2.10" },
          { op: "set_tunnel_id", value: "10" },
          { op: "set_peer_tunnel_id", value: "20" },
          { op: "set_session_id", value: "30" },
          { op: "set_peer_session_id", value: "40" },
          { op: "set_interface_disable" },
        ],
      ],
      ["l2tpeth0", [{ op: "delete_interface" }]],
    ]);
  });

  it("deletes the interface with a name-only op", () => {
    assert.deepEqual(l2tpv3DeleteOps(), [{ op: "delete_interface" }]);
  });
});

describe("batchConfigure", () => {
  async function withPost(reply: { success: boolean; error?: string }, run: (posts: unknown[]) => Promise<void>) {
    const posts: unknown[] = [];
    const originalPost = apiClient.post;
    apiClient.post = (async (endpoint: string, body?: unknown) => {
      posts.push([endpoint, body]);
      return reply;
    }) as typeof apiClient.post;
    try {
      await run(posts);
    } finally {
      apiClient.post = originalPost;
    }
  }

  it("makes no POST for an empty op list", async () => {
    await withPost({ success: true }, async (posts) => {
      assert.deepEqual(await l2tpv3Service.batchConfigure("l2tpeth0", []), { success: true });
      assert.deepEqual(posts, []);
    });
  });

  it("posts once and returns the result, with no refresh after it", async () => {
    await withPost({ success: true }, async (posts) => {
      assert.deepEqual(await l2tpv3Service.batchConfigure("l2tpeth0", [{ op: "set_interface_disable" }]), { success: true });
      assert.deepEqual(posts, [
        ["/vyos/l2tpv3/batch", { interface: "l2tpeth0", operations: [{ op: "set_interface_disable" }] }],
      ]);
    });
  });

  it("throws the device error on a rejected commit", async () => {
    await withPost({ success: false, error: "Commit failed" }, async () => {
      await assert.rejects(l2tpv3Service.batchConfigure("l2tpeth0", [{ op: "delete_interface" }]), (err: unknown) => {
        assert.deepEqual(err, { message: "Commit failed", status: 200, details: { detail: "Commit failed" } });
        // The dialogs show it through caughtMessage, never a transport string.
        assert.equal(caughtMessage(err, "fallback"), "Commit failed");
        return true;
      });
    });
  });
});

describe("screen", () => {
  const modal = readFileSync(new URL("../../components/interfaces/L2TPv3Modal.tsx", import.meta.url), "utf8");

  it("renders both adjust-mss fields with the shared control and no local mode helper", () => {
    assert.equal(modal.split("<AdjustMssField").length, 3);
    assert.equal(modal.split("range={ranges?.adjust_mss}").length, 3);
    assert.equal(modal.split("keywords={capabilities?.values.adjust_mss_keywords}").length, 3);
    assert.equal(modal.includes('from "@/components/interfaces/AdjustMssField"'), true);
    assert.equal(/\bmssMode\b|MssCustom|mssLabels|CLAMP_MSS_TO_PMTU|<SelectItem/.test(modal), false);
  });
});
