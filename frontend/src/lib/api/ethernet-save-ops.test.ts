import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  NO_DRAFTS,
  coalesceRangeKey,
  ethernetDeleteOps,
  ethernetForm,
  ethernetProblem,
  ethernetSaveOps,
  ethernetSubCapabilities,
  findVlanTarget,
  newPdRow,
  vlanDeleteOps,
  vlanForm,
  vlanProblem,
  vlanSaveOps,
  wireOperations,
  withDrafts,
  type EthernetForm,
  type EthernetProblemKey,
  type SubInterfaceCapabilities,
  type VlanForm,
} from "./ethernet-save-ops";
import { CUSTOM_UNTYPED } from "../keyword-value-mode";
import { ethernetService } from "./ethernet";
import { apiClient } from "./client";
import { caughtMessage, rejectedCommit } from "../api-error";
import type {
  EthernetCapabilities,
  EthernetInterface,
  EthernetOp,
  SubInterfaceConfig,
  VIFCConfig,
  VIFConfig,
  VIFSConfig,
  VlanParent,
} from "./types/ethernet";
import { MASKED_SECRET } from "../save-ops";

// ============================================================================
// Fixtures
// ============================================================================

/** The capabilities `get_capabilities` serves (1.4.3 with `v15` false, rolling 1.5 with it true). */
function caps(v15: boolean): EthernetCapabilities {
  const f = (supported: boolean) => ({ supported, description: "" });
  const r = (min: number, max: number) => ({ min, max });
  return {
    version: v15 ? "1.5" : "1.4.3",
    features: {
      interrupt_coalescing: f(v15),
      switchdev: f(v15),
      offload_rx: f(v15),
      dhcpv6_no_request_dns: f(v15),
      dhcpv6_no_request_domain_name: f(v15),
      ipv6_interface_identifier: f(v15),
      address_ipv6_network: f(v15),
    },
    values: {
      duplex: ["auto", "half", "full"],
      speed: ["auto", "10", "100", "1000", "2500", "5000", "10000", "25000", "40000", "50000", "100000"],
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
      ring_buffer: r(80, 16384),
      adjust_mss: r(536, 65534),
      arp_cache_timeout: r(1, 86400),
      base_reachable_time: r(1, 86400),
      dup_addr_detect_transmits: r(0, 2147483647),
      dhcp_default_route_distance: r(1, 255),
      pd_id: r(0, 4294967295),
      pd_length: r(32, 64),
      pd_interface_address: r(0, 4294967295),
      pd_sla_id: r(0, 65535),
      ...(v15 && { coalesce_usecs: r(0, 16384), coalesce_count: r(0, 4294967295) }),
    },
  };
}
const CAPS15 = caps(true);
const SUB15 = ethernetSubCapabilities(CAPS15)!;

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

/** A loaded eth1 with one address and nothing else. */
function eth(over: Partial<EthernetInterface> = {}): EthernetInterface {
  const ic = Object.fromEntries(
    [
      "pkt_rate_high", "pkt_rate_low", "rx_frame_high", "rx_frame_low", "rx_frames", "rx_frames_irq", "rx_usecs",
      "rx_usecs_high", "rx_usecs_irq", "rx_usecs_low", "sample_interval", "stats_block_usecs", "tx_aggr_max_bytes",
      "tx_aggr_max_frames", "tx_aggr_time_usecs", "tx_frame_high", "tx_frame_low", "tx_frames", "tx_frames_irq",
      "tx_usecs", "tx_usecs_high", "tx_usecs_irq", "tx_usecs_low",
    ].map((k) => [k, null]),
  );
  return {
    ...emptySub(),
    addresses: ["10.0.0.1/24"],
    name: "eth1",
    type: "ethernet",
    hw_id: null,
    duplex: null,
    speed: null,
    disable_flow_control: false,
    offload: { gro: false, gso: false, hw_tc_offload: false, lro: false, rfs: false, rps: false, rx: false, sg: false, tso: false },
    ring_buffer: { rx: null, tx: null },
    switchdev: false,
    interrupt_coalescing: {
      adaptive_rx: false,
      adaptive_tx: false,
      cqe_mode_rx: false,
      cqe_mode_tx: false,
      ...ic,
    } as EthernetInterface["interrupt_coalescing"],
    eapol: { configured: false, ca_certificate: [], certificate: null, passphrase: null },
    evpn: { uplink: false },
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

function edit(original: EthernetInterface | null, change: (f: EthernetForm) => void, name = "eth2"): EthernetForm {
  const f = structuredClone(ethernetForm(original, name));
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
const key = (p: { key: EthernetProblemKey } | null) => p?.key ?? null;

// ============================================================================
// Wire format
// ============================================================================

describe("wireOperations", () => {
  it("joins the arguments with the router's separator and keeps colons in the last part", () => {
    const ops = [op("set_interface"), op("set_vif_c_address", "200", "30", "2001:db8::1/64"), op("set_interface_mac", "00:11:22:33:44:55")];
    assert.deepEqual(wireOperations(ops), [
      { op: "set_interface" },
      { op: "set_vif_c_address", value: "200:30:2001:db8::1/64" },
      { op: "set_interface_mac", value: "00:11:22:33:44:55" },
    ]);
  });
});

// ============================================================================
// Ethernet emit
// ============================================================================

describe("ethernetSaveOps", () => {
  it("creates a bare interface with set_interface alone", () => {
    assert.deepEqual(ethernetSaveOps(null, ethernetForm(null, "eth2")), [op("set_interface")]);
  });

  it("creates with set_interface first and the basic leaves under interface_*", () => {
    const ops = ethernetSaveOps(
      null,
      edit(null, (f) => {
        f.description = " uplink ";
        f.addresses = [" 10.1.0.1/24 ", "dhcp", "10.1.0.1/24"];
        f.mtu = "9000";
        f.mac = "00:11:22:33:44:55";
        f.vrf = "red";
        f.disable = true;
        f.hw_id = "00:11:22:33:44:66";
        f.speed = "1000";
        f.duplex = "full";
      }),
    );
    assert.deepEqual(ops, [
      op("set_interface"),
      op("set_interface_description", "uplink"),
      op("set_interface_address", "10.1.0.1/24"),
      op("set_interface_address", "dhcp"),
      op("set_interface_mtu", "9000"),
      op("set_interface_mac", "00:11:22:33:44:55"),
      op("set_interface_vrf", "red"),
      op("set_interface_disable"),
      op("set_interface_hw_id", "00:11:22:33:44:66"),
      op("set_interface_speed", "1000"),
      op("set_interface_duplex", "full"),
    ]);
  });

  it("emits nothing for an untouched edit", () => {
    const loaded = eth({ description: "x", mirror: { configured: true, ingress: "eth3", egress: null } });
    assert.deepEqual(ethernetSaveOps(loaded, ethernetForm(loaded)), []);
  });

  it("sets a changed leaf and deletes a cleared one, never both", () => {
    const loaded = eth({ description: "old", mtu: "1500" });
    assert.deepEqual(
      ethernetSaveOps(loaded, edit(loaded, (f) => {
        f.description = "new";
        f.mtu = "";
      })),
      [op("set_interface_description", "new"), op("delete_interface_mtu")],
    );
  });

  it("diffs multi leaves by value", () => {
    const loaded = eth({ addresses: ["10.0.0.1/24", "10.0.0.2/24"] });
    loaded.dhcp_options.reject = ["192.0.2.1"];
    loaded.dhcp_options.host_name = "h1";
    loaded.ipv6.address_eui64 = ["2001:db8::/64"];
    loaded.ipv6.disable_forwarding = true;
    assert.deepEqual(
      ethernetSaveOps(loaded, edit(loaded, (f) => {
        f.addresses = ["10.0.0.2/24", "10.0.0.3/24"];
        f.dhcp_options.reject = ["192.0.2.2"];
        f.ipv6.address_eui64 = ["2001:db8:1::/64"];
      })),
      [
        op("delete_interface_address", "10.0.0.1/24"),
        op("set_interface_address", "10.0.0.3/24"),
        op("delete_dhcp_options_reject", "192.0.2.1"),
        op("set_dhcp_options_reject", "192.0.2.2"),
        op("delete_ipv6_address_eui64", "2001:db8::/64"),
        op("set_ipv6_address_eui64", "2001:db8:1::/64"),
      ],
    );
  });

  it("deletes a section the edit empties as one node", () => {
    const loaded = eth();
    loaded.ip.adjust_mss = "1400";
    loaded.ip.enable_arp_accept = true;
    loaded.ipv6.dup_addr_detect_transmits = "1";
    loaded.dhcp_options.mtu = true;
    loaded.dhcpv6_options.rapid_commit = true;
    loaded.offload.gro = true;
    loaded.ring_buffer.rx = "512";
    loaded.interrupt_coalescing.rx_usecs = "10";
    const cleared = ethernetForm(eth());
    assert.deepEqual(ethernetSaveOps(loaded, cleared), [
      op("delete_dhcp_options"),
      op("delete_dhcpv6_options"),
      op("delete_ip"),
      op("delete_ipv6"),
      op("delete_offload"),
      op("delete_ring_buffer"),
      op("delete_interrupt_coalescing"),
    ]);
  });

  it("deletes an emptied ipv6 address group as one node while other ipv6 leaves stay", () => {
    const loaded = eth();
    loaded.ipv6.address_autoconf = true;
    loaded.ipv6.address_eui64 = ["2001:db8::/64"];
    loaded.ipv6.accept_dad = "1";
    assert.deepEqual(
      ethernetSaveOps(loaded, edit(loaded, (f) => {
        f.ipv6.address_autoconf = false;
        f.ipv6.address_eui64 = [];
      })),
      [op("delete_ipv6_address")],
    );
    assert.deepEqual(
      ethernetSaveOps(loaded, edit(loaded, (f) => { f.ipv6.address_autoconf = false; })),
      [op("delete_ipv6_address_autoconf")],
    );
  });

  it("deletes single leaves while the section keeps others", () => {
    const loaded = eth();
    loaded.ip.adjust_mss = "1400";
    loaded.ip.enable_arp_accept = true;
    loaded.offload.gro = true;
    loaded.offload.tso = true;
    loaded.ring_buffer = { rx: "512", tx: "512" };
    assert.deepEqual(
      ethernetSaveOps(loaded, edit(loaded, (f) => {
        f.ip.adjust_mss = "";
        f.offload.tso = false;
        f.ring_buffer.tx = "";
      })),
      [op("delete_ip_adjust_mss"), op("delete_offload_tso"), op("delete_ring_buffer_tx")],
    );
  });

  it("removes a mirror that ends empty as one node, also a bare one before a redirect", () => {
    const both = eth({ mirror: { configured: true, ingress: "eth3", egress: "eth4" } });
    assert.deepEqual(
      ethernetSaveOps(both, edit(both, (f) => {
        f.mirror_ingress = "";
        f.mirror_egress = "";
      })),
      [op("delete_mirror")],
    );
    assert.deepEqual(ethernetSaveOps(both, edit(both, (f) => { f.mirror_egress = ""; })), [op("delete_mirror_egress")]);
    const bare = eth({ mirror: { configured: true, ingress: null, egress: null } });
    assert.deepEqual(ethernetSaveOps(bare, edit(bare, (f) => { f.redirect = "eth5"; })), [
      op("delete_mirror"),
      op("set_redirect", "eth5"),
    ]);
  });

  it("turns EVPN uplink off by removing the evpn node", () => {
    const loaded = eth({ evpn: { uplink: true } });
    assert.deepEqual(ethernetSaveOps(loaded, edit(loaded, (f) => { f.evpn_uplink = false; })), [op("delete_evpn")]);
    assert.deepEqual(ethernetSaveOps(eth(), edit(eth(), (f) => { f.evpn_uplink = true; })), [op("set_evpn_uplink")]);
  });

  it("emits the version-only leaves and flags", () => {
    const ops = ethernetSaveOps(eth(), edit(eth(), (f) => {
      f.switchdev = true;
      f.offload.rx = true;
      f.disable_flow_control = true;
      f.disable_link_detect = true;
      f.interrupt_coalescing.adaptive_rx = true;
      f.interrupt_coalescing.tx_aggr_time_usecs = "5";
      f.dhcpv6_options.no_request_dns = true;
      f.ipv6.address_interface_identifier = "::1:2";
    }));
    assert.deepEqual(names(ops).sort(), [
      "set_dhcpv6_options_no_request_dns",
      "set_disable_flow_control",
      "set_disable_link_detect",
      "set_interrupt_coalescing_adaptive_rx",
      "set_interrupt_coalescing_tx_aggr_time_usecs",
      "set_ipv6_address_interface_identifier",
      "set_offload_rx",
      "set_switchdev",
    ]);
  });

  it("keeps the stored passphrase while the mask is unchanged", () => {
    const loaded = eth({ eapol: { configured: true, ca_certificate: ["ca1"], certificate: "c1", passphrase: MASKED_SECRET } });
    assert.deepEqual(ethernetSaveOps(loaded, edit(loaded, (f) => { f.eapol.ca_certificate = ["ca1", "ca2"]; })), [
      op("set_eapol_ca_certificate", "ca2"),
    ]);
    for (const none of ["", "  "]) {
      assert.deepEqual(ethernetSaveOps(loaded, edit(loaded, (f) => { f.eapol.passphrase = none; })), [op("delete_eapol_passphrase")]);
    }
    assert.deepEqual(ethernetSaveOps(loaded, edit(loaded, (f) => { f.eapol.passphrase = "new secret"; })), [
      op("set_eapol_passphrase", "new secret"),
    ]);
    assert.deepEqual(
      ethernetSaveOps(loaded, edit(loaded, (f) => {
        f.eapol = { ca_certificate: [], certificate: "", passphrase: "" };
      })),
      [op("delete_eapol")],
    );
    // ca-certificate and passphrase go one by one while the certificate stays.
    assert.deepEqual(
      ethernetSaveOps(loaded, edit(loaded, (f) => {
        f.eapol.ca_certificate = [];
        f.eapol.passphrase = "";
      })),
      [op("delete_eapol_ca_certificate", "ca1"), op("delete_eapol_passphrase")],
    );
    assert.deepEqual(
      ethernetSaveOps(eth(), edit(eth(), (f) => {
        f.eapol = { ca_certificate: ["ca1"], certificate: "c1", passphrase: "pw" };
      })),
      [op("set_eapol_certificate", "c1"), op("set_eapol_ca_certificate", "ca1"), op("set_eapol_passphrase", "pw")],
    );
  });

  it("deletes the whole interface with a name-only op", () => {
    assert.deepEqual(ethernetDeleteOps(), [op("delete_interface")]);
  });
});

describe("prefix delegation", () => {
  const withPd = () => {
    const loaded = eth();
    loaded.dhcpv6_options.pd = [
      {
        id: "0",
        length: "56",
        interfaces: [
          { name: "eth2", address: "1", sla_id: "1" },
          { name: "eth3", address: null, sla_id: "2" },
        ],
      },
    ];
    return loaded;
  };

  it("creates a PD through its interfaces first", () => {
    const ops = ethernetSaveOps(eth(), edit(eth(), (f) => {
      f.dhcpv6_options.pd = [{ id: "1", length: "60", interfaces: [{ name: "eth2", address: "1", sla_id: "3" }] }];
    }));
    assert.deepEqual(ops, [
      op("set_dhcpv6_options_pd_interface", "1", "eth2"),
      op("set_dhcpv6_options_pd_interface_address", "1", "eth2", "1"),
      op("set_dhcpv6_options_pd_interface_sla_id", "1", "eth2", "3"),
      op("set_dhcpv6_options_pd_length", "1", "60"),
    ]);
  });

  it("diffs a kept PD's leaves and interfaces", () => {
    const loaded = withPd();
    const ops = ethernetSaveOps(loaded, edit(loaded, (f) => {
      const pd = f.dhcpv6_options.pd[0];
      pd.length = "";
      pd.interfaces = [{ name: "eth2", address: "", sla_id: "4" }, { name: "eth4", address: "", sla_id: "" }];
    }));
    assert.deepEqual(ops, [
      op("delete_dhcpv6_options_pd_length", "0"),
      op("delete_dhcpv6_options_pd_interface", "0", "eth3"),
      op("delete_dhcpv6_options_pd_interface_address", "0", "eth2"),
      op("set_dhcpv6_options_pd_interface_sla_id", "0", "eth2", "4"),
      op("set_dhcpv6_options_pd_interface", "0", "eth4"),
    ]);
    const cleared = ethernetSaveOps(loaded, edit(loaded, (f) => {
      f.dhcpv6_options.pd[0].interfaces[1].sla_id = "";
    }));
    assert.deepEqual(cleared, [op("delete_dhcpv6_options_pd_interface_sla_id", "0", "eth3")]);
  });

  it("removes the PD when its last interface goes, and when its row goes", () => {
    const loaded = withPd();
    loaded.dhcpv6_options.rapid_commit = true;
    assert.deepEqual(
      ethernetSaveOps(loaded, edit(loaded, (f) => { f.dhcpv6_options.pd[0].interfaces = []; })),
      [op("delete_dhcpv6_options_pd", "0")],
    );
    assert.deepEqual(
      ethernetSaveOps(loaded, edit(loaded, (f) => { f.dhcpv6_options.pd = []; })),
      [op("delete_dhcpv6_options_pd", "0")],
    );
  });

  it("removes the whole dhcpv6-options when its only PD loses its last interface", () => {
    const loaded = withPd();
    assert.deepEqual(
      ethernetSaveOps(loaded, edit(loaded, (f) => { f.dhcpv6_options.pd[0].interfaces = []; })),
      [op("delete_dhcpv6_options")],
    );
  });

  it("checks PD rows and names them", () => {
    const check = (change: (f: EthernetForm) => void) => ethernetProblem(eth(), edit(eth(), change), CAPS15);
    const row = (over: object) => ({ id: "0", length: "", interfaces: [{ name: "eth2", address: "", sla_id: "" }], ...over });
    assert.equal(key(check((f) => { f.dhcpv6_options.pd = [row({ interfaces: [] })]; })), "pdInterfaceRequired");
    assert.equal(key(check((f) => { f.dhcpv6_options.pd = [row({ length: "65" })]; })), "pdLengthRange");
    assert.equal(key(check((f) => { f.dhcpv6_options.pd = [row({}), row({})]; })), "pdIdDuplicate");
    assert.equal(key(check((f) => { f.dhcpv6_options.pd = [row({ id: "x" })]; })), "pdIdInvalid");
    assert.equal(check((f) => { f.dhcpv6_options.pd = [row({}), row({ id: "" })]; })?.values?.position, 2);
    assert.equal(
      key(check((f) => {
        f.dhcpv6_options.pd = [row({ interfaces: [{ name: "", address: "1", sla_id: "" }] })];
      })),
      "pdInterfaceNameRequired",
    );
    const dupSla = check((f) => {
      f.dhcpv6_options.pd = [row({ interfaces: [{ name: "eth2", address: "", sla_id: "1" }, { name: "eth3", address: "", sla_id: "01" }] })];
    });
    assert.deepEqual(dupSla, { key: "pdSlaIdDuplicate", area: "dhcp", values: { id: "0", sla: "1" } });
    // Without an SLA id an interface counts as its position in name order (both labs).
    const sla = (...rows: [string, string][]) => {
      const interfaces = rows.map(([name, sla_id]) => ({ name, address: "", sla_id }));
      return check((f) => { f.dhcpv6_options.pd = [row({ interfaces })]; });
    };
    const position = (sla: string, name: string) => ({ key: "pdSlaIdPosition", area: "dhcp", values: { id: "0", sla, name } });
    assert.deepEqual(sla(["dum96", ""], ["dum97", "0"]), position("0", "dum96"));
    assert.deepEqual(sla(["dum96", "1"], ["dum97", ""]), position("1", "dum97"));
    assert.deepEqual(sla(["dum97", ""], ["dum96", "1"]), position("1", "dum97"));
    assert.deepEqual(sla(["dum100", ""], ["dum97", "1"]), position("1", "dum100"));
    assert.equal(sla(["dum96", ""], ["dum97", "1"]), null);
    assert.equal(sla(["dum96", "0"], ["dum97", ""]), null);
    assert.equal(sla(["dum97", ""], ["dum96", "0"]), null);
    assert.equal(sla(["dum100", ""], ["dum97", "0"]), null);
    assert.equal(sla(["dum96", ""], ["dum97", ""]), null);
    assert.equal(key(check((f) => { f.dhcpv6_options.pd = [row({ interfaces: [{ name: "eth2", address: "", sla_id: "65536" }] })]; })), "pdSlaIdRange");
  });

  it("gives a new row an id no row and no stored PD uses", () => {
    const stored = [{ id: "0", length: "", interfaces: [] }];
    assert.equal(newPdRow([], stored).id, "1");
    assert.equal(newPdRow([{ id: "1", length: "", interfaces: [] }], stored).id, "2");
  });
});

// ============================================================================
// Ethernet save checks
// ============================================================================

describe("ethernetProblem", () => {
  const check = (change: (f: EthernetForm) => void, original: EthernetInterface | null = eth(), c = CAPS15) =>
    ethernetProblem(original, edit(original, change), c);

  it("passes an untouched edit and needs the capabilities", () => {
    assert.equal(check(() => {}), null);
    assert.equal(key(ethernetProblem(eth(), ethernetForm(eth()), null)), "capabilitiesMissing");
    assert.equal(key(ethernetProblem(null, ethernetForm(null, ""), CAPS15)), "nameRequired");
  });

  it("wants speed and duplex both auto or both set", () => {
    assert.equal(key(check((f) => { f.speed = "1000"; })), "speedDuplexMismatch");
    assert.equal(key(check((f) => { f.speed = "1000"; f.duplex = "auto"; })), "speedDuplexMismatch");
    assert.equal(check((f) => { f.speed = "1000"; f.duplex = "full"; }), null);
    assert.equal(check((f) => { f.speed = "auto"; }), null);
  });

  it("refuses temporary together with parameters-only", () => {
    assert.equal(key(check((f) => {
      f.dhcpv6_options.temporary = true;
      f.dhcpv6_options.parameters_only = true;
    })), "temporaryWithParametersOnly");
  });

  it("refuses mirror together with redirect", () => {
    assert.equal(key(check((f) => { f.mirror_ingress = "eth3"; f.redirect = "eth4"; })), "mirrorWithRedirect");
    assert.deepEqual(check((f) => { f.mirror_egress = eth().name; }), {
      key: "mirrorSelf",
      area: "advanced",
      values: { name: eth().name },
    });
  });

  it("counts the description in UTF-8 bytes", () => {
    assert.equal(check((f) => { f.description = "a".repeat(255); }), null);
    assert.deepEqual(check((f) => { f.description = "é".repeat(128); }), {
      key: "descriptionTooLong",
      area: "basic",
      values: { max: 255 },
    });
    // 85 CJK characters are 255 bytes; 86 are 258 and the lab refuses them.
    assert.equal(check((f) => { f.description = "中".repeat(85); }), null);
    assert.equal(key(check((f) => { f.description = "中".repeat(86); })), "descriptionTooLong");
    assert.deepEqual(check((f) => { f.description = "it's"; }), {
      key: "descriptionQuote",
      area: "basic",
      values: { character: "'" },
    });
    assert.deepEqual(check((f) => { f.description = "a\nb"; }), { key: "descriptionMultiline", area: "basic", values: {} });
  });

  it("reads every range from the served capabilities", () => {
    const narrow = caps(true);
    narrow.ranges.mtu = { min: 1280, max: 9000 };
    assert.deepEqual(check((f) => { f.mtu = "1000"; }, eth(), narrow), {
      key: "range",
      area: "basic",
      field: "mtu",
      values: { min: 1280, max: 9000 },
    });
    assert.deepEqual(check((f) => { f.ring_buffer.rx = "79"; }), {
      key: "range",
      area: "advanced",
      field: "ringBufferRx",
      values: { min: 80, max: 16384 },
    });
    assert.equal(check((f) => { f.interrupt_coalescing.rx_usecs = "16385"; })?.field, "rx_usecs");
    assert.equal(check((f) => { f.interrupt_coalescing.stats_block_usecs = "16385"; }), null);
    assert.equal(coalesceRangeKey("tx_aggr_time_usecs"), "coalesce_usecs");
    assert.equal(coalesceRangeKey("sample_interval"), "coalesce_count");
  });

  it("rejects number text instead of deleting the leaf", () => {
    const loaded = eth({ mtu: "1500" });
    assert.equal(key(check((f) => { f.mtu = "1e3"; }, loaded)), "range");
    assert.equal(key(check((f) => { f.ip.arp_cache_timeout = "1.5"; })), "range");
  });

  it("takes adjust-mss as a number or the served keyword", () => {
    assert.equal(check((f) => { f.ip.adjust_mss = "clamp-mss-to-pmtu"; f.ipv6.adjust_mss = "1400"; }), null);
    assert.equal(key(check((f) => { f.ip.adjust_mss = "100"; })), "ipAdjustMssInvalid");
    assert.equal(key(check((f) => { f.ipv6.adjust_mss = "clamp"; })), "ipv6AdjustMssInvalid");
    // Custom picked with nothing typed is refused, not saved as a delete.
    const refused = { area: "ip", values: { min: 536, max: 65534 }, lists: { keywords: ["clamp-mss-to-pmtu"] } };
    assert.deepEqual(check((f) => { f.ip.adjust_mss = CUSTOM_UNTYPED; }), { key: "ipAdjustMssInvalid", ...refused });
    assert.deepEqual(check((f) => { f.ipv6.adjust_mss = CUSTOM_UNTYPED; }), { key: "ipv6AdjustMssInvalid", ...refused });
    // The served range and keywords decide.
    const served = {
      ...CAPS15,
      values: { ...CAPS15.values, adjust_mss_keywords: ["other"] },
      ranges: { ...CAPS15.ranges, adjust_mss: { min: 600, max: 700 } },
    };
    const under = (value: string) => {
      const f = ethernetForm(null);
      f.name = "eth9";
      f.ip.adjust_mss = value;
      return ethernetProblem(null, f, served);
    };
    assert.equal(under("other"), null);
    assert.equal(under("700"), null);
    assert.equal(under("clamp-mss-to-pmtu")?.key, "ipAdjustMssInvalid");
    assert.deepEqual(under("701"), { key: "ipAdjustMssInvalid", area: "ip", values: { min: 600, max: 700 }, lists: { keywords: ["other"] } });
  });

  it("takes an IPv6 network address only where the device does, on the interface and a VLAN", () => {
    const network = "2001:db8:5::/64";
    for (const [device, supported] of [[caps(false), false], [CAPS15, true]] as const) {
      const expected = supported ? null : { key: "addressInvalid", area: "basic", values: { value: network } };
      const f = ethernetForm(null);
      f.name = "eth9";
      f.addresses = [network];
      assert.deepEqual(ethernetProblem(null, f, device), expected);
      const parent = { name: "eth1", description: null, mtu: null, vif: [], vif_s: [] };
      const v = vlanForm(null, { parent: "eth1" });
      v.vlan_id = "11";
      v.addresses = [network];
      assert.deepEqual(vlanProblem("vif", null, v, ethernetSubCapabilities(device), [parent]), expected);
      // An all-zero-host /127 is a host pair and commits on both.
      f.addresses = ["2001:db8:5::/127"];
      assert.equal(ethernetProblem(null, f, device), null);
    }
  });

  it("checks added addresses and prefixes but not stored ones", () => {
    assert.equal(key(check((f) => { f.addresses = ["10.0.0.0/24"]; })), "addressInvalid");
    assert.equal(check((f) => { f.addresses = ["dhcpv6"]; }), null);
    const stored = eth({ addresses: ["10.0.0.255/24"] });
    assert.equal(check(() => {}, stored), null);
    assert.equal(key(check((f) => { f.ipv6.address_eui64 = ["2001:db8::1/64"]; })), "eui64Invalid");
    assert.equal(key(check((f) => { f.ipv6.address_eui64 = ["2001:db8::/48"]; })), "eui64Invalid");
  });

  it("follows the lab value patterns", () => {
    assert.equal(key(check((f) => { f.ipv6.address_interface_identifier = "1:2"; })), "interfaceIdentifierInvalid");
    assert.equal(check((f) => { f.ipv6.address_interface_identifier = "::1:2:3:4"; }), null);
    assert.equal(key(check((f) => { f.dhcpv6_options.duid = "0:1"; })), "duidInvalid");
    assert.equal(check((f) => { f.dhcpv6_options.duid = "00:01:00:01"; }), null);
    assert.equal(key(check((f) => { f.dhcp_options.host_name = "-bad"; })), "hostNameInvalid");
    assert.equal(key(check((f) => { f.dhcp_options.client_id = "a,b"; })), "clientIdInvalid");
    assert.equal(check((f) => { f.dhcp_options.vendor_class_id = "01:02:03"; }), null);
    assert.equal(key(check((f) => { f.dhcp_options.reject = ["300.1.1.1"]; })), "rejectInvalid");
    assert.equal(check((f) => { f.dhcp_options.reject = ["192.0.2.0/24", "192.0.2.1"]; }), null);
    assert.equal(key(check((f) => { f.mac = "00:11:22:33:44"; })), "macInvalid");
    assert.equal(key(check((f) => { f.hw_id = "zz:11:22:33:44:55"; })), "hwIdInvalid");
  });

  it("needs a certificate for any EAPoL leaf and refuses a typed mask", () => {
    assert.equal(key(check((f) => { f.eapol.ca_certificate = ["ca1"]; })), "eapolCertificateRequired");
    assert.equal(key(check((f) => { f.eapol.certificate = "c1"; f.eapol.passphrase = MASKED_SECRET; })), "secretIsMask");
    const stored = eth({ eapol: { configured: true, ca_certificate: [], certificate: "c1", passphrase: MASKED_SECRET } });
    assert.equal(check(() => {}, stored), null);
    assert.equal(key(check((f) => { f.eapol.passphrase = `${MASKED_SECRET}x`; }, stored)), "secretContainsMask");
    assert.equal(check((f) => { f.eapol.certificate = ""; }, stored), null);
    assert.deepEqual(ethernetSaveOps(stored, edit(stored, (f) => { f.eapol.certificate = ""; })), [op("delete_eapol")]);
  });

  it("keeps the parent MTU at or above each VLAN's", () => {
    const loaded = eth({ mtu: "9000", vif: [vif({ mtu: "9000" })] });
    assert.deepEqual(check((f) => { f.mtu = ""; }, loaded), {
      key: "mtuBelowVlan",
      area: "basic",
      values: { vlan: "eth1.10", mtu: "9000" },
    });
    // A vif-c under a vif-s without an MTU is capped by the parent too.
    const qinq = eth({ mtu: "9000", vif_s: [vifS({ mtu: null, vif_c: [vifC({ mtu: "2000" })] })] });
    assert.deepEqual(check((f) => { f.mtu = "1500"; }, qinq)?.values, { vlan: "eth1.200.30", mtu: "2000" });
    assert.equal(check((f) => { f.mtu = "2000"; }, qinq), null);
  });

  it("needs IPv6 off below the IPv6 minimum MTU", () => {
    assert.deepEqual(check((f) => { f.mtu = "1279"; }), { key: "mtuNeedsIpv6Off", area: "basic", values: { min: 1280 } });
    assert.equal(check((f) => { f.mtu = "1279"; f.ipv6.address_no_default_link_local = true; }), null);
    assert.equal(key(check((f) => {
      f.mtu = "1279";
      f.ipv6.address_no_default_link_local = true;
      f.ipv6.address_autoconf = true;
    })), "mtuNeedsIpv6Off");
    assert.equal(key(check((f) => {
      f.mtu = "1279";
      f.ipv6.address_no_default_link_local = true;
      f.addresses = ["dhcpv6"];
    })), "mtuNeedsIpv6Off");
    assert.equal(key(check((f) => {
      f.mtu = "1279";
      f.ipv6.address_no_default_link_local = true;
      f.ipv6.address_interface_identifier = "::1";
    })), "mtuNeedsIpv6Off");
    assert.equal(check((f) => { f.mtu = "1280"; }), null);
    // A stored state the rule would refuse does not hold an unrelated edit up.
    const stored = eth({ mtu: "1279" });
    assert.equal(check((f) => { f.description = "uplink"; }, stored), null);
    assert.equal(key(check((f) => { f.ipv6.address_autoconf = true; }, stored)), "mtuNeedsIpv6Off");
  });
});

describe("withDrafts", () => {
  it("merges each list's typed-but-not-added text", () => {
    const f = withDrafts(ethernetForm(eth()), { addresses: " 10.0.0.9/24 ", reject: "192.0.2.9", eui64: "" });
    assert.deepEqual(f.addresses, ["10.0.0.1/24", "10.0.0.9/24"]);
    assert.deepEqual(f.dhcp_options.reject, ["192.0.2.9"]);
    assert.deepEqual(f.ipv6.address_eui64, []);
    assert.equal(withDrafts(ethernetForm(eth()), NO_DRAFTS).addresses.length, 1);
  });
});

// ============================================================================
// VLANs
// ============================================================================

describe("vlanSaveOps", () => {
  it("creates a vif with set_vif first and its id before each value", () => {
    const f = editVlan(vlanForm(null, { parent: "eth1" }), (v) => {
      v.vlan_id = "10";
      v.addresses = ["10.10.0.1/24"];
      v.egress_qos = "0:1 2:3";
      v.ip.enable_directed_broadcast = true;
    });
    assert.deepEqual(vlanSaveOps("vif", null, f), [
      op("set_vif", "10"),
      op("set_vif_address", "10", "10.10.0.1/24"),
      op("set_vif_ip_enable_directed_broadcast", "10"),
      op("set_vif_egress_qos", "10", "0:1 2:3"),
    ]);
  });

  it("creates a vif-s with its protocol and a vif-c with both ids", () => {
    const s = editVlan(vlanForm(null, { parent: "eth1" }), (v) => {
      v.vlan_id = "200";
      v.protocol = "802.1ad";
      v.egress_qos = "0:1";
    });
    assert.deepEqual(vlanSaveOps("vif-s", null, s), [op("set_vif_s", "200"), op("set_vif_s_protocol", "200", "802.1ad")]);
    const c = editVlan(vlanForm(null, { parent: "eth1", sVlanId: "200" }), (v) => {
      v.vlan_id = "30";
      v.mtu = "1400";
    });
    assert.deepEqual(vlanSaveOps("vif-c", null, c), [op("set_vif_c", "200", "30"), op("set_vif_c_mtu", "200", "30", "1400")]);
  });

  it("edits only changed leaves and never re-creates the VLAN", () => {
    const loaded = vif({ description: "a", egress_qos: "0:1", mirror: { configured: true, ingress: "eth3", egress: null } });
    const f = vlanForm(loaded, { parent: "eth1" });
    assert.deepEqual(vlanSaveOps("vif", loaded, f), []);
    assert.deepEqual(
      vlanSaveOps("vif", loaded, editVlan(f, (v) => {
        v.egress_qos = "";
        v.mirror_ingress = "";
        v.redirect = "eth4";
      })),
      [op("delete_vif_mirror", "10"), op("set_vif_redirect", "10", "eth4"), op("delete_vif_egress_qos", "10")],
    );
    const s = vifS({ protocol: "802.1q" });
    assert.deepEqual(
      vlanSaveOps("vif-s", s, editVlan(vlanForm(s, { parent: "eth1" }), (v) => { v.protocol = ""; })),
      [op("delete_vif_s_protocol", "200")],
    );
    const c = vifC();
    c.ipv6.disable_forwarding = true;
    assert.deepEqual(
      vlanSaveOps("vif-c", c, editVlan(vlanForm(c, { parent: "eth1", sVlanId: "200" }), (v) => { v.ipv6.disable_forwarding = false; })),
      [op("delete_vif_c_ipv6", "200", "30")],
    );
  });

  it("deletes a VLAN with its ids", () => {
    assert.deepEqual(vlanDeleteOps("vif", ["10"]), [op("delete_vif", "10")]);
    assert.deepEqual(vlanDeleteOps("vif-s", ["200"]), [op("delete_vif_s", "200")]);
    assert.deepEqual(vlanDeleteOps("vif-c", ["200", "30"]), [op("delete_vif_c", "200", "30")]);
  });
});

describe("findVlanTarget", () => {
  const parent = eth({
    name: "eth1",
    vif: [vif({ vlan_id: "10", description: "users" })],
    vif_s: [vifS({ vlan_id: "200", vif_c: [vifC({ vlan_id: "30", addresses: ["10.3.0.1/24"] })] }), vifS({ vlan_id: "300" })],
  });
  const bridge = { name: "br0", vif: [vif({ vlan_id: "10", description: "bridged" })] };

  it("finds each level under its own parent as the parents now hold it", () => {
    assert.equal(findVlanTarget([parent], { level: "vif", parentInterface: "eth1", vlanId: "10" })?.description, "users");
    assert.equal(findVlanTarget([parent, bridge], { level: "vif", parentInterface: "br0", vlanId: "10" })?.description, "bridged");
    assert.equal(findVlanTarget([parent], { level: "vif-s", parentInterface: "eth1", vlanId: "300" }), parent.vif_s[1]);
    assert.deepEqual(
      findVlanTarget([parent], { level: "vif-c", parentInterface: "eth1", vlanId: "30", sVlanId: "200" })?.addresses,
      ["10.3.0.1/24"],
    );
  });

  it("is null once the VLAN, its vif-s or its parent is gone", () => {
    assert.equal(findVlanTarget([parent], { level: "vif", parentInterface: "eth1", vlanId: "11" }), null);
    assert.equal(findVlanTarget([parent], { level: "vif", parentInterface: "eth2", vlanId: "10" }), null);
    // A vif-c is looked up under its own vif-s only, and a vif id is not a vif-s.
    assert.equal(findVlanTarget([parent], { level: "vif-c", parentInterface: "eth1", vlanId: "30", sVlanId: "300" }), null);
    assert.equal(findVlanTarget([parent], { level: "vif-s", parentInterface: "eth1", vlanId: "10" }), null);
    // A bridge has no vif-s.
    assert.equal(findVlanTarget([bridge], { level: "vif-s", parentInterface: "br0", vlanId: "10" }), null);
  });
});

describe("vlanProblem", () => {
  const parent: VlanParent = {
    name: "eth1",
    description: null,
    mtu: "9000",
    vif: [{ vlan_id: "10", mtu: null }],
    vif_s: [
      { vlan_id: "200", mtu: "1600", vif_c: [{ vlan_id: "30", mtu: null }] },
      { vlan_id: "202", mtu: null, vif_c: [] },
    ],
  };
  const create = (level: "vif" | "vif-s" | "vif-c", change: (v: VlanForm) => void, sub: SubInterfaceCapabilities | null = SUB15) =>
    vlanProblem(level, null, editVlan(vlanForm(null, { parent: "eth1", sVlanId: "200" }), change), sub, [parent]);

  it("needs a parent, an S-VLAN for a vif-c, and an id in the served range", () => {
    assert.equal(key(create("vif", (v) => { v.parent = "eth9"; v.vlan_id = "11"; })), "parentRequired");
    assert.equal(key(create("vif-c", (v) => { v.s_vlan_id = "201"; v.vlan_id = "31"; })), "sVlanRequired");
    assert.equal(key(create("vif", () => {})), "range");
    assert.equal(key(create("vif", (v) => { v.vlan_id = "4095"; })), "range");
    assert.equal(key(create("vif", (v) => { v.vlan_id = "11"; }, null)), "capabilitiesMissing");
  });

  it("checks the description of every VLAN level with the shared check", () => {
    for (const level of ["vif", "vif-s", "vif-c"] as const) {
      const described = (description: string) => create(level, (v) => { v.vlan_id = "11"; v.description = description; });
      assert.equal(described("中".repeat(85)), null, level);
      assert.deepEqual(described("中".repeat(86)), { key: "descriptionTooLong", area: "basic", values: { max: 255 } }, level);
      assert.deepEqual(described("it's"), { key: "descriptionQuote", area: "basic", values: { character: "'" } }, level);
      assert.deepEqual(described("a\nb"), { key: "descriptionMultiline", area: "basic", values: {} }, level);
    }
  });

  it("needs IPv6 off on a VLAN below the IPv6 minimum MTU", () => {
    assert.deepEqual(create("vif", (v) => { v.vlan_id = "11"; v.mtu = "1279"; }), {
      key: "mtuNeedsIpv6Off",
      area: "basic",
      values: { min: 1280 },
    });
    assert.equal(create("vif", (v) => { v.vlan_id = "11"; v.mtu = "1279"; v.ipv6.address_no_default_link_local = true; }), null);
    assert.equal(key(create("vif-c", (v) => {
      v.vlan_id = "31";
      v.mtu = "1279";
      v.ipv6.address_no_default_link_local = true;
      v.ipv6.address_interface_identifier = "::1";
    })), "mtuNeedsIpv6Off");
    const stored = vifC({ mtu: "1279" });
    assert.equal(vlanProblem("vif-c", stored, editVlan(vlanForm(stored, { parent: "eth1", sVlanId: "200" }), (v) => { v.description = "x"; }), SUB15, [parent]), null);
  });

  it("keeps vif and vif-s ids apart on one parent", () => {
    assert.deepEqual(create("vif-s", (v) => { v.vlan_id = "10"; }), {
      key: "vlanIdExists",
      area: "basic",
      values: { vlan: "eth1.10" },
    });
    assert.equal(key(create("vif", (v) => { v.vlan_id = "200"; })), "vlanIdExists");
    assert.equal(key(create("vif-c", (v) => { v.vlan_id = "30"; })), "vlanIdExists");
    assert.equal(create("vif-c", (v) => { v.vlan_id = "31"; }), null);
  });

  it("keeps a VLAN's MTU at or below its parents'", () => {
    assert.deepEqual(create("vif", (v) => { v.vlan_id = "11"; v.mtu = "9001"; }), {
      key: "mtuAboveParent",
      area: "basic",
      values: { vlan: "eth1.11", parent: "eth1", mtu: 9000 },
    });
    assert.equal(create("vif", (v) => { v.vlan_id = "11"; v.mtu = "9000"; }), null);
    assert.equal(create("vif-c", (v) => { v.vlan_id = "31"; v.mtu = "1700"; })?.values?.parent, "eth1.200");
    // A vif-s without an MTU does not cap its vif-c; the parent does.
    assert.equal(create("vif-c", (v) => { v.s_vlan_id = "202"; v.vlan_id = "31"; v.mtu = "1700"; }), null);
    assert.equal(create("vif-c", (v) => { v.s_vlan_id = "202"; v.vlan_id = "31"; v.mtu = "9001"; })?.values?.parent, "eth1");
  });

  it("checks QoS mappings on a vif", () => {
    assert.equal(key(create("vif", (v) => { v.vlan_id = "11"; v.egress_qos = "0:8"; })), "egressQosInvalid");
    assert.equal(key(create("vif", (v) => { v.vlan_id = "11"; v.ingress_qos = "a"; })), "ingressQosInvalid");
    assert.equal(create("vif", (v) => { v.vlan_id = "11"; v.ingress_qos = "0:1 2:3"; }), null);
  });
});

// ============================================================================
// Services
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

describe("ethernetService", () => {
  it("makes no POST for an empty diff", async () => {
    await withPost({ success: true }, async (posts) => {
      const loaded = eth();
      assert.deepEqual(await ethernetService.saveInterface(loaded, ethernetForm(loaded)), { success: true });
      assert.deepEqual(posts, []);
    });
  });

  it("posts the normalized diff with colon-joined values", async () => {
    await withPost({ success: true }, async (posts) => {
      await ethernetService.saveInterface(null, edit(null, (f) => { f.addresses = [" 2001:db8::1/64 "]; }, " eth2 "));
      await ethernetService.deleteInterface("eth1");
      assert.deepEqual(posts, [
        [
          "/vyos/ethernet/batch",
          { interface: "eth2", operations: [{ op: "set_interface" }, { op: "set_interface_address", value: "2001:db8::1/64" }] },
        ],
        ["/vyos/ethernet/batch", { interface: "eth1", operations: [{ op: "delete_interface" }] }],
      ]);
    });
  });

  it("throws a rejected commit's device error where the network catches read it", async () => {
    await withPost({ success: false, error: "Speed/Duplex mismatch" }, async () => {
      await assert.rejects(ethernetService.batchConfigure("eth1", [op("delete_interface")]), (err: unknown) => {
        assert.equal(caughtMessage(err, "fallback"), "Speed/Duplex mismatch");
        return true;
      });
    });
    assert.equal(caughtMessage(rejectedCommit({ success: false, error: null }), "fallback"), "fallback");
  });
});

describe("an emptied ipv6 address group", () => {
  it("is deleted as one node", () => {
    const loaded = vif();
    loaded.ipv6.address_autoconf = true;
    loaded.ipv6.disable_forwarding = true;
    const f = editVlan(vlanForm(loaded, { parent: "eth1" }), (v) => { v.ipv6.address_autoconf = false; });
    assert.deepEqual(vlanSaveOps("vif", loaded, f), [op("delete_vif_ipv6_address", "10")]);
  });
});
