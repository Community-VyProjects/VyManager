import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  NO_DRAFTS,
  NO_VPP_ROWS,
  XCONNECT_MEMBER_COUNT,
  emptyVifForm,
  vppDeleteOps,
  vppForm,
  vppMemberOptions,
  vppMemberOwner,
  vppRemovalHold,
  vppMtuRange,
  vppOps,
  vppProblem,
  vppRanges,
  withDrafts,
  type VppForm,
  type VppProblemKey,
  type VppRows,
  type VppSaveContext,
} from "./vpp-save-ops";
import { DESCRIPTION_MAX_BYTES } from "../validators/description";
import { isInterfaceAddress } from "../validators/interface-address";
import {
  vppService,
  type VppAnyConfig,
  type VppBatchOperation,
  type VppBondingConfig,
  type VppBridgeConfig,
  type VppCapabilities,
  type VppGreConfig,
  type VppIpipConfig,
  type VppLoopbackConfig,
  type VppRanges,
  type VppSubType,
  type VppVxlanConfig,
  type VppXconnectConfig,
} from "./vpp";
import { apiClient } from "./client";

// ============================================================================
// Fixtures
// ============================================================================

function bond(over: Partial<VppBondingConfig> = {}): VppBondingConfig {
  return {
    name: "vppbond0", description: null, disabled: false, mode: null, hash_policy: null, mac: null,
    mtu: null, addresses: [], members: [], vif: [], ...over,
  };
}
function bridge(over: Partial<VppBridgeConfig> = {}): VppBridgeConfig {
  return { name: "vppbr1", description: null, members: [], ...over };
}
function gre(over: Partial<VppGreConfig> = {}): VppGreConfig {
  return {
    name: "vppgre0", description: null, disabled: false, addresses: [], mtu: null,
    remote: "192.0.2.2", source_address: "192.0.2.1", tunnel_type: "l3", key: null, ...over,
  };
}
function ipip(over: Partial<VppIpipConfig> = {}): VppIpipConfig {
  return {
    name: "vppipip0", description: null, disabled: false, addresses: [], mtu: null,
    remote: "192.0.2.2", source_address: "192.0.2.1", ...over,
  };
}
function loopback(over: Partial<VppLoopbackConfig> = {}): VppLoopbackConfig {
  return { name: "vpplo0", description: null, disabled: false, addresses: [], mac: null, mtu: null, vif: [], ...over };
}
function vxlan(over: Partial<VppVxlanConfig> = {}): VppVxlanConfig {
  return {
    name: "vppvxlan0", description: null, disabled: false, addresses: [], mtu: null,
    remote: "192.0.2.2", source_address: "192.0.2.1", vni: "10", ...over,
  };
}
function xconnect(over: Partial<VppXconnectConfig> = {}): VppXconnectConfig {
  return { name: "vppxcon0", description: null, disabled: false, members: ["eth1", "eth2"], ...over };
}

/** As the backend serves them on 1.5. */
const RANGES: VppRanges = {
  mtu: { min: 68, max: 16000 },
  ipv6_mtu: { min: 1280, max: 16000 },
  vlan_id: { min: 0, max: 4094 },
  gre_key: { min: 0, max: 4294967295 },
  vni: { min: 0, max: 16777214 },
};

const SETTINGS = ["eth1", "eth2", "eth3", "eth4"];

function rows(over: Partial<VppRows> = {}): VppRows {
  return { ...NO_VPP_ROWS, ...over };
}

function ctx(over: Partial<VppSaveContext> = {}): VppSaveContext {
  return { rows: rows(), settingsInterfaces: SETTINGS, vifAddressKeywords: ["dhcp", "dhcpv6"], ranges: RANGES, featureInterfaces: [], pppoeServerInterfaces: [], ...over };
}

/** A create form for the sub-type with the given fields. */
function createForm(subType: VppSubType, name: string, over: Partial<VppForm> = {}): VppForm {
  return { ...vppForm(subType, null, name), ...over };
}

/** The loaded row's form with the given fields changed. */
function edit(subType: VppSubType, row: VppAnyConfig, over: Partial<VppForm> = {}): VppForm {
  return { ...vppForm(subType, row), ...over };
}

const o = (op: string, value?: string): VppBatchOperation => (value === undefined ? { op } : { op, value });

function problemKey(subType: VppSubType, original: VppAnyConfig | null, form: VppForm, c = ctx()): VppProblemKey | null {
  return vppProblem(subType, original, form, c)?.key ?? null;
}

// ============================================================================
// Create
// ============================================================================

describe("create", () => {
  it("bonding: every leaf, then a bare create when the form sets nothing", () => {
    const form = createForm("bonding", "vppbond0", {
      description: "uplink", disable: true, mtu: "9000", mac: "02:00:00:00:00:01",
      mode: "802.3ad", hash_policy: "layer3+4", addresses: ["10.0.0.1/24"], members: ["eth1", "eth2"],
      vifs: [
        { vlan_id: "100", description: "v100", disable: true, mtu: "1500", addresses: ["10.1.0.1/24", "dhcp"] },
        emptyVifForm("200"),
      ],
    });
    assert.deepEqual(vppOps("bonding", null, form), [
      o("set_bonding_description", "uplink"),
      o("set_bonding_mtu", "9000"),
      o("set_bonding_mac", "02:00:00:00:00:01"),
      o("set_bonding_mode", "802.3ad"),
      o("set_bonding_hash_policy", "layer3+4"),
      o("set_bonding_disable"),
      o("set_bonding_address", "10.0.0.1/24"),
      o("set_bonding_member", "eth1"),
      o("set_bonding_member", "eth2"),
      o("set_bonding_vif_description", "100:v100"),
      o("set_bonding_vif_disable", "100"),
      o("set_bonding_vif_mtu", "100:1500"),
      o("set_bonding_vif_address", "100:10.1.0.1/24"),
      o("set_bonding_vif_address", "100:dhcp"),
      o("set_bonding_vif", "200"),
    ]);
    assert.deepEqual(vppOps("bonding", null, createForm("bonding", "vppbond0")), [o("set_bonding")]);
  });

  it("bridge: members with BVI, then bare", () => {
    const form = createForm("bridge", "vppbr1", {
      description: "bd", bridge_members: [{ interface: "vpplo0", bvi: true }, { interface: "eth1", bvi: false }],
    });
    assert.deepEqual(vppOps("bridge", null, form), [
      o("set_bridge_description", "bd"),
      o("set_bridge_member", "vpplo0"),
      o("set_bridge_member_bvi", "vpplo0"),
      o("set_bridge_member", "eth1"),
    ]);
    assert.deepEqual(vppOps("bridge", null, createForm("bridge", "vppbr1")), [o("set_bridge")]);
  });

  it("gre: full and minimal", () => {
    const full = createForm("gre", "vppgre0", {
      description: "t", disable: true, mtu: "1400", remote: "192.0.2.2", source_address: "192.0.2.1",
      tunnel_type: "teb", key: "42", addresses: ["10.9.0.1/30", "2001:db8::1/64"],
    });
    assert.deepEqual(vppOps("gre", null, full), [
      o("set_gre_description", "t"),
      o("set_gre_mtu", "1400"),
      o("set_gre_remote", "192.0.2.2"),
      o("set_gre_source_address", "192.0.2.1"),
      o("set_gre_tunnel_type", "teb"),
      o("set_gre_key", "42"),
      o("set_gre_disable"),
      o("set_gre_address", "10.9.0.1/30"),
      o("set_gre_address", "2001:db8::1/64"),
    ]);
    const minimal = createForm("gre", "vppgre0", { remote: "192.0.2.2", source_address: "192.0.2.1", tunnel_type: "l3" });
    assert.deepEqual(vppOps("gre", null, minimal), [
      o("set_gre_remote", "192.0.2.2"),
      o("set_gre_source_address", "192.0.2.1"),
      o("set_gre_tunnel_type", "l3"),
    ]);
  });

  it("ipip: full and minimal", () => {
    const full = createForm("ipip", "vppipip0", {
      description: "t", disable: true, mtu: "1400", remote: "192.0.2.2", source_address: "192.0.2.1", addresses: ["10.9.0.1/30"],
    });
    assert.deepEqual(vppOps("ipip", null, full), [
      o("set_ipip_description", "t"),
      o("set_ipip_mtu", "1400"),
      o("set_ipip_remote", "192.0.2.2"),
      o("set_ipip_source_address", "192.0.2.1"),
      o("set_ipip_disable"),
      o("set_ipip_address", "10.9.0.1/30"),
    ]);
    assert.deepEqual(vppOps("ipip", null, createForm("ipip", "vppipip0", { remote: "192.0.2.2", source_address: "192.0.2.1" })), [
      o("set_ipip_remote", "192.0.2.2"),
      o("set_ipip_source_address", "192.0.2.1"),
    ]);
  });

  it("loopback: full with mac and vifs, then bare", () => {
    const full = createForm("loopback", "vpplo0", {
      description: "lo", disable: true, mtu: "1500", mac: "02:00:00:00:00:02", addresses: ["10.255.0.1/32"],
      vifs: [{ vlan_id: "10", description: "", disable: false, mtu: "", addresses: ["dhcpv6"] }, emptyVifForm("0")],
    });
    assert.deepEqual(vppOps("loopback", null, full), [
      o("set_loopback_description", "lo"),
      o("set_loopback_mtu", "1500"),
      o("set_loopback_mac", "02:00:00:00:00:02"),
      o("set_loopback_disable"),
      o("set_loopback_address", "10.255.0.1/32"),
      o("set_loopback_vif_address", "10:dhcpv6"),
      o("set_loopback_vif", "0"),
    ]);
    assert.deepEqual(vppOps("loopback", null, createForm("loopback", "vpplo0")), [o("set_loopback")]);
  });

  it("vxlan: full and minimal", () => {
    const full = createForm("vxlan", "vppvxlan0", {
      description: "x", disable: true, mtu: "1450", remote: "192.0.2.2", source_address: "192.0.2.1", vni: "100",
      addresses: ["10.8.0.1/24"],
    });
    assert.deepEqual(vppOps("vxlan", null, full), [
      o("set_vxlan_description", "x"),
      o("set_vxlan_mtu", "1450"),
      o("set_vxlan_remote", "192.0.2.2"),
      o("set_vxlan_source_address", "192.0.2.1"),
      o("set_vxlan_vni", "100"),
      o("set_vxlan_disable"),
      o("set_vxlan_address", "10.8.0.1/24"),
    ]);
    const minimal = createForm("vxlan", "vppvxlan0", { remote: "192.0.2.2", source_address: "192.0.2.1", vni: "0" });
    assert.deepEqual(vppOps("vxlan", null, minimal), [
      o("set_vxlan_remote", "192.0.2.2"),
      o("set_vxlan_source_address", "192.0.2.1"),
      o("set_vxlan_vni", "0"),
    ]);
  });

  it("xconnect: full and minimal", () => {
    const full = createForm("xconnect", "vppxcon0", { description: "x", disable: true, members: ["eth1", "eth2"] });
    assert.deepEqual(vppOps("xconnect", null, full), [
      o("set_xconnect_description", "x"),
      o("set_xconnect_disable"),
      o("set_xconnect_member", "eth1"),
      o("set_xconnect_member", "eth2"),
    ]);
    assert.deepEqual(vppOps("xconnect", null, createForm("xconnect", "vppxcon0", { members: ["eth1", "eth2"] })), [
      o("set_xconnect_member", "eth1"),
      o("set_xconnect_member", "eth2"),
    ]);
  });

  it("leaves another sub-type owns are never sent", () => {
    const form = createForm("ipip", "vppipip0", {
      remote: "192.0.2.2", source_address: "192.0.2.1", vni: "5", tunnel_type: "l3", mac: "02:00:00:00:00:01",
      members: ["eth1"], vifs: [emptyVifForm("5")],
    });
    assert.deepEqual(vppOps("ipip", null, form).map((x) => x.op), ["set_ipip_remote", "set_ipip_source_address"]);
  });

  it("delete sends the sub-type's delete op", () => {
    for (const t of ["bonding", "bridge", "gre", "ipip", "loopback", "vxlan", "xconnect"] as VppSubType[]) {
      assert.deepEqual(vppDeleteOps(t), [o(`delete_${t}`)]);
    }
  });
});

// ============================================================================
// Edit
// ============================================================================

describe("edit", () => {
  const loaded: [VppSubType, VppAnyConfig][] = [
    ["bonding", bond({ members: ["eth1"], addresses: ["10.0.0.1/24"], vif: [{ vlan_id: "100", description: "d", disabled: true, addresses: ["dhcp"], mtu: "1500" }] })],
    ["bridge", bridge({ members: [{ interface: "vpplo0", bvi: true }, { interface: "eth1", bvi: false }] })],
    ["gre", gre({ key: "7", mtu: "1400", addresses: ["10.0.0.1/30"] })],
    ["ipip", ipip({ addresses: ["10.0.0.1/30"] })],
    ["loopback", loopback({ mac: "02:00:00:00:00:02", vif: [{ vlan_id: "0", description: null, disabled: false, addresses: [], mtu: null }] })],
    ["vxlan", vxlan({ description: "x" })],
    ["xconnect", xconnect()],
  ];

  it("an untouched edit emits nothing for every sub-type", () => {
    for (const [t, row] of loaded) assert.deepEqual(vppOps(t, row, vppForm(t, row)), [], t);
  });

  it("a bond with no mode or hash policy loads them unset and an untouched save leaves them alone", () => {
    const row = bond();
    const form = vppForm("bonding", row);
    assert.equal(form.mode, "");
    assert.equal(form.hash_policy, "");
    assert.deepEqual(vppOps("bonding", row, form), []);
  });

  it("picking none for mode and hash policy deletes them; changing one sets it", () => {
    const row = bond({ mode: "802.3ad", hash_policy: "layer2" });
    assert.deepEqual(vppOps("bonding", row, edit("bonding", row, { mode: "", hash_policy: "layer2+3" })), [
      o("delete_bonding_mode"),
      o("set_bonding_hash_policy", "layer2+3"),
    ]);
  });

  it("each cleared leaf emits its delete", () => {
    const b = bond({ description: "d", disabled: true, mtu: "9000", mac: "02:00:00:00:00:01", mode: "xor-hash", hash_policy: "layer2" });
    assert.deepEqual(vppOps("bonding", b, edit("bonding", b, { description: "", disable: false, mtu: "", mac: "", mode: "", hash_policy: "" })), [
      o("delete_bonding_description"),
      o("delete_bonding_mtu"),
      o("delete_bonding_mac"),
      o("delete_bonding_mode"),
      o("delete_bonding_hash_policy"),
      o("delete_bonding_disable"),
    ]);
    const g = gre({ description: "d", disabled: true, mtu: "1400", key: "5" });
    assert.deepEqual(vppOps("gre", g, edit("gre", g, { description: " ", disable: false, mtu: "", key: "", remote: "", source_address: "", tunnel_type: "" })), [
      o("delete_gre_description"),
      o("delete_gre_mtu"),
      o("delete_gre_remote"),
      o("delete_gre_source_address"),
      o("delete_gre_tunnel_type"),
      o("delete_gre_key"),
      o("delete_gre_disable"),
    ]);
    const i = ipip({ description: "d", disabled: true, mtu: "1400" });
    assert.deepEqual(vppOps("ipip", i, edit("ipip", i, { description: "", disable: false, mtu: "", remote: "", source_address: "" })), [
      o("delete_ipip_description"),
      o("delete_ipip_mtu"),
      o("delete_ipip_remote"),
      o("delete_ipip_source_address"),
      o("delete_ipip_disable"),
    ]);
    const l = loopback({ description: "d", disabled: true, mtu: "1500", mac: "02:00:00:00:00:02" });
    assert.deepEqual(vppOps("loopback", l, edit("loopback", l, { description: "", disable: false, mtu: "", mac: "" })), [
      o("delete_loopback_description"),
      o("delete_loopback_mtu"),
      o("delete_loopback_mac"),
      o("delete_loopback_disable"),
    ]);
    const v = vxlan({ description: "d", disabled: true, mtu: "1450" });
    assert.deepEqual(vppOps("vxlan", v, edit("vxlan", v, { description: "", disable: false, mtu: "", remote: "", source_address: "", vni: "" })), [
      o("delete_vxlan_description"),
      o("delete_vxlan_mtu"),
      o("delete_vxlan_remote"),
      o("delete_vxlan_source_address"),
      o("delete_vxlan_vni"),
      o("delete_vxlan_disable"),
    ]);
    const x = xconnect({ description: "d", disabled: true });
    assert.deepEqual(vppOps("xconnect", x, edit("xconnect", x, { description: "", disable: false })), [
      o("delete_xconnect_description"),
      o("delete_xconnect_disable"),
    ]);
    const br = bridge({ description: "d" });
    assert.deepEqual(vppOps("bridge", br, edit("bridge", br, { description: "" })), [o("delete_bridge_description")]);
  });

  it("a changed single-value leaf is set, never deleted first", () => {
    const v = vxlan();
    assert.deepEqual(vppOps("vxlan", v, edit("vxlan", v, { vni: "11", remote: "192.0.2.9" })), [
      o("set_vxlan_remote", "192.0.2.9"),
      o("set_vxlan_vni", "11"),
    ]);
  });

  it("address lists: add and remove one each, empty sends the bulk delete", () => {
    for (const t of ["bonding", "gre", "ipip", "loopback", "vxlan"] as VppSubType[]) {
      const base = loaded.find(([s]) => s === t)![1];
      const row = { ...base, addresses: ["10.0.0.1/24", "10.0.1.1/24"] } as VppAnyConfig;
      assert.deepEqual(vppOps(t, row, edit(t, row, { addresses: ["10.0.1.1/24", "10.0.2.1/24"] })), [
        o(`delete_${t}_address`, "10.0.0.1/24"),
        o(`set_${t}_address`, "10.0.2.1/24"),
      ], t);
      assert.deepEqual(vppOps(t, row, edit(t, row, { addresses: [] })), [o(`delete_${t}_addresses`)], t);
    }
  });

  it("an IPv6 address retyped in another case or spelling is the same address", () => {
    const row = loopback({ addresses: ["2001:DB8::1/64"] });
    assert.deepEqual(vppOps("loopback", row, edit("loopback", row, { addresses: ["2001:db8:0::1/64"] })), []);
  });

  it("member lists: add and remove one each, empty sends the bulk delete", () => {
    const b = bond({ members: ["eth1", "eth2"] });
    assert.deepEqual(vppOps("bonding", b, edit("bonding", b, { members: ["eth2", "eth3"] })), [
      o("delete_bonding_member", "eth1"),
      o("set_bonding_member", "eth3"),
    ]);
    assert.deepEqual(vppOps("bonding", b, edit("bonding", b, { members: [] })), [o("delete_bonding_members")]);
    const x = xconnect();
    assert.deepEqual(vppOps("xconnect", x, edit("xconnect", x, { members: ["eth1", "eth3"] })), [
      o("delete_xconnect_member", "eth2"),
      o("set_xconnect_member", "eth3"),
    ]);
    assert.deepEqual(vppOps("xconnect", x, edit("xconnect", x, { members: [] })), [o("delete_xconnect_members")]);
  });

  it("bridge members: BVI toggled both ways, one removed, one added, all removed", () => {
    const row = bridge({ members: [{ interface: "vpplo0", bvi: true }, { interface: "eth1", bvi: false }, { interface: "eth2", bvi: false }] });
    assert.deepEqual(
      vppOps("bridge", row, edit("bridge", row, {
        bridge_members: [{ interface: "vpplo0", bvi: false }, { interface: "eth1", bvi: false }, { interface: "vpplo1", bvi: true }],
      })),
      [
        o("delete_bridge_member", "eth2"),
        o("delete_bridge_member_bvi", "vpplo0"),
        o("set_bridge_member", "vpplo1"),
        o("set_bridge_member_bvi", "vpplo1"),
      ],
    );
    const plain = bridge({ members: [{ interface: "vpplo0", bvi: false }] });
    assert.deepEqual(vppOps("bridge", plain, edit("bridge", plain, { bridge_members: [{ interface: "vpplo0", bvi: true }] })), [
      o("set_bridge_member_bvi", "vpplo0"),
    ]);
    assert.deepEqual(vppOps("bridge", row, edit("bridge", row, { bridge_members: [] })), [o("delete_bridge_members")]);
  });

  it("vifs: removed, added bare, added with leaves, and each kept leaf changed or cleared", () => {
    for (const t of ["bonding", "loopback"] as const) {
      const vif = (vlan_id: string, over: object = {}) => ({ vlan_id, description: null, disabled: false, addresses: [] as string[], mtu: null, ...over });
      const row = (t === "bonding" ? bond : loopback)({
        vif: [
          vif("10"),
          vif("20", { description: "d", disabled: true, mtu: "1500", addresses: ["10.2.0.1/24", "dhcp"] }),
          vif("30", { addresses: ["10.3.0.1/24"] }),
        ],
      });
      const form = edit(t, row, {
        vifs: [
          { vlan_id: "20", description: "", disable: false, mtu: "", addresses: ["dhcp", "10.2.1.1/24"] },
          { vlan_id: "30", description: "new", disable: true, mtu: "9000", addresses: [] },
          emptyVifForm("40"),
          { vlan_id: "50", description: "", disable: false, mtu: "1400", addresses: [] },
        ],
      });
      assert.deepEqual(vppOps(t, row, form), [
        o(`delete_${t}_vif`, "10"),
        o(`delete_${t}_vif_description`, "20"),
        o(`delete_${t}_vif_disable`, "20"),
        o(`delete_${t}_vif_mtu`, "20"),
        o(`delete_${t}_vif_address`, "20:10.2.0.1/24"),
        o(`set_${t}_vif_address`, "20:10.2.1.1/24"),
        o(`set_${t}_vif_description`, "30:new"),
        o(`set_${t}_vif_disable`, "30"),
        o(`set_${t}_vif_mtu`, "30:9000"),
        o(`delete_${t}_vif_addresses`, "30"),
        o(`set_${t}_vif`, "40"),
        o(`set_${t}_vif_mtu`, "50:1400"),
      ], t);
    }
  });

  it("an IPv6 vif address keeps its colons after the vlan id", () => {
    const row = loopback();
    const form = edit("loopback", row, { vifs: [{ ...emptyVifForm("7"), addresses: ["2001:db8::7/64"] }] });
    assert.deepEqual(vppOps("loopback", row, form), [o("set_loopback_vif_address", "7:2001:db8::7/64")]);
  });

  it("loopback mac: set, change, clear", () => {
    const none = loopback();
    assert.deepEqual(vppOps("loopback", none, edit("loopback", none, { mac: "02:00:00:00:00:03" })), [o("set_loopback_mac", "02:00:00:00:00:03")]);
    const has = loopback({ mac: "02:00:00:00:00:03" });
    assert.deepEqual(vppOps("loopback", has, edit("loopback", has, { mac: "02:00:00:00:00:04" })), [o("set_loopback_mac", "02:00:00:00:00:04")]);
    assert.deepEqual(vppOps("loopback", has, edit("loopback", has, { mac: "" })), [o("delete_loopback_mac")]);
  });

  it("padded and blank values are normalized before the diff", () => {
    const row = bond({ description: "d", members: ["eth1"], addresses: ["10.0.0.1/24"], vif: [{ vlan_id: "5", description: null, disabled: false, addresses: [], mtu: null }] });
    const form = edit("bonding", row, {
      description: "  d ",
      members: [" eth1 ", "", "eth1"],
      addresses: ["10.0.0.1/24 ", "  "],
      vifs: [{ vlan_id: " 5 ", description: " ", disable: false, mtu: " ", addresses: [""] }, emptyVifForm(" ")],
    });
    assert.deepEqual(vppOps("bonding", row, form), []);
    assert.deepEqual(vppOps("bonding", row, edit("bonding", row, { mtu: " 1500 " })), [o("set_bonding_mtu", "1500")]);
    assert.deepEqual(vppOps("bonding", null, createForm("bonding", " vppbond3 ", { description: "   " })), [o("set_bonding")]);
  });

  it("whole numbers: a stored padded leaf typed plain, or a plain one typed padded, is no change", () => {
    const padded = bond({ mtu: "01500", vif: [{ vlan_id: "5", description: null, disabled: false, addresses: [], mtu: "01400" }] });
    assert.deepEqual(vppOps("bonding", padded, edit("bonding", padded)), []);
    assert.deepEqual(vppOps("bonding", padded, edit("bonding", padded, {
      mtu: "1500", vifs: [{ ...emptyVifForm("5"), mtu: "1400" }],
    })), []);
    const plain = bond({ mtu: "1500", vif: [{ vlan_id: "5", description: null, disabled: false, addresses: [], mtu: "1400" }] });
    assert.deepEqual(vppOps("bonding", plain, edit("bonding", plain, {
      mtu: " 01500 ", vifs: [{ ...emptyVifForm("05"), mtu: "001400" }],
    })), []);
    const g = gre({ key: "07" });
    assert.deepEqual(vppOps("gre", g, edit("gre", g, { key: "7" })), []);
    assert.deepEqual(vppOps("gre", gre({ key: "7" }), edit("gre", gre({ key: "7" }), { key: "007" })), []);
    const vx = vxlan({ vni: "010" });
    assert.deepEqual(vppOps("vxlan", vx, edit("vxlan", vx, { vni: "10" })), []);
    assert.deepEqual(vppOps("vxlan", vxlan(), edit("vxlan", vxlan(), { vni: "0010" })), []);
  });

  it("whole numbers: a new padded value is sent without its zeros; text leaves keep theirs", () => {
    assert.deepEqual(vppOps("bonding", bond(), edit("bonding", bond(), { mtu: "01500" })), [o("set_bonding_mtu", "1500")]);
    assert.deepEqual(vppOps("gre", gre(), edit("gre", gre(), { key: "00000000005" })), [o("set_gre_key", "5")]);
    assert.deepEqual(vppOps("vxlan", vxlan(), edit("vxlan", vxlan(), { vni: "0020" })), [o("set_vxlan_vni", "20")]);
    assert.deepEqual(vppOps("loopback", loopback(), edit("loopback", loopback(), {
      description: "007", vifs: [{ ...emptyVifForm("0100"), mtu: "01400", description: "0100" }],
    })), [
      o("set_loopback_description", "007"),
      o("set_loopback_vif_description", "100:0100"),
      o("set_loopback_vif_mtu", "100:1400"),
    ]);
    assert.deepEqual(vppOps("loopback", loopback(), edit("loopback", loopback(), { vifs: [emptyVifForm("007")] })), [o("set_loopback_vif", "7")]);
  });

  it("a loaded vif with a padded VLAN id is named as stored: its delete, its leaves, its addresses", () => {
    for (const t of ["bonding", "loopback"] as const) {
      const vif = (vlan_id: string, over: object = {}) => ({ vlan_id, description: null, disabled: false, addresses: [] as string[], mtu: null, ...over });
      const row = (t === "bonding" ? bond : loopback)({ vif: [vif("0100", { addresses: ["10.1.0.1/24"] }), vif("0200"), vif("30")] });
      assert.deepEqual(vppOps(t, row, edit(t, row)), [], t);
      // The kept vif is typed plain; the padded 0200 is removed; 300 is new.
      const form = edit(t, row, {
        vifs: [
          { vlan_id: "100", description: "up", disable: true, mtu: "01400", addresses: ["10.1.1.1/24"] },
          emptyVifForm("030"),
          { ...emptyVifForm("0300"), description: "new" },
        ],
      });
      assert.deepEqual(vppOps(t, row, form), [
        o(`delete_${t}_vif`, "0200"),
        o(`set_${t}_vif_description`, "0100:up"),
        o(`set_${t}_vif_disable`, "0100"),
        o(`set_${t}_vif_mtu`, "0100:1400"),
        o(`delete_${t}_vif_address`, "0100:10.1.0.1/24"),
        o(`set_${t}_vif_address`, "0100:10.1.1.1/24"),
        o(`set_${t}_vif_description`, "300:new"),
      ], t);
      assert.deepEqual(vppOps(t, row, edit(t, row, { vifs: [{ ...emptyVifForm("100") }, emptyVifForm("200"), emptyVifForm("30")] })), [
        o(`delete_${t}_vif_addresses`, "0100"),
      ], t);
    }
  });

  it("text typed in an add box but not added is merged on save", () => {
    const row = loopback({ vif: [{ vlan_id: "5", description: null, disabled: false, addresses: [], mtu: null }] });
    const saved = withDrafts(vppForm("loopback", row), { addresses: " 10.0.0.1/24 ", vifAddresses: ["dhcp"] });
    assert.deepEqual(vppOps("loopback", row, saved), [
      o("set_loopback_address", "10.0.0.1/24"),
      o("set_loopback_vif_address", "5:dhcp"),
    ]);
    assert.deepEqual(withDrafts(vppForm("loopback", row), NO_DRAFTS), vppForm("loopback", row));
    // Merged trimmed and once, like every other add box.
    const merged = withDrafts(vppForm("loopback", row), { addresses: " 10.0.0.1/24 ", vifAddresses: [" dhcp "] });
    assert.deepEqual(merged.addresses, ["10.0.0.1/24"]);
    assert.deepEqual(merged.vifs[0].addresses, ["dhcp"]);
    assert.deepEqual(withDrafts(merged, { addresses: "10.0.0.1/24", vifAddresses: ["dhcp"] }), merged);
    // An address the list holds in another spelling is not added again: the save compares by canonicalPrefix.
    const v6 = { ...merged, addresses: ["2001:db8::1/64"], vifs: merged.vifs.map((v) => ({ ...v, addresses: ["2001:db8::2/64"] })) };
    assert.deepEqual(withDrafts(v6, { addresses: "2001:DB8:0::1/64", vifAddresses: [" 2001:DB8:0::2/64 "] }), v6);
  });
});

// ============================================================================
// Save checks
// ============================================================================

describe("vppProblem", () => {
  const okGre = () => createForm("gre", "vppgre1", { remote: "192.0.2.2", source_address: "192.0.2.1", tunnel_type: "l3" });

  it("a valid create of each sub-type passes", () => {
    const c = ctx({ rows: rows({ loopback: [loopback()] }) });
    assert.equal(problemKey("bonding", null, createForm("bonding", "vppbond1", { members: ["eth1"] }), c), null);
    assert.equal(problemKey("bridge", null, createForm("bridge", "vppbr2", { bridge_members: [{ interface: "vpplo0", bvi: true }] }), c), null);
    assert.equal(problemKey("gre", null, okGre(), c), null);
    assert.equal(problemKey("ipip", null, createForm("ipip", "vppipip1", { remote: "2001:db8::2", source_address: "2001:db8::1" }), c), null);
    assert.equal(problemKey("loopback", null, createForm("loopback", "vpplo1"), c), null);
    assert.equal(problemKey("vxlan", null, createForm("vxlan", "vppvxlan1", { remote: "192.0.2.2", source_address: "192.0.2.1", vni: "16777214" }), c), null);
    assert.equal(problemKey("xconnect", null, createForm("xconnect", "vppxcon1", { members: ["eth3", "eth4"] }), c), null);
  });

  it("name: required, pattern (vppbr0 reserved), unique across every sub-type", () => {
    assert.equal(problemKey("loopback", null, createForm("loopback", " ")), "nameRequired");
    assert.equal(problemKey("loopback", null, createForm("loopback", "lo0")), "namePattern");
    assert.deepEqual(vppProblem("bridge", null, createForm("bridge", "vppbr0"), ctx()), { key: "namePattern", values: { example: "vppbr1" } });
    const c = ctx({ rows: rows({ gre: [gre({ name: "vpplo3" as string })] }) });
    assert.deepEqual(vppProblem("loopback", null, createForm("loopback", "vpplo3"), c), { key: "nameExists", values: { name: "vpplo3" } });
  });

  it("an edit does not re-check its locked name", () => {
    const row = loopback();
    assert.equal(problemKey("loopback", row, vppForm("loopback", row), ctx({ rows: rows({ loopback: [row] }) })), null);
  });

  it("ranges carry their bounds", () => {
    assert.deepEqual(vppProblem("loopback", null, createForm("loopback", "vpplo1", { mtu: "67" }), ctx()), { key: "mtuRange", values: { ...RANGES.mtu } });
    assert.equal(problemKey("loopback", null, createForm("loopback", "vpplo1", { mtu: "16001" })), "mtuRange");
    assert.equal(problemKey("loopback", null, createForm("loopback", "vpplo1", { mtu: "1.5e3" })), "mtuRange");
    assert.deepEqual(vppProblem("gre", null, { ...okGre(), key: "4294967296" }, ctx()), { key: "keyRange", values: { ...RANGES.gre_key } });
    assert.equal(problemKey("gre", null, { ...okGre(), key: "4294967295" }), null);
    const vx = createForm("vxlan", "vppvxlan1", { remote: "192.0.2.2", source_address: "192.0.2.1", vni: "16777215" });
    assert.deepEqual(vppProblem("vxlan", null, vx, ctx()), { key: "vniRange", values: { ...RANGES.vni } });
  });

  it("bond, GRE, IPIP and VXLAN MTU starts at 1280 (verify_mtu_ipv6); loopback and vif MTU at 68", () => {
    const forms: [VppSubType, VppForm][] = [
      ["bonding", createForm("bonding", "vppbond1")],
      ["gre", okGre()],
      ["ipip", createForm("ipip", "vppipip1", { remote: "192.0.2.2", source_address: "192.0.2.1" })],
      ["vxlan", createForm("vxlan", "vppvxlan1", { remote: "192.0.2.2", source_address: "192.0.2.1", vni: "1" })],
    ];
    for (const [t, form] of forms) {
      assert.deepEqual(vppMtuRange(t, RANGES), RANGES.ipv6_mtu, t);
      assert.deepEqual(vppProblem(t, null, { ...form, mtu: "1279" }, ctx()), { key: "mtuRange", values: { min: 1280, max: 16000 } }, t);
      assert.equal(problemKey(t, null, { ...form, mtu: "1280" }), null, t);
      assert.equal(problemKey(t, null, { ...form, mtu: "16001" }), "mtuRange", t);
    }
    for (const t of ["loopback", "bridge", "xconnect"] as VppSubType[]) assert.deepEqual(vppMtuRange(t, RANGES), RANGES.mtu, t);
    assert.equal(problemKey("loopback", null, createForm("loopback", "vpplo1", { mtu: "68" })), null);
    const bondVif = createForm("bonding", "vppbond1", { vifs: [{ ...emptyVifForm("10"), mtu: "68" }] });
    assert.equal(problemKey("bonding", null, bondVif), null);
    // A stored bond MTU below 1280 is refused on the next save too: the lab would refuse the commit.
    const low = bond({ mtu: "1500" });
    assert.equal(problemKey("bonding", low, edit("bonding", low, { mtu: "1000" })), "mtuRange");
  });

  it("follows the served ranges", () => {
    const served = ctx({ ranges: { ...RANGES, mtu: { min: 1500, max: 1600 }, vlan_id: { min: 5, max: 6 } } });
    const low = createForm("loopback", "vpplo1", { mtu: "1400" });
    assert.deepEqual(vppProblem("loopback", null, low, served), { key: "mtuRange", values: { min: 1500, max: 1600 } });
    assert.equal(vppProblem("loopback", null, low, ctx()), null);
    const vif = createForm("loopback", "vpplo1", { vifs: [emptyVifForm("7")] });
    assert.deepEqual(vppProblem("loopback", null, vif, served), { key: "vifIdRange", values: { vlan: "7", min: 5, max: 6 } });
  });

  it("refuses a save without the served ranges: capabilities not loaded, or a device with no VPP", () => {
    const base: Omit<VppCapabilities, "ranges" | "supported"> = {
      version: "1.5",
      features: {
        bonding: { supported: true }, bridge: { supported: true }, gre: { supported: true }, ipip: { supported: true },
        loopback: { supported: true }, vxlan: { supported: true }, xconnect: { supported: true },
      },
      values: { bonding_modes: [], bonding_hash_policies: [], gre_tunnel_types: [], vif_address_keywords: [] },
    };
    assert.equal(vppRanges(null), null);
    assert.equal(vppRanges({ ...base, supported: false, ranges: {} }), null);
    assert.deepEqual(vppRanges({ ...base, supported: true, ranges: RANGES }), RANGES);
    assert.deepEqual(vppProblem("loopback", null, createForm("loopback", "vpplo1"), ctx({ ranges: null })), { key: "capabilitiesMissing" });
  });

  it("the check and the emit agree on a padded number", () => {
    // 11 characters, in range: passes and is sent as the number.
    assert.equal(problemKey("gre", null, { ...okGre(), key: "00000000005" }), null);
    assert.deepEqual(vppOps("gre", null, { ...okGre(), key: "00000000005" }).filter((x) => x.op === "set_gre_key"), [o("set_gre_key", "5")]);
    assert.equal(problemKey("loopback", null, createForm("loopback", "vpplo1", { mtu: "00000001500" })), null);
    assert.deepEqual(vppOps("loopback", null, createForm("loopback", "vpplo1", { mtu: "00000001500" })), [o("set_loopback_mtu", "1500")]);
    const vifs = (mtu: string, id = "00000000010") => createForm("loopback", "vpplo1", { vifs: [{ ...emptyVifForm(id), mtu }] });
    assert.equal(problemKey("loopback", null, vifs("00000001500")), null);
    assert.deepEqual(vppOps("loopback", null, vifs("00000001500")), [o("set_loopback_vif_mtu", "10:1500")]);
    // Padded, at and past each maximum.
    assert.equal(problemKey("loopback", null, createForm("loopback", "vpplo1", { mtu: "016000" })), null);
    assert.equal(problemKey("loopback", null, createForm("loopback", "vpplo1", { mtu: "016001" })), "mtuRange");
    assert.equal(problemKey("gre", null, { ...okGre(), key: "04294967295" }), null);
    assert.equal(problemKey("gre", null, { ...okGre(), key: "04294967296" }), "keyRange");
    const vx = (vni: string) => createForm("vxlan", "vppvxlan1", { remote: "192.0.2.2", source_address: "192.0.2.1", vni });
    assert.equal(problemKey("vxlan", null, vx("016777214")), null);
    assert.equal(problemKey("vxlan", null, vx("016777215")), "vniRange");
    assert.equal(problemKey("loopback", null, vifs("016000")), null);
    assert.equal(problemKey("loopback", null, vifs("016001")), "vifMtuRange");
    assert.equal(problemKey("loopback", null, vifs("", "04094")), null);
    assert.equal(problemKey("loopback", null, vifs("", "04095")), "vifIdRange");
    // A sign, exponent or fraction is still refused.
    for (const bad of ["-1500", "+1500", "1.5e3", "1500.0"]) {
      assert.equal(problemKey("loopback", null, createForm("loopback", "vpplo1", { mtu: bad })), "mtuRange", bad);
    }
  });

  it("a new vif whose id pads a loaded one is the same vif; two rows that differ by padding are duplicates", () => {
    const row = loopback({ vif: [{ vlan_id: "0100", description: null, disabled: false, addresses: [], mtu: null }] });
    const both = edit("loopback", row, { vifs: [...vppForm("loopback", row).vifs, emptyVifForm("100")] });
    assert.deepEqual(vppProblem("loopback", row, both, ctx()), { key: "vifIdDuplicate", values: { vlan: "100" } });
  });

  it("bad numeric text on edit is a problem, never a delete", () => {
    const row = bond({ mtu: "9000" });
    assert.equal(problemKey("bonding", row, edit("bonding", row, { mtu: "abc" })), "mtuRange");
  });

  it("description length is counted in UTF-8 bytes", () => {
    assert.equal(problemKey("loopback", null, createForm("loopback", "vpplo1", { description: "x".repeat(DESCRIPTION_MAX_BYTES) })), null);
    assert.deepEqual(vppProblem("loopback", null, createForm("loopback", "vpplo1", { description: "x".repeat(DESCRIPTION_MAX_BYTES + 1) }), ctx()), {
      key: "descriptionTooLong", values: { max: DESCRIPTION_MAX_BYTES },
    });
    // 85 CJK characters are 255 bytes; 86 are 258 and the lab refuses them.
    assert.equal(problemKey("loopback", null, createForm("loopback", "vpplo1", { description: "中".repeat(85) })), null);
    assert.equal(problemKey("loopback", null, createForm("loopback", "vpplo1", { description: "中".repeat(86) })), "descriptionTooLong");
    const vif = (description: string) => ({ ...emptyVifForm("1"), description });
    assert.equal(problemKey("loopback", null, createForm("loopback", "vpplo1", { vifs: [vif("中".repeat(85))] })), null);
    const vifCheck = (description: string) => vppProblem("loopback", null, createForm("loopback", "vpplo1", { vifs: [vif(description)] }), ctx());
    assert.deepEqual(vifCheck("中".repeat(86)), { key: "descriptionTooLong", values: { max: DESCRIPTION_MAX_BYTES, vlan: "1" } });
    assert.deepEqual(vifCheck("it's"), { key: "descriptionQuote", values: { character: "'", vlan: "1" } });
    assert.deepEqual(vifCheck("a\nb"), { key: "descriptionMultiline", values: { vlan: "1" } });
    assert.deepEqual(vppProblem("loopback", null, createForm("loopback", "vpplo1", { description: "it's" }), ctx()), {
      key: "descriptionQuote", values: { character: "'" },
    });
    assert.deepEqual(vppProblem("loopback", null, createForm("loopback", "vpplo1", { description: "a\nb" }), ctx()), {
      key: "descriptionMultiline", values: {},
    });
  });

  it("mac: format, and a bond mac must be unicast", () => {
    assert.equal(problemKey("loopback", null, createForm("loopback", "vpplo1", { mac: "02:00:00:00:00" })), "macInvalid");
    assert.equal(problemKey("loopback", null, createForm("loopback", "vpplo1", { mac: "01:00:5e:00:00:01" })), null);
    assert.equal(problemKey("bonding", null, createForm("bonding", "vppbond1", { mac: "01:00:5e:00:00:01" })), "macMulticast");
    assert.equal(problemKey("bonding", null, createForm("bonding", "vppbond1", { mac: "02:00:5e:00:00:01" })), null);
  });

  it("tunnels need source, remote (different), and GRE a tunnel type, VXLAN a VNI", () => {
    for (const [t, extra] of [["gre", { tunnel_type: "l3" }], ["ipip", {}], ["vxlan", { vni: "1" }]] as const) {
      const name = `vpp${t}1`;
      const base = createForm(t, name, { remote: "192.0.2.2", source_address: "192.0.2.1", ...extra });
      assert.equal(problemKey(t, null, base), null, t);
      assert.equal(problemKey(t, null, { ...base, source_address: "" }), "sourceRequired", t);
      assert.equal(problemKey(t, null, { ...base, source_address: "192.0.2.300" }), "sourceInvalid", t);
      assert.equal(problemKey(t, null, { ...base, remote: "" }), "remoteRequired", t);
      assert.equal(problemKey(t, null, { ...base, remote: "10.0.0.0/8" }), "remoteInvalid", t);
      assert.equal(problemKey(t, null, { ...base, remote: " 192.0.2.1 " }), "remoteEqualsSource", t);
      assert.equal(problemKey(t, null, { ...base, remote: "2001:DB8::1", source_address: "2001:db8::1" }), "remoteEqualsSource", t);
    }
    assert.equal(problemKey("gre", null, { ...okGre(), tunnel_type: "" }), "tunnelTypeRequired");
    const gRow = gre();
    assert.equal(problemKey("gre", gRow, edit("gre", gRow, { tunnel_type: "" })), "tunnelTypeRequired");
    const vx = createForm("vxlan", "vppvxlan1", { remote: "192.0.2.2", source_address: "192.0.2.1" });
    assert.equal(problemKey("vxlan", null, vx), "vniRequired");
  });

  it("interface addresses take only a usable host with a prefix length", () => {
    const good = ["10.0.0.1/24", "192.0.2.254/24", "10.0.0.0/31", "10.0.0.1/31", "192.0.2.0/32", "192.0.2.255/32", "2001:db8::1/128", "2001:db8::/64"];
    assert.equal(problemKey("loopback", null, createForm("loopback", "vpplo1", { addresses: good })), null);
    for (const bad of ["10.0.0.1", "dhcp", "10.0.0.1/33", "2001:db8::1/129", "010.0.0.1/8", "10.0.0.1/08", "192.0.2.0/24", "192.0.2.255/24", "10.0.0.0/30", "10.0.0.3/30", "224.0.0.1/24", "0.0.0.1/8", "::1/128", "ff02::1/64", "::ffff:1.2.3.4/128"]) {
      assert.deepEqual(vppProblem("loopback", null, createForm("loopback", "vpplo1", { addresses: [bad] }), ctx()), {
        key: "addressInvalid", values: { value: bad },
      }, bad);
    }
    assert.equal(isInterfaceAddress("192.0.2.0/24"), false);
    assert.equal(isInterfaceAddress("192.0.2.255/24"), false);
    assert.equal(isInterfaceAddress("10.0.0.0/31"), true);
  });

  it("members: in use by another bond, bridge or xconnect, or not allowed", () => {
    const other = bond({ name: "vppbond5", members: ["eth1"] });
    const c = ctx({ rows: rows({ bonding: [other] }) });
    assert.deepEqual(vppProblem("bonding", null, createForm("bonding", "vppbond1", { members: ["eth2", "eth1"] }), c), {
      key: "memberInUse", values: { name: "eth1", owner: "vppbond5" },
    });
    assert.deepEqual(vppProblem("bonding", null, createForm("bonding", "vppbond1", { members: ["eth9"] }), c), {
      key: "memberInvalid", values: { name: "eth9" },
    });
    // A member stored on the edited bond stays even when the pick list lacks it.
    const own = bond({ members: ["eth9"] });
    assert.equal(problemKey("bonding", own, vppForm("bonding", own), ctx({ rows: rows({ bonding: [own] }) })), null);
  });

  it("a member a VPP feature holds is refused on bond, bridge and xconnect", () => {
    const c = ctx({ featureInterfaces: ["eth3", "vppgre0"], rows: rows({ gre: [gre({ tunnel_type: "teb" })] }) });
    assert.deepEqual(vppProblem("bonding", null, createForm("bonding", "vppbond1", { members: ["eth3"] }), c), {
      key: "memberInFeature", values: { name: "eth3" },
    });
    assert.deepEqual(vppProblem("bridge", null, createForm("bridge", "vppbr2", { bridge_members: [{ interface: "vppgre0", bvi: false }] }), c), {
      key: "memberInFeature", values: { name: "vppgre0" },
    });
    assert.deepEqual(vppProblem("xconnect", null, createForm("xconnect", "vppxcon1", { members: ["eth4", "eth3"] }), c), {
      key: "memberInFeature", values: { name: "eth3" },
    });
    // A stored member is not re-checked.
    const own = bond({ members: ["eth3"] });
    assert.equal(problemKey("bonding", own, vppForm("bonding", own), { ...c, rows: rows({ bonding: [own] }) }), null);
  });

  it("removing a vif a VPP feature or the PPPoE server uses is refused; keeping or adding it is not", () => {
    const vif = (vlan_id: string) => ({ vlan_id, description: null, disabled: false, addresses: [], mtu: null });
    const b = bond({ vif: [vif("10"), vif("20"), vif("30")] });
    const c = ctx({ rows: rows({ bonding: [b] }), featureInterfaces: ["vppbond0.10"], pppoeServerInterfaces: ["vppbond0.20"] });
    const keep = (ids: string[]) => edit("bonding", b, { vifs: vppForm("bonding", b).vifs.filter((v) => ids.includes(v.vlan_id)) });
    assert.deepEqual(vppProblem("bonding", b, keep(["20", "30"]), c), { key: "vifInFeature", values: { vlan: "10", held: "vppbond0.10" } });
    assert.deepEqual(vppProblem("bonding", b, keep(["10", "30"]), c), { key: "vifInPppoe", values: { vlan: "20", held: "vppbond0.20" } });
    assert.equal(problemKey("bonding", b, keep(["10", "20"]), c), null);
    assert.equal(problemKey("bonding", b, vppForm("bonding", b), c), null);
    const l = loopback({ vif: [vif("5"), vif("6")] });
    const cl = ctx({ rows: rows({ loopback: [l] }), featureInterfaces: ["vpplo0.5"], pppoeServerInterfaces: ["vpplo0.6"] });
    assert.deepEqual(vppProblem("loopback", l, edit("loopback", l, { vifs: [] }), cl), { key: "vifInFeature", values: { vlan: "5", held: "vpplo0.5" } });
    // The PPPoE check is bond only.
    assert.equal(problemKey("loopback", l, edit("loopback", l, { vifs: vppForm("loopback", l).vifs.filter((v) => v.vlan_id === "5") }), cl), null);
    // A create has nothing to remove.
    assert.equal(problemKey("bonding", null, createForm("bonding", "vppbond1", { vifs: [emptyVifForm("10")] }), c), null);
  });

  it("a removed vif stored with a padded id is checked and reported by its stored name", () => {
    const vif = (vlan_id: string) => ({ vlan_id, description: null, disabled: false, addresses: [], mtu: null });
    const b = bond({ vif: [vif("010"), vif("20")] });
    const c = ctx({ featureInterfaces: ["vppbond0.010"] });
    assert.deepEqual(vppProblem("bonding", b, edit("bonding", b, { vifs: [emptyVifForm("20")] }), c), {
      key: "vifInFeature", values: { vlan: "010", held: "vppbond0.010" },
    });
    // Typed plain, the padded vif is kept.
    assert.equal(problemKey("bonding", b, edit("bonding", b, { vifs: [emptyVifForm("10"), emptyVifForm("20")] }), c), null);
  });

  it("a GRE that a bridge holds keeps tunnel type teb", () => {
    const held = gre({ tunnel_type: "teb" });
    const c = ctx({ rows: rows({ gre: [held], bridge: [bridge({ name: "vppbr3", members: [{ interface: "vppgre0", bvi: false }] })] }) });
    assert.deepEqual(vppProblem("gre", held, edit("gre", held, { tunnel_type: "l3" }), c), {
      key: "greInBridgeNotTeb", values: { bridge: "vppbr3" },
    });
    assert.equal(problemKey("gre", held, edit("gre", held, { description: "x" }), c), null);
    const free = gre({ name: "vppgre1", tunnel_type: "teb" });
    assert.equal(problemKey("gre", free, edit("gre", free, { tunnel_type: "l3" }), { ...c, rows: rows({ ...c.rows, gre: [held, free] }) }), null);
  });

  it("member ownership crosses sub-types (verify_member_conflicts)", () => {
    const c = ctx({
      rows: rows({
        bonding: [bond({ members: ["eth1"] })],
        bridge: [bridge({ name: "vppbr7", members: [{ interface: "eth4", bvi: false }] })],
        xconnect: [xconnect({ members: ["eth2", "eth3"] })],
        loopback: [loopback()],
      }),
    });
    // A bond member cannot join a bridge or an xconnect.
    assert.deepEqual(vppProblem("bridge", null, createForm("bridge", "vppbr2", { bridge_members: [{ interface: "eth1", bvi: false }] }), c), {
      key: "memberInUse", values: { name: "eth1", owner: "vppbond0" },
    });
    assert.deepEqual(vppProblem("xconnect", null, createForm("xconnect", "vppxcon1", { members: ["eth1", "eth4"] }), c), {
      key: "memberInUse", values: { name: "eth1", owner: "vppbond0" },
    });
    // A bridge member cannot join a bond; an xconnect member cannot join a bridge.
    assert.deepEqual(vppProblem("bonding", null, createForm("bonding", "vppbond1", { members: ["eth4"] }), c), {
      key: "memberInUse", values: { name: "eth4", owner: "vppbr7" },
    });
    assert.deepEqual(vppProblem("bridge", null, createForm("bridge", "vppbr2", { bridge_members: [{ interface: "eth3", bvi: false }] }), c), {
      key: "memberInUse", values: { name: "eth3", owner: "vppxcon0" },
    });
    // The edited interface's own members are not a conflict.
    const own = c.rows.xconnect[0];
    assert.equal(problemKey("xconnect", own, edit("xconnect", own, { members: ["eth3", "eth2"] }), c), null);
  });

  it("xconnect: exactly two members, never a bond, bridge or loopback, one xconnect per interface", () => {
    const c = ctx({ rows: rows({ bonding: [bond()], loopback: [loopback()], gre: [gre()], xconnect: [xconnect()] }) });
    assert.deepEqual(vppProblem("xconnect", null, createForm("xconnect", "vppxcon1", { members: ["eth3"] }), c), {
      key: "xconnectMemberCount", values: { count: XCONNECT_MEMBER_COUNT },
    });
    assert.equal(problemKey("xconnect", null, createForm("xconnect", "vppxcon1", { members: ["eth3", "eth4", "vppgre0"] }), c), "xconnectMemberCount");
    assert.equal(problemKey("xconnect", null, createForm("xconnect", "vppxcon1", { members: ["eth3", "vppbond0"] }), c), "memberInvalid");
    assert.equal(problemKey("xconnect", null, createForm("xconnect", "vppxcon1", { members: ["eth3", "vpplo0"] }), c), "memberInvalid");
    assert.equal(problemKey("xconnect", null, createForm("xconnect", "vppxcon1", { members: ["eth3", "eth1"] }), c), "memberInUse");
    assert.equal(problemKey("xconnect", null, createForm("xconnect", "vppxcon1", { members: ["eth3", "vppgre0"] }), c), null);
  });

  it("bridge: BVI only on a loopback, at most one, a GRE member must be teb, one bridge per interface", () => {
    const c = ctx({
      rows: rows({
        loopback: [loopback(), loopback({ name: "vpplo1" })],
        gre: [gre({ name: "vppgre0", tunnel_type: "l3" }), gre({ name: "vppgre1", tunnel_type: "teb" })],
        bridge: [bridge({ name: "vppbr7", members: [{ interface: "eth4", bvi: false }] })],
      }),
    });
    const f = (bridge_members: { interface: string; bvi: boolean }[]) => createForm("bridge", "vppbr2", { bridge_members });
    assert.deepEqual(vppProblem("bridge", null, f([{ interface: "eth1", bvi: true }]), c), { key: "bviNotLoopback", values: { name: "eth1" } });
    assert.equal(problemKey("bridge", null, f([{ interface: "vpplo0", bvi: true }, { interface: "vpplo1", bvi: true }]), c), "bviMultiple");
    assert.deepEqual(vppProblem("bridge", null, f([{ interface: "vppgre0", bvi: false }]), c), { key: "greMemberNotTeb", values: { name: "vppgre0" } });
    assert.equal(problemKey("bridge", null, f([{ interface: "vppgre1", bvi: false }]), c), null);
    assert.equal(problemKey("bridge", null, f([{ interface: "eth4", bvi: false }]), c), "memberInUse");
    assert.equal(problemKey("bridge", null, f([{ interface: "vppipip0", bvi: false }]), c), "memberInvalid");
  });

  it("vifs: id required, range 0-4094, unique; vif description, mtu and addresses", () => {
    const f = (vifs: VppForm["vifs"]) => createForm("loopback", "vpplo1", { vifs });
    assert.equal(problemKey("loopback", null, f([{ ...emptyVifForm(""), description: "x" }])), "vifIdRequired");
    assert.equal(problemKey("loopback", null, f([emptyVifForm("0"), emptyVifForm("4094")])), null);
    assert.deepEqual(vppProblem("loopback", null, f([emptyVifForm("4095")]), ctx()), {
      key: "vifIdRange", values: { vlan: "4095", ...RANGES.vlan_id },
    });
    assert.equal(problemKey("loopback", null, f([emptyVifForm("x")])), "vifIdRange");
    assert.deepEqual(vppProblem("loopback", null, f([emptyVifForm("10"), emptyVifForm("010")]), ctx()), {
      key: "vifIdDuplicate", values: { vlan: "10" },
    });
    assert.deepEqual(vppProblem("loopback", null, f([{ ...emptyVifForm("1"), description: "x".repeat(256) }]), ctx()), {
      key: "descriptionTooLong", values: { max: 255, vlan: "1" },
    });
    assert.deepEqual(vppProblem("loopback", null, f([{ ...emptyVifForm("1"), mtu: "20000" }]), ctx()), {
      key: "vifMtuRange", values: { vlan: "1", ...RANGES.mtu },
    });
    assert.equal(problemKey("loopback", null, f([{ ...emptyVifForm("1"), addresses: ["dhcp", "dhcpv6", "10.0.0.1/24", "10.0.0.0/31", "2001:db8::/64"] }])), null);
    for (const bad of ["192.0.2.0/24", "192.0.2.255/24", "239.1.1.1/32", "::/0"]) {
      assert.deepEqual(vppProblem("loopback", null, f([{ ...emptyVifForm("1"), addresses: [bad] }]), ctx()), {
        key: "vifAddressInvalid", values: { vlan: "1", value: bad },
      }, bad);
    }
    assert.deepEqual(vppProblem("loopback", null, f([{ ...emptyVifForm("1"), addresses: ["bootp"] }]), ctx()), {
      key: "vifAddressInvalid", values: { vlan: "1", value: "bootp" },
    });
    // Keywords come from capabilities only.
    assert.equal(problemKey("loopback", null, f([{ ...emptyVifForm("1"), addresses: ["dhcp"] }]), ctx({ vifAddressKeywords: [] })), "vifAddressInvalid");
  });
});

// ============================================================================
// Member pickers
// ============================================================================

describe("vppMemberOptions", () => {
  const vif = (vlan_id: string) => ({ vlan_id, description: null, disabled: false, addresses: [], mtu: null });
  const c = ctx({
    rows: rows({
      bonding: [bond({ name: "vppbond0", members: ["eth1"] }), bond({ name: "vppbond1", members: ["eth2"], vif: [vif("10")] })],
      bridge: [bridge({ name: "vppbr1", members: [{ interface: "vppbond0", bvi: false }] })],
      gre: [gre()],
      ipip: [ipip()],
      loopback: [loopback({ vif: [vif("5")] })],
      vxlan: [vxlan()],
      xconnect: [xconnect({ members: ["eth3", "vppipip0"] })],
    }),
  });

  it("bonding offers settings interfaces no other bond, bridge or xconnect holds", () => {
    assert.deepEqual(vppMemberOptions("bonding", "vppbond0", c), ["eth1", "eth4"]);
    assert.deepEqual(vppMemberOptions("bonding", "vppbond9", c), ["eth4"]);
  });

  it("bridge offers settings interfaces, bond/gre/loopback/vxlan interfaces and their vifs, none held elsewhere", () => {
    assert.deepEqual(vppMemberOptions("bridge", "vppbr2", c), ["eth4", "vppbond1", "vppgre0", "vpplo0", "vppvxlan0", "vppbond1.10", "vpplo0.5"]);
    assert.ok(vppMemberOptions("bridge", "vppbr1", c).includes("vppbond0"));
  });

  it("xconnect offers no bond, bridge or loopback, not itself, and nothing another bond, bridge or xconnect holds", () => {
    assert.deepEqual(vppMemberOptions("xconnect", "vppxcon1", c), ["eth4", "vppgre0", "vppvxlan0", "vppxcon0"]);
    assert.deepEqual(vppMemberOptions("xconnect", "vppxcon0", c), ["eth3", "eth4", "vppgre0", "vppipip0", "vppvxlan0"]);
  });

  it("vppRemovalHold: interface delete is refused while a member, feature-held or PPPoE-held", () => {
    const vif = (vlan_id: string) => ({ vlan_id, description: null, disabled: false, addresses: [], mtu: null });
    const base = {
      rows: rows({
        bonding: [bond({ name: "vppbond2", vif: [vif("10")] })],
        bridge: [bridge({ name: "vppbr1", members: [{ interface: "vppgre0", bvi: false }] })],
        xconnect: [xconnect({ members: ["vppvxlan0", "eth1"] })],
      }),
      featureInterfaces: [] as string[],
      pppoeServerInterfaces: [] as string[],
    };
    // Membership, any sub-type.
    assert.deepEqual(vppRemovalHold("gre", "vppgre0", base), { kind: "member", owner: "vppbr1" });
    assert.deepEqual(vppRemovalHold("vxlan", "vppvxlan0", base), { kind: "member", owner: "vppxcon0" });
    assert.equal(vppRemovalHold("bonding", "vppbond2", base), null);
    // A feature on the interface itself: bond, loopback, GRE, IPIP, VXLAN.
    for (const [t, n] of [["bonding", "vppbond2"], ["loopback", "vpplo0"], ["gre", "vppgre5"], ["ipip", "vppipip0"], ["vxlan", "vppvxlan5"]] as [VppSubType, string][]) {
      assert.deepEqual(vppRemovalHold(t, n, { ...base, featureInterfaces: [n] }), { kind: "feature", held: n }, t);
    }
    // A feature on a vif: bond and loopback only (match_vlans); GRE matches the exact name only.
    assert.deepEqual(vppRemovalHold("bonding", "vppbond2", { ...base, featureInterfaces: ["vppbond2.10"] }), { kind: "feature", held: "vppbond2.10" });
    assert.deepEqual(vppRemovalHold("loopback", "vpplo0", { ...base, featureInterfaces: ["vpplo0.7"] }), { kind: "feature", held: "vpplo0.7" });
    assert.equal(vppRemovalHold("gre", "vppgre5", { ...base, featureInterfaces: ["vppgre5.1"] }), null);
    assert.equal(vppRemovalHold("bonding", "vppbond2", { ...base, featureInterfaces: ["vppbond20", "vppbond2x"] }), null);
    // Bridge and xconnect deletes are not checked against features.
    assert.equal(vppRemovalHold("bridge", "vppbr9", { ...base, featureInterfaces: ["vppbr9"] }), null);
    // PPPoE: the bond or one of its vifs; bond only.
    assert.deepEqual(vppRemovalHold("bonding", "vppbond2", { ...base, pppoeServerInterfaces: ["vppbond2"] }), { kind: "pppoe", held: "vppbond2" });
    assert.deepEqual(vppRemovalHold("bonding", "vppbond2", { ...base, pppoeServerInterfaces: ["vppbond2.10"] }), { kind: "pppoe", held: "vppbond2.10" });
    assert.equal(vppRemovalHold("loopback", "vpplo0", { ...base, pppoeServerInterfaces: ["vpplo0", "vpplo0.1"] }), null);
  });

  it("vppRemovalHold: a vif removal checks <parent>.<vlan> against features and (bond) PPPoE", () => {
    const ctxH = { rows: rows(), featureInterfaces: ["vppbond0.10", "vpplo0.5"], pppoeServerInterfaces: ["vppbond0.20", "vpplo0.6"] };
    assert.deepEqual(vppRemovalHold("bonding", "vppbond0", ctxH, "10"), { kind: "feature", held: "vppbond0.10" });
    assert.deepEqual(vppRemovalHold("bonding", "vppbond0", ctxH, "20"), { kind: "pppoe", held: "vppbond0.20" });
    assert.deepEqual(vppRemovalHold("loopback", "vpplo0", ctxH, "5"), { kind: "feature", held: "vpplo0.5" });
    assert.equal(vppRemovalHold("loopback", "vpplo0", ctxH, "6"), null);
    assert.equal(vppRemovalHold("bonding", "vppbond0", ctxH, "30"), null);
  });

  it("vppMemberOwner finds the holder across sub-types and skips the edited interface", () => {
    assert.equal(vppMemberOwner("eth3", "vppxcon1", c.rows), "vppxcon0");
    assert.equal(vppMemberOwner("eth1", "vppbr2", c.rows), "vppbond0");
    assert.equal(vppMemberOwner("vppbond0", "vppxcon1", c.rows), "vppbr1");
    assert.equal(vppMemberOwner("eth1", "vppbond0", c.rows), null);
    assert.equal(vppMemberOwner("eth4", "vppbr2", c.rows), null);
  });

  it("drops interfaces a VPP feature holds", () => {
    const f = { ...c, featureInterfaces: ["eth4", "vppgre0"] };
    assert.deepEqual(vppMemberOptions("bonding", "vppbond0", f), ["eth1"]);
    assert.deepEqual(vppMemberOptions("bridge", "vppbr2", f), ["vppbond1", "vpplo0", "vppvxlan0", "vppbond1.10", "vpplo0.5"]);
    assert.deepEqual(vppMemberOptions("xconnect", "vppxcon1", f), ["vppvxlan0", "vppxcon0"]);
  });

  it("tunnels and loopbacks have no members", () => {
    assert.deepEqual(vppMemberOptions("gre", "vppgre9", c), []);
  });
});

// ============================================================================
// Service
// ============================================================================

describe("vppService", () => {
  function stub() {
    const calls: { name: string; ops: VppBatchOperation[] }[] = [];
    const service = Object.create(vppService) as typeof vppService;
    service.batchConfigure = async (interfaceName, operations) => {
      calls.push({ name: interfaceName, ops: operations });
      return { success: true };
    };
    return { service, calls };
  }

  it("update posts the diff to the stored name, padded values trimmed", async () => {
    const { service, calls } = stub();
    const row = bond({ members: ["eth1"] });
    await service.updateInterface("bonding", row, { ...edit("bonding", row, { members: [" eth1", "eth2 "], description: " up " }), name: "other" });
    assert.deepEqual(calls, [{ name: "vppbond0", ops: [o("set_bonding_description", "up"), o("set_bonding_member", "eth2")] }]);
  });

  it("create posts to the trimmed name; delete posts the delete op", async () => {
    const { service, calls } = stub();
    await service.createInterface("loopback", createForm("loopback", " vpplo4 "));
    await service.deleteInterface("gre", "vppgre0");
    assert.deepEqual(calls, [
      { name: "vpplo4", ops: [o("set_loopback")] },
      { name: "vppgre0", ops: [o("delete_gre")] },
    ]);
  });

  it("an empty diff posts nothing; a rejected commit throws its error", async () => {
    const posted: unknown[] = [];
    const original = apiClient.post;
    try {
      apiClient.post = (async (url: string, body: unknown) => {
        posted.push({ url, body });
        return { success: false, error: "vpp.service is not running" };
      }) as typeof apiClient.post;
      const row = loopback();
      const result = await vppService.updateInterface("loopback", row, vppForm("loopback", row));
      assert.deepEqual(result, { success: true });
      assert.equal(posted.length, 0);
      await assert.rejects(vppService.deleteInterface("loopback", "vpplo0"), { message: "vpp.service is not running" });
      assert.deepEqual(posted, [{ url: "/vyos/vpp/batch", body: { interface: "vpplo0", operations: [o("delete_loopback")] } }]);
    } finally {
      apiClient.post = original;
    }
  });
});
