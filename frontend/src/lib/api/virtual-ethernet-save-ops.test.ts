import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { IPV6_MIN_MTU } from "../validators/ipv6-min-mtu";
import {
  configuredPeer,
  isOwnProblem,
  peerLocked,
  removedPeer,
  virtualEthernetDeleteOps,
  virtualEthernetDeleteProblem,
  virtualEthernetForm,
  virtualEthernetProblem,
  virtualEthernetSaveOps,
  virtualEthernetSubCapabilities,
  virtualEthernetSupports,
  type VirtualEthernetForm,
  type VirtualEthernetOther,
  type VirtualEthernetProblem,
} from "./virtual-ethernet-save-ops";
import {
  virtualEthernetAsVlanParent,
  virtualEthernetService,
  type VirtualEthernetCapabilities,
  type VirtualEthernetInterface,
} from "./virtual-ethernet";
import {
  ETHERNET_SUB_RULES,
  NO_VERIFY_SUB_RULES,
  NO_DRAFTS,
  subForm,
  vlanDeleteOps,
  vlanForm,
  vlanProblem,
  vlanSaveOps,
  withDrafts,
  withoutSubLeaves,
  type VlanForm,
} from "./ethernet-save-ops";
import { apiClient } from "./client";
import { caughtMessage, thrownMessage } from "../api-error";
import type { EthernetOp, SubInterfaceConfig, VIFCConfig, VIFConfig, VIFSConfig } from "./types/ethernet";

// ============================================================================
// Fixtures
// ============================================================================

/** The capabilities `get_capabilities` serves (1.4.3 with `v15` false, rolling 1.5 with it true). */
function caps(v15: boolean): VirtualEthernetCapabilities {
  const f = (supported: boolean) => ({ supported, description: "" });
  const r = (min: number, max: number) => ({ min, max });
  return {
    version: v15 ? "1.5" : "1.4.3",
    features: {
      netns: f(v15),
      address_ipv6_network: f(v15),
      dhcpv6_no_request_dns: f(v15),
      dhcpv6_no_request_domain_name: f(v15),
      ipv6_interface_identifier: f(v15),
    },
    values: {
      source_validation: ["strict", "loose", "disable"],
      accept_dad: ["0", "1", "2"],
      address_keywords: ["dhcp", "dhcpv6"],
      adjust_mss_keywords: ["clamp-mss-to-pmtu"],
      vif_s_protocol: ["802.1ad", "802.1q"],
    },
    ranges: {
      mtu: r(68, 16000),
      vlan_id: r(0, 4094),
      description_bytes: r(0, 255),
      adjust_mss: r(536, 65535),
      arp_cache_timeout: r(1, 86400),
      base_reachable_time: r(1, 86400),
      dup_addr_detect_transmits: r(0, 4294967295),
      dhcp_default_route_distance: r(1, 255),
      pd_id: r(0, 4294967295),
      pd_length: r(32, 64),
      pd_interface_address: r(0, 4294967295),
      pd_sla_id: r(0, 65535),
    },
  };
}
const CAPS14 = caps(false);
const CAPS15 = caps(true);
const SUB14 = virtualEthernetSubCapabilities(CAPS14)!;
const SUB15 = virtualEthernetSubCapabilities(CAPS15)!;

/** The empty sections GET /config always sends for a VLAN level. */
function emptySub(): SubInterfaceConfig {
  return {
    addresses: [],
    description: null,
    mtu: null,
    mac: null,
    vrf: null,
    disable: false,
    disable_link_detect: false,
    redirect: null,
    mirror: { configured: false, ingress: null, egress: null },
    dhcp_options: {
      client_id: null,
      default_route_distance: null,
      host_name: null,
      mtu: false,
      no_default_route: false,
      reject: [],
      user_class: null,
      vendor_class_id: null,
    },
    dhcpv6_options: {
      duid: null,
      no_release: false,
      no_request_dns: false,
      no_request_domain_name: false,
      parameters_only: false,
      rapid_commit: false,
      temporary: false,
      pd: [],
    },
    ip: {
      adjust_mss: null,
      arp_cache_timeout: null,
      disable_arp_filter: false,
      disable_forwarding: false,
      enable_arp_accept: false,
      enable_arp_announce: false,
      enable_arp_ignore: false,
      enable_directed_broadcast: false,
      enable_proxy_arp: false,
      proxy_arp_pvlan: false,
      source_validation: null,
    },
    ipv6: {
      accept_dad: null,
      address_autoconf: false,
      address_eui64: [],
      address_interface_identifier: null,
      address_no_default_link_local: false,
      adjust_mss: null,
      base_reachable_time: null,
      disable_forwarding: false,
      dup_addr_detect_transmits: null,
      source_validation: null,
    },
  };
}

/** A loaded veth0 paired with veth1 and nothing else: the fields GET /config sends for the interface level. */
function veth(over: Partial<VirtualEthernetInterface> = {}): VirtualEthernetInterface {
  const sub = emptySub();
  return {
    name: "veth0",
    type: "virtual-ethernet",
    addresses: [],
    description: null,
    mtu: null,
    vrf: null,
    disable: false,
    dhcp_options: sub.dhcp_options,
    dhcpv6_options: sub.dhcpv6_options,
    peer_name: "veth1",
    netns: null,
    vif: [],
    vif_s: [],
    ...over,
  };
}

function vif(over: Partial<VIFConfig> = {}): VIFConfig {
  return { ...emptySub(), vlan_id: "10", egress_qos: null, ingress_qos: null, ...over };
}

function vifS(over: Partial<VIFSConfig> = {}): VIFSConfig {
  return { ...emptySub(), vlan_id: "200", protocol: null, vif_c: [], ...over };
}

function vifC(over: Partial<VIFCConfig> = {}): VIFCConfig {
  return { ...emptySub(), vlan_id: "30", ...over };
}

/** The form of `original` (null: a new veth2 paired with veth3) after `change`. */
function edit(original: VirtualEthernetInterface | null, change: (f: VirtualEthernetForm) => void): VirtualEthernetForm {
  const f = structuredClone(virtualEthernetForm(original));
  if (!original) {
    f.name = "veth2";
    f.peer_name = "veth3";
  }
  change(f);
  return f;
}

function editVlan(form: VlanForm, change: (f: VlanForm) => void): VlanForm {
  const f = structuredClone(form);
  change(f);
  return f;
}

const op = (name: string, ...args: string[]): EthernetOp => ({ op: name, args });
const names = (ops: EthernetOp[]) => ops.map((o) => o.op);
const key = (p: VirtualEthernetProblem | null) => p?.key ?? null;
const other = (name: string, peer_name: string | null, netns: string | null = null): VirtualEthernetOther => ({
  name,
  peer_name,
  netns,
});
/** The configured other end of the loaded veth0. */
const PEER = [other("veth1", "veth0")];
const NO_OTHERS: VirtualEthernetOther[] = [];

// ============================================================================
// Emit
// ============================================================================

/** Two delegated interfaces of one prefix delegation with one SLA id: commits on both labs at every level. */
const ONE_SLA_ID = [
  { id: "0", length: "", interfaces: [{ name: "dum96", address: "", sla_id: "1" }, { name: "dum97", address: "", sla_id: "1" }] },
];

describe("virtualEthernetSaveOps", () => {
  it("creates both ends of the pair first, then the interface's leaves", () => {
    assert.deepEqual(virtualEthernetSaveOps(null, edit(null, () => {}), CAPS15, NO_OTHERS), [
      op("set_peer_name", "veth3"),
      op("set_peer_interface", "veth3"),
    ]);
    const ops = virtualEthernetSaveOps(
      null,
      edit(null, (f) => {
        f.peer_name = " veth3 ";
        f.description = " uplink ";
        f.addresses = [" 2001:db8::1/64 ", "dhcp", "2001:db8::1/64"];
        f.mtu = "9000";
        f.vrf = "red";
        f.disable = true;
        f.dhcp_options.host_name = "host1";
        f.dhcpv6_options.rapid_commit = true;
      }),
      CAPS15,
      NO_OTHERS,
    );
    assert.deepEqual(ops, [
      op("set_peer_name", "veth3"),
      op("set_peer_interface", "veth3"),
      op("set_interface_description", "uplink"),
      op("set_interface_address", "2001:db8::1/64"),
      op("set_interface_address", "dhcp"),
      op("set_interface_mtu", "9000"),
      op("set_interface_vrf", "red"),
      op("set_interface_disable"),
      op("set_dhcp_options_host_name", "host1"),
      op("set_dhcpv6_options_rapid_commit"),
    ]);
    // The builder has no bare interface op: the pair ops create the node.
    assert.ok(!names(ops).includes("set_interface"));
  });

  it("emits nothing for an untouched edit", () => {
    const loaded = veth({ description: "x", mtu: "1500", netns: "blue" });
    loaded.dhcpv6_options = { ...loaded.dhcpv6_options, pd: [{ id: "0", length: null, interfaces: [] }] };
    assert.deepEqual(virtualEthernetSaveOps(loaded, virtualEthernetForm(loaded), CAPS15, PEER), []);
    assert.deepEqual(virtualEthernetSaveOps(loaded, virtualEthernetForm(loaded), CAPS14, PEER), []);
    assert.deepEqual(virtualEthernetSaveOps(loaded, virtualEthernetForm(loaded), null, PEER), []);
  });

  it("sets a changed leaf and deletes a cleared one, never both, and never re-creates the interface", () => {
    const loaded = veth({ description: "old", mtu: "1500", vrf: "red", disable: true, addresses: ["192.0.2.1/24", "dhcp"] });
    const ops = virtualEthernetSaveOps(
      loaded,
      edit(loaded, (f) => {
        f.description = "";
        f.mtu = "9000";
        f.vrf = "";
        f.disable = false;
        f.addresses = ["dhcp", "192.0.2.2/24"];
      }),
      CAPS15,
      PEER,
    );
    assert.deepEqual(ops, [
      op("delete_interface_description"),
      op("delete_interface_address", "192.0.2.1/24"),
      op("set_interface_address", "192.0.2.2/24"),
      op("set_interface_mtu", "9000"),
      op("delete_interface_vrf"),
      op("delete_interface_disable"),
    ]);
    for (const never of ["delete_interface", "set_peer_name", "set_peer_interface", "delete_peer_interface"]) {
      assert.ok(!names(ops).includes(never), never);
    }
  });

  it("deletes a section the edit empties as one node and its leaves one by one otherwise", () => {
    const loaded = veth();
    loaded.dhcp_options = { ...loaded.dhcp_options, client_id: "c1", host_name: "h1", reject: ["192.0.2.9"] };
    loaded.dhcpv6_options = { ...loaded.dhcpv6_options, duid: "00:01", rapid_commit: true };
    const emptied = edit(loaded, (f) => {
      f.dhcp_options = virtualEthernetForm(null).dhcp_options;
      f.dhcpv6_options = virtualEthernetForm(null).dhcpv6_options;
    });
    assert.deepEqual(virtualEthernetSaveOps(loaded, emptied, CAPS15, PEER), [
      op("delete_dhcp_options"),
      op("delete_dhcpv6_options"),
    ]);
    const partial = edit(loaded, (f) => {
      f.dhcp_options.client_id = "";
      f.dhcp_options.reject = [];
      f.dhcpv6_options.duid = "";
    });
    assert.deepEqual(virtualEthernetSaveOps(loaded, partial, CAPS15, PEER), [
      op("delete_dhcp_options_client_id"),
      op("delete_dhcp_options_reject", "192.0.2.9"),
      op("delete_dhcpv6_options_duid"),
    ]);
  });

  it("never sends a leaf the interface level lacks, whatever the form holds", () => {
    const stuffed = edit(null, (f) => {
      f.mac = "00:53:00:00:00:01";
      f.disable_link_detect = true;
      f.redirect = "eth1";
      f.mirror_ingress = "eth2";
      f.mirror_egress = "eth3";
      f.ip.adjust_mss = "1400";
      f.ip.enable_proxy_arp = true;
      f.ipv6.address_autoconf = true;
      f.ipv6.address_eui64 = ["2001:db8::/64"];
      f.ipv6.accept_dad = "9";
    });
    assert.deepEqual(names(virtualEthernetSaveOps(null, stuffed, CAPS15, NO_OTHERS)), ["set_peer_name", "set_peer_interface"]);
    // Nor is such a leaf checked: the bad accept-dad value above is no problem here.
    assert.equal(virtualEthernetProblem(null, stuffed, CAPS15, NO_OTHERS), null);
    const loaded = veth();
    assert.deepEqual(virtualEthernetSaveOps(loaded, { ...stuffed, name: "veth0", peer_name: "veth1" }, CAPS15, PEER), []);
  });

  it("sends no version-only leaf to a device that lacks it", () => {
    const form = edit(null, (f) => {
      f.netns = "blue";
      f.dhcpv6_options.no_request_dns = true;
      f.dhcpv6_options.no_request_domain_name = true;
    });
    assert.deepEqual(names(virtualEthernetSaveOps(null, form, CAPS15, NO_OTHERS)), [
      "set_peer_name",
      "set_peer_interface",
      "set_dhcpv6_options_no_request_dns",
      "set_dhcpv6_options_no_request_domain_name",
      "set_netns",
    ]);
    assert.deepEqual(names(virtualEthernetSaveOps(null, form, CAPS14, NO_OTHERS)), ["set_peer_name", "set_peer_interface"]);
    assert.equal(virtualEthernetSupports(CAPS15, "netns"), true);
    assert.equal(virtualEthernetSupports(CAPS14, "netns"), false);
    assert.equal(virtualEthernetSupports(null, "netns"), false);
  });
});

describe("the pair", () => {
  it("finds the configured peer only when it names the interface back", () => {
    assert.deepEqual(configuredPeer(veth(), PEER), PEER[0]);
    assert.equal(configuredPeer(veth(), [other("veth1", "veth9")]), null);
    assert.equal(configuredPeer(veth(), [other("veth5", "veth0")]), null);
    assert.equal(configuredPeer(veth({ peer_name: null }), PEER), null);
    assert.equal(configuredPeer(null, PEER), null);
  });

  it("re-pairs in one batch: both ends of the new pair set, the old configured peer end removed", () => {
    const loaded = veth({ description: "x" });
    const form = edit(loaded, (f) => { f.peer_name = "veth7"; f.description = "y"; });
    assert.deepEqual(virtualEthernetSaveOps(loaded, form, CAPS15, PEER), [
      op("set_peer_name", "veth7"),
      op("set_peer_interface", "veth7"),
      op("delete_peer_interface", "veth1"),
      op("set_interface_description", "y"),
    ]);
    assert.equal(removedPeer(loaded, form, PEER), "veth1");
    assert.equal(virtualEthernetProblem(loaded, form, CAPS15, PEER), null);
  });

  it("does not delete an old peer that is not a configured end of this pair", () => {
    const loaded = veth();
    const form = edit(loaded, (f) => { f.peer_name = "veth7"; });
    for (const others of [NO_OTHERS, [other("veth1", "veth9")], [other("veth5", "veth0")]]) {
      assert.deepEqual(virtualEthernetSaveOps(loaded, form, CAPS15, others), [
        op("set_peer_name", "veth7"),
        op("set_peer_interface", "veth7"),
      ]);
      assert.equal(removedPeer(loaded, form, others), null);
    }
  });

  it("never deletes the peer name: a cleared peer field sends nothing and is a problem", () => {
    const loaded = veth();
    const cleared = edit(loaded, (f) => { f.peer_name = "  "; });
    assert.deepEqual(virtualEthernetSaveOps(loaded, cleared, CAPS15, PEER), []);
    assert.equal(key(virtualEthernetProblem(loaded, cleared, CAPS15, PEER)), "peerRequired");
    assert.equal(removedPeer(loaded, cleared, PEER), null);
    assert.equal(removedPeer(loaded, virtualEthernetForm(loaded), PEER), null);
    assert.equal(removedPeer(null, edit(null, () => {}), PEER), null);
  });

  it("deletes the interface with its configured peer end in one batch, and alone without one", () => {
    assert.deepEqual(virtualEthernetDeleteOps(veth(), PEER), [op("delete_peer_interface", "veth1"), op("delete_interface")]);
    assert.deepEqual(virtualEthernetDeleteOps(veth(), NO_OTHERS), [op("delete_interface")]);
    assert.deepEqual(virtualEthernetDeleteOps(veth(), [other("veth1", "veth9")]), [op("delete_interface")]);
    assert.deepEqual(virtualEthernetDeleteOps(veth({ peer_name: null }), PEER), [op("delete_interface")]);
  });

  it("refuses the delete of a pair with an end in a network namespace, naming that end", () => {
    assert.equal(virtualEthernetDeleteProblem(veth(), PEER), null);
    assert.deepEqual(virtualEthernetDeleteProblem(veth({ netns: "blue" }), PEER), { key: "inNamespace", values: { name: "veth0" } });
    assert.deepEqual(virtualEthernetDeleteProblem(veth(), [other("veth1", "veth0", "red")]), {
      key: "inNamespace",
      values: { name: "veth1" },
    });
    // Not its configured peer: the other interface is not part of this delete.
    assert.equal(virtualEthernetDeleteProblem(veth(), [other("veth1", "veth9", "red")]), null);
    // An end left without its pair stays deletable.
    assert.equal(virtualEthernetDeleteProblem(veth({ netns: "blue" }), []), null);
  });

  it("locks the peer on edit while either end of the pair is stored in a namespace", () => {
    assert.equal(peerLocked(null, PEER), false);
    assert.equal(peerLocked(veth(), PEER), false);
    assert.equal(peerLocked(veth({ netns: "blue" }), PEER), true);
    assert.equal(peerLocked(veth(), [other("veth1", "veth0", "red")]), true);
    assert.equal(peerLocked(veth(), [other("veth1", "veth9", "red")]), false);
  });
});

describe("netns", () => {
  it("is set at create and on a live end, with other leaves in the same batch", () => {
    assert.deepEqual(virtualEthernetSaveOps(null, edit(null, (f) => { f.netns = "blue"; f.description = "x"; }), CAPS15, NO_OTHERS), [
      op("set_peer_name", "veth3"),
      op("set_peer_interface", "veth3"),
      op("set_interface_description", "x"),
      op("set_netns", "blue"),
    ]);
    const loaded = veth({ mtu: "1500" });
    const placed = edit(loaded, (f) => { f.netns = " blue "; f.addresses = ["192.0.2.1/24"]; });
    assert.deepEqual(virtualEthernetSaveOps(loaded, placed, CAPS15, PEER), [
      op("set_interface_address", "192.0.2.1/24"),
      op("set_netns", "blue"),
    ]);
    // An MTU stored before the namespace stays.
    assert.equal(virtualEthernetProblem(loaded, placed, CAPS15, PEER), null);
  });

  it("is never changed or deleted once stored", () => {
    const loaded = veth({ netns: "blue" });
    for (const netns of ["", "red"]) {
      const ops = virtualEthernetSaveOps(loaded, edit(loaded, (f) => { f.netns = netns; f.description = "x"; }), CAPS15, PEER);
      assert.deepEqual(ops, [op("set_interface_description", "x")]);
    }
  });

  it("lets an address or description change on an end stored in a namespace", () => {
    const loaded = veth({ netns: "blue", mtu: "1500" });
    const form = edit(loaded, (f) => { f.description = "x"; f.addresses = ["192.0.2.1/24"]; });
    assert.equal(virtualEthernetProblem(loaded, form, CAPS15, PEER), null);
  });

  it("takes no VRF, no VLAN and no MTU set or changed with it", () => {
    const check = (loaded: VirtualEthernetInterface | null, change: (f: VirtualEthernetForm) => void) =>
      key(virtualEthernetProblem(loaded, edit(loaded, change), CAPS15, loaded ? PEER : NO_OTHERS));
    assert.equal(check(null, (f) => { f.netns = "blue"; f.vrf = "red"; }), "netnsWithVrf");
    assert.equal(check(veth({ vrf: "red" }), (f) => { f.netns = "blue"; }), "netnsWithVrf");
    assert.equal(check(veth({ netns: "blue" }), (f) => { f.vrf = "red"; }), "netnsWithVrf");
    assert.equal(check(veth({ vif: [vif()] }), (f) => { f.netns = "blue"; }), "netnsWithVlans");
    assert.equal(check(veth({ vif_s: [vifS()] }), (f) => { f.netns = "blue"; }), "netnsWithVlans");
    assert.equal(check(null, (f) => { f.netns = "blue"; f.mtu = "1500"; }), "netnsWithMtu");
    assert.equal(check(veth(), (f) => { f.netns = "blue"; f.mtu = "1500"; }), "netnsWithMtu");
    assert.equal(check(veth({ netns: "blue", mtu: "1500" }), (f) => { f.mtu = "1600"; }), "netnsWithMtu");
    assert.equal(check(veth({ netns: "blue", mtu: "1500" }), (f) => { f.mtu = ""; }), "netnsWithMtu");
    assert.equal(check(null, (f) => { f.netns = "blue"; }), null);
    // No namespace on a device without the leaf: nothing to check, nothing sent.
    assert.equal(virtualEthernetProblem(null, edit(null, (f) => { f.netns = "blue"; f.vrf = "red"; }), CAPS14, NO_OTHERS), null);
  });
});

describe("prefix delegation and DHCPv6 on the virtual-ethernet interface", () => {
  it("creates a PD without an interface as the bare node, or through its length", () => {
    const loaded = veth();
    const oneSla = edit(loaded, (f) => { f.dhcpv6_options.pd = ONE_SLA_ID; });
    assert.equal(virtualEthernetProblem(loaded, oneSla, CAPS15, []), null);
    const bare = edit(loaded, (f) => { f.dhcpv6_options.pd = [{ id: "0", length: "", interfaces: [] }]; });
    assert.equal(virtualEthernetProblem(loaded, bare, CAPS15, PEER), null);
    assert.deepEqual(virtualEthernetSaveOps(loaded, bare, CAPS15, PEER), [op("set_dhcpv6_options_pd", "0")]);
    const sized = edit(loaded, (f) => { f.dhcpv6_options.pd = [{ id: "1", length: "56", interfaces: [] }]; });
    assert.deepEqual(virtualEthernetSaveOps(loaded, sized, CAPS15, PEER), [op("set_dhcpv6_options_pd_length", "1", "56")]);
  });

  it("keeps the PD when its last interface goes, and removes it only with its row", () => {
    const loaded = veth();
    loaded.dhcpv6_options = {
      ...loaded.dhcpv6_options,
      pd: [{ id: "0", length: "56", interfaces: [{ name: "dum0", address: "1", sla_id: "2" }] }],
    };
    const noIface = edit(loaded, (f) => { f.dhcpv6_options.pd[0].interfaces = []; });
    assert.equal(virtualEthernetProblem(loaded, noIface, CAPS15, PEER), null);
    assert.deepEqual(virtualEthernetSaveOps(loaded, noIface, CAPS15, PEER), [op("delete_dhcpv6_options_pd_interface", "0", "dum0")]);
    const noRow = edit(loaded, (f) => { f.dhcpv6_options.pd = []; });
    assert.deepEqual(virtualEthernetSaveOps(loaded, noRow, CAPS15, PEER), [op("delete_dhcpv6_options")]);
    const bad = edit(loaded, (f) => { f.dhcpv6_options.pd[0].length = "65"; });
    assert.equal(key(virtualEthernetProblem(loaded, bad, CAPS15, PEER)), "pdLengthRange");
  });

  it("takes temporary beside parameters-only", () => {
    const form = edit(null, (f) => {
      f.dhcpv6_options.temporary = true;
      f.dhcpv6_options.parameters_only = true;
    });
    assert.equal(virtualEthernetProblem(null, form, CAPS15, NO_OTHERS), null);
  });
});

// ============================================================================
// VLAN levels through the shared save-ops
// ============================================================================

describe("the VLANs of a virtual-ethernet interface", () => {
  const parent = veth({ vif: [vif()], vif_s: [vifS({ vif_c: [vifC()] })] });
  const parents = [virtualEthernetAsVlanParent(parent)];
  const levels = [
    { level: "vif", form: () => vlanForm(null, { parent: "veth0" }), id: "11", ids: ["11"], tag: "vif" },
    { level: "vif-s", form: () => vlanForm(null, { parent: "veth0" }), id: "201", ids: ["201"], tag: "vif_s" },
    { level: "vif-c", form: () => vlanForm(null, { parent: "veth0", sVlanId: "200" }), id: "31", ids: ["200", "31"], tag: "vif_c" },
  ] as const;

  it("reads the parent as the VLAN dialogs do", () => {
    assert.deepEqual(parents, [{ name: "veth0", description: null, mtu: null, vif: parent.vif, vif_s: parent.vif_s }]);
  });

  it("serves the PD editor, the ipv6 address node delete, the colon separator, the device's flags and its own rules", () => {
    assert.deepEqual(SUB15.supports, {
      dhcpv6_no_request_dns: true,
      dhcpv6_no_request_domain_name: true,
      ipv6_interface_identifier: true,
      ipv6_address_node: true,
      prefix_delegation: true,
    });
    assert.equal(SUB15.separator, ":");
    assert.equal(SUB15.values, CAPS15.values);
    assert.equal(SUB15.ranges, CAPS15.ranges);
    assert.equal(SUB15.addressIpv6Network, true);
    assert.equal(SUB14.addressIpv6Network, false);
    assert.deepEqual(SUB14.supports, {
      dhcpv6_no_request_dns: false,
      dhcpv6_no_request_domain_name: false,
      ipv6_interface_identifier: false,
      ipv6_address_node: true,
      prefix_delegation: true,
    });
    for (const sub of [SUB14, SUB15]) assert.equal(sub.rules, NO_VERIFY_SUB_RULES);
    assert.equal(virtualEthernetSubCapabilities(null), null);
  });

  for (const { level, form, id, ids, tag } of levels) {
    it(`drops the ethernet verify rules on a ${level}`, () => {
      const base = editVlan(form(), (f) => { f.vlan_id = id; });
      assert.equal(vlanProblem(level, null, base, SUB15, parents), null);
      assert.deepEqual(vlanSaveOps(level, null, base, true, SUB15.rules), [op(`set_${tag}`, ...ids)]);

      const both = editVlan(base, (f) => {
        f.dhcpv6_options.temporary = true;
        f.dhcpv6_options.parameters_only = true;
      });
      assert.equal(vlanProblem(level, null, both, SUB15, parents), null);

      // A PD row with no interface is the level's bare node.
      const barePd = editVlan(base, (f) => { f.dhcpv6_options.pd = [{ id: "0", length: "", interfaces: [] }]; });
      assert.equal(vlanProblem(level, null, barePd, SUB15, parents), null);
      assert.deepEqual(vlanSaveOps(level, null, barePd, true, SUB15.rules), [
        op(`set_${tag}`, ...ids),
        op(`set_${tag}_dhcpv6_options_pd`, ...ids, "0"),
      ]);

      // Two delegated interfaces commit with one SLA id.
      const oneSla = editVlan(base, (f) => { f.dhcpv6_options.pd = ONE_SLA_ID; });
      assert.equal(vlanProblem(level, null, oneSla, SUB15, parents), null);

      // A mirror commits beside a redirect and to the VLAN itself.
      const self = `veth0.${ids.join(".")}`;
      const mirrored = editVlan(base, (f) => { f.mirror_ingress = self; f.redirect = "eth4"; });
      assert.equal(vlanProblem(level, null, mirrored, SUB15, parents), null);
      assert.deepEqual(names(vlanSaveOps(level, null, mirrored, true, SUB15.rules)), [
        `set_${tag}`,
        `set_${tag}_mirror_ingress`,
        `set_${tag}_redirect`,
      ]);
      assert.deepEqual(vlanDeleteOps(level, [...ids]), [op(`delete_${tag}`, ...ids)]);
    });
  }

  it("keeps a stored PD whose last interface goes, and removes a mirror that ends empty as one node", () => {
    const stored = vif({ mirror: { configured: true, ingress: "eth2", egress: null } });
    stored.dhcpv6_options.rapid_commit = true;
    stored.dhcpv6_options.pd = [{ id: "0", length: null, interfaces: [{ name: "eth2", address: null, sla_id: null }] }];
    const loaded = vlanForm(stored, { parent: "veth0" });
    const form = editVlan(loaded, (f) => { f.dhcpv6_options.pd[0].interfaces = []; f.mirror_ingress = ""; });
    assert.equal(vlanProblem("vif", stored, form, SUB15, parents), null);
    assert.deepEqual(vlanSaveOps("vif", stored, form, true, SUB15.rules), [
      op("delete_vif_mirror", "10"),
      op("delete_vif_dhcpv6_options_pd_interface", "10", "0", "eth2"),
    ]);
  });

  it("leaves the ethernet rules in place for a parent that serves none", () => {
    const ethernet = { ...SUB15, rules: undefined };
    const base = editVlan(vlanForm(null, { parent: "veth0" }), (f) => { f.vlan_id = "11"; });
    const both = editVlan(base, (f) => { f.dhcpv6_options.temporary = true; f.dhcpv6_options.parameters_only = true; });
    assert.equal(vlanProblem("vif", null, both, ethernet, parents)?.key, "temporaryWithParametersOnly");
    const barePd = editVlan(base, (f) => { f.dhcpv6_options.pd = [{ id: "0", length: "", interfaces: [] }]; });
    assert.equal(vlanProblem("vif", null, barePd, ethernet, parents)?.key, "pdInterfaceRequired");
    assert.ok(!names(vlanSaveOps("vif", null, barePd)).includes("set_vif_dhcpv6_options_pd"));
    const mirrored = editVlan(base, (f) => { f.mirror_ingress = "eth3"; f.redirect = "eth4"; });
    assert.equal(vlanProblem("vif", null, mirrored, ethernet, parents)?.key, "mirrorWithRedirect");
    assert.deepEqual(ETHERNET_SUB_RULES, { temporaryExcludesParametersOnly: true, pdNeedsInterface: true, mirrorVerified: true });
  });

  it("keeps vif and vif-s ids apart, and a VLAN MTU at or below its parent's", () => {
    const taken = editVlan(vlanForm(null, { parent: "veth0" }), (f) => { f.vlan_id = "200"; });
    assert.equal(vlanProblem("vif", null, taken, SUB15, parents)?.key, "vlanIdExists");
    const big = editVlan(vlanForm(null, { parent: "veth0" }), (f) => { f.vlan_id = "11"; f.mtu = "1501"; });
    assert.deepEqual(vlanProblem("vif", null, big, SUB15, parents), {
      key: "mtuAboveParent",
      area: "basic",
      values: { vlan: "veth0.11", parent: "veth0", mtu: 1500 },
    });
    const capped = [virtualEthernetAsVlanParent(veth({ vif_s: [vifS({ mtu: "1400" })] }))];
    const inner = editVlan(vlanForm(null, { parent: "veth0", sVlanId: "200" }), (f) => { f.vlan_id = "31"; f.mtu = "1401"; });
    assert.equal(vlanProblem("vif-c", null, inner, SUB15, capped)?.key, "mtuAboveParent");
    assert.equal(vlanProblem("vif", null, big, null, parents)?.key, "capabilitiesMissing");
  });

  it("refuses an IPv6 network address on a device that does not take one", () => {
    const form = (address: string) => editVlan(vlanForm(null, { parent: "veth0" }), (f) => { f.vlan_id = "11"; f.addresses = [address]; });
    assert.equal(vlanProblem("vif", null, form("2001:db8:5::/64"), SUB14, parents)?.key, "addressInvalid");
    assert.equal(vlanProblem("vif", null, form("2001:db8:5::/64"), SUB15, parents), null);
    assert.equal(vlanProblem("vif", null, form("2001:db8:5::/127"), SUB14, parents), null);
  });
});

// ============================================================================
// Save checks
// ============================================================================

describe("virtualEthernetProblem", () => {
  const create = (change: (f: VirtualEthernetForm) => void, others = NO_OTHERS, c: VirtualEthernetCapabilities | null = CAPS15) =>
    virtualEthernetProblem(null, edit(null, change), c, others);

  it("passes an untouched edit and a plain create, and needs the capabilities", () => {
    const loaded = veth({ description: "x" });
    assert.equal(virtualEthernetProblem(loaded, virtualEthernetForm(loaded), CAPS15, PEER), null);
    assert.equal(create(() => {}), null);
    assert.equal(create(() => {}, NO_OTHERS, CAPS14), null);
    assert.deepEqual(create(() => {}, NO_OTHERS, null), { key: "capabilitiesMissing", area: "basic" });
  });

  it("wants a new name of veth and digits that is not configured", () => {
    assert.equal(key(create((f) => { f.name = "  "; })), "nameRequired");
    for (const name of ["vethX", "veth1a", "eth0", "veth", "veth-1", "Veth1"]) {
      assert.equal(key(create((f) => { f.name = name; })), "namePattern", name);
    }
    assert.equal(key(create((f) => { f.name = " veth10 "; })), null);
    assert.deepEqual(create((f) => { f.name = "veth0"; }, [other("veth0", "veth1")]), {
      key: "alreadyConfigured",
      area: "basic",
      values: { name: "veth0" },
    });
    // The name is locked on edit: the stored one is not checked again.
    const loaded = veth();
    assert.equal(virtualEthernetProblem(loaded, edit(loaded, (f) => { f.name = "bogus"; }), CAPS15, PEER), null);
  });

  it("needs a peer of veth and digits that is neither the interface nor configured", () => {
    assert.equal(key(create((f) => { f.peer_name = ""; })), "peerRequired");
    for (const peer of ["vethX", "veth1a", "eth0"]) {
      assert.equal(key(create((f) => { f.peer_name = peer; })), "peerPattern", peer);
    }
    assert.equal(key(create((f) => { f.peer_name = "veth2"; })), "peerSelf");
    assert.deepEqual(create((f) => { f.peer_name = "veth1"; }, PEER), {
      key: "alreadyConfigured",
      area: "basic",
      values: { name: "veth1" },
    });
    const loaded = veth();
    const others = [...PEER, other("veth4", "veth5"), other("veth5", "veth4")];
    assert.equal(key(virtualEthernetProblem(loaded, edit(loaded, (f) => { f.peer_name = "veth0"; }), CAPS15, others)), "peerSelf");
    // Re-pairing onto an end of another pair is refused, naming it.
    assert.deepEqual(virtualEthernetProblem(loaded, edit(loaded, (f) => { f.peer_name = "veth4"; }), CAPS15, others)?.values, { name: "veth4" });
    assert.equal(virtualEthernetProblem(loaded, edit(loaded, (f) => { f.peer_name = "veth7"; }), CAPS15, others), null);
  });

  it("does not hold an unrelated edit up for a stored pair it would not accept anew", () => {
    // The stored peer is a configured interface (every valid pair), or one that does not name this end back.
    for (const others of [PEER, [other("veth1", "veth9")]]) {
      const loaded = veth();
      assert.equal(virtualEthernetProblem(loaded, edit(loaded, (f) => { f.description = "x"; }), CAPS15, others), null);
    }
  });

  it("keeps an MTU at or above the IPv6 minimum, and reads its range from the served capabilities", () => {
    assert.equal(create((f) => { f.mtu = String(IPV6_MIN_MTU); }), null);
    assert.deepEqual(create((f) => { f.mtu = "1279"; }), { key: "mtuBelowIpv6Minimum", area: "basic", values: { min: 1280 } });
    assert.equal(create((f) => { f.mtu = "16000"; }), null);
    assert.deepEqual(create((f) => { f.mtu = "16001"; }), { key: "range", area: "basic", field: "mtu", values: { min: 68, max: 16000 } });
    assert.equal(key(create((f) => { f.mtu = "64e"; })), "range");
    const narrow = { ...CAPS15, ranges: { ...CAPS15.ranges, mtu: { min: 2000, max: 3000 } } };
    assert.deepEqual(create((f) => { f.mtu = "3001"; }, NO_OTHERS, narrow)?.values, { min: 2000, max: 3000 });
    const loaded = veth({ mtu: "1500" });
    assert.equal(key(virtualEthernetProblem(loaded, edit(loaded, (f) => { f.mtu = "1000"; }), CAPS15, PEER)), "mtuBelowIpv6Minimum");
    assert.equal(virtualEthernetProblem(loaded, edit(loaded, (f) => { f.mtu = ""; }), CAPS15, PEER), null);
  });

  it("keeps a changed MTU at or above each stored VLAN's, and leaves a stored state alone", () => {
    const loaded = veth({ mtu: "9000", vif: [vif({ mtu: "2000" })], vif_s: [vifS({ vif_c: [vifC({ mtu: "1800" })] })] });
    assert.deepEqual(virtualEthernetProblem(loaded, edit(loaded, (f) => { f.mtu = "1900"; }), CAPS15, PEER), {
      key: "mtuBelowVlan",
      area: "basic",
      values: { vlan: "veth0.10", mtu: "2000" },
    });
    assert.equal(key(virtualEthernetProblem(loaded, edit(loaded, (f) => { f.mtu = ""; }), CAPS15, PEER)), "mtuBelowVlan");
    assert.equal(virtualEthernetProblem(loaded, edit(loaded, (f) => { f.mtu = "2000"; }), CAPS15, PEER), null);
    const stored = veth({ vif: [vif({ mtu: "2000" })] });
    assert.equal(virtualEthernetProblem(stored, edit(stored, (f) => { f.description = "x"; }), CAPS15, PEER), null);
  });

  it("takes an IPv6 network address only where the device does, and an all-zero-host /127 on both", () => {
    assert.equal(key(create((f) => { f.addresses = ["2001:db8:5::/64"]; }, NO_OTHERS, CAPS14)), "addressInvalid");
    assert.equal(create((f) => { f.addresses = ["2001:db8:5::/64"]; }, NO_OTHERS, CAPS15), null);
    for (const c of [CAPS14, CAPS15]) {
      assert.equal(create((f) => { f.addresses = ["2001:db8:5::/127", "2001:db8::1/64", "dhcp", "dhcpv6", "192.0.2.1/24"]; }, NO_OTHERS, c), null);
      assert.equal(key(create((f) => { f.addresses = ["192.0.2.0/24"]; }, NO_OTHERS, c)), "addressInvalid");
    }
    // A stored address is not re-checked.
    const loaded = veth({ addresses: ["2001:db8:5::/64"] });
    assert.equal(virtualEthernetProblem(loaded, edit(loaded, (f) => { f.description = "x"; }), CAPS14, PEER), null);
  });

  it("runs the shared checks of the shared leaves", () => {
    assert.equal(key(create((f) => { f.description = "界".repeat(86); })), "descriptionTooLong");
    assert.equal(create((f) => { f.description = "界".repeat(85); }), null);
    assert.equal(key(create((f) => { f.dhcp_options.host_name = "-bad"; })), "hostNameInvalid");
    assert.equal(key(create((f) => { f.dhcp_options.reject = ["300.1.1.1"]; })), "rejectInvalid");
    assert.equal(key(create((f) => { f.dhcpv6_options.duid = "zz"; })), "duidInvalid");
    assert.equal(create((f) => { f.dhcpv6_options.duid = "zz"; })?.area, "dhcp");
  });

  it("checks and saves the add-box text that was typed but not added", () => {
    const loaded = veth();
    const bad = withDrafts(virtualEthernetForm(loaded), { ...NO_DRAFTS, addresses: " 192.0.2.1/24 ", reject: "bad" });
    assert.equal(key(virtualEthernetProblem(loaded, bad, CAPS15, PEER)), "rejectInvalid");
    const ok = withDrafts(virtualEthernetForm(loaded), { ...NO_DRAFTS, addresses: " 192.0.2.1/24 " });
    assert.deepEqual(virtualEthernetSaveOps(loaded, ok, CAPS15, PEER), [op("set_interface_address", "192.0.2.1/24")]);
  });

  it("tells its own problems from the shared ones", () => {
    const mine = create((f) => { f.peer_name = ""; });
    const shared = create((f) => { f.mtu = "1"; });
    assert.ok(mine && isOwnProblem(mine));
    assert.ok(shared && !isOwnProblem(shared));
  });
});

describe("the shared form helpers for a level that lacks leaf groups", () => {
  it("builds the form of a level without mac, mirror, redirect, ip or ipv6", () => {
    const form = subForm(veth({ description: "x" }));
    assert.equal(form.description, "x");
    assert.deepEqual(
      [form.mac, form.disable_link_detect, form.redirect, form.mirror_ingress, form.mirror_egress],
      ["", false, "", "", ""],
    );
    assert.deepEqual(form.ip, subForm(null).ip);
    assert.deepEqual(form.ipv6, subForm(null).ipv6);
  });

  it("leaves only the named groups out", () => {
    const full = subForm(vif({ mac: "00:53:00:00:00:01", disable_link_detect: true, redirect: "eth1", description: "x" }));
    full.ip.adjust_mss = "1400";
    full.ipv6.address_autoconf = true;
    assert.deepEqual(withoutSubLeaves(full, []), full);
    const noLink = withoutSubLeaves(full, ["link"]);
    assert.deepEqual([noLink.mac, noLink.disable_link_detect, noLink.redirect, noLink.ip.adjust_mss], ["", false, "eth1", "1400"]);
    const bare = withoutSubLeaves(full, ["link", "mirror", "ip", "ipv6"]);
    assert.deepEqual(bare, { ...subForm(null), description: "x" });
  });
});

// ============================================================================
// Service
// ============================================================================

async function withPost(reply: { success: boolean; error?: string | null }, run: (posts: unknown[]) => Promise<void>) {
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

describe("virtualEthernetService", () => {
  it("makes no POST for an empty diff", async () => {
    await withPost({ success: true }, async (posts) => {
      const loaded = veth({ description: "x" });
      assert.deepEqual(await virtualEthernetService.saveInterface(loaded, virtualEthernetForm(loaded), CAPS15, PEER), { success: true });
      assert.deepEqual(await virtualEthernetService.batchConfigure("veth0", []), { success: true });
      assert.deepEqual(posts, []);
    });
  });

  it("posts the normalized diff with colon-joined values, the last part keeping its colons", async () => {
    await withPost({ success: true }, async (posts) => {
      const form = edit(null, (f) => {
        f.name = " veth2 ";
        f.addresses = [" 2001:db8::1/64 "];
      });
      await virtualEthernetService.saveInterface(null, form, CAPS15, NO_OTHERS);
      await virtualEthernetService.batchConfigure(
        "veth2",
        vlanSaveOps(
          "vif-c",
          null,
          editVlan(vlanForm(null, { parent: "veth2", sVlanId: "200" }), (f) => {
            f.vlan_id = "30";
            f.addresses = ["2001:db8::2/64"];
          }),
          true,
          SUB15.rules,
        ),
      );
      await virtualEthernetService.deleteInterface(veth(), PEER);
      await virtualEthernetService.deleteInterface(veth(), NO_OTHERS);
      assert.deepEqual(posts, [
        [
          "/vyos/virtual-ethernet/batch",
          {
            interface: "veth2",
            operations: [
              { op: "set_peer_name", value: "veth3" },
              { op: "set_peer_interface", value: "veth3" },
              { op: "set_interface_address", value: "2001:db8::1/64" },
            ],
          },
        ],
        [
          "/vyos/virtual-ethernet/batch",
          {
            interface: "veth2",
            operations: [{ op: "set_vif_c", value: "200:30" }, { op: "set_vif_c_address", value: "200:30:2001:db8::2/64" }],
          },
        ],
        [
          "/vyos/virtual-ethernet/batch",
          { interface: "veth0", operations: [{ op: "delete_peer_interface", value: "veth1" }, { op: "delete_interface" }] },
        ],
        ["/vyos/virtual-ethernet/batch", { interface: "veth0", operations: [{ op: "delete_interface" }] }],
      ]);
    });
  });

  it("throws a rejected commit's device error where both the interface and the VLAN dialogs read it", async () => {
    await withPost({ success: false, error: "Used peer-name veth1 is not configured" }, async () => {
      await assert.rejects(virtualEthernetService.batchConfigure("veth0", [op("delete_interface")]), (err: unknown) => {
        assert.equal(thrownMessage(err, "fallback"), "Used peer-name veth1 is not configured");
        assert.equal(caughtMessage(err, "fallback"), "Used peer-name veth1 is not configured");
        return true;
      });
    });
    await withPost({ success: false, error: null }, async () => {
      await assert.rejects(virtualEthernetService.deleteInterface(veth(), PEER), (err: unknown) => {
        assert.equal(thrownMessage(err, "fallback"), "fallback");
        return true;
      });
    });
  });
});
