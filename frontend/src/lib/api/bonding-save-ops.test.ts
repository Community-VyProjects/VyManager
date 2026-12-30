import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  NO_BONDING_DRAFTS,
  bondMemberCandidates,
  bondPortNames,
  bondingDeleteOps,
  bondingForm,
  bondingProblem,
  bondingSaveOps,
  bondingSupports,
  bondingWithDrafts,
  type BondingContext,
  type BondingForm,
  type BondingProblem,
} from "./bonding-save-ops";
import { bondingService, type BondingCapabilities, type BondingInterface } from "./bonding";
import { apiClient } from "./client";
import { caughtMessage } from "../api-error";
import type { EthernetOp, SubInterfaceConfig, VIFConfig, VIFSConfig } from "./types/ethernet";
import { MASKED_SECRET } from "../save-ops";

// ============================================================================
// Fixtures
// ============================================================================

/** The capabilities `get_capabilities` serves (1.4.3 with `v15` false, rolling 1.5 with it true). */
function bondingCaps(v15: boolean): BondingCapabilities {
  const f = (supported: boolean) => ({ supported, description: "" });
  const r = (min: number, max: number) => ({ min, max });
  return {
    version: v15 ? "2026.09.23-0027-rolling" : "1.4.3",
    features: {
      address_ipv6_network: f(v15),
      eapol: f(v15),
      dhcpv6_no_request_dns: f(v15),
      dhcpv6_no_request_domain_name: f(v15),
      ipv6_interface_identifier: f(v15),
    },
    values: {
      mode: ["802.3ad", "active-backup", "broadcast", "round-robin", "transmit-load-balance", "adaptive-load-balance", "xor-hash"],
      hash_policy: ["layer2", "layer2+3", "layer3+4", "encap2+3", "encap3+4"],
      lacp_rate: ["slow", "fast"],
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
      min_links: r(0, 16),
      mii_mon_interval: r(50, 1000),
      mii_mon_interval_disabled: r(0, 0),
      arp_monitor_interval: r(0, 4294967295),
      arp_monitor_targets: r(0, 16),
      evpn_es_df_pref: r(1, 65535),
      evpn_es_id: r(1, 65535),
    },
    defaults: { mtu: "1500", mode: "802.3ad", hash_policy: "layer2", lacp_rate: "slow" },
  };
}
const CAPS14 = bondingCaps(false);
const CAPS15 = bondingCaps(true);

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

/** A loaded bond0 with nothing else (a bare `interfaces bonding bond0`). */
function bond(over: Partial<BondingInterface> = {}): BondingInterface {
  return {
    ...emptySub(),
    name: "bond0",
    type: "bonding",
    mode: null,
    hash_policy: null,
    lacp_rate: null,
    min_links: null,
    mii_mon_interval: null,
    primary: null,
    system_mac: null,
    members: [],
    arp_monitor: { interval: null, targets: [] },
    evpn: { es_df_pref: null, es_id: null, es_sys_mac: null, uplink: false },
    eapol: { configured: false, ca_certificate: [], certificate: null, passphrase: null },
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

/** The form of `original` (null: a new bond1) after `change`. */
function edit(original: BondingInterface | null, change: (f: BondingForm) => void): BondingForm {
  const f = structuredClone(bondingForm(original));
  if (!original) f.name = "bond1";
  change(f);
  return f;
}

const op = (name: string, ...args: string[]): EthernetOp => ({ op: name, args });
const names = (ops: EthernetOp[]) => ops.map((o) => o.op);
const key = (p: BondingProblem | null) => p?.key ?? null;

/** The page: bond0 (and bond7, a bond with eth5) are configured; eth3 has an address, eth4 a VRF. */
const CONTEXT: BondingContext = {
  others: ["bond0", "bond7"],
  ethernet: [
    { name: "eth1", addresses: [], vrf: null },
    { name: "eth2", addresses: [], vrf: null },
    { name: "eth3", addresses: ["192.0.2.3/24"], vrf: null },
    { name: "eth4", addresses: [], vrf: "red" },
  ],
};

/** No problem first, then the ops: every emit test saves a state the device takes. */
function saveOps(original: BondingInterface | null, form: BondingForm, caps = CAPS15): EthernetOp[] {
  assert.equal(bondingProblem(original, form, caps, { ...CONTEXT, others: [] }), null);
  return bondingSaveOps(original, form, caps);
}

// ============================================================================
// Emit
// ============================================================================

describe("bondingSaveOps", () => {
  it("creates with the bare set_interface, which commits alone", () => {
    assert.deepEqual(saveOps(null, edit(null, () => {})), [op("set_interface")]);
    assert.deepEqual(saveOps(null, edit(null, () => {}), CAPS14), [op("set_interface")]);
  });

  it("creates the bond's own leaves after set_interface, the shared ones after them", () => {
    const ops = saveOps(
      null,
      edit(null, (f) => {
        f.mode = "active-backup";
        f.hash_policy = "layer3+4";
        f.lacp_rate = "fast";
        f.min_links = " 1 ";
        f.mii_mon_interval = "100";
        f.members = [" eth1 ", "eth2", "eth1"];
        f.primary = "eth1";
        f.description = " uplink ";
        f.mtu = "9000";
        f.arp_monitor = { interval: "200", targets: ["192.0.2.1", " 192.0.2.2 "] };
        f.evpn = { es_df_pref: "50", es_id: "00:11:22:33:44:55:66:77:88:99", es_sys_mac: "00:53:00:00:00:0a", uplink: true };
      }),
    );
    assert.deepEqual(ops, [
      op("set_interface"),
      op("set_mode", "active-backup"),
      op("set_hash_policy", "layer3+4"),
      op("set_lacp_rate", "fast"),
      op("set_min_links", "1"),
      op("set_mii_mon_interval", "100"),
      op("set_member_interface", "eth1"),
      op("set_member_interface", "eth2"),
      op("set_primary", "eth1"),
      op("set_interface_description", "uplink"),
      op("set_interface_mtu", "9000"),
      op("set_arp_monitor_interval", "200"),
      op("set_arp_monitor_target", "192.0.2.1"),
      op("set_arp_monitor_target", "192.0.2.2"),
      op("set_evpn_es_df_pref", "50"),
      op("set_evpn_es_id", "00:11:22:33:44:55:66:77:88:99"),
      op("set_evpn_es_sys_mac", "00:53:00:00:00:0a"),
      op("set_evpn_uplink"),
    ]);
  });

  it("emits nothing for an untouched edit, the masked passphrase included", () => {
    const loaded = bond({
      mode: "802.3ad",
      system_mac: "00:53:00:00:00:09",
      members: ["eth1", "eth2"],
      arp_monitor: { interval: "0", targets: ["192.0.2.1"] },
      evpn: { es_df_pref: "50", es_id: "7", es_sys_mac: "00:53:00:00:00:0a", uplink: true },
      eapol: { configured: true, ca_certificate: ["CA1"], certificate: "CERT1", passphrase: MASKED_SECRET },
      mirror: { configured: true, ingress: null, egress: null },
    });
    assert.deepEqual(saveOps(loaded, bondingForm(loaded)), []);
    const loaded14 = bond({ ...loaded, eapol: bond().eapol });
    assert.deepEqual(saveOps(loaded14, bondingForm(loaded14), CAPS14), []);
  });

  it("sets a changed leaf, deletes a cleared one, and never re-creates the interface", () => {
    const loaded = bond({
      mode: "802.3ad",
      hash_policy: "layer2+3",
      lacp_rate: "fast",
      min_links: "2",
      mii_mon_interval: "100",
      system_mac: "00:53:00:00:00:09",
    });
    const cleared = edit(loaded, (f) => {
      f.mode = "";
      f.hash_policy = "";
      f.lacp_rate = "";
      f.min_links = "";
      f.mii_mon_interval = "0";
      f.system_mac = "";
    });
    assert.deepEqual(saveOps(loaded, cleared), [
      op("delete_mode"),
      op("delete_hash_policy"),
      op("delete_lacp_rate"),
      op("delete_min_links"),
      op("set_mii_mon_interval", "0"),
      op("delete_system_mac"),
    ]);
    assert.ok(!names(saveOps(loaded, cleared)).includes("delete_interface"));
  });

  it("moves members by a set/delete diff and removes the member node when the list ends empty", () => {
    const loaded = bond({ mode: "active-backup", members: ["eth1", "eth2"], primary: "eth1" });
    assert.deepEqual(saveOps(loaded, edit(loaded, (f) => { f.members = ["eth1", "eth5"]; })), [
      op("delete_member_interface", "eth2"),
      op("set_member_interface", "eth5"),
    ]);
    assert.deepEqual(saveOps(loaded, edit(loaded, (f) => { f.members = []; f.primary = ""; })), [
      op("delete_member"),
      op("delete_primary"),
    ]);
  });

  it("deletes an emptied ARP monitor or EVPN section as one node, and single leaves otherwise", () => {
    const loaded = bond({
      mode: "active-backup",
      arp_monitor: { interval: "100", targets: ["192.0.2.1", "192.0.2.2"] },
      evpn: { es_df_pref: "50", es_id: "7", es_sys_mac: null, uplink: true },
    });
    assert.deepEqual(
      saveOps(loaded, edit(loaded, (f) => { f.arp_monitor = { interval: "", targets: [] }; f.evpn = bondingForm(bond()).evpn; })),
      [op("delete_arp_monitor"), op("delete_evpn")],
    );
    assert.deepEqual(
      saveOps(loaded, edit(loaded, (f) => { f.arp_monitor.interval = ""; f.arp_monitor.targets = ["192.0.2.2"]; f.evpn.uplink = false; f.evpn.es_id = ""; })),
      [
        op("delete_arp_monitor_interval"),
        op("delete_arp_monitor_target", "192.0.2.1"),
        op("delete_evpn_es_id"),
        op("delete_evpn_uplink"),
      ],
    );
    assert.deepEqual(saveOps(loaded, edit(loaded, (f) => { f.evpn.es_df_pref = ""; })), [op("delete_evpn_es_df_pref")]);
  });

  it("sends EAPoL only where the device has it, and never the mask", () => {
    const form = edit(null, (f) => { f.eapol = { certificate: "CERT1", ca_certificate: ["CA1"], passphrase: "secret" }; });
    assert.deepEqual(saveOps(null, form, CAPS14), [op("set_interface")]);
    assert.deepEqual(saveOps(null, form), [
      op("set_interface"),
      op("set_eapol_certificate", "CERT1"),
      op("set_eapol_ca_certificate", "CA1"),
      op("set_eapol_passphrase", "secret"),
    ]);
    const loaded = bond({ eapol: { configured: true, ca_certificate: ["CA1", "CA2"], certificate: "CERT1", passphrase: MASKED_SECRET } });
    assert.deepEqual(saveOps(loaded, edit(loaded, (f) => { f.eapol.passphrase = ""; })), [op("delete_eapol_passphrase")]);
    assert.deepEqual(saveOps(loaded, edit(loaded, (f) => { f.eapol.passphrase = "new"; })), [op("set_eapol_passphrase", "new")]);
    assert.deepEqual(saveOps(loaded, edit(loaded, (f) => { f.eapol.ca_certificate = ["CA1"]; })), [
      op("delete_eapol_ca_certificate", "CA2"),
    ]);
    // A cleared certificate cannot be deleted alone: the node goes.
    assert.deepEqual(saveOps(loaded, edit(loaded, (f) => { f.eapol.certificate = ""; })), [op("delete_eapol")]);
    assert.deepEqual(saveOps(loaded, edit(loaded, (f) => { f.eapol = { certificate: "", ca_certificate: [], passphrase: "" }; })), [
      op("delete_eapol"),
    ]);
  });

  it("deletes a bare mirror before a redirect, and an emptied shared section as one node", () => {
    const loaded = bond({ mirror: { configured: true, ingress: null, egress: null } });
    loaded.ip.adjust_mss = "1400";
    loaded.ipv6.address_autoconf = true;
    loaded.ipv6.accept_dad = "1";
    assert.deepEqual(saveOps(loaded, edit(bond(), (f) => { f.redirect = "eth2"; })), [
      op("delete_mirror"),
      op("set_redirect", "eth2"),
      op("delete_ip"),
      op("delete_ipv6"),
    ]);
    assert.deepEqual(saveOps(loaded, edit(loaded, (f) => { f.ipv6.address_autoconf = false; })), [op("delete_ipv6_address")]);
  });

  it("sends no version-only leaf to a device that lacks it", () => {
    const form = edit(null, (f) => {
      f.dhcpv6_options.no_request_dns = true;
      f.dhcpv6_options.no_request_domain_name = true;
      f.dhcpv6_options.rapid_commit = true;
      f.ipv6.address_interface_identifier = "::1:2";
    });
    assert.deepEqual(names(saveOps(null, form, CAPS14)), ["set_interface", "set_dhcpv6_options_rapid_commit"]);
    assert.deepEqual(names(saveOps(null, form)), [
      "set_interface",
      "set_dhcpv6_options_no_request_dns",
      "set_dhcpv6_options_no_request_domain_name",
      "set_dhcpv6_options_rapid_commit",
      "set_ipv6_address_interface_identifier",
    ]);
    assert.equal(bondingSupports(CAPS14, "eapol"), false);
    assert.equal(bondingSupports(null, "eapol"), false);
  });

  it("deletes the whole interface with a name-only op", () => {
    assert.deepEqual(bondingDeleteOps(), [op("delete_interface")]);
  });
});

// ============================================================================
// Save checks
// ============================================================================

describe("bondingProblem", () => {
  const create = (change: (f: BondingForm) => void, c: BondingCapabilities | null = CAPS15) =>
    bondingProblem(null, edit(null, change), c, CONTEXT);
  const change = (loaded: BondingInterface, fn: (f: BondingForm) => void, c = CAPS15) =>
    bondingProblem(loaded, edit(loaded, fn), c, CONTEXT);

  it("passes a plain create and needs the capabilities", () => {
    assert.equal(create(() => {}), null);
    assert.deepEqual(create(() => {}, null), { key: "capabilitiesMissing", area: "basic" });
  });

  it("wants a new name of bond and digits that is not configured", () => {
    assert.equal(key(create((f) => { f.name = " "; })), "nameRequired");
    for (const name of ["bondX", "bond", "Bond1", "bond 1", "eth1"]) {
      assert.equal(key(create((f) => { f.name = name; })), "namePattern", name);
    }
    assert.equal(create((f) => { f.name = " bond12 "; }), null);
    assert.deepEqual(create((f) => { f.name = "bond7"; }), {
      source: "bonding",
      key: "alreadyConfigured",
      area: "basic",
      values: { name: "bond7" },
    });
    // The name rules run on create only.
    assert.equal(change(bond({ name: "bond7" }), (f) => { f.description = "x"; }), null);
  });

  it("reads the own ranges from the served capabilities, and number text as a problem", () => {
    assert.deepEqual(create((f) => { f.min_links = "17"; }), {
      source: "bonding",
      key: "range",
      area: "bond",
      field: "minLinks",
      values: { min: 0, max: 16 },
    });
    assert.equal(key(create((f) => { f.min_links = "1e1"; })), "range");
    for (const ok of ["0", "50", "1000"]) assert.equal(create((f) => { f.mii_mon_interval = ok; }), null, ok);
    for (const bad of ["49", "1001", "1.5"]) {
      assert.deepEqual(create((f) => { f.mii_mon_interval = bad; }), {
        source: "bonding",
        key: "miiMonIntervalRange",
        area: "bond",
        values: { off: 0, min: 50, max: 1000 },
      });
    }
    const narrow = { ...CAPS15, ranges: { ...CAPS15.ranges, min_links: { min: 1, max: 2 } } };
    assert.deepEqual(create((f) => { f.min_links = "3"; }, narrow)?.values, { min: 1, max: 2 });
  });

  it("takes a unicast system MAC only in mode 802.3ad, the unset default", () => {
    assert.equal(create((f) => { f.system_mac = "00:53:00:00:00:09"; }), null);
    assert.equal(key(create((f) => { f.system_mac = "00:53:00:00:09"; })), "systemMacInvalid");
    assert.equal(key(create((f) => { f.system_mac = "01:00:5e:00:00:01"; })), "systemMacMulticast");
    assert.deepEqual(create((f) => { f.system_mac = "00:53:00:00:00:09"; f.mode = "round-robin"; })?.values, { mode: "round-robin" });
    const loaded = bond({ mode: "802.3ad", system_mac: "00:53:00:00:00:09" });
    assert.equal(key(change(loaded, (f) => { f.mode = "xor-hash"; })), "systemMacMode");
    const otherDefault = { ...CAPS15, defaults: { ...CAPS15.defaults, mode: "active-backup" } };
    assert.equal(key(create((f) => { f.system_mac = "00:53:00:00:00:09"; }, otherDefault)), "systemMacMode");
  });

  it("refuses a new member that holds an address or a VRF, and leaves loaded members alone", () => {
    assert.deepEqual(create((f) => { f.members = ["eth1", "eth3"]; })?.values, { name: "eth3" });
    assert.equal(key(create((f) => { f.members = ["eth3"]; })), "memberHasAddress");
    assert.equal(key(create((f) => { f.members = ["eth4"]; })), "memberHasVrf");
    // eth3 got its address after it joined: an unrelated edit still saves.
    const loaded = bond({ members: ["eth3"] });
    assert.equal(change(loaded, (f) => { f.description = "x"; }), null);
  });

  it("takes a primary member only in its modes and only from the members", () => {
    assert.deepEqual(create((f) => { f.members = ["eth1"]; f.primary = "eth1"; })?.values, { mode: "802.3ad" });
    assert.equal(key(create((f) => { f.mode = "active-backup"; f.members = ["eth1"]; f.primary = "eth2"; })), "primaryNotMember");
    for (const mode of ["active-backup", "transmit-load-balance", "adaptive-load-balance"]) {
      assert.equal(create((f) => { f.mode = mode; f.members = ["eth1"]; f.primary = "eth1"; }), null, mode);
    }
    const loaded = bond({ mode: "active-backup", members: ["eth1", "eth2"], primary: "eth1" });
    assert.equal(key(change(loaded, (f) => { f.members = ["eth2"]; })), "primaryNotMember");
    assert.equal(key(change(loaded, (f) => { f.mode = "round-robin"; })), "primaryMode");
    assert.equal(change(loaded, (f) => { f.description = "x"; }), null);
  });

  it("takes an ARP monitor interval above 0 only outside 802.3ad and the load-balance modes", () => {
    assert.equal(create((f) => { f.arp_monitor.interval = "0"; }), null);
    assert.equal(create((f) => { f.arp_monitor.targets = ["192.0.2.1"]; }), null);
    for (const mode of ["", "802.3ad", "adaptive-load-balance", "transmit-load-balance"]) {
      assert.equal(key(create((f) => { f.mode = mode; f.arp_monitor.interval = "100"; })), "arpIntervalMode", mode);
    }
    assert.equal(create((f) => { f.mode = "active-backup"; f.arp_monitor.interval = "100"; }), null);
    const loaded = bond({ mode: "active-backup", arp_monitor: { interval: "100", targets: [] } });
    assert.deepEqual(change(loaded, (f) => { f.mode = ""; })?.values, { mode: "802.3ad" });
    assert.equal(key(create((f) => { f.arp_monitor.interval = "-1"; })), "range");
  });

  it("takes at most the served number of IPv4 ARP monitor targets", () => {
    assert.deepEqual(create((f) => { f.arp_monitor.targets = ["192.0.2.300"]; })?.values, { value: "192.0.2.300" });
    assert.equal(key(create((f) => { f.arp_monitor.targets = ["2001:db8::1"]; })), "arpTargetInvalid");
    const targets = (n: number) => Array.from({ length: n }, (_, i) => `192.0.2.${i + 1}`);
    assert.equal(create((f) => { f.arp_monitor.targets = targets(16); }), null);
    assert.deepEqual(create((f) => { f.arp_monitor.targets = targets(17); })?.values, { max: 16 });
  });

  it("checks the EVPN segment values", () => {
    assert.equal(create((f) => { f.evpn.es_id = "65535"; }), null);
    assert.equal(create((f) => { f.evpn.es_id = "00:11:22:33:44:55:aa:bb:cc:dd"; }), null);
    for (const bad of ["70000", "0", "00:11:22:33:44:55"]) {
      assert.deepEqual(create((f) => { f.evpn.es_id = bad; })?.values, { min: 1, max: 65535 }, bad);
    }
    assert.equal(key(create((f) => { f.evpn.es_df_pref = "0"; })), "range");
    assert.equal(key(create((f) => { f.evpn.es_sys_mac = "00:53"; })), "esSysMacInvalid");
  });

  it("needs IPv6 off below the IPv6 minimum MTU (the shared ethernet problem)", () => {
    assert.deepEqual(create((f) => { f.mtu = "1279"; }), { key: "mtuNeedsIpv6Off", area: "basic", values: { min: 1280 } });
    assert.equal(create((f) => { f.mtu = "1279"; f.ipv6.address_no_default_link_local = true; }), null);
    assert.equal(key(create((f) => { f.mtu = "1279"; f.ipv6.address_no_default_link_local = true; f.addresses = ["dhcpv6"]; })), "mtuNeedsIpv6Off");
    assert.equal(key(create((f) => { f.mtu = "1279"; f.ipv6.address_no_default_link_local = true; f.ipv6.address_interface_identifier = "::1"; })), "mtuNeedsIpv6Off");
    assert.deepEqual(create((f) => { f.mtu = "67"; }), { key: "range", area: "basic", field: "mtu", values: { min: 68, max: 16000 } });
  });

  it("keeps a changed MTU at or above each stored VLAN's", () => {
    const loaded = bond({ mtu: "9000", vif: [vif({ mtu: "2000" })], vif_s: [vifS()] });
    assert.deepEqual(change(loaded, (f) => { f.mtu = "1900"; }), {
      key: "mtuBelowVlan",
      area: "basic",
      values: { vlan: "bond0.10", mtu: "2000" },
    });
    assert.equal(change(loaded, (f) => { f.description = "x"; }), null);
  });

  it("runs the shared checks with the device's address rule", () => {
    assert.equal(key(create((f) => { f.addresses = ["2001:db8:5::/64"]; }, CAPS14)), "addressInvalid");
    assert.equal(create((f) => { f.addresses = ["2001:db8:5::/64"]; }), null);
    assert.equal(key(create((f) => { f.mirror_ingress = "eth2"; f.redirect = "eth3"; })), "mirrorWithRedirect");
    // The target can be picked before the name is typed.
    assert.equal(key(create((f) => { f.mirror_egress = "bond8"; f.name = " bond8 "; })), "mirrorSelf");
    assert.equal(key(create((f) => { f.dhcpv6_options.temporary = true; f.dhcpv6_options.parameters_only = true; })), "temporaryWithParametersOnly");
    assert.equal(key(create((f) => { f.dhcpv6_options.pd = [{ id: "0", length: "", interfaces: [] }]; })), "pdInterfaceRequired");
    assert.equal(key(create((f) => { f.mac = "00:53"; })), "macInvalid");
  });

  it("runs the ethernet EAPoL checks where the device has EAPoL", () => {
    assert.equal(key(create((f) => { f.eapol.passphrase = "pw"; })), "eapolCertificateRequired");
    assert.equal(create((f) => { f.eapol.passphrase = "pw"; }, CAPS14), null);
    assert.equal(key(create((f) => { f.eapol = { certificate: "C", ca_certificate: [], passphrase: MASKED_SECRET }; })), "secretIsMask");
    const loaded = bond({ eapol: { configured: true, ca_certificate: [], certificate: "C", passphrase: MASKED_SECRET } });
    assert.equal(change(loaded, (f) => { f.description = "x"; }), null);
    assert.equal(key(change(loaded, (f) => { f.eapol.passphrase = `${MASKED_SECRET}x`; })), "secretContainsMask");
  });

  it("checks and saves the add-box text that was typed but not added", () => {
    const loaded = bond({ mode: "active-backup" });
    const saved = bondingWithDrafts(bondingForm(loaded), { ...NO_BONDING_DRAFTS, arpTargets: " 192.0.2.9 " });
    assert.deepEqual(saveOps(loaded, saved), [op("set_arp_monitor_target", "192.0.2.9")]);
    const bad = bondingWithDrafts(bondingForm(loaded), { ...NO_BONDING_DRAFTS, arpTargets: "x" });
    assert.equal(key(bondingProblem(loaded, bad, CAPS15, CONTEXT)), "arpTargetInvalid");
  });
});

describe("bondMemberCandidates", () => {
  it("offers the ethernet interfaces no other bond and no bridge holds", () => {
    const bonds = [
      { name: "bond0", members: ["eth1"] },
      { name: "bond7", members: ["eth5"] },
    ];
    assert.deepEqual(bondMemberCandidates(["eth1", "eth2", "eth3", "eth5"], "bond0", bonds, ["eth3"]), ["eth1", "eth2"]);
  });

  it("starts from the interface list's ethernet ports, without ethernet read too", () => {
    const shown = [
      { name: "bond0", type: "bonding" },
      { name: "br0", type: "bridge" },
      { name: "eth0", type: "ethernet" },
      { name: "eth0.10", type: "vif" },
      { name: "eth10", type: "ethernet" },
      { name: "eth2", type: "ethernet" },
      { name: "veth0", type: "virtual-ethernet" },
    ];
    // Only the list (bonding read without ethernet read): the page's ethernet config is empty.
    assert.deepEqual(bondPortNames(shown, []), ["eth0", "eth2", "eth10"]);
    // The page's ethernet config adds a port the list lacks; repeats collapse.
    assert.deepEqual(bondPortNames(shown, ["eth2", "eth3"]), ["eth0", "eth2", "eth3", "eth10"]);
    // A failed or forbidden list read leaves the page's ethernet config.
    assert.deepEqual(bondPortNames([], ["eth1"]), ["eth1"]);
    const bonds = [{ name: "bond1", members: ["eth2"] }];
    assert.deepEqual(bondMemberCandidates(bondPortNames(shown, []), "bond0", bonds, ["eth10"]), ["eth0"]);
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

describe("bondingService", () => {
  it("makes no POST for an empty diff", async () => {
    await withPost({ success: true }, async (posts) => {
      const loaded = bond({ mode: "active-backup", members: ["eth1"] });
      assert.deepEqual(await bondingService.saveInterface(loaded, bondingForm(loaded), CAPS15), { success: true });
      assert.deepEqual(posts, []);
    });
  });

  it("posts the normalized diff once with colon-joined values, and no config refresh", async () => {
    await withPost({ success: true }, async (posts) => {
      const form = edit(null, (f) => {
        f.name = " bond2 ";
        f.addresses = [" 2001:db8::1/64 "];
        f.system_mac = " 00:53:00:00:00:09 ";
        f.members = [" eth1 "];
      });
      await bondingService.saveInterface(null, form, CAPS15);
      await bondingService.deleteInterface("bond0");
      assert.deepEqual(posts, [
        [
          "/vyos/bonding/batch",
          {
            interface: "bond2",
            operations: [
              { op: "set_interface" },
              { op: "set_system_mac", value: "00:53:00:00:00:09" },
              { op: "set_member_interface", value: "eth1" },
              { op: "set_interface_address", value: "2001:db8::1/64" },
            ],
          },
        ],
        ["/vyos/bonding/batch", { interface: "bond0", operations: [{ op: "delete_interface" }] }],
      ]);
    });
  });

  it("throws a rejected commit's device error", async () => {
    await withPost({ success: false, error: "Actor MAC address only available in 802.3ad mode!" }, async () => {
      await assert.rejects(bondingService.deleteInterface("bond0"), (err: unknown) => {
        assert.equal(caughtMessage(err, "fallback"), "Actor MAC address only available in 802.3ad mode!");
        return true;
      });
    });
  });
});
