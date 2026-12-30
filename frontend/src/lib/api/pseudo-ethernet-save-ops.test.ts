import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { IPV6_MIN_MTU } from "../validators/ipv6-min-mtu";
import {
  pseudoEthernetDeleteOps,
  pseudoEthernetForm,
  pseudoEthernetProblem,
  pseudoEthernetSaveOps,
  pseudoEthernetSubCapabilities,
  pseudoEthernetSupports,
  type PseudoEthernetForm,
  type PseudoEthernetPeer,
  type PseudoEthernetProblem,
} from "./pseudo-ethernet-save-ops";
import {
  pseudoEthernetAsVlanParent,
  pseudoEthernetService,
  type PseudoEthernetCapabilities,
  type PseudoEthernetInterface,
} from "./pseudo-ethernet";
import { NO_DRAFTS, vlanDeleteOps, vlanForm, vlanProblem, vlanSaveOps, withDrafts, type VlanForm } from "./ethernet-save-ops";
import { apiClient } from "./client";
import { caughtMessage } from "../api-error";
import type { EthernetOp, SubInterfaceConfig, VIFCConfig, VIFConfig, VIFSConfig } from "./types/ethernet";

// ============================================================================
// Fixtures
// ============================================================================

/** The capabilities `get_capabilities` serves (1.4.3 with `v15` false, rolling 1.5 with it true). */
function caps(v15: boolean): PseudoEthernetCapabilities {
  const f = (supported: boolean) => ({ supported, description: "" });
  const r = (min: number, max: number) => ({ min, max });
  return {
    version: v15 ? "1.5" : "1.4.3",
    features: {
      anycast_gateway: f(v15),
      dhcpv6_no_request_dns: f(v15),
      dhcpv6_no_request_domain_name: f(v15),
      ipv6_interface_identifier: f(v15),
      address_ipv6_network: f(v15),
    },
    values: {
      mode: ["private", "vepa", "bridge", "passthru"],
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
      adjust_mss: r(536, 65534),
      arp_cache_timeout: r(1, 86400),
      base_reachable_time: r(1, 86400),
      dup_addr_detect_transmits: r(0, 2147483647),
      dhcp_default_route_distance: r(1, 255),
      pd_id: r(0, 4294967295),
      pd_length: r(32, 64),
      pd_interface_address: r(0, 4294967295),
      pd_sla_id: r(0, 65535),
    },
    defaults: { mode: "private" },
  };
}
const CAPS14 = caps(false);
const CAPS15 = caps(true);
const SUB15 = pseudoEthernetSubCapabilities(CAPS15)!;

/** The empty sections GET /config always sends. */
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

/** A loaded peth0 over eth1 with nothing else. */
function peth(over: Partial<PseudoEthernetInterface> = {}): PseudoEthernetInterface {
  return {
    ...emptySub(),
    name: "peth0",
    type: "pseudo-ethernet",
    source_interface: "eth1",
    mode: null,
    anycast_gateway: false,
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

/** The form of `original` (null: a new peth1 over eth1) after `change`. */
function edit(original: PseudoEthernetInterface | null, change: (f: PseudoEthernetForm) => void): PseudoEthernetForm {
  const f = structuredClone(pseudoEthernetForm(original));
  if (!original) {
    f.name = "peth1";
    f.source_interface = "eth1";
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
const key = (p: PseudoEthernetProblem | null) => p?.problem ?? null;
const NO_OTHERS: PseudoEthernetPeer[] = [];

// ============================================================================
// Emit
// ============================================================================

/** Two delegated interfaces of one prefix delegation with one SLA id. */
const ONE_SLA_ID = [
  { id: "0", length: "", interfaces: [{ name: "dum96", address: "", sla_id: "1" }, { name: "dum97", address: "", sla_id: "1" }] },
];

describe("pseudoEthernetSaveOps", () => {
  it("creates with set_source_interface first and never the bare set_interface", () => {
    assert.deepEqual(pseudoEthernetSaveOps(null, edit(null, () => {}), CAPS15), [op("set_source_interface", "eth1")]);
    const ops = pseudoEthernetSaveOps(
      null,
      edit(null, (f) => {
        f.source_interface = " br0.100 ";
        f.mode = "bridge";
        f.description = " uplink ";
        f.addresses = [" 2001:db8::1/64 ", "dhcp", "2001:db8::1/64"];
        f.mtu = "9000";
        f.mac = "00:53:00:00:00:01";
        f.vrf = "red";
        f.disable = true;
        f.disable_link_detect = true;
        f.anycast_gateway = true;
      }),
      CAPS15,
    );
    assert.deepEqual(ops, [
      op("set_source_interface", "br0.100"),
      op("set_mode", "bridge"),
      op("set_interface_description", "uplink"),
      op("set_interface_address", "2001:db8::1/64"),
      op("set_interface_address", "dhcp"),
      op("set_interface_mtu", "9000"),
      op("set_interface_mac", "00:53:00:00:00:01"),
      op("set_interface_vrf", "red"),
      op("set_interface_disable"),
      op("set_disable_link_detect"),
      op("set_anycast_gateway"),
    ]);
    assert.ok(!names(ops).includes("set_interface"));
  });

  it("emits nothing for an untouched edit", () => {
    const loaded = peth({ description: "x", mode: "vepa", mirror: { configured: true, ingress: "eth3", egress: null } });
    loaded.dhcpv6_options.pd = [{ id: "0", length: null, interfaces: [] }];
    assert.deepEqual(pseudoEthernetSaveOps(loaded, pseudoEthernetForm(loaded), CAPS15), []);
    assert.deepEqual(pseudoEthernetSaveOps(loaded, pseudoEthernetForm(loaded), CAPS14), []);
  });

  it("changes the source interface and never deletes it", () => {
    const loaded = peth();
    assert.deepEqual(pseudoEthernetSaveOps(loaded, edit(loaded, (f) => { f.source_interface = "eth2"; }), CAPS15), [
      op("set_source_interface", "eth2"),
    ]);
    assert.deepEqual(pseudoEthernetSaveOps(loaded, edit(loaded, (f) => { f.source_interface = "  "; }), CAPS15), []);
  });

  it("sets a changed leaf and deletes a cleared one, never both, and never re-creates the interface", () => {
    const loaded = peth({ description: "old", mtu: "1500", mode: "bridge", mac: "00:53:00:00:00:01", vrf: "red", disable: true });
    const ops = pseudoEthernetSaveOps(
      loaded,
      edit(loaded, (f) => {
        f.description = "new";
        f.mtu = "";
        f.mode = "";
        f.mac = "";
        f.vrf = "";
        f.disable = false;
      }),
      CAPS15,
    );
    assert.deepEqual(ops, [
      op("delete_mode"),
      op("set_interface_description", "new"),
      op("delete_interface_mtu"),
      op("delete_interface_mac"),
      op("delete_interface_vrf"),
      op("delete_interface_disable"),
    ]);
    assert.deepEqual(
      pseudoEthernetSaveOps(loaded, edit(loaded, (f) => { f.mode = "passthru"; f.description = ""; }), CAPS15),
      [op("set_mode", "passthru"), op("delete_interface_description")],
    );
  });

  it("deletes a section the edit empties as one node, and a bare mirror before a redirect", () => {
    const loaded = peth({ mirror: { configured: true, ingress: null, egress: null } });
    loaded.ip.adjust_mss = "1400";
    loaded.ipv6.address_autoconf = true;
    loaded.ipv6.accept_dad = "1";
    loaded.dhcp_options.mtu = true;
    loaded.dhcpv6_options.rapid_commit = true;
    assert.deepEqual(pseudoEthernetSaveOps(loaded, edit(peth(), (f) => { f.redirect = "eth2"; }), CAPS15), [
      op("delete_mirror"),
      op("set_redirect", "eth2"),
      op("delete_dhcp_options"),
      op("delete_dhcpv6_options"),
      op("delete_ip"),
      op("delete_ipv6"),
    ]);
    // The emptied `ipv6 address` group goes as one node while another ipv6 leaf stays.
    assert.deepEqual(pseudoEthernetSaveOps(loaded, edit(loaded, (f) => { f.ipv6.address_autoconf = false; }), CAPS15), [
      op("delete_ipv6_address"),
    ]);
  });

  it("sends the anycast gateway only where the device has it", () => {
    const on = edit(null, (f) => { f.anycast_gateway = true; });
    assert.deepEqual(names(pseudoEthernetSaveOps(null, on, CAPS15)), ["set_source_interface", "set_anycast_gateway"]);
    assert.deepEqual(names(pseudoEthernetSaveOps(null, on, CAPS14)), ["set_source_interface"]);
    const loaded = peth({ anycast_gateway: true, mac: "00:53:00:00:00:01", source_interface: "br0" });
    assert.deepEqual(pseudoEthernetSaveOps(loaded, edit(loaded, (f) => { f.anycast_gateway = false; }), CAPS15), [
      op("delete_anycast_gateway"),
    ]);
  });

  it("sends no version-only leaf to a device that lacks it", () => {
    const form = edit(null, (f) => {
      f.dhcpv6_options.no_request_dns = true;
      f.dhcpv6_options.no_request_domain_name = true;
      f.dhcpv6_options.rapid_commit = true;
      f.ipv6.address_interface_identifier = "::1:2";
    });
    assert.deepEqual(names(pseudoEthernetSaveOps(null, form, CAPS14)), ["set_source_interface", "set_dhcpv6_options_rapid_commit"]);
    assert.deepEqual(names(pseudoEthernetSaveOps(null, form, CAPS15)), [
      "set_source_interface",
      "set_dhcpv6_options_no_request_dns",
      "set_dhcpv6_options_no_request_domain_name",
      "set_dhcpv6_options_rapid_commit",
      "set_ipv6_address_interface_identifier",
    ]);
    assert.equal(pseudoEthernetSupports(CAPS14, "anycast_gateway"), false);
    assert.equal(pseudoEthernetSupports(null, "anycast_gateway"), false);
  });

  it("deletes the whole interface with a name-only op", () => {
    assert.deepEqual(pseudoEthernetDeleteOps(), [op("delete_interface")]);
  });
});

// ============================================================================
// DHCPv6 rules that differ between the interface and its VLANs
// ============================================================================

describe("prefix delegation on the pseudo-ethernet interface", () => {
  const withPd = () => {
    const loaded = peth();
    loaded.dhcpv6_options.pd = [{ id: "0", length: "56", interfaces: [{ name: "eth2", address: "1", sla_id: "1" }] }];
    return loaded;
  };

  it("creates a PD without an interface as the bare node, or through its length", () => {
    const loaded = peth();
    const bare = edit(loaded, (f) => { f.dhcpv6_options.pd = [{ id: "3", length: "", interfaces: [] }]; });
    assert.equal(pseudoEthernetProblem(loaded, bare, CAPS15, NO_OTHERS), null);
    assert.deepEqual(pseudoEthernetSaveOps(loaded, bare, CAPS15), [op("set_dhcpv6_options_pd", "3")]);
    const sized = edit(loaded, (f) => { f.dhcpv6_options.pd = [{ id: "3", length: "60", interfaces: [] }]; });
    assert.equal(pseudoEthernetProblem(loaded, sized, CAPS15, NO_OTHERS), null);
    assert.deepEqual(pseudoEthernetSaveOps(loaded, sized, CAPS15), [op("set_dhcpv6_options_pd_length", "3", "60")]);
    // A row whose interface line was never filled is a PD without an interface.
    const blankRow = edit(loaded, (f) => {
      f.dhcpv6_options.pd = [{ id: "3", length: "", interfaces: [{ name: " ", address: "", sla_id: "" }] }];
    });
    assert.deepEqual(pseudoEthernetSaveOps(loaded, blankRow, CAPS15), [op("set_dhcpv6_options_pd", "3")]);
  });

  it("creates a PD with interfaces through them, as every level does", () => {
    const loaded = peth();
    const form = edit(loaded, (f) => {
      f.dhcpv6_options.pd = [{ id: "1", length: "60", interfaces: [{ name: "eth2", address: "1", sla_id: "3" }] }];
    });
    assert.deepEqual(pseudoEthernetSaveOps(loaded, form, CAPS15), [
      op("set_dhcpv6_options_pd_interface", "1", "eth2"),
      op("set_dhcpv6_options_pd_interface_address", "1", "eth2", "1"),
      op("set_dhcpv6_options_pd_interface_sla_id", "1", "eth2", "3"),
      op("set_dhcpv6_options_pd_length", "1", "60"),
    ]);
  });

  it("keeps the PD when its last interface goes, and removes it only with its row", () => {
    const loaded = withPd();
    const emptied = edit(loaded, (f) => { f.dhcpv6_options.pd[0].interfaces = []; });
    assert.equal(pseudoEthernetProblem(loaded, emptied, CAPS15, NO_OTHERS), null);
    assert.deepEqual(pseudoEthernetSaveOps(loaded, emptied, CAPS15), [op("delete_dhcpv6_options_pd_interface", "0", "eth2")]);
    // The only PD's row removed: nothing is left under dhcpv6-options.
    assert.deepEqual(pseudoEthernetSaveOps(loaded, edit(loaded, (f) => { f.dhcpv6_options.pd = []; }), CAPS15), [
      op("delete_dhcpv6_options"),
    ]);
    loaded.dhcpv6_options.duid = "00:01";
    assert.deepEqual(pseudoEthernetSaveOps(loaded, edit(loaded, (f) => { f.dhcpv6_options.pd = []; }), CAPS15), [
      op("delete_dhcpv6_options_pd", "0"),
    ]);
  });

  it("takes one SLA id twice, which its VLANs refuse", () => {
    const loaded = peth();
    const form = edit(loaded, (f) => { f.dhcpv6_options.pd = ONE_SLA_ID; });
    assert.equal(pseudoEthernetProblem(loaded, form, CAPS15, NO_OTHERS), null);
  });

  it("still checks the rows it keeps", () => {
    const loaded = peth();
    const check = (pd: PseudoEthernetForm["dhcpv6_options"]["pd"]) =>
      key(pseudoEthernetProblem(loaded, edit(loaded, (f) => { f.dhcpv6_options.pd = pd; }), CAPS15, NO_OTHERS));
    assert.equal(check([{ id: "x", length: "", interfaces: [] }]), "pdIdInvalid");
    assert.equal(check([{ id: "0", length: "65", interfaces: [] }]), "pdLengthRange");
    assert.equal(check([{ id: "0", length: "", interfaces: [] }, { id: "0", length: "", interfaces: [] }]), "pdIdDuplicate");
    assert.equal(check([{ id: "0", length: "", interfaces: [{ name: "", address: "1", sla_id: "" }] }]), "pdInterfaceNameRequired");
  });
});

describe("temporary with parameters-only", () => {
  it("commits on the pseudo-ethernet interface", () => {
    const loaded = peth();
    const form = edit(loaded, (f) => {
      f.dhcpv6_options.temporary = true;
      f.dhcpv6_options.parameters_only = true;
    });
    assert.equal(pseudoEthernetProblem(loaded, form, CAPS15, NO_OTHERS), null);
    assert.deepEqual(names(pseudoEthernetSaveOps(loaded, form, CAPS15)), [
      "set_dhcpv6_options_parameters_only",
      "set_dhcpv6_options_temporary",
    ]);
  });
});

describe("the VLANs of a pseudo-ethernet interface", () => {
  const parent = peth({ vif: [vif()], vif_s: [vifS({ vif_c: [vifC()] })] });
  const parents = [pseudoEthernetAsVlanParent(parent)];
  const levels = [
    { level: "vif", form: () => vlanForm(null, { parent: "peth0" }), id: "11", ids: ["11"], tag: "vif" },
    { level: "vif-s", form: () => vlanForm(null, { parent: "peth0" }), id: "201", ids: ["201"], tag: "vif_s" },
    { level: "vif-c", form: () => vlanForm(null, { parent: "peth0", sVlanId: "200" }), id: "31", ids: ["200", "31"], tag: "vif_c" },
  ] as const;

  it("reads the parent as the VLAN dialogs do", () => {
    assert.deepEqual(parents, [{ name: "peth0", description: null, mtu: null, vif: parent.vif, vif_s: parent.vif_s }]);
  });

  it("serves the device's flags and its address rule", () => {
    assert.deepEqual(SUB15.supports, {
      dhcpv6_no_request_dns: true,
      dhcpv6_no_request_domain_name: true,
      ipv6_interface_identifier: true,
    });
    assert.equal(SUB15.values, CAPS15.values);
    assert.equal(SUB15.ranges, CAPS15.ranges);
    assert.deepEqual(pseudoEthernetSubCapabilities(CAPS14)?.supports, {
      dhcpv6_no_request_dns: false,
      dhcpv6_no_request_domain_name: false,
      ipv6_interface_identifier: false,
    });
    assert.equal(SUB15.addressIpv6Network, true);
    assert.equal(pseudoEthernetSubCapabilities(CAPS14)?.addressIpv6Network, false);
    assert.equal(pseudoEthernetSubCapabilities(null), null);
  });

  for (const { level, form, id, ids, tag } of levels) {
    it(`keeps the ethernet DHCPv6 rules on a ${level}`, () => {
      const base = editVlan(form(), (f) => { f.vlan_id = id; });
      assert.equal(vlanProblem(level, null, base, SUB15, parents), null);
      assert.deepEqual(vlanSaveOps(level, null, base), [op(`set_${tag}`, ...ids)]);
      const both = editVlan(base, (f) => {
        f.dhcpv6_options.temporary = true;
        f.dhcpv6_options.parameters_only = true;
      });
      assert.equal(vlanProblem(level, null, both, SUB15, parents)?.problem, "temporaryWithParametersOnly");
      const barePd = editVlan(base, (f) => { f.dhcpv6_options.pd = [{ id: "0", length: "", interfaces: [] }]; });
      assert.equal(vlanProblem(level, null, barePd, SUB15, parents)?.problem, "pdInterfaceRequired");
      assert.ok(!names(vlanSaveOps(level, null, barePd)).some((name) => name.endsWith("dhcpv6_options_pd")));
      const oneSla = editVlan(base, (f) => { f.dhcpv6_options.pd = ONE_SLA_ID; });
      assert.equal(vlanProblem(level, null, oneSla, SUB15, parents)?.problem, "pdSlaIdDuplicate");
      assert.deepEqual(vlanDeleteOps(level, [...ids]), [op(`delete_${tag}`, ...ids)]);
    });
  }

  it("removes a VLAN's PD with its last interface", () => {
    const stored = vif();
    stored.dhcpv6_options.rapid_commit = true;
    stored.dhcpv6_options.pd = [{ id: "0", length: null, interfaces: [{ name: "eth2", address: null, sla_id: null }] }];
    const loaded = vlanForm(stored, { parent: "peth0" });
    assert.deepEqual(vlanSaveOps("vif", stored, editVlan(loaded, (f) => { f.dhcpv6_options.pd[0].interfaces = []; })), [
      op("delete_vif_dhcpv6_options_pd", "10", "0"),
    ]);
  });

  it("keeps vif and vif-s ids apart and a VLAN MTU at or below the interface's", () => {
    const taken = editVlan(vlanForm(null, { parent: "peth0" }), (f) => { f.vlan_id = "200"; });
    assert.equal(vlanProblem("vif", null, taken, SUB15, parents)?.problem, "vlanIdExists");
    const big = editVlan(vlanForm(null, { parent: "peth0" }), (f) => { f.vlan_id = "11"; f.mtu = "1501"; });
    assert.deepEqual(vlanProblem("vif", null, big, SUB15, parents), { problem: "mtuAboveParent", params: { vlan: "peth0.11", parent: "peth0", mtu: 1500 }, area: "basic" });
    assert.equal(vlanProblem("vif", null, big, null, parents)?.problem, "capabilitiesMissing");
  });
});

// ============================================================================
// Save checks
// ============================================================================

describe("pseudoEthernetProblem", () => {
  const create = (change: (f: PseudoEthernetForm) => void, others = NO_OTHERS, c: PseudoEthernetCapabilities | null = CAPS15) =>
    pseudoEthernetProblem(null, edit(null, change), c, others);

  it("passes an untouched edit and a plain create, and needs the capabilities", () => {
    const loaded = peth({ mode: "bridge" });
    assert.equal(pseudoEthernetProblem(loaded, pseudoEthernetForm(loaded), CAPS14, NO_OTHERS), null);
    assert.equal(create(() => {}), null);
    assert.deepEqual(create(() => {}, NO_OTHERS, null), { problem: "capabilitiesMissing", params: {}, area: "basic" });
  });

  it("wants a new name of peth and digits that is not configured", () => {
    assert.equal(key(create((f) => { f.name = "  "; })), "nameRequired");
    for (const name of ["pethX", "peth1a", "peth", "eth1", "peth 1", "Peth1"]) {
      assert.equal(key(create((f) => { f.name = name; })), "namePattern", name);
    }
    assert.equal(create((f) => { f.name = " peth12 "; }), null);
    const others = [{ name: "peth1", source_interface: "eth5", mode: null }];
    assert.deepEqual(create(() => {}, others), { problem: "nameExists", params: { name: "peth1" }, area: "basic" });
  });

  it("needs a source interface on create and on edit", () => {
    assert.deepEqual(create((f) => { f.source_interface = " "; }), { problem: "sourceInterfaceRequired", params: {}, area: "basic" });
    const loaded = peth();
    assert.equal(key(pseudoEthernetProblem(loaded, edit(loaded, (f) => { f.source_interface = ""; }), CAPS15, NO_OTHERS)), "sourceInterfaceRequired");
  });

  it("lets a passthru interface be the only pseudo-ethernet on its source interface", () => {
    const peers = [
      { name: "peth5", source_interface: "eth1", mode: "passthru" },
      { name: "peth6", source_interface: "eth2", mode: null },
      { name: "peth7", source_interface: "eth3", mode: "bridge" },
    ];
    const shared = (name: string) => ({ problem: "passthruShared", params: { name }, area: "basic" });
    // Placed on a source that a passthru interface uses.
    assert.deepEqual(create(() => {}, peers), shared("peth5"));
    // Switched to passthru on a source another interface uses.
    assert.deepEqual(create((f) => { f.source_interface = "eth2"; f.mode = "passthru"; }, peers), shared("peth6"));
    assert.equal(create((f) => { f.source_interface = "eth2"; f.mode = "bridge"; }, peers), null);
    assert.equal(create((f) => { f.source_interface = "eth9"; f.mode = "passthru"; }, peers), null);
    const loaded = peth({ source_interface: "eth3" });
    const moved = edit(loaded, (f) => { f.source_interface = "eth1"; });
    assert.deepEqual(pseudoEthernetProblem(loaded, moved, CAPS15, peers), shared("peth5"));
    const switched = edit(loaded, (f) => { f.mode = "passthru"; });
    assert.deepEqual(pseudoEthernetProblem(loaded, switched, CAPS15, peers), shared("peth7"));
  });

  it("reads an unset mode as the served default", () => {
    const passthruByDefault = { ...CAPS15, defaults: { ...CAPS15.defaults, mode: "passthru" } };
    const peers = [{ name: "peth6", source_interface: "eth1", mode: "bridge" }];
    assert.equal(create(() => {}, peers), null);
    assert.equal(key(create(() => {}, peers, passthruByDefault)), "passthruShared");
  });

  it("does not hold an unrelated edit up for a stored passthru collision", () => {
    const loaded = peth({ mode: "passthru" });
    const peers = [{ name: "peth5", source_interface: "eth1", mode: null }];
    assert.equal(pseudoEthernetProblem(loaded, edit(loaded, (f) => { f.description = "x"; }), CAPS15, peers), null);
    assert.equal(key(pseudoEthernetProblem(loaded, edit(loaded, (f) => { f.mode = "bridge"; }), CAPS15, peers)), null);
    assert.equal(key(pseudoEthernetProblem(loaded, edit(loaded, (f) => { f.source_interface = "eth2"; }), CAPS15, peers)), null);
  });

  it("wants a MAC address and a bridge source for an anycast gateway, where the device has one", () => {
    const anycast = (change: (f: PseudoEthernetForm) => void, c = CAPS15) =>
      key(create((f) => { f.anycast_gateway = true; f.source_interface = "br0.100"; f.mac = "00:53:00:00:00:01"; change(f); }, NO_OTHERS, c));
    assert.equal(anycast(() => {}), null);
    assert.equal(anycast((f) => { f.mac = ""; }), "anycastNeedsMac");
    assert.equal(anycast((f) => { f.source_interface = "eth1"; }), "anycastNeedsBridge");
    assert.equal(anycast((f) => { f.source_interface = "eth1"; f.mac = ""; }, CAPS14), null);
    // Clearing the MAC address of a stored anycast gateway.
    const loaded = peth({ anycast_gateway: true, source_interface: "br0", mac: "00:53:00:00:00:01" });
    assert.equal(key(pseudoEthernetProblem(loaded, edit(loaded, (f) => { f.mac = ""; }), CAPS15, NO_OTHERS)), "anycastNeedsMac");
    assert.equal(key(pseudoEthernetProblem(loaded, edit(loaded, (f) => { f.mac = ""; f.anycast_gateway = false; }), CAPS15, NO_OTHERS)), null);
  });

  it("runs the shared checks of the shared leaves", () => {
    assert.equal(key(create((f) => { f.mac = "00:53:00:00:00"; })), "macInvalid");
    assert.equal(key(create((f) => { f.addresses = ["192.0.2.300/24"]; })), "addressInvalid");
    assert.equal(create((f) => { f.addresses = ["dhcp", "dhcpv6", "192.0.2.1/24"]; }), null);
    assert.equal(key(create((f) => { f.mirror_ingress = "eth2"; f.redirect = "eth3"; })), "mirrorWithRedirect");
    // The target can be picked before the name is typed.
    assert.equal(key(create((f) => { f.mirror_egress = "peth7"; f.name = " peth7 "; })), "mirrorSelf");
    assert.equal(key(create((f) => { f.ipv6.address_eui64 = ["2001:db8::1/64"]; })), "eui64Invalid");
    assert.equal(key(create((f) => { f.ip.adjust_mss = "clamp"; })), "ipAdjustMssInvalid");
    assert.equal(create((f) => { f.ip.adjust_mss = "clamp-mss-to-pmtu"; f.ipv6.adjust_mss = "1400"; }), null);
    // 255 UTF-8 bytes: 85 CJK characters pass, 86 do not.
    assert.equal(create((f) => { f.description = "界".repeat(85); }), null);
    assert.deepEqual(create((f) => { f.description = "界".repeat(86); }), { problem: "descriptionTooLong", params: { max: 255 }, area: "basic" });
  });

  it("takes an IPv6 network address only where the device does", () => {
    const network = (f: PseudoEthernetForm) => { f.addresses = ["2001:db8:5::/64"]; };
    assert.equal(create(network, NO_OTHERS, CAPS15), null);
    assert.deepEqual(create(network, NO_OTHERS, CAPS14), { problem: "addressInvalid", params: { value: "2001:db8:5::/64" }, area: "basic" });
  });

  it("reads the MTU range from the served capabilities and rejects number text", () => {
    assert.equal(create((f) => { f.mtu = "16000"; }), null);
    assert.deepEqual(create((f) => { f.mtu = "16001"; }), { problem: "range", params: { min: 68, max: 16000 }, area: "basic", field: "mtu" });
    assert.equal(key(create((f) => { f.mtu = "64e"; })), "range");
    const narrow = { ...CAPS15, ranges: { ...CAPS15.ranges, mtu: { min: 100, max: 200 } } };
    assert.deepEqual(create((f) => { f.mtu = "201"; }, NO_OTHERS, narrow)?.params, { min: 100, max: 200 });
  });

  it("keeps a changed MTU at or above each stored VLAN's, and leaves a stored state alone", () => {
    const loaded = peth({ mtu: "9000", vif: [vif({ mtu: "2000" })], vif_s: [vifS({ vif_c: [vifC({ mtu: "1800" })] })] });
    assert.deepEqual(pseudoEthernetProblem(loaded, edit(loaded, (f) => { f.mtu = "1900"; }), CAPS15, NO_OTHERS), { problem: "mtuBelowVlan", params: { vlan: "peth0.10", mtu: "2000" }, area: "basic" });
    assert.equal(key(pseudoEthernetProblem(loaded, edit(loaded, (f) => { f.mtu = ""; }), CAPS15, NO_OTHERS)), "mtuBelowVlan");
    assert.equal(pseudoEthernetProblem(loaded, edit(loaded, (f) => { f.mtu = "2000"; }), CAPS15, NO_OTHERS), null);
    const stored = peth({ vif: [vif({ mtu: "2000" })] });
    assert.equal(pseudoEthernetProblem(stored, edit(stored, (f) => { f.description = "x"; }), CAPS15, NO_OTHERS), null);
  });

  it("takes an MTU below the IPv6 minimum only with IPv6 off on the interface", () => {
    const low = String(IPV6_MIN_MTU - 1);
    const refused = { problem: "mtuNeedsIpv6Off", params: { min: IPV6_MIN_MTU }, area: "basic" };
    const off = (f: PseudoEthernetForm) => { f.mtu = low; f.ipv6.address_no_default_link_local = true; };
    // The lab cases.
    assert.equal(create((f) => { f.mtu = String(IPV6_MIN_MTU); }), null);
    assert.deepEqual(create((f) => { f.mtu = low; }), refused);
    assert.equal(create(off), null);
    assert.equal(create((f) => { off(f); f.addresses = ["192.0.2.33/28"]; }), null);
    assert.deepEqual(create((f) => { off(f); f.addresses = ["2001:db8:91::1/64"]; }), refused);
    assert.deepEqual(create((f) => { off(f); f.addresses = ["dhcpv6"]; }), refused);
    assert.deepEqual(create((f) => { off(f); f.ipv6.address_autoconf = true; }), refused);
    assert.deepEqual(create((f) => { off(f); f.ipv6.address_eui64 = ["2001:db8:92::/64"]; }), refused);
    assert.deepEqual(create((f) => { off(f); f.ipv6.address_interface_identifier = "::9"; }), refused);
    // A stored state does not hold an unrelated edit up; a change of one of its leaves is checked.
    const stored = peth({ mtu: low });
    assert.equal(pseudoEthernetProblem(stored, edit(stored, (f) => { f.description = "x"; }), CAPS15, NO_OTHERS), null);
    assert.deepEqual(pseudoEthernetProblem(stored, edit(stored, (f) => { f.mtu = "1000"; }), CAPS15, NO_OTHERS), refused);
  });

  it("checks and saves the add-box text that was typed but not added", () => {
    const loaded = peth();
    const drafts = { ...NO_DRAFTS, addresses: " 192.0.2.1/24 ", eui64: "bad" };
    const saved = withDrafts(pseudoEthernetForm(loaded), drafts);
    assert.equal(key(pseudoEthernetProblem(loaded, saved, CAPS15, NO_OTHERS)), "eui64Invalid");
    const ok = withDrafts(pseudoEthernetForm(loaded), { ...NO_DRAFTS, addresses: " 192.0.2.1/24 " });
    assert.deepEqual(pseudoEthernetSaveOps(loaded, ok, CAPS15), [op("set_interface_address", "192.0.2.1/24")]);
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

describe("pseudoEthernetService", () => {
  it("makes no POST for an empty diff", async () => {
    await withPost({ success: true }, async (posts) => {
      const loaded = peth({ mode: "bridge" });
      assert.deepEqual(await pseudoEthernetService.saveInterface(loaded, pseudoEthernetForm(loaded), CAPS15), { success: true });
      assert.deepEqual(await pseudoEthernetService.batchConfigure("peth0", []), { success: true });
      assert.deepEqual(posts, []);
    });
  });

  it("posts the normalized diff with colon-joined values, the last part keeping its colons", async () => {
    await withPost({ success: true }, async (posts) => {
      const form = edit(null, (f) => {
        f.name = " peth2 ";
        f.addresses = [" 2001:db8::1/64 "];
        f.mac = "00:53:00:00:00:01";
      });
      await pseudoEthernetService.saveInterface(null, form, CAPS15);
      await pseudoEthernetService.batchConfigure("peth2", vlanSaveOps("vif-c", null, editVlan(vlanForm(null, { parent: "peth2", sVlanId: "200" }), (f) => {
        f.vlan_id = "30";
        f.addresses = ["2001:db8::2/64"];
      })));
      await pseudoEthernetService.deleteInterface("peth0");
      assert.deepEqual(posts, [
        [
          "/vyos/pseudo-ethernet/batch",
          {
            interface: "peth2",
            operations: [
              { op: "set_source_interface", value: "eth1" },
              { op: "set_interface_address", value: "2001:db8::1/64" },
              { op: "set_interface_mac", value: "00:53:00:00:00:01" },
            ],
          },
        ],
        [
          "/vyos/pseudo-ethernet/batch",
          {
            interface: "peth2",
            operations: [{ op: "set_vif_c", value: "200:30" }, { op: "set_vif_c_address", value: "200:30:2001:db8::2/64" }],
          },
        ],
        ["/vyos/pseudo-ethernet/batch", { interface: "peth0", operations: [{ op: "delete_interface" }] }],
      ]);
    });
  });

  it("throws a rejected commit's device error where both the interface and the VLAN dialogs read it", async () => {
    await withPost({ success: false, error: "Physical source-interface required" }, async () => {
      await assert.rejects(pseudoEthernetService.batchConfigure("peth0", [op("delete_interface")]), (err: unknown) => {
        assert.equal(caughtMessage(err, "fallback"), "Physical source-interface required");
        return true;
      });
    });
    await withPost({ success: false, error: null }, async () => {
      await assert.rejects(pseudoEthernetService.deleteInterface("peth0"), (err: unknown) => {
        assert.equal(caughtMessage(err, "fallback"), "fallback");
        return true;
      });
    });
  });
});
