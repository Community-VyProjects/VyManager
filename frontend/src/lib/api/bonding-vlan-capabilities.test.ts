import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { bondingSubCapabilities } from "./bonding-save-ops";
import { bondAsVlanParent, bondingService, type BondingCapabilities, type BondingInterface } from "./bonding";
import { ETHERNET_SUB_RULES, vlanDeleteOps, vlanForm, vlanProblem, vlanSaveOps, type VlanForm } from "./ethernet-save-ops";
import { apiClient } from "./client";
import { caughtMessage } from "../api-error";
import type { EthernetOp, SubInterfaceConfig, VIFCConfig, VIFConfig, VIFSConfig } from "./types/ethernet";

// The bond VLANs are edited in the page's shared VLAN dialogs (bond parent tab)
// through `bondingService` and `bondingSubCapabilities`: every value list and
// bound comes from the bonding capabilities alone.

function caps(v15: boolean): BondingCapabilities {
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
      mode: ["802.3ad", "active-backup"],
      hash_policy: ["layer2"],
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
      adjust_mss: r(536, 65535),
      arp_cache_timeout: r(1, 86400),
      base_reachable_time: r(1, 86400),
      dup_addr_detect_transmits: r(0, 4294967295),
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
const CAPS14 = caps(false);
const CAPS15 = caps(true);
const SUB14 = bondingSubCapabilities(CAPS14)!;
const SUB15 = bondingSubCapabilities(CAPS15)!;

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

function vif(over: Partial<VIFConfig> = {}): VIFConfig {
  return { ...emptySub(), vlan_id: "10", egress_qos: null, ingress_qos: null, ...over };
}
function vifS(over: Partial<VIFSConfig> = {}): VIFSConfig {
  return { ...emptySub(), vlan_id: "200", protocol: null, vif_c: [], ...over };
}
function vifC(over: Partial<VIFCConfig> = {}): VIFCConfig {
  return { ...emptySub(), vlan_id: "30", ...over };
}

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

function editVlan(form: VlanForm, change: (f: VlanForm) => void): VlanForm {
  const f = structuredClone(form);
  change(f);
  return f;
}

const op = (name: string, ...args: string[]): EthernetOp => ({ op: name, args });

const parent = bond({ mtu: "9000", vif: [vif()], vif_s: [vifS({ vif_c: [vifC()] })] });
const parents = [bondAsVlanParent(parent)];

describe("bond VLAN capabilities", () => {
  it("come from the bonding capabilities alone: PD editor, address node delete, colon separator, ethernet rules", () => {
    assert.deepEqual(SUB15.supports, {
      dhcpv6_no_request_dns: true,
      dhcpv6_no_request_domain_name: true,
      ipv6_interface_identifier: true,
      ipv6_address_node: true,
      prefix_delegation: true,
    });
    assert.deepEqual(SUB14.supports, {
      dhcpv6_no_request_dns: false,
      dhcpv6_no_request_domain_name: false,
      ipv6_interface_identifier: false,
      ipv6_address_node: true,
      prefix_delegation: true,
    });
    assert.equal(SUB15.separator, ":");
    assert.equal(SUB15.values, CAPS15.values);
    assert.equal(SUB15.ranges, CAPS15.ranges);
    assert.equal(SUB15.rules, ETHERNET_SUB_RULES);
    assert.equal(SUB15.addressIpv6Network, true);
    assert.equal(SUB14.addressIpv6Network, false);
    assert.equal(bondingSubCapabilities(null), null);
  });

  it("read the flags from the new capability names", () => {
    const only = { ...CAPS14, features: { ...CAPS14.features, ipv6_interface_identifier: { supported: true, description: "" } } };
    assert.equal(bondingSubCapabilities(only)?.supports.ipv6_interface_identifier, true);
    assert.equal(bondingSubCapabilities(only)?.supports.dhcpv6_no_request_dns, false);
  });
});

describe("bond VLANs in the shared VLAN dialogs", () => {
  it("read the bond as their parent", () => {
    assert.deepEqual(parents, [{ name: "bond0", description: null, mtu: "9000", vif: parent.vif, vif_s: parent.vif_s }]);
  });

  it("send nothing for an untouched loaded VLAN, a bare mirror included", () => {
    const loaded = vif({ mirror: { configured: true, ingress: null, egress: null } });
    assert.deepEqual(vlanSaveOps("vif", loaded, vlanForm(loaded, { parent: "bond0" })), []);
  });

  it("remove a bare mirror before a redirect", () => {
    const loaded = vifC({ mirror: { configured: true, ingress: null, egress: null } });
    const f = editVlan(vlanForm(loaded, { parent: "bond0", sVlanId: "200" }), (v) => { v.redirect = "eth2"; });
    assert.equal(vlanProblem("vif-c", loaded, f, SUB15, parents), null);
    assert.deepEqual(vlanSaveOps("vif-c", loaded, f), [op("delete_vif_c_mirror", "200", "30"), op("set_vif_c_redirect", "200", "30", "eth2")]);
  });

  it("edit prefix delegation and delete an emptied ipv6 address group as one node", () => {
    const create = editVlan(vlanForm(null, { parent: "bond0" }), (v) => {
      v.vlan_id = "201";
      v.dhcpv6_options.pd = [{ id: "0", length: "", interfaces: [{ name: "eth2", address: "", sla_id: "1" }] }];
    });
    assert.equal(vlanProblem("vif-s", null, create, SUB14, parents), null);
    assert.deepEqual(vlanSaveOps("vif-s", null, create), [
      op("set_vif_s", "201"),
      op("set_vif_s_dhcpv6_options_pd_interface", "201", "0", "eth2"),
      op("set_vif_s_dhcpv6_options_pd_interface_sla_id", "201", "0", "eth2", "1"),
    ]);
    const loaded = vif();
    loaded.ipv6.address_autoconf = true;
    loaded.ipv6.disable_forwarding = true;
    const f = editVlan(vlanForm(loaded, { parent: "bond0" }), (v) => { v.ipv6.address_autoconf = false; });
    assert.deepEqual(vlanSaveOps("vif", loaded, f, SUB15.supports.ipv6_address_node, SUB15.rules), [op("delete_vif_ipv6_address", "10")]);
  });

  it("keep the ethernet DHCPv6 rules and the device's address rule", () => {
    const base = editVlan(vlanForm(null, { parent: "bond0" }), (v) => { v.vlan_id = "11"; });
    const both = editVlan(base, (v) => { v.dhcpv6_options.temporary = true; v.dhcpv6_options.parameters_only = true; });
    assert.equal(vlanProblem("vif", null, both, SUB15, parents)?.key, "temporaryWithParametersOnly");
    const barePd = editVlan(base, (v) => { v.dhcpv6_options.pd = [{ id: "0", length: "", interfaces: [] }]; });
    assert.equal(vlanProblem("vif", null, barePd, SUB15, parents)?.key, "pdInterfaceRequired");
    const network = editVlan(base, (v) => { v.addresses = ["2001:db8:5::/64"]; });
    assert.equal(vlanProblem("vif", null, network, SUB14, parents)?.key, "addressInvalid");
    assert.equal(vlanProblem("vif", null, network, SUB15, parents), null);
    // The colon router takes a comma in a description.
    assert.equal(vlanProblem("vif", null, editVlan(base, (v) => { v.description = "a,b"; }), SUB15, parents), null);
  });

  it("keep vif and vif-s ids apart and a VLAN MTU at or below the bond's", () => {
    const taken = editVlan(vlanForm(null, { parent: "bond0" }), (v) => { v.vlan_id = "200"; });
    assert.equal(vlanProblem("vif", null, taken, SUB15, parents)?.key, "vlanIdExists");
    const big = editVlan(vlanForm(null, { parent: "bond0" }), (v) => { v.vlan_id = "11"; v.mtu = "9001"; });
    assert.deepEqual(vlanProblem("vif", null, big, SUB15, parents), {
      key: "mtuAboveParent",
      area: "basic",
      values: { vlan: "bond0.11", parent: "bond0", mtu: 9000 },
    });
  });
});

describe("bondingService as the VLAN dialogs' service", () => {
  it("posts colon-joined values once, with no config refresh, and throws a rejected commit", async () => {
    const posts: unknown[] = [];
    const originalPost = apiClient.post;
    apiClient.post = (async (endpoint: string, body?: unknown) => {
      posts.push([endpoint, body]);
      return { success: false, error: "VLAN exists" };
    }) as typeof apiClient.post;
    try {
      assert.deepEqual(await bondingService.batchConfigure("bond0", []), { success: true });
      await assert.rejects(bondingService.batchConfigure("bond0", vlanDeleteOps("vif-c", ["200", "30"])), (err: unknown) => {
        assert.equal(caughtMessage(err, "fallback"), "VLAN exists");
        return true;
      });
    } finally {
      apiClient.post = originalPost;
    }
    assert.deepEqual(posts, [
      ["/vyos/bonding/batch", { interface: "bond0", operations: [{ op: "delete_vif_c", value: "200:30" }] }],
    ]);
  });
});
