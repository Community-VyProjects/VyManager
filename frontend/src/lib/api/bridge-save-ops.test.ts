import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  NO_BRIDGE_DRAFTS,
  bridgeAsVlanParent,
  bridgeDeleteOps,
  bridgeForm,
  bridgeMemberCandidates,
  bridgePorts,
  bridgeProblem,
  bridgeSaveOps,
  bridgeSubCapabilities,
  bridgeSupports,
  newMemberRow,
  bridgeWithDrafts,
  type BridgeContext,
  type BridgeForm,
  type BridgeProblem,
} from "./bridge-save-ops";
import { bridgeService, type BridgeCapabilities, type BridgeInterface, type BridgeMember } from "./bridge";
import { NO_VERIFY_SUB_RULES, vlanForm, vlanProblem, vlanSaveOps } from "./ethernet-save-ops";
import { apiClient } from "./client";
import { caughtMessage } from "../api-error";
import type { EthernetOp, SubInterfaceConfig, VIFConfig } from "./types/ethernet";

// ============================================================================
// Fixtures
// ============================================================================

/** The capabilities `get_capabilities` serves (1.4.3 with `v15` false, rolling 1.5 with it true). */
function bridgeCaps(v15: boolean): BridgeCapabilities {
  const f = (supported: boolean) => ({ supported, description: "" });
  const r = (min: number, max: number) => ({ min, max });
  return {
    version: v15 ? "2026.09.23-0027-rolling" : "1.4.3",
    features: {
      address_ipv6_network: f(v15),
      dhcpv6_no_request_dns: f(v15),
      dhcpv6_no_request_domain_name: f(v15),
      ipv6_interface_identifier: f(v15),
      member_bpdu_guard: f(v15),
      member_root_guard: f(v15),
      member_disable_learning: f(v15),
    },
    values: {
      protocol: ["802.1ad", "802.1q"],
      source_validation: ["strict", "loose", "disable"],
      accept_dad: ["0", "1", "2"],
      address_keywords: ["dhcp", "dhcpv6"],
      adjust_mss_keywords: ["clamp-mss-to-pmtu"],
    },
    ranges: {
      mtu: r(68, 16000),
      vlan_id: r(2, 4094),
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
      aging: r(10, 1000000),
      aging_disabled: r(0, 0),
      forwarding_delay: r(0, 200),
      hello_time: r(1, 10),
      max_age: r(1, 40),
      priority: r(0, 65535),
      member_cost: r(1, 65535),
      member_priority: r(1, 63),
      member_vlan: r(1, 4094),
    },
    defaults: {
      mtu: "1500",
      aging: "300",
      forwarding_delay: "14",
      hello_time: "2",
      max_age: "20",
      priority: "32768",
      protocol: "802.1q",
      member_cost: "100",
      member_priority: "32",
    },
  };
}
const CAPS14 = bridgeCaps(false);
const CAPS15 = bridgeCaps(true);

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

function member(name: string, over: Partial<BridgeMember> = {}): BridgeMember {
  return {
    name,
    cost: null,
    priority: null,
    native_vlan: null,
    allowed_vlan: [],
    isolated: false,
    bpdu_guard: false,
    root_guard: false,
    disable_learning: false,
    ...over,
  };
}

/** A loaded br0 with nothing else (a bare `interfaces bridge br0`). */
function bridge(over: Partial<BridgeInterface> = {}): BridgeInterface {
  return {
    ...emptySub(),
    name: "br0",
    type: "bridge",
    aging: null,
    forwarding_delay: null,
    hello_time: null,
    max_age: null,
    priority: null,
    protocol: null,
    stp: false,
    enable_vlan: false,
    igmp: { snooping: false, querier: false },
    members: [],
    vif: [],
    ...over,
  };
}

function vif(over: Partial<VIFConfig> = {}): VIFConfig {
  return { ...emptySub(), vlan_id: "10", egress_qos: null, ingress_qos: null, ...over };
}

/** The form of `original` (null: a new br1) after `change`. */
function edit(original: BridgeInterface | null, change: (f: BridgeForm) => void): BridgeForm {
  const f = structuredClone(bridgeForm(original));
  if (!original) f.name = "br1";
  change(f);
  return f;
}

/** A new member row named `name` with `over` filled in. */
function row(name: string, over: Partial<BridgeForm["members"][number]> = {}) {
  return { ...newMemberRow(), name, ...over };
}

const op = (name: string, ...args: string[]): EthernetOp => ({ op: name, args });
const names = (ops: EthernetOp[]) => ops.map((o) => o.op);
const key = (p: BridgeProblem | null) => p?.key ?? null;

/** The page: br0 and br7 are configured; eth3 has an address, eth4 a VRF. */
const CONTEXT: BridgeContext = {
  others: ["br0", "br7"],
  ports: [
    { name: "eth1", addresses: [], vrf: null },
    { name: "eth2", addresses: [], vrf: null },
    { name: "eth3", addresses: ["192.0.2.3/24"], vrf: null },
    { name: "eth4", addresses: [], vrf: "red" },
  ],
};

/** No problem first, then the ops: every emit test saves a state the device takes. */
function saveOps(original: BridgeInterface | null, form: BridgeForm, caps = CAPS15): EthernetOp[] {
  assert.equal(bridgeProblem(original, form, caps, { ...CONTEXT, others: [] }), null);
  return bridgeSaveOps(original, form, caps);
}

// ============================================================================
// Emit
// ============================================================================

describe("bridgeSaveOps", () => {
  it("creates with the bare set_interface, which commits alone", () => {
    assert.deepEqual(saveOps(null, edit(null, () => {})), [op("set_interface")]);
    assert.deepEqual(saveOps(null, edit(null, () => {}), CAPS14), [op("set_interface")]);
  });

  it("creates the bridge's own leaves and member ports after set_interface, the shared ones after them", () => {
    const ops = saveOps(
      null,
      edit(null, (f) => {
        f.aging = " 0 ";
        f.forwarding_delay = "0";
        f.hello_time = "10";
        f.max_age = "40";
        f.priority = "4097";
        f.protocol = "802.1ad";
        f.stp = true;
        f.enable_vlan = true;
        f.igmp_querier = true;
        f.members = [
          row(" eth1 ", { cost: "200", priority: "10", native_vlan: "10", allowed_vlan: [" 20-30 ", "40", "40"], isolated: true }),
          row("dum0", { bpdu_guard: true, disable_learning: true }),
        ];
        f.description = " lan ";
      }),
    );
    assert.deepEqual(ops, [
      op("set_interface"),
      op("set_aging", "0"),
      op("set_forwarding_delay", "0"),
      op("set_hello_time", "10"),
      op("set_max_age", "40"),
      op("set_priority", "4097"),
      op("set_protocol", "802.1ad"),
      op("set_stp"),
      op("set_enable_vlan"),
      op("set_igmp_querier"),
      op("set_member_interface", "eth1"),
      op("set_member_interface_cost", "eth1", "200"),
      op("set_member_interface_priority", "eth1", "10"),
      op("set_member_interface_native_vlan", "eth1", "10"),
      op("set_member_interface_allowed_vlan", "eth1", "20-30"),
      op("set_member_interface_allowed_vlan", "eth1", "40"),
      op("set_member_interface_isolated", "eth1"),
      op("set_member_interface", "dum0"),
      op("set_member_interface_bpdu_guard", "dum0"),
      op("set_member_interface_disable_learning", "dum0"),
      op("set_interface_description", "lan"),
    ]);
  });

  it("emits nothing for an untouched edit", () => {
    const loaded = bridge({
      aging: "600",
      priority: "4096",
      protocol: "802.1ad",
      stp: true,
      enable_vlan: true,
      igmp: { snooping: true, querier: true },
      members: [member("eth1", { cost: "200", native_vlan: "10", allowed_vlan: ["20-30", "40"], bpdu_guard: true }), member("eth2")],
      mirror: { configured: true, ingress: null, egress: null },
      vif: [vif()],
    });
    assert.deepEqual(saveOps(loaded, bridgeForm(loaded)), []);
    const loaded14 = bridge({ ...loaded, members: [member("eth1", { cost: "200" })] });
    assert.deepEqual(saveOps(loaded14, bridgeForm(loaded14), CAPS14), []);
  });

  it("sets a changed leaf, deletes a cleared one, and never re-creates the interface", () => {
    const loaded = bridge({
      aging: "600",
      forwarding_delay: "15",
      hello_time: "3",
      max_age: "25",
      priority: "4096",
      protocol: "802.1ad",
      stp: true,
    });
    const cleared = edit(loaded, (f) => {
      f.aging = "";
      f.forwarding_delay = "";
      f.hello_time = "";
      f.max_age = "";
      f.priority = "8192";
      f.protocol = "";
      f.stp = false;
    });
    assert.deepEqual(saveOps(loaded, cleared), [
      op("delete_aging"),
      op("delete_forwarding_delay"),
      op("delete_hello_time"),
      op("delete_max_age"),
      op("set_priority", "8192"),
      op("delete_protocol"),
      op("delete_stp"),
    ]);
    assert.ok(!names(saveOps(loaded, cleared)).includes("delete_interface"));
  });

  it("deletes IGMP as one node once both flags are off, and one flag otherwise", () => {
    const loaded = bridge({ igmp: { snooping: true, querier: true } });
    assert.deepEqual(saveOps(loaded, edit(loaded, (f) => { f.igmp_snooping = false; })), [op("delete_igmp_snooping")]);
    assert.deepEqual(saveOps(loaded, edit(loaded, (f) => { f.igmp_querier = false; })), [op("delete_igmp_querier")]);
    assert.deepEqual(saveOps(loaded, edit(loaded, (f) => { f.igmp_snooping = false; f.igmp_querier = false; })), [op("delete_igmp")]);
    const snooping = bridge({ igmp: { snooping: true, querier: false } });
    assert.deepEqual(saveOps(snooping, edit(snooping, (f) => { f.igmp_snooping = false; })), [op("delete_igmp")]);
  });

  it("diffs member ports by name and their leaves one by one, never deleting a kept port", () => {
    const loaded = bridge({
      enable_vlan: true,
      members: [member("eth1", { cost: "200", priority: "10", native_vlan: "10", allowed_vlan: ["20-30", "40"], isolated: true }), member("eth2")],
    });
    // A kept port's cleared and changed leaves.
    assert.deepEqual(
      saveOps(loaded, edit(loaded, (f) => {
        f.members[0] = { ...f.members[0], cost: "", priority: "11", native_vlan: "", allowed_vlan: ["40", "50"], isolated: false };
      })),
      [
        op("delete_member_interface_cost", "eth1"),
        op("set_member_interface_priority", "eth1", "11"),
        op("delete_member_interface_native_vlan", "eth1"),
        op("delete_member_interface_allowed_vlan", "eth1", "20-30"),
        op("set_member_interface_allowed_vlan", "eth1", "50"),
        op("delete_member_interface_isolated", "eth1"),
      ],
    );
    // A removed port and an added one.
    assert.deepEqual(saveOps(loaded, edit(loaded, (f) => { f.members = [f.members[0], row("eth5", { cost: "7" })]; })), [
      op("delete_member_interface", "eth2"),
      op("set_member_interface", "eth5"),
      op("set_member_interface_cost", "eth5", "7"),
    ]);
    // A port removed and picked again in the same edit stays: its leaves are diffed.
    assert.deepEqual(saveOps(loaded, edit(loaded, (f) => { f.members = [f.members[1], row("eth1")]; })), [
      op("delete_member_interface_cost", "eth1"),
      op("delete_member_interface_priority", "eth1"),
      op("delete_member_interface_native_vlan", "eth1"),
      op("delete_member_interface_allowed_vlan", "eth1", "20-30"),
      op("delete_member_interface_allowed_vlan", "eth1", "40"),
      op("delete_member_interface_isolated", "eth1"),
    ]);
    // The last port gone: the member node goes.
    assert.deepEqual(saveOps(loaded, edit(loaded, (f) => { f.members = []; })), [op("delete_member")]);
    // A blank row the user added and never filled is dropped.
    assert.deepEqual(saveOps(loaded, edit(loaded, (f) => { f.members.push(newMemberRow()); })), []);
  });

  it("deletes every member VLAN leaf in the same batch that turns VLAN awareness off", () => {
    const loaded = bridge({
      enable_vlan: true,
      members: [member("eth1", { native_vlan: "10", allowed_vlan: ["20-30"] }), member("eth2", { allowed_vlan: ["50"] })],
    });
    assert.deepEqual(saveOps(loaded, edit(loaded, (f) => { f.enable_vlan = false; })), [
      op("delete_enable_vlan"),
      op("delete_member_interface_native_vlan", "eth1"),
      op("delete_member_interface_allowed_vlan", "eth1", "20-30"),
      op("delete_member_interface_allowed_vlan", "eth2", "50"),
    ]);
    // Typed while VLAN awareness is off, the VLAN leaves are not sent.
    const plain = bridge({ members: [member("eth1")] });
    assert.deepEqual(saveOps(plain, edit(plain, (f) => { f.members[0].native_vlan = "10"; f.members[0].allowed_vlan = ["20"]; })), []);
  });

  it("sends no version-only leaf to a device that lacks it", () => {
    const form = edit(null, (f) => {
      f.members = [row("eth1", { bpdu_guard: true, root_guard: false, disable_learning: true, isolated: true })];
      f.dhcpv6_options.no_request_dns = true;
      f.ipv6.address_interface_identifier = "::1:2";
    });
    assert.deepEqual(names(saveOps(null, form, CAPS14)), ["set_interface", "set_member_interface", "set_member_interface_isolated"]);
    assert.deepEqual(names(saveOps(null, form)), [
      "set_interface",
      "set_member_interface",
      "set_member_interface_isolated",
      "set_member_interface_bpdu_guard",
      "set_member_interface_disable_learning",
      "set_dhcpv6_options_no_request_dns",
      "set_ipv6_address_interface_identifier",
    ]);
    assert.equal(bridgeSupports(CAPS14, "member_bpdu_guard"), false);
    assert.equal(bridgeSupports(null, "member_bpdu_guard"), false);
  });

  it("deletes a bare mirror before a redirect, and an emptied shared section as one node", () => {
    const loaded = bridge({ mirror: { configured: true, ingress: null, egress: null } });
    loaded.ip.adjust_mss = "1400";
    assert.deepEqual(saveOps(loaded, edit(bridge(), (f) => { f.redirect = "eth2"; })), [
      op("delete_mirror"),
      op("set_redirect", "eth2"),
      op("delete_ip"),
    ]);
  });

  it("deletes the whole interface with a name-only op", () => {
    assert.deepEqual(bridgeDeleteOps(), [op("delete_interface")]);
  });
});

// ============================================================================
// Save checks
// ============================================================================

describe("bridgeProblem", () => {
  const create = (change: (f: BridgeForm) => void, c: BridgeCapabilities | null = CAPS15) =>
    bridgeProblem(null, edit(null, change), c, CONTEXT);
  const change = (loaded: BridgeInterface, fn: (f: BridgeForm) => void, c = CAPS15) =>
    bridgeProblem(loaded, edit(loaded, fn), c, CONTEXT);

  it("passes a plain create and needs the capabilities", () => {
    assert.equal(create(() => {}), null);
    assert.deepEqual(create(() => {}, null), { key: "capabilitiesMissing", area: "basic" });
  });

  it("wants a new name of br and digits that is not configured", () => {
    assert.equal(key(create((f) => { f.name = " "; })), "nameRequired");
    for (const name of ["brX", "br", "Br1", "br 1", "bond0"]) {
      assert.equal(key(create((f) => { f.name = name; })), "namePattern", name);
    }
    assert.equal(create((f) => { f.name = " br12 "; }), null);
    assert.deepEqual(create((f) => { f.name = "br7"; }), {
      source: "bridge",
      key: "alreadyConfigured",
      area: "basic",
      values: { name: "br7" },
    });
    assert.equal(change(bridge({ name: "br7" }), (f) => { f.description = "x"; }), null);
  });

  it("reads the own ranges from the served capabilities, and number text as a problem", () => {
    for (const ok of ["0", "10", "1000000"]) assert.equal(create((f) => { f.aging = ok; }), null, ok);
    for (const bad of ["5", "1000001", "1e1"]) {
      assert.deepEqual(create((f) => { f.aging = bad; }), {
        source: "bridge",
        key: "agingRange",
        area: "bridge",
        values: { off: 0, min: 10, max: 1000000 },
      });
    }
    assert.equal(create((f) => { f.priority = "4097"; }), null);
    assert.deepEqual(create((f) => { f.priority = "65536"; }), {
      source: "bridge",
      key: "range",
      area: "bridge",
      field: "priority",
      values: { min: 0, max: 65535 },
    });
    assert.equal(create((f) => { f.forwarding_delay = "0"; f.max_age = "40"; }), null);
    assert.equal(create((f) => { f.forwarding_delay = "2"; f.max_age = "40"; f.stp = false; }), null);
    assert.equal(key(create((f) => { f.forwarding_delay = "201"; })), "range");
    assert.equal(key(create((f) => { f.hello_time = "0"; })), "range");
    assert.equal(key(create((f) => { f.max_age = "41"; })), "range");
    assert.equal(key(create((f) => { f.hello_time = "1.5"; })), "range");
    const narrow = { ...CAPS15, ranges: { ...CAPS15.ranges, hello_time: { min: 2, max: 3 } } };
    assert.deepEqual(create((f) => { f.hello_time = "4"; }, narrow)?.values, { min: 2, max: 3 });
  });

  it("refuses VLAN awareness off while the bridge has VIFs", () => {
    const loaded = bridge({ enable_vlan: true, vif: [vif()] });
    assert.deepEqual(change(loaded, (f) => { f.enable_vlan = false; }), {
      source: "bridge",
      key: "vlanAwareHasVifs",
      area: "bridge",
      values: { name: "br0" },
    });
    assert.equal(change(bridge({ enable_vlan: true }), (f) => { f.enable_vlan = false; }), null);
    assert.equal(change(loaded, (f) => { f.description = "x"; }), null);
  });

  it("checks each member port's values against the served ranges, naming the port", () => {
    const withRow = (r: ReturnType<typeof row>) => create((f) => { f.enable_vlan = true; f.members = [r]; });
    assert.deepEqual(withRow(row("eth1", { priority: "0" })), {
      source: "bridge",
      key: "memberPriorityRange",
      area: "members",
      values: { name: "eth1", min: 1, max: 63 },
    });
    assert.equal(key(withRow(row("eth1", { priority: "64" }))), "memberPriorityRange");
    assert.equal(withRow(row("eth1", { priority: "63", cost: "65535" })), null);
    assert.equal(key(withRow(row("eth1", { cost: "0" }))), "memberCostRange");
    assert.equal(key(withRow(row("eth1", { native_vlan: "4095" }))), "memberNativeVlanRange");
    // native-vlan equal to an allowed id commits.
    assert.equal(withRow(row("eth1", { native_vlan: "10", allowed_vlan: ["10", "1-4094"] })), null);
    for (const bad of ["0", "4095", "20-10", "10-10", "0-5", "x", "10-"]) {
      assert.deepEqual(withRow(row("eth1", { allowed_vlan: [bad] }))?.values, { name: "eth1", value: bad, min: 1, max: 4094 }, bad);
    }
    // A stored value (1.4 commits 10-10) does not hold an unrelated edit up.
    const loaded = bridge({ enable_vlan: true, members: [member("eth1", { allowed_vlan: ["10-10"] })] });
    assert.equal(change(loaded, (f) => { f.description = "x"; }), null);
    assert.equal(key(change(loaded, (f) => { f.members[0].allowed_vlan = ["10-10", "30-20"]; })), "memberAllowedVlanInvalid");
  });

  it("refuses BPDU guard and root guard together on one port", () => {
    assert.deepEqual(create((f) => { f.members = [row("eth1", { bpdu_guard: true, root_guard: true })]; }), {
      source: "bridge",
      key: "memberGuards",
      area: "members",
      values: { name: "eth1" },
    });
    assert.equal(create((f) => { f.members = [row("eth1", { bpdu_guard: true }), row("eth2", { root_guard: true })]; }), null);
    // Hidden on 1.4: never sent, never checked.
    assert.equal(create((f) => { f.members = [row("eth1", { bpdu_guard: true, root_guard: true })]; }, CAPS14), null);
  });

  it("refuses a new member that holds an address or a VRF, and leaves loaded members alone", () => {
    assert.deepEqual(create((f) => { f.members = [row("eth1"), row("eth3")]; })?.values, { name: "eth3" });
    assert.equal(key(create((f) => { f.members = [row("eth3")]; })), "memberHasAddress");
    assert.equal(key(create((f) => { f.members = [row("eth4")]; })), "memberHasVrf");
    // A port the page did not load: the device decides.
    assert.equal(create((f) => { f.members = [row("dum0")]; }), null);
    const loaded = bridge({ members: [member("eth3")] });
    assert.equal(change(loaded, (f) => { f.description = "x"; }), null);
  });

  it("refuses a row without a port that holds data, and a port listed twice", () => {
    assert.deepEqual(create((f) => { f.members = [row("eth1"), row("", { cost: "5" })]; }), {
      source: "bridge",
      key: "memberNameRequired",
      area: "members",
      values: { position: 2 },
    });
    assert.deepEqual(create((f) => { f.members = [row("eth1"), row(" eth1 ")]; })?.values, { name: "eth1" });
    // The position is the dialog's row, counted before an untouched blank row is dropped.
    assert.deepEqual(create((f) => { f.members = [row(""), row("", { cost: "5" })]; })?.values, { position: 2 });
  });

  it("flattens every loaded interface and its VLANs by kernel name for the member check", () => {
    const ports = bridgePorts([
      { name: "eth1", addresses: [], vrf: null, vif: [{ vlan_id: "10", addresses: ["192.0.2.10/24"], vrf: null }], vif_s: [] },
      {
        name: "bond0",
        addresses: [],
        vrf: null,
        vif: [],
        vif_s: [{ vlan_id: "20", addresses: [], vrf: "red", vif_c: [{ vlan_id: "30", addresses: ["198.51.100.1/24"], vrf: null }] }],
      },
      { name: "wg0", addresses: ["10.0.0.1/24"] },
      { name: "sstpc0", vrf: "blue" },
    ]);
    assert.deepEqual(ports, [
      { name: "eth1", addresses: [], vrf: null },
      { name: "eth1.10", addresses: ["192.0.2.10/24"], vrf: null },
      { name: "bond0", addresses: [], vrf: null },
      { name: "bond0.20", addresses: [], vrf: "red" },
      { name: "bond0.20.30", addresses: ["198.51.100.1/24"], vrf: null },
      { name: "wg0", addresses: ["10.0.0.1/24"], vrf: null },
      { name: "sstpc0", addresses: [], vrf: "blue" },
    ]);
    const context = { others: [], ports };
    const problem = (name: string) => key(bridgeProblem(null, edit(null, (f) => { f.name = "br9"; f.members = [row(name)]; }), CAPS15, context));
    assert.equal(problem("eth1.10"), "memberHasAddress");
    assert.equal(problem("bond0.20"), "memberHasVrf");
    assert.equal(problem("bond0.20.30"), "memberHasAddress");
    assert.equal(problem("wg0"), "memberHasAddress");
    assert.equal(problem("sstpc0"), "memberHasVrf");
    assert.equal(problem("eth1"), null);
  });

  it("runs the ethernet interface checks with the device's address rule", () => {
    assert.equal(key(create((f) => { f.addresses = ["2001:db8:5::/64"]; }, CAPS14)), "addressInvalid");
    assert.equal(create((f) => { f.addresses = ["2001:db8:5::/64"]; }), null);
    assert.equal(key(create((f) => { f.mirror_ingress = "eth2"; f.redirect = "eth3"; })), "mirrorWithRedirect");
    // The target can be picked before the name is typed.
    assert.equal(key(create((f) => { f.mirror_egress = "br77"; f.name = " br77 "; })), "mirrorSelf");
    assert.equal(key(create((f) => { f.dhcpv6_options.temporary = true; f.dhcpv6_options.parameters_only = true; })), "temporaryWithParametersOnly");
    assert.equal(key(create((f) => { f.dhcpv6_options.pd = [{ id: "0", length: "", interfaces: [] }]; })), "pdInterfaceRequired");
    assert.equal(
      key(create((f) => {
        f.dhcpv6_options.pd = [{ id: "0", length: "", interfaces: [{ name: "eth1", address: "", sla_id: "1" }, { name: "eth2", address: "", sla_id: "1" }] }];
      })),
      "pdSlaIdDuplicate",
    );
  });

  it("needs IPv6 off below the IPv6 minimum MTU, and keeps a changed MTU at or above each stored VIF's", () => {
    assert.deepEqual(create((f) => { f.mtu = "1279"; }), { key: "mtuNeedsIpv6Off", area: "basic", values: { min: 1280 } });
    assert.equal(create((f) => { f.mtu = "1279"; f.ipv6.address_no_default_link_local = true; }), null);
    const loaded = bridge({ mtu: "9000", enable_vlan: true, vif: [vif({ mtu: "2000" })] });
    assert.deepEqual(change(loaded, (f) => { f.mtu = "1900"; }), {
      key: "mtuBelowVlan",
      area: "basic",
      values: { vlan: "br0.10", mtu: "2000" },
    });
    assert.equal(change(loaded, (f) => { f.description = "x"; }), null);
  });

  it("checks and saves the allowed-VLAN text that was typed but not added", () => {
    const loaded = bridge({ enable_vlan: true, members: [member("eth1"), member("eth2")] });
    const saved = bridgeWithDrafts(bridgeForm(loaded), { ...NO_BRIDGE_DRAFTS, allowedVlan: ["", " 30 "] });
    assert.deepEqual(saveOps(loaded, saved), [op("set_member_interface_allowed_vlan", "eth2", "30")]);
    const bad = bridgeWithDrafts(bridgeForm(loaded), { ...NO_BRIDGE_DRAFTS, allowedVlan: ["0"] });
    assert.equal(key(bridgeProblem(loaded, bad, CAPS15, CONTEXT)), "memberAllowedVlanInvalid");
  });
});

describe("bridgeMemberCandidates", () => {
  it("offers every interface but lo, the bridge itself, other bridges' ports and bond members", () => {
    const shown = ["lo", "br0", "br1", "eth0", "eth1", "eth2", "dum0", "bond0", "eth3"].map((name) => ({ name }));
    const bridges = [
      { name: "br0", members: ["eth0"] },
      { name: "br1", members: ["eth1"] },
    ];
    assert.deepEqual(bridgeMemberCandidates(shown, "br0", bridges, ["eth3"]), ["br1", "eth0", "eth2", "dum0", "bond0"]);
  });
});

// ============================================================================
// Bridge vifs through the shared VLAN save-ops
// ============================================================================

describe("bridge vifs", () => {
  const sub = bridgeSubCapabilities(CAPS15)!;
  const parentOf = (over: Partial<BridgeInterface> = {}) => [bridgeAsVlanParent(bridge({ enable_vlan: true, ...over }))];
  const vifForm = (change: (f: ReturnType<typeof vlanForm>) => void, original: VIFConfig | null = null) => {
    const f = structuredClone(vlanForm(original, { parent: "br0" }));
    if (!original) f.vlan_id = "10";
    change(f);
    return f;
  };

  it("runs none of the shared verify at the vif level", () => {
    assert.deepEqual(NO_VERIFY_SUB_RULES, {
      temporaryExcludesParametersOnly: false, pdNeedsInterface: false, mirrorVerified: false, pdSlaIdUnique: false,
    });
    assert.equal(sub.rules, NO_VERIFY_SUB_RULES);
    const ok = (change: (f: ReturnType<typeof vlanForm>) => void) =>
      assert.equal(vlanProblem("vif", null, vifForm(change), sub, parentOf()), null);
    ok((f) => { f.mirror_ingress = "br0.10"; f.redirect = "eth2"; });
    ok((f) => { f.dhcpv6_options.temporary = true; f.dhcpv6_options.parameters_only = true; });
    ok((f) => { f.dhcpv6_options.pd = [{ id: "0", length: "56", interfaces: [] }]; });
    ok((f) => {
      f.dhcpv6_options.pd = [{ id: "0", length: "", interfaces: [{ name: "eth1", address: "", sla_id: "1" }, { name: "eth2", address: "", sla_id: "1" }] }];
    });
  });

  it("takes VIF ids 2-4094 and an MTU up to the bridge's, the default 1500 when unset", () => {
    assert.equal(vlanProblem("vif", null, vifForm((f) => { f.vlan_id = "1"; }), sub, parentOf())?.key, "range");
    assert.equal(vlanProblem("vif", null, vifForm((f) => { f.vlan_id = "2"; }), sub, parentOf()), null);
    assert.equal(vlanProblem("vif", null, vifForm((f) => { f.mtu = "1500"; }), sub, parentOf()), null);
    assert.equal(vlanProblem("vif", null, vifForm((f) => { f.mtu = "1501"; }), sub, parentOf())?.key, "mtuAboveParent");
    assert.equal(vlanProblem("vif", null, vifForm((f) => { f.mtu = "1400"; }), sub, parentOf({ mtu: "1400" })), null);
    assert.equal(vlanProblem("vif", null, vifForm((f) => { f.mtu = "1401"; }), sub, parentOf({ mtu: "1400" }))?.key, "mtuAboveParent");
    // Below 1280 the vif needs IPv6 off too.
    assert.equal(vlanProblem("vif", null, vifForm((f) => { f.mtu = "1279"; }), sub, parentOf())?.key, "mtuNeedsIpv6Off");
    assert.equal(sub.values.vif_s_protocol.length, 0);
  });

  it("emits the ethernet vif op names with the bridge capabilities", () => {
    const ops = vlanSaveOps("vif", null, vifForm((f) => { f.description = "v"; f.egress_qos = "0:1"; }), sub.rules);
    assert.deepEqual(ops, [op("set_vif", "10"), op("set_vif_description", "10", "v"), op("set_vif_egress_qos", "10", "0:1")]);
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

describe("bridgeService", () => {
  it("makes no POST for an empty diff", async () => {
    await withPost({ success: true }, async (posts) => {
      const loaded = bridge({ stp: true, members: [member("eth1")] });
      assert.deepEqual(await bridgeService.saveInterface(loaded, bridgeForm(loaded), CAPS15), { success: true });
      assert.deepEqual(await bridgeService.batchConfigure("br0", []), { success: true });
      assert.deepEqual(posts, []);
    });
  });

  it("posts the normalized diff once with colon-joined values, and no config refresh", async () => {
    await withPost({ success: true }, async (posts) => {
      const form = edit(null, (f) => {
        f.name = " br2 ";
        f.addresses = [" 2001:db8::1/64 "];
        f.enable_vlan = true;
        f.members = [row(" eth1 ", { allowed_vlan: [" 10-20 "] })];
      });
      await bridgeService.saveInterface(null, form, CAPS15);
      await bridgeService.deleteInterface("br0");
      assert.deepEqual(posts, [
        [
          "/vyos/bridge/batch",
          {
            interface: "br2",
            operations: [
              { op: "set_interface" },
              { op: "set_enable_vlan" },
              { op: "set_member_interface", value: "eth1" },
              { op: "set_member_interface_allowed_vlan", value: "eth1:10-20" },
              { op: "set_interface_address", value: "2001:db8::1/64" },
            ],
          },
        ],
        ["/vyos/bridge/batch", { interface: "br0", operations: [{ op: "delete_interface" }] }],
      ]);
    });
  });

  it("throws a rejected commit's device error", async () => {
    await withPost({ success: false, error: "Cannot use VLAN options on non VLAN aware bridge" }, async () => {
      await assert.rejects(bridgeService.deleteInterface("br0"), (err: unknown) => {
        assert.equal(caughtMessage(err, "fallback"), "Cannot use VLAN options on non VLAN aware bridge");
        return true;
      });
    });
  });
});
