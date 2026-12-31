import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  NO_WIRELESS_DRAFTS,
  isOwnProblem,
  wirelessDefault,
  wirelessDeleteOps,
  wirelessForm,
  wirelessProblem,
  wirelessProblemTab,
  wirelessSaveOps,
  wirelessSubCapabilities,
  wirelessSupports,
  wirelessTakesNoVlans,
  wirelessValues,
  wirelessWithDrafts,
  type WirelessForm,
  type WirelessPeer,
  type WirelessProblem,
} from "./wireless-save-ops";
import {
  wirelessAsVlanParent,
  wirelessService,
  type WirelessCapabilities,
  type WirelessFeature,
  type WirelessInterface,
} from "./wireless";
import { vlanDeleteOps, vlanForm, vlanProblem, vlanSaveOps, type VlanForm } from "./ethernet-save-ops";
import type { EthernetOp, SubInterfaceConfig, VIFCConfig, VIFConfig, VIFSConfig } from "./types/ethernet";
import { apiClient } from "./client";
import { caughtMessage } from "../api-error";
import { MASKED_SECRET } from "../save-ops";
import { messageCatalog, messageKeys, messageText, textValues } from "@/lib/test-messages";

// ============================================================================
// Fixtures
// ============================================================================

/** The capabilities `get_capabilities` serves (1.4.3 with `v15` false, rolling 1.5 with it true). */
function caps(v15: boolean): WirelessCapabilities {
  const f = (supported: boolean) => ({ supported, description: "" });
  const r = (min: number, max: number) => ({ min, max });
  return {
    version: v15 ? "1.5" : "1.4.3",
    features: {
      address_ipv6_network: f(v15),
      country_code: f(!v15),
      bssid: f(v15),
      wpa_username: f(v15),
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
      type: ["access-point", "station", "monitor"],
      mode: ["a", "b", "g", "n", "ac", "ax"],
      mgmt_frame_protection: ["disabled", "optional", "required"],
      country_code: v15 ? [] : ["00", "de", "us"],
      wpa_mode: ["wpa", "wpa2", "wpa+wpa2", "wpa3"],
      wpa_cipher: ["GCMP-256", "GCMP", "CCMP-256", "CCMP", "TKIP"],
      wpa_group_mgmt_cipher: ["AES-128-CMAC", "BIP-CMAC-256", "BIP-GMAC-128", "BIP-GMAC-256"],
      station_address_mode: ["accept", "deny"],
      ht_channel_set_width: ["ht20", "ht40+", "ht40-"],
      ht_max_amsdu: ["3839", "7935"],
      ht_short_gi: ["20", "40"],
      ht_smps: ["static", "dynamic"],
      vht_beamform: [
        "single-user-beamformer",
        "single-user-beamformee",
        "multi-user-beamformer",
        "multi-user-beamformee",
      ],
      vht_channel_set_width: ["0", "1", "2", "3"],
      vht_link_adaptation: ["unsolicited", "both"],
      vht_max_mpdu: ["7991", "11454"],
      vht_short_gi: ["80", "160"],
      he_beamform: ["multi-user-beamformer", "single-user-beamformee", "single-user-beamformer"],
      he_channel_set_width: ["81", "83", "84", "131", "132", "133", "134", "135"],
      he_coding_scheme: ["0", "1", "2", "3"],
    },
    patterns: {
      ht_stbc_rx: "[1-3]+",
      vht_stbc_rx: "[1-4]+",
      wep_key: "([a-fA-F0-9]{10}|[a-fA-F0-9]{26}|[a-fA-F0-9]{32})",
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
      channel: r(0, 233),
      max_stations: r(1, 2007),
      reduce_transmit_power: r(0, 255),
      wpa_passphrase: r(8, 63),
      radius_port: r(1, 65535),
      vht_antenna_count: r(1, 8),
      vht_center_channel_freq: r(34, 177),
      vht_max_mpdu_exp: r(0, 7),
      he_bss_color: r(1, 63),
      he_center_channel_freq: r(1, 233),
      ...(v15 ? { wpa_enterprise_passphrase: r(1, 256) } : {}),
    },
    defaults: {
      type: "monitor",
      mode: "g",
      channel: "0",
      physical_device: "phy0",
      mgmt_frame_protection: "disabled",
      wpa_mode: "wpa+wpa2",
      station_address_mode: "accept",
      radius_port: "1812",
      dhcpv6_pd_length: "64",
    },
    limits: { ssid: 32, radius_key: 128, ...(v15 ? { wpa_username: 128 } : {}) },
  };
}
const CAPS14 = caps(false);
const CAPS15 = caps(true);
const NO_OTHERS: WirelessPeer[] = [];

/** A loaded wlan0 monitor with nothing else, as GET /config sends it. */
function wlan(over: Partial<WirelessInterface> = {}): WirelessInterface {
  return {
    name: "wlan0",
    type: "wireless",
    addresses: [],
    description: null,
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
    wireless_type: "monitor",
    mode: null,
    ssid: null,
    channel: null,
    hw_id: null,
    physical_device: "phy0",
    country_code: null,
    bssid: null,
    disable_broadcast_ssid: false,
    expunge_failing_stations: false,
    isolate_stations: false,
    max_stations: null,
    mgmt_frame_protection: null,
    per_client_thread: false,
    reduce_transmit_power: null,
    stationary_ap: false,
    enable_bf_protection: false,
    security: noSecurity(),
    capabilities: noCapabilities(),
    vif: [],
    vif_s: [],
    ...over,
  };
}

function vlanLeaves(): SubInterfaceConfig {
  const { addresses, description, mac, vrf, disable, disable_link_detect, redirect, mirror, dhcp_options, dhcpv6_options, ip, ipv6 } = wlan();
  return { addresses, description, mtu: null, mac, vrf, disable, disable_link_detect, redirect, mirror, dhcp_options, dhcpv6_options, ip, ipv6 };
}

function vif(over: Partial<VIFConfig> = {}): VIFConfig {
  return { ...vlanLeaves(), vlan_id: "10", egress_qos: null, ingress_qos: null, ...over };
}

function vifS(over: Partial<VIFSConfig> = {}): VIFSConfig {
  return { ...vlanLeaves(), vlan_id: "200", protocol: null, vif_c: [], ...over };
}

function vifC(over: Partial<VIFCConfig> = {}): VIFCConfig {
  return { ...vlanLeaves(), vlan_id: "30", ...over };
}

function editVlan(form: VlanForm, change: (f: VlanForm) => void): VlanForm {
  const f = structuredClone(form);
  change(f);
  return f;
}

const op = (name: string, ...args: string[]): EthernetOp => ({ op: name, args });

function noSecurity(): WirelessInterface["security"] {
  return {
    wpa: {
      configured: false,
      mode: null,
      passphrase: null,
      username: null,
      cipher: [],
      group_cipher: null,
      group_mgmt_cipher: null,
      radius: { configured: false, source_address: null, servers: [] },
    },
    wep: { keys: [] },
    station_address: { mode: null, accept_mac: [], deny_mac: [] },
  };
}

function noCapabilities(): WirelessInterface["capabilities"] {
  return {
    configured: false,
    require_ht: false,
    require_vht: false,
    require_he: false,
    ht: {
      configured: false,
      mhz_incapable_40: false,
      auto_powersave: false,
      delayed_block_ack: false,
      dsss_cck_40: false,
      greenfield: false,
      ldpc: false,
      lsig_protection: false,
      channel_set_width: [],
      max_amsdu: null,
      short_gi: [],
      smps: null,
      stbc_rx: null,
      stbc_tx: false,
    },
    vht: {
      configured: false,
      antenna_pattern_fixed: false,
      ldpc: false,
      tx_powersave: false,
      vht_cf: false,
      antenna_count: null,
      beamform: [],
      center_channel_freq_1: null,
      center_channel_freq_2: null,
      channel_set_width: null,
      link_adaptation: null,
      max_mpdu_exp: null,
      max_mpdu: null,
      short_gi: [],
      stbc_rx: null,
      stbc_tx: false,
    },
    he: {
      configured: false,
      antenna_pattern_fixed: false,
      beamform: [],
      bss_color: null,
      center_channel_freq_1: null,
      center_channel_freq_2: null,
      channel_set_width: null,
      coding_scheme: null,
    },
  };
}

/** A stored WPA2 access point with a passphrase and two RADIUS servers (1.4: with its country code). */
function accessPoint(v15: boolean, over: Partial<WirelessInterface> = {}): WirelessInterface {
  const security = noSecurity();
  security.wpa = {
    configured: true,
    mode: "wpa2",
    passphrase: MASKED_SECRET,
    username: null,
    cipher: ["CCMP", "GCMP"],
    group_cipher: "GCMP",
    group_mgmt_cipher: null,
    radius: {
      configured: true,
      source_address: "192.0.2.9",
      servers: [
        { server: "192.0.2.1", key: MASKED_SECRET, port: "1813", accounting: true, disable: true },
        { server: "192.0.2.2", key: MASKED_SECRET, port: null, accounting: false, disable: false },
      ],
    },
  };
  return wlan({
    wireless_type: "access-point",
    ssid: "T-AP",
    country_code: v15 ? null : "de",
    security,
    ...over,
  });
}

/** A stored access point with every capabilities leaf set, in a state the lab commits. */
function withCapabilities(v15: boolean): WirelessInterface {
  return accessPoint(v15, {
    capabilities: {
      configured: true,
      require_ht: true,
      require_vht: true,
      require_he: true,
      ht: {
        configured: true,
        mhz_incapable_40: true,
        auto_powersave: true,
        delayed_block_ack: true,
        dsss_cck_40: true,
        greenfield: true,
        ldpc: true,
        lsig_protection: true,
        channel_set_width: ["ht20", "ht40+"],
        max_amsdu: "7935",
        short_gi: ["20", "40"],
        smps: "static",
        stbc_rx: "12",
        stbc_tx: true,
      },
      vht: {
        configured: true,
        antenna_pattern_fixed: true,
        ldpc: true,
        tx_powersave: true,
        vht_cf: true,
        antenna_count: "4",
        beamform: ["single-user-beamformee", "multi-user-beamformer"],
        center_channel_freq_1: "42",
        center_channel_freq_2: "58",
        channel_set_width: "1",
        link_adaptation: "both",
        max_mpdu_exp: "7",
        max_mpdu: "11454",
        short_gi: ["80", "160"],
        stbc_rx: "1234",
        stbc_tx: true,
      },
      he: {
        configured: true,
        antenna_pattern_fixed: true,
        beamform: ["multi-user-beamformer", "single-user-beamformee"],
        bss_color: "13",
        center_channel_freq_1: "7",
        center_channel_freq_2: "23",
        channel_set_width: "81",
        coding_scheme: "2",
      },
    },
  });
}

/** The form of `base` (null: a new interface) after `change`. */
function edit(base: WirelessInterface | null, change: (f: WirelessForm) => void): WirelessForm {
  const f = structuredClone(wirelessForm(base));
  change(f);
  return f;
}

/** The emitted ops, one `op arg arg` line each. */
function ops(original: WirelessInterface | null, form: WirelessForm, c: WirelessCapabilities = CAPS15): string[] {
  return wirelessSaveOps(original, form, c).map((o) => [o.op, ...o.args].join(" "));
}

/** The ops of an edit of `base`. */
function edited(base: WirelessInterface, change: (f: WirelessForm) => void, c: WirelessCapabilities = CAPS15): string[] {
  return ops(base, edit(base, change), c);
}

function key(p: WirelessProblem | null): string | null {
  return p ? p.problem : null;
}

/** The problem key of an edit of `base` (null: of a create). */
function problemOf(
  base: WirelessInterface | null,
  change: (f: WirelessForm) => void,
  c: WirelessCapabilities = CAPS15,
  others: WirelessPeer[] = NO_OTHERS,
): string | null {
  return key(wirelessProblem(base, edit(base, change), c, others));
}

/** A valid new monitor interface. */
const NEW = (f: WirelessForm) => {
  f.name = "wlan1";
  f.wireless_type = "monitor";
};

type Post = [string, unknown];

async function withPost(result: unknown, run: (posts: Post[]) => Promise<void>): Promise<void> {
  const posts: Post[] = [];
  const original = apiClient.post;
  apiClient.post = (async (url: string, body: unknown) => {
    posts.push([url, body]);
    return result;
  }) as typeof apiClient.post;
  try {
    await run(posts);
  } finally {
    apiClient.post = original;
  }
}

// ============================================================================
// Emit
// ============================================================================

describe("wirelessSaveOps", () => {
  it("creates with the radio first and the type always, never a bare set_interface or an MTU", () => {
    const form = edit(null, (f) => {
      f.name = "wlan1";
      f.wireless_type = "station";
      f.physical_device = " phy1 ";
      f.ssid = " T STA ";
      f.mode = "n";
      f.channel = "6";
      f.hw_id = "02:00:00:00:00:01";
      f.mac = "02:00:00:00:00:02";
      f.mtu = "1400";
      f.addresses = ["dhcp"];
    });
    assert.deepEqual(ops(null, form), [
      "set_interface_physical_device phy1",
      "set_interface_type station",
      "set_interface_mode n",
      "set_interface_ssid T STA",
      "set_interface_channel 6",
      "set_interface_hw_id 02:00:00:00:00:01",
      "set_interface_address dhcp",
      "set_interface_mac 02:00:00:00:00:02",
    ]);
    // The smallest create still sends an op of its own.
    assert.deepEqual(ops(null, edit(null, NEW)), ["set_interface_type monitor"]);
  });

  it("emits nothing for an untouched edit, whatever the device holds", () => {
    for (const c of [CAPS14, CAPS15]) {
      const v15 = c === CAPS15;
      for (const loaded of [wlan(), accessPoint(v15), withCapabilities(v15)]) {
        assert.deepEqual(ops(loaded, wirelessForm(loaded), c), [], loaded.ssid ?? "monitor");
        assert.equal(wirelessProblem(loaded, wirelessForm(loaded), c, NO_OTHERS), null);
      }
    }
  });

  it("sets a changed leaf and deletes a cleared one, back to the device default", () => {
    const loaded = wlan({ mode: "n", channel: "6", hw_id: "02:00:00:00:00:01", max_stations: "10" });
    assert.deepEqual(
      edited(loaded, (f) => {
        f.wireless_type = "";
        f.physical_device = "";
        f.mode = "";
        f.channel = "11";
        f.hw_id = "";
        f.max_stations = "";
        f.reduce_transmit_power = "3";
        f.mgmt_frame_protection = "optional";
        f.isolate_stations = true;
      }),
      [
        "delete_interface_physical_device",
        "delete_interface_type",
        "delete_interface_mode",
        "set_interface_channel 11",
        "delete_interface_hw_id",
        "set_isolate_stations",
        "delete_max_stations",
        "set_mgmt_frame_protection optional",
        "set_reduce_transmit_power 3",
      ],
    );
  });

  it("sends reduce-transmit-power as a value and the DHCP `mtu` leaf as a flag", () => {
    const loaded = wlan({ reduce_transmit_power: "3" });
    assert.deepEqual(edited(loaded, (f) => { f.reduce_transmit_power = ""; }), ["delete_reduce_transmit_power"]);
    assert.deepEqual(edited(loaded, (f) => { f.dhcp_options.mtu = true; }), ["set_dhcp_options_mtu"]);
  });

  it("drives the shared leaves through the shared emit, sections and the bare mirror included", () => {
    const loaded = wlan({
      addresses: ["192.0.2.1/24", "dhcp"],
      mac: "02:00:00:00:00:02",
      mirror: { configured: true, ingress: null, egress: null },
      ip: { ...wlan().ip, adjust_mss: "1400", enable_proxy_arp: true },
    });
    assert.deepEqual(
      edited(loaded, (f) => {
        f.addresses = ["dhcp", "192.0.2.2/24"];
        f.mac = "";
        f.redirect = "eth1";
        f.ip.adjust_mss = "";
        f.ip.enable_proxy_arp = false;
        f.vrf = "red";
      }),
      [
        "delete_interface_address 192.0.2.1/24",
        "set_interface_address 192.0.2.2/24",
        "delete_interface_mac",
        "set_interface_vrf red",
        "delete_mirror",
        "set_redirect eth1",
        "delete_ip",
      ],
    );
  });

  it("sends no version-only leaf to a device that lacks it", () => {
    const change = (f: WirelessForm) => {
      NEW(f);
      f.wireless_type = "access-point";
      f.ssid = "T-AP";
      f.country_code = "de";
      f.bssid = "00:11:22:33:44:77";
      f.security_kind = "wpa";
      f.wpa.passphrase = "secret-passphrase";
      f.wpa.username = "user1";
      f.dhcpv6_options.no_request_dns = true;
      f.dhcpv6_options.no_request_domain_name = true;
      f.ipv6.address_interface_identifier = "::1";
    };
    const only15 = [
      "set_bssid 00:11:22:33:44:77",
      "set_dhcpv6_options_no_request_dns",
      "set_dhcpv6_options_no_request_domain_name",
      "set_ipv6_address_interface_identifier ::1",
      "set_security_wpa_username user1",
    ];
    const on14 = ops(null, edit(null, change), CAPS14);
    const on15 = ops(null, edit(null, change), CAPS15);
    for (const op of only15) {
      assert.ok(on15.includes(op), op);
      assert.ok(!on14.includes(op), op);
    }
    assert.ok(on14.includes("set_country_code de") && !on15.some((o) => o.includes("country_code")));
    // Each capability decides its own leaf.
    const features = Object.keys(CAPS15.features) as WirelessFeature[];
    for (const feature of features.filter((x) => x !== "address_ipv6_network" && x !== "country_code")) {
      const one = structuredClone(CAPS14);
      one.features[feature].supported = true;
      one.limits.wpa_username = 128;
      one.ranges.wpa_enterprise_passphrase = { min: 1, max: 256 };
      const sent = ops(null, edit(null, change), one).filter((o) => only15.includes(o));
      assert.equal(sent.length, 1, feature);
    }
  });

  it("deletes the whole interface with a name-only op", () => {
    assert.deepEqual(wirelessDeleteOps(), [{ op: "delete_interface", args: [] }]);
  });
});

describe("the wireless security kind", () => {
  it("creates WPA with a typed passphrase and its leaves", () => {
    const form = edit(null, (f) => {
      NEW(f);
      f.security_kind = "wpa";
      f.wpa.mode = "wpa2";
      f.wpa.passphrase = " pass phrase #! ";
      f.wpa.cipher = ["CCMP", "GCMP"];
      f.wpa.group_cipher = "GCMP";
      f.wpa.group_mgmt_cipher = "AES-128-CMAC";
    });
    assert.equal(wirelessProblem(null, form, CAPS15, NO_OTHERS), null);
    assert.deepEqual(ops(null, form).slice(1), [
      "set_security_wpa_mode wpa2",
      // A secret is sent as typed.
      "set_security_wpa_passphrase  pass phrase #! ",
      "set_security_wpa_cipher CCMP",
      "set_security_wpa_cipher GCMP",
      "set_security_wpa_group_cipher GCMP",
      "set_security_wpa_group_mgmt_cipher AES-128-CMAC",
    ]);
  });

  it("removes the kind it leaves in the batch that sets the other", () => {
    const wpa = accessPoint(true);
    const toWep = edit(wpa, (f) => {
      f.security_kind = "wep";
      f.wep.keys = ["0123456789"];
    });
    assert.equal(wirelessProblem(wpa, toWep, CAPS15, NO_OTHERS), null);
    assert.deepEqual(ops(wpa, toWep), ["delete_security_wpa", "set_security_wep_key 0123456789"]);

    const security = noSecurity();
    security.wep.keys = [MASKED_SECRET, MASKED_SECRET];
    const wep = wlan({ security });
    const toWpa = edit(wep, (f) => {
      f.security_kind = "wpa";
      f.wpa.passphrase = "secret-passphrase";
    });
    assert.equal(wirelessProblem(wep, toWpa, CAPS15, NO_OTHERS), null);
    assert.deepEqual(ops(wep, toWpa), ["delete_security_wep", "set_security_wpa_passphrase secret-passphrase"]);
  });

  it("removes the security node when nothing is left under it, and only the kind while the filter stays", () => {
    const wpa = accessPoint(true);
    assert.deepEqual(edited(wpa, (f) => { f.security_kind = ""; }), ["delete_security"]);
    const security = accessPoint(true).security;
    security.station_address = { mode: "deny", accept_mac: [], deny_mac: [] };
    const filtered = accessPoint(true, { security });
    assert.deepEqual(edited(filtered, (f) => { f.security_kind = ""; }), ["delete_security_wpa"]);
    assert.deepEqual(edited(filtered, (f) => { f.station.mode = ""; }), ["delete_security_station_address"]);
  });

  it("diffs the cipher list by value and deletes it as one node only when it ends empty", () => {
    const wpa = accessPoint(true);
    assert.deepEqual(edited(wpa, (f) => { f.wpa.cipher = ["GCMP", "TKIP"]; }), [
      "delete_security_wpa_cipher CCMP",
      "set_security_wpa_cipher TKIP",
    ]);
    assert.deepEqual(edited(wpa, (f) => { f.wpa.cipher = []; }), ["delete_security_wpa_cipher_all"]);
    assert.deepEqual(edited(wpa, (f) => { f.wpa.mode = ""; f.wpa.group_cipher = ""; }), [
      "delete_security_wpa_mode",
      "delete_security_wpa_group_cipher",
    ]);
  });
});

describe("the WPA passphrase", () => {
  const wpa = accessPoint(true);

  it("loads as the mask, which is never sent", () => {
    assert.equal(wirelessForm(wpa).wpa.passphrase, MASKED_SECRET);
    assert.deepEqual(edited(wpa, (f) => { f.wpa.mode = "wpa3"; f.capabilities.require_ht = true; }), [
      "set_security_wpa_mode wpa3",
      "set_cap_require_ht",
    ]);
    assert.deepEqual(edited(wpa, (f) => { f.wpa.passphrase = "new-passphrase"; }), [
      "set_security_wpa_passphrase new-passphrase",
    ]);
    // Even a save the check would have stopped sends no mask.
    assert.deepEqual(ops(null, edit(null, (f) => { NEW(f); f.security_kind = "wpa"; f.wpa.passphrase = MASKED_SECRET; })), [
      "set_interface_type monitor",
    ]);
  });

  it("is deleted when cleared, which needs RADIUS to stay", () => {
    for (const none of ["", " ".repeat(8)]) {
      assert.deepEqual(edited(wpa, (f) => { f.wpa.passphrase = none; }), ["delete_security_wpa_passphrase"]);
    }
    assert.equal(problemOf(wpa, (f) => {
      f.wpa.radius_servers.push({ server: "192.0.2.7", key: "  ", port: "", accounting: false, disable: false, loadedServer: null });
    }), "radiusKeyRequired");
    assert.equal(problemOf(wpa, (f) => { f.wpa.passphrase = ""; }), null);
    assert.equal(
      problemOf(wpa, (f) => {
        f.wpa.passphrase = "";
        f.wpa.radius_servers = [];
        f.wpa.radius_source_address = "";
      }),
      "wpaNeedsKey",
    );
    // A stored bare `radius` node still satisfies the device.
    const security = accessPoint(true).security;
    security.wpa.radius = { configured: true, source_address: null, servers: [] };
    const bare = accessPoint(true, { security });
    assert.equal(problemOf(bare, (f) => { f.wpa.passphrase = ""; }), null);
    assert.deepEqual(edited(bare, (f) => { f.wpa.passphrase = ""; }), ["delete_security_wpa_passphrase"]);
    security.wpa.radius.configured = false;
    assert.equal(problemOf(accessPoint(true, { security }), (f) => { f.wpa.passphrase = ""; }), "wpaNeedsKey");
    // WPA with neither on a create.
    assert.equal(problemOf(null, (f) => { NEW(f); f.security_kind = "wpa"; f.wpa.mode = "wpa2"; }), "wpaNeedsKey");
  });

  it("never takes the mask as a new passphrase, nor a value typed around a stored one", () => {
    assert.equal(problemOf(null, (f) => { NEW(f); f.security_kind = "wpa"; f.wpa.passphrase = MASKED_SECRET; }), "secretIsMask");
    for (const typed of [`${MASKED_SECRET}more-text`, `more-text${MASKED_SECRET}`, `more${MASKED_SECRET}text`]) {
      assert.equal(problemOf(wpa, (f) => { f.wpa.passphrase = typed; }), "secretContainsMask", typed);
    }
    // With nothing stored, a passphrase may hold the mask's characters.
    assert.equal(problemOf(null, (f) => { NEW(f); f.security_kind = "wpa"; f.wpa.passphrase = `pass${MASKED_SECRET}word`; }), null);
  });

  it("measures only a passphrase typed in this save, against the served bounds", () => {
    const typed = (passphrase: string, c = CAPS15, username = "") =>
      problemOf(wpa, (f) => { f.wpa.passphrase = passphrase; f.wpa.username = username; }, c);
    assert.equal(typed("a".repeat(7)), "passphraseLength");
    assert.equal(typed("a".repeat(8)), null);
    assert.equal(typed("a".repeat(63)), null);
    assert.equal(typed("a".repeat(64)), "passphraseLength");
    // The length is counted in characters: an astral character is one, not two.
    assert.equal(typed("\u{1F600}".repeat(63)), null);
    assert.equal(typed("\u{1F600}".repeat(7)), "passphraseLength");
    // One version takes non-ASCII text and the other reports it: the device decides.
    assert.equal(typed("pässword1", CAPS14), null);
    assert.equal(typed("pässword1"), null);
    const moved = structuredClone(CAPS15);
    moved.ranges.wpa_passphrase = { min: 10, max: 12 };
    assert.equal(typed("a".repeat(9), moved), "passphraseLength");
    assert.deepEqual(wirelessProblem(wpa, edit(wpa, (f) => { f.wpa.passphrase = "short"; }), moved, NO_OTHERS), { problem: "passphraseLength", params: { min: 10, max: 12 }, source: "wireless", area: "security" });
    // Beside a username the passphrase has the enterprise bounds.
    assert.equal(typed("a", CAPS15, "user1"), null);
    assert.equal(typed("a".repeat(256), CAPS15, "user1"), null);
    assert.equal(typed("a".repeat(257), CAPS15, "user1"), "passphraseLength");
    // A stored one is the mask: a username change beside it is left to the device.
    assert.equal(problemOf(wpa, (f) => { f.wpa.username = "user1"; }), null);
  });

  it("checks the username where the device has it, and wants a passphrase beside it", () => {
    assert.deepEqual(edited(wpa, (f) => { f.wpa.username = " user1 "; }), ["set_security_wpa_username user1"]);
    assert.equal(problemOf(wpa, (f) => { f.wpa.username = "u".repeat(128); }), null);
    assert.equal(problemOf(wpa, (f) => { f.wpa.username = "u".repeat(129); }), "usernameTooLong");
    assert.equal(problemOf(wpa, (f) => { f.wpa.username = "üser"; }), "usernameNotAscii");
    assert.equal(problemOf(wpa, (f) => { f.wpa.username = "user1"; f.wpa.passphrase = ""; }), "usernameNeedsPassphrase");
    // Not on a device without the leaf.
    assert.equal(problemOf(accessPoint(false), (f) => { f.wpa.username = "üser"; }, CAPS14), null);
    const security = accessPoint(true).security;
    security.wpa.username = "user1";
    assert.deepEqual(edited(accessPoint(true, { security }), (f) => { f.wpa.username = ""; }), ["delete_security_wpa_username"]);
  });
});

describe("the RADIUS servers", () => {
  const wpa = accessPoint(true);

  it("loads no key, keeps a stored one left blank and sets a typed one", () => {
    assert.deepEqual(wirelessForm(wpa).wpa.radius_servers.map((r) => r.key), ["", ""]);
    assert.deepEqual(edited(wpa, (f) => { f.wpa.radius_servers[1].key = "new:key"; }), [
      "set_security_wpa_radius_server_key 192.0.2.2 new:key",
    ]);
    assert.deepEqual(
      edited(wpa, (f) => {
        f.wpa.radius_servers[0].port = "";
        f.wpa.radius_servers[0].accounting = false;
        f.wpa.radius_servers[0].disable = false;
        f.wpa.radius_servers[1].port = " 1814 ";
        f.wpa.radius_servers[1].accounting = true;
        f.wpa.radius_servers[1].disable = true;
        f.wpa.radius_source_address = "192.0.2.10";
      }),
      [
        "set_security_wpa_radius_source_address 192.0.2.10",
        "delete_security_wpa_radius_server_port 192.0.2.1",
        "delete_security_wpa_radius_server_accounting 192.0.2.1",
        "delete_security_wpa_radius_server_disable 192.0.2.1",
        "set_security_wpa_radius_server_port 192.0.2.2 1814",
        "set_security_wpa_radius_server_accounting 192.0.2.2",
        "set_security_wpa_radius_server_disable 192.0.2.2",
      ],
    );
  });

  it("adds a server with its key and removes one by name, never re-creating a kept one", () => {
    const added = edit(wpa, (f) => {
      f.wpa.radius_servers.push({ server: " 192.0.2.3 ", key: "key3", port: "", accounting: true, disable: false, loadedServer: null });
      f.wpa.radius_servers.push({ server: "", key: "", port: " ", accounting: false, disable: false, loadedServer: null });
    });
    assert.equal(wirelessProblem(wpa, added, CAPS15, NO_OTHERS), null);
    assert.deepEqual(ops(wpa, added), [
      "set_security_wpa_radius_server 192.0.2.3",
      "set_security_wpa_radius_server_key 192.0.2.3 key3",
      "set_security_wpa_radius_server_accounting 192.0.2.3",
    ]);
    assert.deepEqual(edited(wpa, (f) => { f.wpa.radius_servers.splice(0, 1); }), [
      "delete_security_wpa_radius_server 192.0.2.1",
    ]);
    // The last server gone, the source address keeps the node.
    assert.deepEqual(edited(wpa, (f) => { f.wpa.radius_servers = []; }), [
      "delete_security_wpa_radius_server 192.0.2.1",
      "delete_security_wpa_radius_server 192.0.2.2",
    ]);
    assert.deepEqual(edited(wpa, (f) => { f.wpa.radius_source_address = ""; }), [
      "delete_security_wpa_radius_source_address",
    ]);
    // Nothing left: the node goes (the passphrase stays, so the device takes it).
    const emptied = edit(wpa, (f) => { f.wpa.radius_servers = []; f.wpa.radius_source_address = ""; });
    assert.equal(wirelessProblem(wpa, emptied, CAPS15, NO_OTHERS), null);
    assert.deepEqual(ops(wpa, emptied), ["delete_security_wpa_radius"]);
  });

  it("checks every row and names it", () => {
    const row = (change: (r: WirelessForm["wpa"]["radius_servers"][number]) => void) =>
      wirelessProblem(
        wpa,
        edit(wpa, (f) => {
          f.wpa.radius_servers.push({ server: "192.0.2.3", key: "key3", port: "", accounting: false, disable: false, loadedServer: null });
          change(f.wpa.radius_servers[2]);
        }),
        CAPS15,
        NO_OTHERS,
      );
    assert.equal(row(() => undefined), null);
    assert.deepEqual(row((r) => { r.server = " "; }), { problem: "radiusServerRequired", params: { position: 3 }, source: "wireless", area: "security" });
    for (const server of ["2001:db8::1", "radius.example", "192.0.2.300", "192.0.2.03"]) {
      assert.equal(key(row((r) => { r.server = server; })), "radiusServerInvalid", server);
    }
    assert.deepEqual(row((r) => { r.server = " 192.0.2.1 "; }), { problem: "radiusServerDuplicate", params: { server: "192.0.2.1" }, source: "wireless", area: "security" });
    assert.deepEqual(row((r) => { r.key = ""; }), { problem: "radiusKeyRequired", params: { server: "192.0.2.3" }, source: "wireless", area: "security" });
    assert.deepEqual(row((r) => { r.key = MASKED_SECRET; }), { problem: "secretIsMask", params: { server: "192.0.2.3" }, source: "wireless", area: "security" });
    // A new server has no stored key to keep, so a key that only contains the mask is a key.
    assert.equal(key(row((r) => { r.key = `a${MASKED_SECRET}b`; })), null);
    assert.equal(key(row((r) => { r.key = "kéy"; })), "radiusKeyNotAscii");
    assert.equal(key(row((r) => { r.key = "k".repeat(128); })), null);
    assert.deepEqual(row((r) => { r.key = "k".repeat(129); }), { problem: "radiusKeyTooLong", params: { server: "192.0.2.3", max: 128 }, source: "wireless", area: "security" });
    assert.equal(key(row((r) => { r.port = "0"; })), "radiusPortRange");
    assert.equal(key(row((r) => { r.port = "65536"; })), "radiusPortRange");
    assert.equal(key(row((r) => { r.port = "18e2"; })), "radiusPortRange");
    // The key field loads blank, so a stored server takes the same keys as a new one.
    assert.equal(problemOf(wpa, (f) => { f.wpa.radius_servers[0].key = `a${MASKED_SECRET}b`; }), null);
    assert.equal(problemOf(wpa, (f) => { f.wpa.radius_servers[0].key = MASKED_SECRET; }), "secretIsMask");
    assert.equal(problemOf(wpa, (f) => { f.wpa.radius_source_address = "2001:db8::1"; }), "radiusSourceAddressInvalid");
    // A stored server renamed is a new server: it needs its key typed.
    assert.equal(problemOf(wpa, (f) => { f.wpa.radius_servers[0].server = "192.0.2.7"; }), "radiusKeyRequired");
    // Also when it takes the address of a removed server, whose key it would keep.
    assert.equal(problemOf(wpa, (f) => {
      const [first, second] = f.wpa.radius_servers;
      f.wpa.radius_servers = [{ ...first, server: second.server }];
    }), "radiusKeyRequired");
    assert.equal(problemOf(wpa, (f) => { f.wpa.radius_servers.splice(0, 1); }), null);
  });
});

describe("the WEP keys", () => {
  const security = noSecurity();
  security.wep.keys = [MASKED_SECRET, MASKED_SECRET];
  const wep = wlan({ security });

  it("sets new keys and keeps the stored ones, which load as one kept set", () => {
    const form = wirelessForm(wep);
    assert.deepEqual([form.security_kind, form.wep], ["wep", { keep_stored: true, keys: [] }]);
    assert.deepEqual(edited(wep, (f) => { f.wep.keys = [" 0123456789 ", "0123456789abcdef0123456789"]; }), [
      "set_security_wep_key 0123456789",
      "set_security_wep_key 0123456789abcdef0123456789",
    ]);
  });

  it("drops the stored keys together, before the new ones are set", () => {
    const replaced = edit(wep, (f) => { f.wep.keep_stored = false; f.wep.keys = ["0123456789abcdef0123456789abcdef"]; });
    assert.equal(wirelessProblem(wep, replaced, CAPS15, NO_OTHERS), null);
    assert.deepEqual(ops(wep, replaced), [
      "delete_security_wep_key_all",
      "set_security_wep_key 0123456789abcdef0123456789abcdef",
    ]);
    assert.equal(problemOf(wep, (f) => { f.wep.keep_stored = false; }), "wepKeyRequired");
    assert.equal(problemOf(null, (f) => { NEW(f); f.security_kind = "wep"; }), "wepKeyRequired");
    assert.deepEqual(edited(wep, (f) => { f.security_kind = ""; }), ["delete_security"]);
  });

  it("checks each new key against the served pattern and refuses a repeated one", () => {
    const keys = (...list: string[]) => wirelessProblem(wep, edit(wep, (f) => { f.wep.keys = list; }), CAPS15, NO_OTHERS);
    for (const good of ["0123456789", "abcdefABCDEF0123456789abcd", "0123456789abcdef0123456789abcdef"]) {
      assert.equal(keys(good), null, good);
    }
    for (const bad of ["012345678", "0123456789a", "012345678g", "0123456789abcdef"]) {
      assert.equal(key(keys(bad)), "wepKeyInvalid", bad);
    }
    assert.deepEqual(keys("0123456789", "012345"), { problem: "wepKeyInvalid", params: { position: 2 }, source: "wireless", area: "security" });
    assert.equal(key(keys("0123456789", "0123456789")), "wepKeyDuplicate");
    // Five keys commit.
    assert.equal(keys(...["1", "2", "3", "4", "5"].map((d) => d.repeat(10))), null);
  });
});

describe("the station address filter", () => {
  it("commits alone, a mode without a MAC included", () => {
    const loaded = wlan();
    const form = edit(loaded, (f) => {
      f.station.mode = "deny";
      f.station.accept_mac = [" 00:11:22:33:44:55 "];
    });
    assert.equal(wirelessProblem(loaded, form, CAPS15, NO_OTHERS), null);
    assert.deepEqual(ops(loaded, form), [
      "set_security_station_address_mode deny",
      "set_security_station_accept_mac 00:11:22:33:44:55",
    ]);
    assert.equal(problemOf(loaded, (f) => { f.station.mode = "accept"; }), null);
  });

  it("diffs each list by value and removes a list that ends empty as its node", () => {
    const security = noSecurity();
    security.station_address = {
      mode: "deny",
      accept_mac: ["00:11:22:33:44:55"],
      deny_mac: ["00:11:22:33:44:66", "00:11:22:33:44:67"],
    };
    const loaded = wlan({ security });
    assert.deepEqual(
      edited(loaded, (f) => {
        f.station.mode = "";
        f.station.accept_mac = [];
        f.station.deny_mac = ["00:11:22:33:44:67", "00:11:22:33:44:68"];
      }),
      [
        "delete_security_station_address_mode",
        "delete_security_station_accept",
        "delete_security_station_deny_mac 00:11:22:33:44:66",
        "set_security_station_deny_mac 00:11:22:33:44:68",
      ],
    );
    assert.deepEqual(edited(loaded, (f) => { f.station.deny_mac = []; }), ["delete_security_station_deny"]);
    assert.deepEqual(edited(loaded, (f) => { f.station = { mode: "", accept_mac: [], deny_mac: [] }; }), ["delete_security"]);
    assert.equal(problemOf(loaded, (f) => { f.station.deny_mac.push("00:11:22:33:44"); }), "stationMacInvalid");
  });
});

describe("the capabilities tree", () => {
  const full = withCapabilities(true);

  it("sets the bare node of a section turned on with no leaf, and its leaves otherwise", () => {
    const ap = accessPoint(true);
    assert.deepEqual(edited(ap, (f) => { f.capabilities.ht.enabled = true; }), ["set_cap_ht"]);
    assert.deepEqual(
      edited(ap, (f) => {
        f.capabilities.ht.enabled = true;
        f.capabilities.ht.mhz_incapable_40 = true;
        f.capabilities.ht.channel_set_width = ["ht20"];
        f.capabilities.ht.stbc_rx = " 12 ";
      }),
      ["set_cap_ht_40mhz_incapable", "set_cap_ht_channel_set_width ht20", "set_cap_ht_stbc_rx 12"],
    );
    // The leaves of a section that is off are not sent.
    assert.deepEqual(edited(ap, (f) => { f.capabilities.vht.antenna_count = "4"; }), []);
  });

  it("deletes a section turned off as one node and leaves the bare node when its leaves go", () => {
    assert.deepEqual(edited(full, (f) => { f.capabilities.he.enabled = false; }), ["delete_cap_he"]);
    const emptied = edited(full, (f) => {
      const empty = wirelessForm(null).capabilities.he;
      f.capabilities.he = { ...empty, enabled: true, channel_set_width: "81" };
    });
    assert.deepEqual(emptied, [
      "delete_cap_he_bss_color",
      "delete_cap_he_coding_scheme",
      "delete_cap_he_antenna_pattern_fixed",
      "delete_cap_he_beamform_all",
      "delete_cap_he_center_channel_freq",
    ]);
  });

  it("diffs the multi leaves by value and removes the two-leaf containers as one node", () => {
    assert.deepEqual(
      edited(full, (f) => {
        f.capabilities.ht.channel_set_width = ["ht20", "ht40-"];
        f.capabilities.ht.short_gi = [];
        f.capabilities.ht.stbc_rx = "";
        f.capabilities.vht.beamform = ["multi-user-beamformer"];
        f.capabilities.vht.short_gi = [];
        f.capabilities.vht.stbc_rx = "";
        f.capabilities.vht.stbc_tx = false;
        f.capabilities.vht.center_channel_freq_2 = "";
        f.capabilities.he.beamform = ["single-user-beamformee", "single-user-beamformer"];
        f.capabilities.he.center_channel_freq_1 = "";
        f.capabilities.he.center_channel_freq_2 = "";
      }),
      [
        "delete_cap_ht_channel_set_width ht40+",
        "set_cap_ht_channel_set_width ht40-",
        "delete_cap_ht_short_gi_all",
        "delete_cap_ht_stbc_rx",
        "delete_cap_vht_beamform single-user-beamformee",
        "delete_cap_vht_short_gi_all",
        "delete_cap_vht_stbc",
        "delete_cap_vht_center_channel_freq_2",
        "delete_cap_he_beamform multi-user-beamformer",
        "set_cap_he_beamform single-user-beamformer",
        "delete_cap_he_center_channel_freq",
      ],
    );
    assert.deepEqual(edited(full, (f) => { f.capabilities.ht.stbc_rx = ""; f.capabilities.ht.stbc_tx = false; }), [
      "delete_cap_ht_stbc",
    ]);
    assert.deepEqual(edited(full, (f) => { f.capabilities.vht.beamform = []; }), ["delete_cap_vht_beamform_all"]);
  });

  it("removes the capabilities node when everything under it goes", () => {
    const cleared = (f: WirelessForm) => { f.capabilities = wirelessForm(null).capabilities; };
    assert.deepEqual(edited(full, cleared), ["delete_capabilities"]);
    // A stored bare node is left alone by an unrelated edit.
    const bare = wlan({ capabilities: { ...noCapabilities(), configured: true } });
    assert.deepEqual(edited(bare, (f) => { f.description = "lab"; }), ["set_interface_description lab"]);
  });

  it("gives a WPA3 access point the capabilities node the device needs, and keeps it", () => {
    const ap = accessPoint(true);
    assert.deepEqual(edited(ap, (f) => { f.wpa.mode = "wpa3"; }), ["set_security_wpa_mode wpa3", "set_capabilities"]);
    const create = ops(null, edit(null, (f) => {
      NEW(f);
      f.wireless_type = "access-point";
      f.ssid = "T-AP";
      f.security_kind = "wpa";
      f.wpa.mode = "wpa3";
      f.wpa.passphrase = "secret-passphrase";
    }));
    assert.equal(create.at(-1), "set_capabilities");
    // A station needs none.
    assert.deepEqual(edited(wlan({ wireless_type: "station", ssid: "T" }), (f) => {
      f.security_kind = "wpa";
      f.wpa.mode = "wpa3";
      f.wpa.passphrase = "secret-passphrase";
    }), ["set_security_wpa_mode wpa3", "set_security_wpa_passphrase secret-passphrase"]);

    const security = accessPoint(true).security;
    security.wpa.mode = "wpa3";
    const wpa3 = { ...withCapabilities(true), security };
    // Emptied on a WPA3 access point: the leaves go one by one and the bare node stays.
    const emptied = edited(wpa3, (f) => { f.capabilities = wirelessForm(null).capabilities; });
    assert.ok(!emptied.includes("delete_capabilities") && !emptied.includes("set_capabilities"));
    assert.deepEqual(emptied.slice(0, 6), [
      "delete_cap_require_ht",
      "delete_cap_require_vht",
      "delete_cap_require_he",
      "delete_cap_ht",
      "delete_cap_vht",
      "delete_cap_he",
    ]);
    // The bare node goes with the save that ends the need for it.
    const bare = accessPoint(true, { security, capabilities: { ...noCapabilities(), configured: true } });
    assert.deepEqual(edited(bare, (f) => { f.description = "lab"; }), ["set_interface_description lab"]);
    assert.deepEqual(edited(bare, (f) => { f.wpa.mode = "wpa2"; }), ["set_security_wpa_mode wpa2", "delete_capabilities"]);
  });

  it("checks the rules between the sections only when the save changes what they read", () => {
    const ap = accessPoint(true);
    assert.equal(problemOf(ap, (f) => { f.capabilities.vht.enabled = true; }), "vhtNeedsHt");
    assert.equal(problemOf(ap, (f) => { f.capabilities.vht.enabled = true; f.capabilities.ht.enabled = true; }), null);
    assert.equal(problemOf(full, (f) => { f.capabilities.ht.enabled = false; }), "vhtNeedsHt");
    assert.equal(problemOf(ap, (f) => { f.capabilities.he.enabled = true; }), "heNeedsChannelWidth");
    assert.equal(problemOf(wlan(), (f) => { f.capabilities.he.enabled = true; }), null);
    assert.equal(problemOf(full, (f) => { f.capabilities.vht.antenna_count = "1"; }), "beamformNeedsAntennas");
    assert.equal(problemOf(full, (f) => { f.capabilities.vht.antenna_count = "2"; }), null);
    assert.equal(problemOf(full, (f) => { f.capabilities.vht.antenna_count = "1"; f.capabilities.vht.beamform = []; }), null);
    // A stored monitor with a bare `he` that becomes an access point.
    const monitor = wlan({ capabilities: { ...noCapabilities(), configured: true, he: { ...noCapabilities().he, configured: true } } });
    assert.equal(problemOf(monitor, (f) => { f.wireless_type = "access-point"; f.ssid = "T"; }), "heNeedsChannelWidth");
    // A stored state that breaks a rule does not hold an unrelated edit up.
    const broken = accessPoint(true, {
      capabilities: { ...noCapabilities(), configured: true, vht: { ...noCapabilities().vht, configured: true } },
    });
    assert.equal(problemOf(broken, (f) => { f.description = "lab"; }), null);
  });

  it("wants required frame protection for WPA3 on a 6 GHz HE width of an access point", () => {
    const change = (width: string, mfp: string) => (f: WirelessForm) => {
      f.wpa.mode = "wpa3";
      f.capabilities.he.channel_set_width = width;
      f.mgmt_frame_protection = mfp;
    };
    assert.equal(problemOf(full, change("131", "")), "wpa3NeedsFrameProtection");
    assert.equal(problemOf(full, change("135", "optional")), "wpa3NeedsFrameProtection");
    assert.equal(problemOf(full, change("131", "required")), null);
    assert.equal(problemOf(full, change("81", "")), null);
    assert.equal(wirelessProblemTab(wirelessProblem(full, edit(full, change("131", "")), CAPS15, NO_OTHERS)!), "ap");
  });

  it("checks the numeric and pattern leaves from the served capabilities", () => {
    const of = (change: (f: WirelessForm) => void) => wirelessProblem(full, edit(full, change), CAPS15, NO_OTHERS);
    assert.deepEqual(of((f) => { f.capabilities.ht.stbc_rx = "4"; }), { problem: "stbcRxInvalid", params: {}, source: "wireless", area: "capabilities", section: "ht", lists: { digits: ["1", "2", "3"] } });
    assert.equal(key(of((f) => { f.capabilities.vht.stbc_rx = "5"; })), "stbcRxInvalid");
    assert.equal(of((f) => { f.capabilities.vht.stbc_rx = "4"; }), null);
    assert.deepEqual(of((f) => { f.capabilities.vht.center_channel_freq_1 = "33"; }), { problem: "range", params: { min: 34, max: 177 }, source: "wireless", area: "capabilities", field: "centerFreq1", section: "vht" });
    assert.deepEqual(of((f) => { f.capabilities.he.center_channel_freq_2 = "234"; }), { problem: "range", params: { min: 1, max: 233 }, source: "wireless", area: "capabilities", field: "centerFreq2", section: "he" });
    assert.equal(key(of((f) => { f.capabilities.vht.antenna_count = "9"; })), "range");
    assert.equal(key(of((f) => { f.capabilities.vht.max_mpdu_exp = "8"; })), "range");
    assert.equal(key(of((f) => { f.capabilities.he.bss_color = "0"; })), "range");
    // Number text is a problem, never a delete.
    assert.equal(key(of((f) => { f.capabilities.he.bss_color = "1e1"; })), "range");
  });
});

// ============================================================================
// Save checks
// ============================================================================

describe("wirelessProblem", () => {
  it("passes a plain create and needs the capabilities", () => {
    assert.equal(problemOf(null, NEW), null);
    assert.deepEqual(wirelessProblem(null, edit(null, NEW), null, NO_OTHERS), { problem: "capabilitiesMissing", params: {}, area: "basic" });
    assert.equal(wirelessSubCapabilities(null), null);
    assert.equal(wirelessSupports(null, "bssid"), false);
    assert.equal(wirelessDefault(null, "type"), "");
    assert.deepEqual(wirelessValues(null, "type"), []);
    assert.deepEqual(wirelessValues(CAPS15, "ht_smps"), ["static", "dynamic"]);
  });

  it("wants a new name of wlan and digits that is not configured, and a type", () => {
    assert.equal(problemOf(null, (f) => { f.wireless_type = "monitor"; }), "nameRequired");
    for (const name of ["wlan", "wlan0a", "eth0", "wlan-1", "Wlan0"]) {
      assert.equal(problemOf(null, (f) => { NEW(f); f.name = name; }), "namePattern", name);
    }
    const others: WirelessPeer[] = [{ name: "wlan1", wireless_type: "monitor", physical_device: null }];
    assert.deepEqual(wirelessProblem(null, edit(null, (f) => { NEW(f); f.name = " wlan1 "; }), CAPS15, others), { problem: "alreadyConfigured", params: { name: "wlan1" }, source: "wireless", area: "basic" });
    assert.equal(problemOf(null, (f) => { f.name = "wlan1"; }), "typeRequired");
    // An edit may clear the type: the device falls back to its default.
    assert.equal(problemOf(wlan(), (f) => { f.wireless_type = ""; }), null);
  });

  it("needs an SSID of at most the served bytes on an access point or a station", () => {
    assert.equal(problemOf(null, (f) => { NEW(f); f.wireless_type = "station"; }), "ssidRequired");
    assert.equal(problemOf(wlan(), (f) => { f.wireless_type = "station"; }), "ssidRequired");
    assert.equal(problemOf(accessPoint(true), (f) => { f.ssid = " "; }), "ssidRequired");
    assert.equal(problemOf(accessPoint(true), (f) => { f.ssid = ""; f.wireless_type = "monitor"; }), null);
    assert.equal(problemOf(accessPoint(true), (f) => { f.ssid = "a b".repeat(10) + "ab"; }), null);
    assert.equal(problemOf(accessPoint(true), (f) => { f.ssid = "a".repeat(33); }), "ssidTooLong");
    // Bytes, not characters: 10 three-byte characters fit, 11 do not.
    assert.equal(problemOf(accessPoint(true), (f) => { f.ssid = "无".repeat(10); }), null);
    assert.equal(problemOf(accessPoint(true), (f) => { f.ssid = "无".repeat(11); }), "ssidTooLong");
    const short = structuredClone(CAPS15);
    short.limits.ssid = 4;
    assert.equal(problemOf(accessPoint(true), (f) => { f.ssid = "abcde"; }, short), "ssidTooLong");
  });

  it("needs a country code on an access point only where the interface has the leaf", () => {
    const create = (f: WirelessForm) => { NEW(f); f.wireless_type = "access-point"; f.ssid = "T-AP"; };
    assert.equal(problemOf(null, create, CAPS14), "countryCodeRequired");
    assert.equal(problemOf(null, create, CAPS15), null);
    assert.equal(problemOf(accessPoint(false), (f) => { f.country_code = ""; }, CAPS14), "countryCodeRequired");
    assert.deepEqual(edited(accessPoint(false), (f) => { f.country_code = "us"; }, CAPS14), ["set_country_code us"]);
    assert.deepEqual(
      edited(accessPoint(false), (f) => { f.country_code = ""; f.wireless_type = "monitor"; }, CAPS14),
      ["set_interface_type monitor", "delete_country_code"],
    );
  });

  it("checks the radio's own leaves against the served ranges", () => {
    const of = (change: (f: WirelessForm) => void) => wirelessProblem(wlan(), edit(wlan(), change), CAPS15, NO_OTHERS);
    assert.deepEqual(of((f) => { f.channel = "234"; }), { problem: "range", params: { min: 0, max: 233 }, source: "wireless", area: "basic", field: "channel" });
    assert.equal(of((f) => { f.channel = "0"; }), null);
    assert.equal(key(of((f) => { f.channel = "6e"; })), "range");
    assert.deepEqual(of((f) => { f.max_stations = "2008"; }), { problem: "range", params: { min: 1, max: 2007 }, source: "wireless", area: "ap", field: "maxStations" });
    assert.equal(key(of((f) => { f.max_stations = "0"; })), "range");
    assert.equal(key(of((f) => { f.reduce_transmit_power = "256"; })), "range");
    assert.equal(of((f) => { f.reduce_transmit_power = "0"; }), null);
    assert.deepEqual(of((f) => { f.hw_id = "02:00:00"; }), { problem: "hwIdInvalid", params: {}, area: "basic" });
    assert.equal(key(of((f) => { f.bssid = "02:00:00"; })), "bssidInvalid");
    // The hardware ID and the MAC may be the same address.
    assert.equal(of((f) => { f.hw_id = "02:00:00:00:00:01"; f.mac = "02:00:00:00:00:01"; }), null);
    // The access-point leaves commit on a station too.
    const station = wlan({ wireless_type: "station", ssid: "T" });
    assert.equal(problemOf(station, (f) => { f.max_stations = "5"; f.isolate_stations = true; f.stationary_ap = true; }), null);
  });

  it("allows one station per radio, counting an unset radio as the default one", () => {
    const peers = (physical_device: string | null, wireless_type = "station"): WirelessPeer[] => [
      { name: "wlan1", wireless_type, physical_device },
    ];
    const station = (device: string) => (f: WirelessForm) => {
      f.wireless_type = "station";
      f.ssid = "T";
      f.physical_device = device;
    };
    assert.deepEqual(wirelessProblem(wlan(), edit(wlan(), station("phy0")), CAPS15, peers("phy0")), { problem: "stationRadioTaken", params: { name: "wlan1", device: "phy0" }, source: "wireless", area: "basic" });
    assert.equal(problemOf(wlan(), station("phy0"), CAPS15, peers(null)), "stationRadioTaken");
    assert.equal(problemOf(wlan(), station(""), CAPS15, peers("phy0")), "stationRadioTaken");
    // Two stations that both name no radio commit.
    assert.equal(problemOf(wlan(), station(""), CAPS15, peers(null)), null);
    assert.equal(problemOf(wlan(), station("phy1"), CAPS15, peers("phy0")), null);
    assert.equal(problemOf(wlan(), station("phy0"), CAPS15, peers("phy0", "access-point")), null);
    // A stored collision does not hold an unrelated edit up.
    const stored = wlan({ wireless_type: "station", ssid: "T" });
    assert.equal(problemOf(stored, (f) => { f.description = "lab"; }, CAPS15, peers("phy0")), null);
  });

  it("runs the shared checks of the shared leaves and none of the MTU", () => {
    const of = (change: (f: WirelessForm) => void, c = CAPS15) => wirelessProblem(wlan(), edit(wlan(), change), c, NO_OTHERS);
    assert.equal(key(of((f) => { f.description = "é".repeat(128); })), "descriptionTooLong");
    assert.equal(key(of((f) => { f.addresses = ["192.0.2.1"]; })), "addressInvalid");
    assert.equal(wirelessProblemTab(of((f) => { f.addresses = ["192.0.2.1"]; })!), "addresses");
    assert.equal(key(of((f) => { f.mac = "02:00"; })), "macInvalid");
    assert.equal(key(of((f) => { f.mirror_ingress = "eth1"; f.redirect = "eth2"; })), "mirrorWithRedirect");
    assert.equal(key(of((f) => { f.mirror_ingress = wlan().name; })), "mirrorSelf");
    assert.equal(key(of((f) => { f.ip.arp_cache_timeout = "0"; })), "range");
    assert.equal(key(of((f) => { f.dhcp_options.reject = ["192.0.2.300"]; })), "rejectInvalid");
    // An IPv6 network address only where the device takes one.
    assert.equal(key(of((f) => { f.addresses = ["2001:db8:5::/64"]; }, CAPS14)), "addressInvalid");
    assert.equal(of((f) => { f.addresses = ["2001:db8:5::/64"]; }), null);
    // No MTU leaf: text in the unused form field is neither checked nor sent.
    assert.equal(of((f) => { f.mtu = "12"; }), null);
    assert.deepEqual(edited(wlan(), (f) => { f.mtu = "1400"; }), []);
    // The DHCPv6 rules of the level: temporary beside parameters-only, a PD without an interface, one SLA id twice.
    const pd = edit(wlan(), (f) => {
      f.dhcpv6_options.temporary = true;
      f.dhcpv6_options.parameters_only = true;
      f.dhcpv6_options.pd = [
        { id: "0", length: "", interfaces: [] },
        { id: "1", length: "", interfaces: [{ name: "eth1", address: "", sla_id: "1" }, { name: "eth2", address: "", sla_id: "1" }] },
      ];
    });
    assert.equal(wirelessProblem(wlan(), pd, CAPS15, NO_OTHERS), null);
    assert.deepEqual(ops(wlan(), pd), [
      "set_dhcpv6_options_parameters_only",
      "set_dhcpv6_options_temporary",
      "set_dhcpv6_options_pd 0",
      "set_dhcpv6_options_pd_interface 1 eth1",
      "set_dhcpv6_options_pd_interface_sla_id 1 eth1 1",
      "set_dhcpv6_options_pd_interface 1 eth2",
      "set_dhcpv6_options_pd_interface_sla_id 1 eth2 1",
    ]);
  });

  it("checks and saves the add-box text that was typed but not added", () => {
    const loaded = wlan();
    const security = noSecurity();
    security.wep.keys = [MASKED_SECRET];
    const wep = wlan({ security });
    const saved = wirelessWithDrafts(wirelessForm(wep), {
      ...NO_WIRELESS_DRAFTS,
      addresses: " dhcp ",
      wepKey: " 0123456789 ",
      acceptMac: "00:11:22:33:44:55",
      denyMac: "00:11:22:33:44:66",
    });
    assert.deepEqual(ops(wep, saved), [
      "set_interface_address dhcp",
      "set_security_wep_key 0123456789",
      "set_security_station_accept_mac 00:11:22:33:44:55",
      "set_security_station_deny_mac 00:11:22:33:44:66",
    ]);
    const bad = wirelessWithDrafts(wirelessForm(loaded), { ...NO_WIRELESS_DRAFTS, denyMac: "nonsense" });
    assert.equal(key(wirelessProblem(loaded, bad, CAPS15, NO_OTHERS)), "stationMacInvalid");
    assert.deepEqual(wirelessWithDrafts(wirelessForm(loaded), NO_WIRELESS_DRAFTS), wirelessForm(loaded));
  });

  it("tells an own problem from a shared one and names its tab", () => {
    const shared = wirelessProblem(wlan(), edit(wlan(), (f) => { f.dhcp_options.host_name = "-x"; }), CAPS15, NO_OTHERS)!;
    assert.equal(isOwnProblem(shared), false);
    assert.equal(wirelessProblemTab(shared), "dhcp");
    const own = wirelessProblem(null, edit(null, (f) => { f.name = "x"; }), CAPS15, NO_OTHERS)!;
    assert.equal(isOwnProblem(own), true);
    assert.equal(wirelessProblemTab(own), "basic");
    assert.equal(wirelessProblemTab({ problem: "mirrorWithRedirect", params: {}, area: "advanced" }), "advanced");
    assert.equal(wirelessProblemTab({ problem: "macInvalid", params: {}, area: "basic" }), "basic");
  });
});

// ============================================================================
// Service
// ============================================================================

describe("the VLANs of a wireless interface", () => {
  const parent = accessPoint(true, { vif: [vif()], vif_s: [vifS({ vif_c: [vifC()] })] });
  const parents = [wirelessAsVlanParent(parent)];
  const sub15 = wirelessSubCapabilities(CAPS15) ?? assert.fail("no capabilities");
  const levels = [
    { level: "vif", form: () => vlanForm(null, { parent: "wlan0" }), id: "11", ids: ["11"], tag: "vif" },
    { level: "vif-s", form: () => vlanForm(null, { parent: "wlan0" }), id: "201", ids: ["201"], tag: "vif_s" },
    { level: "vif-c", form: () => vlanForm(null, { parent: "wlan0", sVlanId: "200" }), id: "31", ids: ["200", "31"], tag: "vif_c" },
  ] as const;

  it("reads the parent as the VLAN dialogs do", () => {
    assert.deepEqual(parents, [{ name: "wlan0", description: null, mtu: null, vif: parent.vif, vif_s: parent.vif_s }]);
  });

  it("serves the device's flags and its address rule", () => {
    assert.deepEqual(sub15.supports, {
      dhcpv6_no_request_dns: true,
      dhcpv6_no_request_domain_name: true,
      ipv6_interface_identifier: true,
    });
    assert.equal(sub15.values, CAPS15.values);
    assert.equal(sub15.ranges, CAPS15.ranges);
    assert.deepEqual(wirelessSubCapabilities(CAPS14)?.supports, {
      dhcpv6_no_request_dns: false,
      dhcpv6_no_request_domain_name: false,
      ipv6_interface_identifier: false,
    });
    assert.equal(sub15.addressIpv6Network, true);
    assert.equal(wirelessSubCapabilities(CAPS14)?.addressIpv6Network, false);
    assert.equal(wirelessSubCapabilities(null), null);
  });

  for (const { level, form, id, ids, tag } of levels) {
    it(`keeps the ethernet DHCPv6 rules on a ${level}`, () => {
      const base = editVlan(form(), (f) => { f.vlan_id = id; });
      assert.equal(vlanProblem(level, null, base, sub15, parents), null);
      assert.deepEqual(vlanSaveOps(level, null, base), [op(`set_${tag}`, ...ids)]);
      const both = editVlan(base, (f) => {
        f.dhcpv6_options.temporary = true;
        f.dhcpv6_options.parameters_only = true;
      });
      assert.equal(vlanProblem(level, null, both, sub15, parents)?.problem, "temporaryWithParametersOnly");
      const barePd = editVlan(base, (f) => { f.dhcpv6_options.pd = [{ id: "0", length: "", interfaces: [] }]; });
      assert.equal(vlanProblem(level, null, barePd, sub15, parents)?.problem, "pdInterfaceRequired");
      assert.ok(!vlanSaveOps(level, null, barePd).some((o) => o.op.endsWith("dhcpv6_options_pd")));
      const oneSla = editVlan(base, (f) => {
        f.dhcpv6_options.pd = [
          { id: "0", length: "", interfaces: [{ name: "dum96", address: "", sla_id: "1" }, { name: "dum97", address: "", sla_id: "1" }] },
        ];
       });
      assert.equal(vlanProblem(level, null, oneSla, sub15, parents)?.problem, "pdSlaIdDuplicate");
      assert.deepEqual(vlanDeleteOps(level, [...ids]), [op(`delete_${tag}`, ...ids)]);
    });
  }

  it("removes a VLAN's PD with its last interface", () => {
    const stored = vif();
    stored.dhcpv6_options.rapid_commit = true;
    stored.dhcpv6_options.pd = [{ id: "0", length: null, interfaces: [{ name: "eth2", address: null, sla_id: null }] }];
    const loaded = vlanForm(stored, { parent: "wlan0" });
    assert.deepEqual(vlanSaveOps("vif", stored, editVlan(loaded, (f) => { f.dhcpv6_options.pd[0].interfaces = []; })), [
      op("delete_vif_dhcpv6_options_pd", "10", "0"),
    ]);
  });

  it("keeps vif and vif-s ids apart and a VLAN MTU at or below the interface's 1500", () => {
    const taken = editVlan(vlanForm(null, { parent: "wlan0" }), (f) => { f.vlan_id = "200"; });
    assert.equal(vlanProblem("vif", null, taken, sub15, parents)?.problem, "vlanIdExists");
    const big = editVlan(vlanForm(null, { parent: "wlan0" }), (f) => { f.vlan_id = "11"; f.mtu = "1501"; });
    assert.deepEqual(vlanProblem("vif", null, big, sub15, parents), { problem: "mtuAboveParent", params: { vlan: "wlan0.11", parent: "wlan0", mtu: 1500 }, area: "basic" });
    assert.equal(vlanProblem("vif", null, big, null, parents)?.problem, "capabilitiesMissing");
  });
});

describe("a wireless monitor", () => {
  it("cannot be made of an interface with VLANs, and takes none", () => {
    const toMonitor = (over: Partial<WirelessInterface>) => {
      const stored = accessPoint(true, over);
      return key(wirelessProblem(stored, edit(stored, (f) => { f.wireless_type = "monitor"; }), CAPS15, NO_OTHERS));
    };
    assert.equal(toMonitor({ vif: [vif()] }), "monitorWithVlans");
    assert.equal(toMonitor({ vif_s: [vifS()] }), "monitorWithVlans");
    assert.equal(toMonitor({}), null);
    // Clearing the type leaves the device's default, a monitor.
    const stored = accessPoint(true, { vif: [vif()] });
    assert.equal(key(wirelessProblem(stored, edit(stored, (f) => { f.wireless_type = ""; }), CAPS15, NO_OTHERS)), "monitorWithVlans");
    // A stored state is not refused on another edit, nor is a station.
    const odd = wlan({ vif: [vif()] });
    assert.equal(wirelessProblem(odd, edit(odd, (f) => { f.description = "x"; }), CAPS15, NO_OTHERS), null);
    assert.equal(wirelessProblem(stored, edit(stored, (f) => { f.wireless_type = "station"; }), CAPS15, NO_OTHERS), null);

    assert.equal(wirelessTakesNoVlans({ wireless_type: "monitor" }, CAPS15), true);
    assert.equal(wirelessTakesNoVlans({ wireless_type: null }, CAPS15), true);
    for (const type of ["access-point", "station"]) assert.equal(wirelessTakesNoVlans({ wireless_type: type }, CAPS15), false);
  });
});

describe("wirelessService", () => {
  it("makes no POST for an empty diff", async () => {
    await withPost({ success: true }, async (posts) => {
      const loaded = withCapabilities(true);
      assert.deepEqual(await wirelessService.saveInterface(loaded, wirelessForm(loaded), CAPS15), { success: true });
      assert.deepEqual(await wirelessService.batchConfigure("wlan0", []), { success: true });
      assert.deepEqual(posts, []);
    });
  });

  it("posts the normalized diff with colon-joined values, the last part keeping its colons", async () => {
    await withPost({ success: true }, async (posts) => {
      const form = edit(null, (f) => {
        f.name = " wlan2 ";
        f.wireless_type = "monitor";
        f.hw_id = " 02:00:00:00:00:01 ";
        f.addresses = [" 2001:db8::1/64 "];
        f.security_kind = "wpa";
        f.wpa.passphrase = "pa:ss:phrase";
        f.wpa.radius_servers = [{ server: " 192.0.2.1 ", key: "ke:y", port: " 1813 ", accounting: false, disable: false, loadedServer: null }];
        f.station.accept_mac = ["00:11:22:33:44:55"];
      });
      await wirelessService.saveInterface(null, form, CAPS15);
      await wirelessService.batchConfigure("wlan2", vlanSaveOps("vif-c", null, editVlan(vlanForm(null, { parent: "wlan2", sVlanId: "200" }), (f) => {
        f.vlan_id = "30";
        f.addresses = ["2001:db8::2/64"];
      })));
      await wirelessService.deleteInterface("wlan0");
      assert.deepEqual(posts, [
        [
          "/vyos/wireless/batch",
          {
            interface: "wlan2",
            operations: [
              { op: "set_interface_type", value: "monitor" },
              { op: "set_interface_hw_id", value: "02:00:00:00:00:01" },
              { op: "set_interface_address", value: "2001:db8::1/64" },
              { op: "set_security_wpa_passphrase", value: "pa:ss:phrase" },
              { op: "set_security_wpa_radius_server", value: "192.0.2.1" },
              { op: "set_security_wpa_radius_server_key", value: "192.0.2.1:ke:y" },
              { op: "set_security_wpa_radius_server_port", value: "192.0.2.1:1813" },
              { op: "set_security_station_accept_mac", value: "00:11:22:33:44:55" },
            ],
          },
        ],
        [
          "/vyos/wireless/batch",
          {
            interface: "wlan2",
            operations: [{ op: "set_vif_c", value: "200:30" }, { op: "set_vif_c_address", value: "200:30:2001:db8::2/64" }],
          },
        ],
        ["/vyos/wireless/batch", { interface: "wlan0", operations: [{ op: "delete_interface" }] }],
      ]);
    });
  });

  it("throws a rejected commit's device error and never refreshes the config itself", async () => {
    await withPost({ success: false, error: "Missing WPA key or RADIUS server" }, async (posts) => {
      await assert.rejects(wirelessService.batchConfigure("wlan0", [{ op: "delete_interface", args: [] }]), (err: unknown) => {
        assert.equal(caughtMessage(err, "fallback"), "Missing WPA key or RADIUS server");
        return true;
      });
      assert.equal(posts.length, 1);
    });
    await withPost({ success: false, error: null }, async () => {
      await assert.rejects(wirelessService.deleteInterface("wlan0"), (err: unknown) => {
        assert.equal(caughtMessage(err, "fallback"), "fallback");
        return true;
      });
    });
  });
});

// ============================================================================
// Source locks (nothing here can be rendered)
// ============================================================================

const read = (file: string) => readFileSync(file, "utf8");

describe("the wireless screen's sources", () => {
  const modal = read("src/components/interfaces/WirelessModal.tsx");
  const securityTab = read("src/components/interfaces/WirelessSecurityFields.tsx");
  const capabilitiesTab = read("src/components/interfaces/WirelessCapabilityFields.tsx");
  const controls = read("src/components/network/ValueFieldControls.tsx");
  const remove = read("src/components/interfaces/useInterfaceDeleteActions.tsx");
  const client = read("src/lib/api/wireless.ts");
  const saveOps = read("src/lib/api/wireless-save-ops.ts");
  const page = read("src/app/network/interfaces/page.tsx");
  const screen = [modal, securityTab, capabilitiesTab, controls, remove];

  it("loads the stored passphrase as the mask into a password input the browser does not fill", () => {
    const start = securityTab.indexOf('id="wireless-wpa-passphrase"');
    assert.notEqual(start, -1);
    const input = securityTab.slice(start, securityTab.indexOf("/>", securityTab.indexOf("onChange", start)));
    assert.match(securityTab.slice(0, start), /<SecretInput\s+$/);
    assert.ok(input.includes("value={wpa.passphrase}"));
    // A RADIUS key loads blank, with dots where the device holds one.
    const keyStart = securityTab.indexOf("id={`wireless-radius-${index}-key`}");
    assert.notEqual(keyStart, -1);
    const keyInput = securityTab.slice(keyStart, securityTab.indexOf("/>", keyStart));
    assert.match(securityTab.slice(0, keyStart), /<SecretInput\s+$/);
    assert.ok(keyInput.includes("placeholder={row.loadedServer === server && storedServers.includes(server) ? STORED_SECRET_DOTS : undefined}"));
    // The mask takes three of the allowed characters, so the save check reports the length, not the input.
    for (const source of screen) assert.ok(!/maxLength|showPassphrase|showKey|EyeOff|type=\{/.test(source));
  });

  it("reads every list, range, default, pattern and limit from the capabilities", () => {
    for (const source of [...screen, client, saveOps]) {
      assert.ok(!/version_info|is_1_5|by_vrf|by_wireless_type|refreshConfig|config\/refresh|set_interface_mtu/.test(source));
    }
    // No fallback list stands in for a served one (the save-ops read the config's own lists that way).
    for (const source of [...screen, client]) assert.ok(!/\?\? \[|\|\| \[/.test(source));
    assert.ok(saveOps.includes("return caps?.values?.[leaf] || [];"));
    // The one mapped item list is the required type of a create; nothing else writes an item.
    assert.equal(screen.join("").match(/<SelectItem\b/g)?.length, 1);
    assert.ok(modal.includes("{types.map((type) => ("));
    assert.ok(modal.includes('const types = wirelessValues(capabilities, "type");'));
    for (const leaf of ["mode", "mgmt_frame_protection", "country_code"]) {
      assert.ok(modal.includes(`wirelessValues(capabilities, "${leaf}")`), leaf);
    }
    for (const leaf of ["wpa_mode", "wpa_cipher", "wpa_group_mgmt_cipher", "station_address_mode"]) {
      assert.ok(securityTab.includes(`wirelessValues(capabilities, "${leaf}")`), leaf);
    }
    for (const leaf of [
      "ht_channel_set_width",
      "ht_max_amsdu",
      "ht_short_gi",
      "ht_smps",
      "vht_beamform",
      "vht_channel_set_width",
      "vht_link_adaptation",
      "vht_max_mpdu",
      "vht_short_gi",
      "he_beamform",
      "he_channel_set_width",
      "he_coding_scheme",
    ]) {
      assert.ok(capabilitiesTab.includes(`wirelessValues(capabilities, "${leaf}")`), leaf);
    }
    for (const leaf of ["type", "mode", "channel", "physical_device", "mgmt_frame_protection", "dhcpv6_pd_length"]) {
      assert.ok(modal.includes(`wirelessDefault(capabilities, "${leaf}")`), leaf);
    }
    for (const leaf of ["wpa_mode", "station_address_mode", "radius_port"]) {
      assert.ok(securityTab.includes(`wirelessDefault(capabilities, "${leaf}")`), leaf);
    }
    assert.ok(saveOps.includes("caps.limits.ssid") && saveOps.includes("caps.limits.radius_key"));
    assert.ok(saveOps.includes("caps.limits.wpa_username") && saveOps.includes("caps.patterns.wep_key"));
    // The version-only leaves are gated on the served features.
    for (const feature of ["bssid", "country_code"]) assert.ok(modal.includes(`wirelessSupports(capabilities, "${feature}")`));
    assert.ok(securityTab.includes('wirelessSupports(capabilities, "wpa_username")'));
    // No number of a served range or limit is written into the screen.
    assert.ok(!/\b(32|63|128|233|256|255|1812|2007|65535|86400)\b/.test(screen.join("") + saveOps));
  });

  it("is one form dialog that ignores close while saving and shows the tab of a problem", () => {
    assert.ok(modal.includes("<form noValidate onSubmit={handleSubmit}>"));
    assert.ok(modal.includes("if (!next && loading) return;"));
    assert.ok(modal.includes("setTab(problemTab(issue));"));
    assert.ok(modal.includes("return t(`validation.${p.problem}`, p.params);"));
    assert.ok(modal.includes("lockedIdentity(original, (i) => i.name, form.name)"));
    assert.ok(modal.includes("modalWriteKind(original)"));
    assert.ok(modal.includes("const saved = wirelessWithDrafts(form, drafts);"));
    assert.ok(modal.includes("wirelessProblem(base, saved, capabilities, others)"));
    assert.match(modal, /wirelessService\.saveInterface\([^)]*, saved, capabilities\)/);
    assert.ok(modal.includes('<TabsTrigger value="ap">{t("tabs.accessPoint")}</TabsTrigger>'));
    for (const source of screen) assert.ok(!/type="number"|err instanceof Error|AlertCircle|ScrollArea/.test(source));
    assert.ok(remove.includes("() => wirelessService.deleteInterface(iface.name),"));
    // The leaves of a capabilities section that is off cannot be edited.
    assert.ok(capabilitiesTab.includes("const htOff = disabled || !ht.enabled;"));
    assert.ok(capabilitiesTab.includes("const vhtOff = disabled || !vht.enabled;"));
    assert.ok(capabilitiesTab.includes("const heOff = disabled || !he.enabled;"));
    // The RADIUS rows are keyed by their position, so typing a name does not remount the row.
    assert.ok(securityTab.includes("<div key={index} role=\"group\" aria-labelledby={titleId}"));
  });

  it("remounts the dialog per open from the page and re-reads the device after a save or delete", () => {
    assert.match(page, /<WirelessModal\s+key=\{wirelessModalKey\}\s+open=\{wirelessModalOpen\}\s+onOpenChange=\{setWirelessModalOpen\}\s+onSuccess=\{reload\}\s+onVlanChange=\{reload\}/);
    // The dialog's VLAN list follows a VLAN save.
    assert.ok(page.includes("editingWireless && (wirelessInterfaces.find((i) => i.name === editingWireless.name) ?? editingWireless)"));
    assert.ok(page.includes("return confirmOf(wirelessInterfaces, subject.name, reload, deleteActions.wireless);"));
    assert.ok(page.includes("others={wirelessInterfaces.filter((i) => i.name !== editingWireless?.name)}"));
    assert.ok(page.includes("? deviceReadBefore.then((ok) => wirelessService.getConfig(!ok))"));
    assert.ok(page.includes('reads.read("wireless", wirelessConfig)'));
    // A row opened mid-refresh would seed the dialog from the config before the save.
    assert.ok(page.includes("onClick={() => openWirelessModal(iface)} aria-label={tc(\"edit\")} disabled={refreshing}>"));
    assert.ok(page.includes("onClick={() => openDeleteWireless(iface)} aria-label={tc(\"delete\")} disabled={refreshing}>"));
    // The header button is the only create control.
    assert.equal(page.match(/openWirelessModal\(null\)/g)?.length, 1);
  });

  it("has every message it shows in both languages, with the same placeholders", () => {
    const shown: [string, string, string][] = [
      ["wireless", "tabs.accessPoint", ""],
      ["wireless", "tabs.capabilities", ""],
      ["wireless", "basic.wirelessType", ""],
      ["wireless", "basic.radioMode", ""],
      ["wireless", "basic.physicalDevice", ""],
      ["wireless", "basic.countryCode", ""],
      ["wireless", "basic.selectType", ""],
      ["wireless", "ap.maxStations", ""],
      ["wireless", "ap.reduceTransmitPower", ""],
      ["wireless", "ap.mgmtFrameProtection", ""],
      ["wireless", "ap.disableBroadcastSsid", ""],
      ["wireless", "ap.expungeFailingStations", ""],
      ["wireless", "ap.isolateStations", ""],
      ["wireless", "ap.perClientThread", ""],
      ["wireless", "ap.stationaryAp", ""],
      ["wireless", "ap.enableBfProtection", ""],
      ["wireless", "security.encryption", ""],
      ["wireless", "security.wpaMode", ""],
      ["wireless", "security.ciphers", ""],
      ["wireless", "security.groupCipher", ""],
      ["wireless", "security.groupMgmtCipher", ""],
      ["wireless", "security.radiusServers", ""],
      ["wireless", "security.radiusServer", "server"],
      ["wireless", "security.radiusServerRow", "position"],
      ["wireless", "security.removeRadiusServer", "server"],
      ["wireless", "security.removeRadiusServerRow", "position"],
      ["wireless", "security.sharedSecret", ""],
      ["wireless", "security.accounting", ""],
      ["wireless", "security.disableServer", ""],
      ["wireless", "security.wepKeys", ""],
      ["wireless", "security.wepKey", "position"],
      ["wireless", "security.storedWepKeys", "count"],
      ["wireless", "security.removeStoredWepKeys", ""],
      ["wireless", "security.stationFilter", ""],
      ["wireless", "security.stationMode", ""],
      ["wireless", "security.acceptMacs", ""],
      ["wireless", "security.denyMacs", ""],
      ["wireless", "capabilities.htTitle", ""],
      ["wireless", "capabilities.vhtTitle", ""],
      ["wireless", "capabilities.heTitle", ""],
      ["wireless", "capabilities.requireHt", ""],
      ["wireless", "capabilities.requireVht", ""],
      ["wireless", "capabilities.requireHe", ""],
      ["wireless", "capabilities.channelSetWidth", ""],
      ["wireless", "capabilities.shortGi", ""],
      ["wireless", "capabilities.maxAmsdu", ""],
      ["wireless", "capabilities.stbcRx", ""],
      ["wireless", "capabilities.fortyMhzIncapable", ""],
      ["wireless", "capabilities.autoPowersave", ""],
      ["wireless", "capabilities.delayedBlockAck", ""],
      ["wireless", "capabilities.greenfield", ""],
      ["wireless", "capabilities.lsigProtection", ""],
      ["wireless", "capabilities.linkAdaptation", ""],
      ["wireless", "capabilities.beamform", ""],
      ["wireless", "capabilities.maxMpdu", ""],
      ["wireless", "capabilities.maxMpduExponent", ""],
      ["wireless", "capabilities.antennaCount", ""],
      ["wireless", "capabilities.centerFreq1", ""],
      ["wireless", "capabilities.centerFreq2", ""],
      ["wireless", "capabilities.antennaPatternFixed", ""],
      ["wireless", "capabilities.txPowersave", ""],
      ["wireless", "capabilities.codingScheme", ""],
      ["wireless", "capabilities.bssColor", ""],
      ["wireless", "validation.namePattern", ""],
      ["wireless", "validation.typeRequired", ""],
      ["wireless", "validation.ssidRequired", ""],
      ["wireless", "validation.ssidTooLong", "max"],
      ["wireless", "validation.bssidInvalid", ""],
      ["wireless", "validation.countryCodeRequired", ""],
      ["wireless", "validation.stationRadioTaken", "device,name"],
      ["wireless", "validation.monitorWithVlans", ""],
      ["common", "secretIsMask", "field"],
      ["common", "secretContainsMask", "field"],
      ["wireless", "validation.passphraseLength", "max,min"],
      ["wireless", "validation.usernameNeedsPassphrase", ""],
      ["wireless", "validation.wpaNeedsKey", ""],
      ["wireless", "validation.radiusSourceAddressInvalid", "value"],
      ["wireless", "validation.radiusServerRequired", "position"],
      ["wireless", "validation.radiusServerInvalid", "value"],
      ["wireless", "validation.radiusServerDuplicate", "server"],
      ["wireless", "validation.radiusKeyRequired", "server"],
      ["wireless", "validation.radiusKeyNotAscii", "server"],
      ["wireless", "validation.radiusKeyTooLong", "max,server"],
      ["wireless", "validation.radiusPortRange", "max,min,server"],
      ["wireless", "validation.wepKeyRequired", ""],
      ["wireless", "validation.wepKeyInvalid", "position"],
      ["wireless", "validation.wepKeyDuplicate", "position"],
      ["wireless", "validation.stationMacInvalid", "value"],
      ["wireless", "validation.stbcRxInvalid", "digits"],
      ["wireless", "validation.vhtNeedsHt", ""],
      ["wireless", "validation.heNeedsChannelWidth", ""],
      ["wireless", "validation.beamformNeedsAntennas", ""],
      ["wireless", "validation.wpa3NeedsFrameProtection", ""],
      ["wireless", "create.description", ""],
      ["wireless", "edit.title", "name"],
      ["wireless", "edit.description", ""],
      ["wireless", "delete.ssid", "ssid"],
      ["interfaces", "create.wirelessInterface", ""],
      ["interfaces", "table.security", ""],
      ["interfaces", "table.addresses", ""],
      ["interfaces", "table.channel", ""],
      ["common", "alreadyConfigured", "name"],
      ["common", "interfaceNameRequired", ""],
      ["common", "rangeError", "field,max,min"],
      ["common", "rowError", "error,name"],
      ["common", "addServer", ""],
      ["common", "server", ""],
      ["common", "port", ""],
      ["common", "sourceAddress", ""],
      ["common", "username", ""],
      ["common", "defaultPlaceholder", "value"],
      ["pppoe", "modal.errors.usernameNotAscii", ""],
      ["pppoe", "modal.errors.usernameTooLong", "max"],
      ["ethernet", "modal.passphrase", ""],
      ["ethernet", "modal.hwId", ""],
      ["ethernet", "fields.macAddress", ""],
      ["ethernet", "errors.hwIdInvalid", ""],
      ["ethernet", "modal.createFailed", ""],
      ["ethernet", "modal.editFailed", ""],
      ["ethernet", "delete.title", "name"],
      ["ethernet", "delete.confirm", ""],
      ["ethernet", "delete.failed", ""],
    ];
    for (const [file, path, expected] of shown) {
      for (const locale of ["en", "zh-CN"]) {
        const text = messageText(messageCatalog(locale, file), path) ?? assert.fail(`${locale} ${file} ${path}`);
        assert.equal(textValues(text).join(), expected, `${locale} ${file} ${path}`);
      }
    }
    // The catalog holds nothing the screen no longer reads.
    const own = shown.filter(([file]) => file === "wireless").map(([, path]) => path);
    for (const locale of ["en", "zh-CN"]) assert.deepEqual(messageKeys(messageCatalog(locale, "wireless")), own, locale);
    // Every own key is read by a screen file, directly or through a problem key or a label map.
    const sources = screen.join("") + saveOps;
    for (const path of own) {
      const leaf = path.split(".").pop() as string;
      assert.ok(sources.includes(leaf), path);
    }
  });
});
