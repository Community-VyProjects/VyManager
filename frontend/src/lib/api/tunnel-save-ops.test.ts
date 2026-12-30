import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  NO_DRAFTS,
  TCLASS_BOUNDS,
  tunnelControls,
  tunnelCreateOps,
  tunnelDefault,
  tunnelDeleteOps,
  tunnelForm,
  tunnelProblem,
  tunnelUpdateOps,
  tunnelValues,
  withDrafts,
  type TunnelForm,
  type TunnelProblemKey,
  type TunnelSaveContext,
} from "./tunnel-save-ops";
import { DESCRIPTION_MAX_BYTES, isDescriptionProblem } from "../validators/description";
import { isMirrorProblem } from "../mirror-redirect";
import { CUSTOM_UNTYPED } from "../keyword-value-mode";
import { FLOWLABEL_BOUNDS, FLOWLABEL_INHERIT } from "../validators/flowlabel";
import { tunnelService, type TunnelBatchOperation, type TunnelCapabilities, type TunnelInterface, type TunnelRanges } from "./tunnel";
import { apiClient } from "./client";
import { caughtMessage } from "../api-error";
import { CLAMP_MSS_TO_PMTU } from "../validators/adjust-mss";
import { IPV6_MIN_MTU } from "../validators/ipv6-min-mtu";
import { firstFreeName } from "../free-name";
import { rangeLabelKeys } from "@/lib/test-source";

/** The messages of the `ethernet` catalog every interface type with served bounds shares. */
const SHARED_KEYS: readonly string[] = ["ipAdjustMssInvalid", "ipv6AdjustMssInvalid"];

/** As the backend serves them. */
const RANGES: TunnelRanges = {
  mtu: { min: 68, max: 16000 },
  parameters_ip_tos: { min: 0, max: 99 },
  parameters_ip_ttl: { min: 0, max: 255 },
  parameters_ip_key: { min: 0, max: 4294967295 },
  parameters_ipv6_encaplimit: { min: 0, max: 255 },
  parameters_ipv6_hoplimit: { min: 0, max: 255 },
  parameters_erspan_index: { min: 0, max: 63 },
  parameters_erspan_hw_id: { min: 0, max: 63 },
  adjust_mss: { min: 536, max: 65534 },
  arp_cache_timeout: { min: 1, max: 86400 },
  base_reachable_time: { min: 1, max: 86400 },
  dup_addr_detect_transmits: { min: 0, max: 2147483647 },
};

/** Capabilities as the 1.4.3 and the 1.5 rolling lab serve them. */
function caps(v15: boolean): TunnelCapabilities {
  return {
    version: v15 ? "2026.09.23-0027-rolling" : "1.4.3",
    features: { address_ipv6_network: { supported: v15, description: "" } },
    values: {
      encapsulation: ["erspan", "gre", "gretap", "ip6erspan", "ip6gre", "ip6gretap", "ip6ip6", "ipip", "ipip6", "sit"],
      source_validation: ["strict", "loose", "disable"],
      ipv6_accept_dad: ["0", "1", "2"],
      erspan_direction: ["ingress", "egress"],
      erspan_version: ["1", "2"],
      adjust_mss_keywords: [CLAMP_MSS_TO_PMTU],
    },
    defaults: {
      mtu: "1476",
      parameters_erspan_version: "1",
      parameters_ip_ttl: "64",
      parameters_ipv6_encaplimit: "4",
      parameters_ipv6_hoplimit: "64",
    },
    ranges: RANGES,
  };
}
const CAPS14 = caps(false);
const CAPS15 = caps(true);

/** A loaded gre tunnel with only what it needs: encapsulation, source address and remote. */
function bare(over: Partial<TunnelInterface> = {}): TunnelInterface {
  return {
    name: "tun0",
    type: "tunnel",
    encapsulation: "gre",
    remote: "203.0.113.1",
    source_address: "192.0.2.1",
    source_interface: null,
    addresses: [],
    description: null,
    mtu: null,
    disable: false,
    disable_link_detect: false,
    enable_multicast: false,
    vrf: null,
    sixrd_prefix: null,
    sixrd_relay_prefix: null,
    redirect: null,
    mirror_configured: false,
    mirror_ingress: null,
    mirror_egress: null,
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
    ipv6_address_autoconf: false,
    ipv6_address_eui64: [],
    ipv6_address_no_default_link_local: false,
    ipv6_adjust_mss: null,
    ipv6_base_reachable_time: null,
    ipv6_disable_forwarding: false,
    ipv6_dup_addr_detect_transmits: null,
    ipv6_source_validation: null,
    parameters_erspan_direction: null,
    parameters_erspan_hw_id: null,
    parameters_erspan_index: null,
    parameters_erspan_version: null,
    parameters_ip_ignore_df: false,
    parameters_ip_key: null,
    parameters_ip_no_pmtu_discovery: false,
    parameters_ip_tos: null,
    parameters_ip_ttl: null,
    parameters_ipv6_encaplimit: null,
    parameters_ipv6_flowlabel: null,
    parameters_ipv6_hoplimit: null,
    parameters_ipv6_tclass: null,
    ...over,
  };
}

/** Every leaf a gretap tunnel acts on filled; mirror rather than redirect (the lab rejects both). */
function fullGretap(): TunnelInterface {
  return bare({
    encapsulation: "gretap",
    addresses: ["192.0.2.5/24", "2001:db8::5/64"],
    description: "uplink",
    mtu: "1400",
    disable: true,
    disable_link_detect: true,
    enable_multicast: true,
    vrf: "blue",
    mirror_configured: true,
    mirror_ingress: "eth0",
    mirror_egress: "eth1",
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
    ipv6_address_autoconf: true,
    ipv6_address_eui64: ["2001:db8:6::/64"],
    ipv6_address_no_default_link_local: true,
    ipv6_adjust_mss: "1400",
    ipv6_base_reachable_time: "30",
    ipv6_disable_forwarding: true,
    ipv6_dup_addr_detect_transmits: "2",
    ipv6_source_validation: "loose",
    parameters_ip_key: "10",
    parameters_ip_tos: "5",
    parameters_ip_ttl: "0",
    parameters_ip_no_pmtu_discovery: true,
    parameters_ip_ignore_df: true,
  });
}

/** An ip6erspan tunnel with its ERSPAN (version 2) and IPv6 parameters. */
function fullIp6erspan(): TunnelInterface {
  return bare({
    name: "tun1",
    encapsulation: "ip6erspan",
    source_address: "2001:db8::1",
    remote: "2001:db8::2",
    parameters_ip_key: "20",
    parameters_erspan_version: "2",
    parameters_erspan_direction: "ingress",
    parameters_erspan_hw_id: "63",
    parameters_erspan_index: "5",
    parameters_ipv6_encaplimit: "none",
    parameters_ipv6_flowlabel: "inherit",
    parameters_ipv6_hoplimit: "32",
    parameters_ipv6_tclass: "0x10",
  });
}

/** A sit tunnel with its 6rd prefixes. */
function fullSit(): TunnelInterface {
  return bare({
    name: "tun2",
    encapsulation: "sit",
    remote: "203.0.113.2",
    sixrd_prefix: "2001:db8::/32",
    sixrd_relay_prefix: "192.0.2.0/24",
  });
}

function edit(loaded: TunnelInterface | null, change: (f: TunnelForm) => void): TunnelForm {
  const f = tunnelForm(loaded);
  change(f);
  return f;
}

/** A create form for a gre tunnel from 192.0.2.1 to 203.0.113.1. */
const newForm = (change: (f: TunnelForm) => void = () => {}) =>
  edit(null, (f) => {
    f.encapsulation = "gre";
    f.source_address = "192.0.2.1";
    f.remote = "203.0.113.1";
    change(f);
  });
const names = (ops: TunnelBatchOperation[]) => ops.map((o) => o.op);

/** The ops of a save the check accepts (a refused fixture fails the test instead). */
function update(loaded: TunnelInterface, form: TunnelForm, ctx: TunnelSaveContext = {}): TunnelBatchOperation[] {
  assert.equal(tunnelProblem(loaded, form, CAPS15, ctx), null);
  return tunnelUpdateOps(loaded, form);
}
function create(form: TunnelForm, ctx: TunnelSaveContext = {}): TunnelBatchOperation[] {
  assert.equal(tunnelProblem(null, form, CAPS15, ctx), null);
  return tunnelCreateOps(form);
}

describe("tunnelForm", () => {
  it("defaults the name to the next free tunN", () => {
    assert.equal(firstFreeName("tun", []), "tun0");
    assert.equal(firstFreeName("tun", ["tun0", "tun2"]), "tun1");
    assert.equal(tunnelForm(null, ["tun0"]).name, "tun1");
  });

  it("reads every loaded leaf from the flat response", () => {
    const f = tunnelForm(fullIp6erspan());
    assert.equal(f.encapsulation, "ip6erspan");
    assert.equal(f.parameters_erspan_direction, "ingress");
    assert.equal(f.parameters_ipv6_flowlabel, "inherit");
    assert.equal(tunnelForm(fullGretap()).parameters_ip_ignore_df, true);
    assert.equal(tunnelForm(fullSit()).sixrd_relay_prefix, "192.0.2.0/24");
  });
});

describe("capabilities", () => {
  it("reads value lists and defaults only from capabilities", () => {
    assert.deepEqual(tunnelValues(CAPS14, "erspan_direction"), ["ingress", "egress"]);
    assert.deepEqual(tunnelValues(null, "encapsulation"), []);
    assert.deepEqual(tunnelValues({ ...CAPS14, values: undefined } as unknown as TunnelCapabilities, "encapsulation"), []);
    assert.equal(tunnelDefault(CAPS15, "mtu"), "1476");
    assert.equal(tunnelDefault(CAPS15, "parameters_ip_ttl"), "64");
    assert.equal(tunnelDefault(null, "mtu"), "");
  });
});

describe("tunnelControls", () => {
  it("shows each group only for the encapsulations it commits and acts on", () => {
    const on = (e: string) => Object.entries(tunnelControls(e)).filter(([, v]) => v).map(([k]) => k).sort();
    assert.deepEqual(on(""), []);
    assert.deepEqual(on("gre"), ["key", "noPmtuDiscovery", "sourceInterface"]);
    assert.deepEqual(on("gretap"), ["ignoreDf", "key", "noPmtuDiscovery"]);
    assert.deepEqual(on("erspan"), ["erspan", "key", "noPmtuDiscovery", "sourceInterface"]);
    assert.deepEqual(on("ipip"), ["noPmtuDiscovery", "sourceInterface"]);
    assert.deepEqual(on("sit"), ["noPmtuDiscovery", "sixrd"]);
    assert.deepEqual(on("ipip6"), ["ipv6Parameters", "key", "sourceInterface"]);
    assert.deepEqual(on("ip6ip6"), ["ipv6Parameters", "key", "sourceInterface"]);
    assert.deepEqual(on("ip6gre"), ["ipv6Parameters", "key", "sourceInterface"]);
    assert.deepEqual(on("ip6gretap"), ["ipv6Parameters", "key"]);
    assert.deepEqual(on("ip6erspan"), ["erspan", "ipv6Parameters", "key", "sourceInterface"]);
  });
});

describe("tunnelCreateOps", () => {
  it("creates a gre tunnel from encapsulation and source alone, in one batch", () => {
    assert.deepEqual(create(newForm((f) => {
      f.name = " tun3 ";
      f.remote = " ";
    })), [
      { op: "set_encapsulation", value: "gre" },
      { op: "set_source_address", value: "192.0.2.1" },
    ]);
  });

  it("sends encapsulation, source and remote together for every other encapsulation", () => {
    const form = newForm((f) => {
      f.encapsulation = "ip6gre";
      f.source_address = " 2001:DB8::1 ";
      f.remote = "2001:db8::2";
      f.addresses = [" 192.0.2.5/24 ", "192.0.2.5/24", " ", "2001:DB8::5/64", "2001:db8:0::5/64"];
    });
    assert.deepEqual(create(form), [
      { op: "set_encapsulation", value: "ip6gre" },
      { op: "set_source_address", value: "2001:DB8::1" },
      { op: "set_remote", value: "2001:db8::2" },
      { op: "set_interface_address", value: "192.0.2.5/24" },
      { op: "set_interface_address", value: "2001:DB8::5/64" },
    ]);
  });

  it("creates on a source interface", () => {
    assert.deepEqual(names(create(newForm((f) => {
      f.source_address = "";
      f.source_interface = "eth0";
    }))), ["set_encapsulation", "set_source_interface", "set_remote"]);
  });

  it("drops the leaves typed under an encapsulation the user switched away from", () => {
    const form = newForm((f) => {
      f.encapsulation = "sit";
      f.parameters_ip_key = "5";
      f.source_interface = "eth0";
      f.parameters_ipv6_hoplimit = "10";
      f.parameters_erspan_index = "3";
      f.sixrd_prefix = "2001:db8::/32";
    });
    assert.deepEqual(create(form), [
      { op: "set_encapsulation", value: "sit" },
      { op: "set_source_address", value: "192.0.2.1" },
      { op: "set_remote", value: "203.0.113.1" },
      { op: "set_6rd_prefix", value: "2001:db8::/32" },
    ]);
  });
});

describe("tunnelUpdateOps", () => {
  it("emits nothing for an untouched form", () => {
    for (const loaded of [bare(), fullGretap(), fullIp6erspan(), fullSit(), bare({ mirror_configured: true })]) {
      assert.deepEqual(update(loaded, tunnelForm(loaded)), [], loaded.encapsulation ?? "");
    }
  });

  it("deletes the one of two stored spellings that was taken off, and neither on an untouched save", () => {
    const loaded = bare({ addresses: ["2001:DB8::5/64", "2001:db8::5/64"] });
    assert.deepEqual(tunnelUpdateOps(loaded, edit(loaded, () => {})), []);
    assert.deepEqual(tunnelUpdateOps(loaded, edit(loaded, (f) => { f.addresses = ["2001:db8::5/64"]; })), [
      { op: "delete_interface_address", value: "2001:DB8::5/64" },
    ]);
  });

  it("treats another spelling of a stored IPv6 value as the same value", () => {
    const loaded = fullIp6erspan();
    const form = edit(loaded, (f) => {
      f.source_address = "2001:DB8:0::1";
      f.remote = " 2001:db8::0:2 ";
    });
    assert.deepEqual(update(loaded, form), []);
  });

  it("diffs multi leaves by value and never re-sets kept values", () => {
    const loaded = bare({ addresses: ["192.0.2.5/24", "192.0.2.6/24"], ipv6_address_eui64: ["2001:db8::/64"] });
    const form = edit(loaded, (f) => {
      f.addresses = ["192.0.2.6/24", "192.0.2.7/24"];
      f.ipv6_address_eui64 = ["2001:db8:1::/64"];
    });
    assert.deepEqual(update(loaded, form), [
      { op: "delete_interface_address", value: "192.0.2.5/24" },
      { op: "set_interface_address", value: "192.0.2.7/24" },
      { op: "delete_ipv6_address_eui64", value: "2001:db8::/64" },
      { op: "set_ipv6_address_eui64", value: "2001:db8:1::/64" },
    ]);
  });

  it("removes an emptied list with its node delete", () => {
    const loaded = bare({ addresses: ["192.0.2.5/24"], ipv6_address_eui64: ["2001:db8::/64", "2001:db8:1::/64"] });
    const form = edit(loaded, (f) => {
      f.addresses = [];
      f.ipv6_address_eui64 = [];
    });
    assert.deepEqual(update(loaded, form), [
      { op: "delete_interface_addresses" },
      { op: "delete_ipv6_address_eui64_all" },
    ]);
  });

  it("changes the encapsulation with a set and keeps every leaf the new one still shows", () => {
    const loaded = bare({ parameters_ip_key: "7", parameters_ip_ttl: "0", parameters_ip_no_pmtu_discovery: true });
    assert.deepEqual(update(loaded, edit(loaded, (f) => (f.encapsulation = "gretap"))), [
      { op: "set_encapsulation", value: "gretap" },
    ]);
  });

  it("deletes the leaves the new encapsulation rejects in the same batch", () => {
    const loaded = bare({ parameters_ip_key: "7", source_interface: "eth0" });
    assert.deepEqual(update(loaded, edit(loaded, (f) => (f.encapsulation = "ipip"))), [
      { op: "set_encapsulation", value: "ipip" },
      { op: "delete_parameters_ip_key" },
    ]);
    assert.deepEqual(update(loaded, edit(loaded, (f) => (f.encapsulation = "gretap"))), [
      { op: "set_encapsulation", value: "gretap" },
      { op: "delete_source_interface" },
    ]);
  });

  it("deletes the groups the new encapsulation ignores when it switches", () => {
    const erspan = fullIp6erspan();
    const form = edit(erspan, (f) => {
      f.encapsulation = "ip6gre";
    });
    assert.deepEqual(update(erspan, form), [
      { op: "set_encapsulation", value: "ip6gre" },
      { op: "delete_parameters_erspan_version" },
      { op: "delete_parameters_erspan_direction" },
      { op: "delete_parameters_erspan_hw_id" },
      { op: "delete_parameters_erspan_index" },
    ]);
    const sit = fullSit();
    assert.deepEqual(update(sit, edit(sit, (f) => (f.encapsulation = "ipip"))), [
      { op: "set_encapsulation", value: "ipip" },
      { op: "delete_6rd_prefix" },
      { op: "delete_6rd_relay_prefix" },
    ]);
    const tap = fullGretap();
    assert.deepEqual(update(tap, edit(tap, (f) => (f.encapsulation = "gre"))), [
      { op: "set_encapsulation", value: "gre" },
      { op: "delete_parameters_ip_ignore_df" },
    ]);
  });

  it("switches IPv4 to IPv6 with the new endpoints and drops what the IPv6 one rejects", () => {
    const loaded = bare({ encapsulation: "ipip", parameters_ip_ttl: "0", parameters_ip_no_pmtu_discovery: true });
    const form = edit(loaded, (f) => {
      f.encapsulation = "ip6ip6";
      f.source_address = "2001:db8::1";
      f.remote = "2001:db8::2";
      f.parameters_ipv6_hoplimit = "10";
    });
    assert.deepEqual(update(loaded, form), [
      { op: "set_encapsulation", value: "ip6ip6" },
      { op: "set_source_address", value: "2001:db8::1" },
      { op: "set_remote", value: "2001:db8::2" },
      { op: "delete_parameters_ip_no_pmtu_discovery" },
      { op: "set_parameters_ipv6_hoplimit", value: "10" },
    ]);
  });

  it("keeps a stored leaf the encapsulation ignores while the encapsulation stays", () => {
    // ERSPAN parameters on gre commit and are ignored; the control is hidden, so an unrelated edit keeps them.
    const loaded = bare({ parameters_erspan_index: "3", sixrd_prefix: "2001:db8::/32" });
    const form = edit(loaded, (f) => {
      f.description = "x";
      f.parameters_erspan_index = "";
      f.sixrd_prefix = "";
    });
    assert.deepEqual(update(loaded, form), [{ op: "set_interface_description", value: "x" }]);
  });

  it("swaps a source address for a source interface in one batch", () => {
    const loaded = bare();
    const form = edit(loaded, (f) => {
      f.source_address = "";
      f.source_interface = "eth0";
    });
    assert.deepEqual(update(loaded, form), [
      { op: "delete_source_address" },
      { op: "set_source_interface", value: "eth0" },
    ]);
  });

  it("deletes the remote of a gre tunnel", () => {
    const loaded = bare();
    assert.deepEqual(update(loaded, edit(loaded, (f) => (f.remote = ""))), [{ op: "delete_remote" }]);
  });

  it("changes the key and the remote with a set", () => {
    const loaded = bare({ parameters_ip_key: "1" });
    const form = edit(loaded, (f) => {
      f.parameters_ip_key = "2";
      f.remote = "203.0.113.9";
    });
    assert.deepEqual(update(loaded, form), [
      { op: "set_remote", value: "203.0.113.9" },
      { op: "set_parameters_ip_key", value: "2" },
    ]);
  });

  it("deletes the whole mirror node when it ends empty", () => {
    const loaded = bare({ mirror_configured: true, mirror_ingress: "eth0", mirror_egress: "eth1" });
    const form = edit(loaded, (f) => {
      f.mirror_ingress = "";
      f.mirror_egress = "";
    });
    assert.deepEqual(update(loaded, form), [{ op: "delete_mirror" }]);
  });

  it("removes a bare mirror node before setting redirect, and leaves it alone otherwise", () => {
    const loaded = bare({ mirror_configured: true });
    assert.deepEqual(update(loaded, edit(loaded, (f) => (f.redirect = "eth2"))), [
      { op: "delete_mirror" },
      { op: "set_redirect", value: "eth2" },
    ]);
    assert.deepEqual(update(loaded, edit(loaded, (f) => (f.description = "x"))), [
      { op: "set_interface_description", value: "x" },
    ]);
  });

  it("deletes one mirror leaf while the other stays", () => {
    const loaded = bare({ mirror_configured: true, mirror_ingress: "eth0", mirror_egress: "eth1" });
    assert.deepEqual(update(loaded, edit(loaded, (f) => (f.mirror_egress = ""))), [{ op: "delete_mirror_egress" }]);
    assert.deepEqual(update(loaded, edit(loaded, (f) => (f.mirror_ingress = ""))), [{ op: "delete_mirror_ingress" }]);
  });

  it("clears every optional leaf of a full gretap tunnel", () => {
    const loaded = fullGretap();
    const keep = tunnelForm(loaded);
    const form = Object.assign(tunnelForm(null), {
      name: keep.name,
      encapsulation: keep.encapsulation,
      source_address: keep.source_address,
      remote: keep.remote,
    });
    assert.deepEqual(update(loaded, form), [
      { op: "delete_interface_description" },
      { op: "delete_interface_addresses" },
      { op: "delete_interface_mtu" },
      { op: "delete_interface_vrf" },
      { op: "delete_interface_disable" },
      { op: "delete_disable_link_detect" },
      { op: "delete_enable_multicast" },
      { op: "delete_parameters_ip_tos" },
      { op: "delete_parameters_ip_ttl" },
      { op: "delete_parameters_ip_key" },
      { op: "delete_parameters_ip_no_pmtu_discovery" },
      { op: "delete_parameters_ip_ignore_df" },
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
      { op: "delete_ipv6_address_eui64_all" },
      { op: "delete_ipv6_address_no_default_link_local" },
      { op: "delete_mirror" },
    ]);
  });

  it("clears the ERSPAN and IPv6 parameters of an ip6erspan tunnel (version 1 again)", () => {
    const loaded = fullIp6erspan();
    const form = edit(loaded, (f) => {
      f.parameters_erspan_version = "";
      f.parameters_erspan_direction = "";
      f.parameters_erspan_hw_id = "";
      f.parameters_erspan_index = "";
      f.parameters_ipv6_encaplimit = "";
      f.parameters_ipv6_flowlabel = "";
      f.parameters_ipv6_hoplimit = "";
      f.parameters_ipv6_tclass = "";
    });
    assert.deepEqual(update(loaded, form), [
      { op: "delete_parameters_ipv6_encaplimit" },
      { op: "delete_parameters_ipv6_flowlabel" },
      { op: "delete_parameters_ipv6_hoplimit" },
      { op: "delete_parameters_ipv6_tclass" },
      { op: "delete_parameters_erspan_version" },
      { op: "delete_parameters_erspan_direction" },
      { op: "delete_parameters_erspan_hw_id" },
      { op: "delete_parameters_erspan_index" },
    ]);
  });

  it("clears the 6rd prefixes of a sit tunnel", () => {
    const loaded = fullSit();
    const form = edit(loaded, (f) => {
      f.sixrd_prefix = "";
      f.sixrd_relay_prefix = "";
    });
    assert.deepEqual(update(loaded, form), [{ op: "delete_6rd_prefix" }, { op: "delete_6rd_relay_prefix" }]);
  });

  it("swaps mirror for redirect in one batch", () => {
    const loaded = fullGretap();
    const form = edit(loaded, (f) => {
      f.mirror_ingress = "";
      f.mirror_egress = "";
      f.redirect = "eth4";
    });
    assert.deepEqual(update(loaded, form), [{ op: "delete_mirror" }, { op: "set_redirect", value: "eth4" }]);
  });

  it("never emits an encapsulation delete or a bare create", () => {
    const all = [
      ...tunnelCreateOps(newForm()),
      ...tunnelUpdateOps(fullGretap(), Object.assign(tunnelForm(null), { name: "tun0" })),
    ];
    assert.ok(!names(all).includes("delete_encapsulation"));
    assert.ok(!names(all).includes("set_interface"));
  });
});

describe("withDrafts", () => {
  it("adds text typed but not added, trimmed, once", () => {
    const f = withDrafts(newForm(), { addresses: " 192.0.2.9/24 ", ipv6_address_eui64: "" });
    assert.deepEqual(f.addresses, ["192.0.2.9/24"]);
    assert.ok(names(create(f)).includes("set_interface_address"));
    assert.deepEqual(withDrafts(newForm(), NO_DRAFTS).addresses, []);
    const loaded = bare({ ipv6_address_eui64: ["2001:db8::/64"] });
    assert.deepEqual(
      withDrafts(tunnelForm(loaded), { addresses: "", ipv6_address_eui64: "2001:db8::/64" }).ipv6_address_eui64,
      ["2001:db8::/64"],
    );
    // Another spelling of a listed value is the same value to the save (valueKey), so it is not added.
    const v6 = { ...tunnelForm(loaded), addresses: ["2001:db8::1/64"] };
    assert.deepEqual(withDrafts(v6, { addresses: "2001:DB8:0::1/64", ipv6_address_eui64: "2001:DB8:0::/64" }), v6);
  });
});

describe("tunnelProblem", () => {
  const key = (
    original: TunnelInterface | null,
    form: TunnelForm,
    ctx: TunnelSaveContext = {},
    c: TunnelCapabilities | null = CAPS15,
  ): TunnelProblemKey | null => tunnelProblem(original, form, c, ctx)?.key ?? null;

  it("checks the name on create only", () => {
    assert.equal(key(null, newForm((f) => (f.name = " "))), "nameRequired");
    for (const bad of ["tun", "tunA", "vti0", "tun0.1", "TUN0"]) assert.equal(key(null, newForm((f) => (f.name = bad))), "namePattern", bad);
    assert.deepEqual(tunnelProblem(null, newForm((f) => (f.name = " tun0 ")), CAPS15, { others: [bare()] }), {
      key: "nameExists",
      values: { name: "tun0" },
    });
    assert.equal(key(bare(), tunnelForm(bare()), { others: [] }), null);
  });

  it("requires an encapsulation, a source, and a remote except for gre", () => {
    assert.equal(key(null, newForm((f) => (f.encapsulation = ""))), "encapsulationRequired");
    assert.equal(key(null, newForm((f) => (f.source_address = ""))), "sourceRequired");
    // sit, gretap and ip6gretap take no source interface: only the address is asked for.
    for (const e of ["sit", "gretap", "ip6gretap"]) {
      assert.equal(key(null, newForm((f) => { f.encapsulation = e; f.source_address = ""; })), "sourceAddressRequired", e);
    }
    assert.equal(key(null, newForm((f) => (f.remote = ""))), null);
    for (const e of ["gretap", "ipip", "sit", "erspan"]) {
      assert.deepEqual(
        tunnelProblem(null, newForm((f) => {
          f.encapsulation = e;
          f.remote = "";
          f.parameters_ip_key = "1";
        }), CAPS15),
        { key: "remoteRequired", values: { encapsulation: e } },
        e,
      );
    }
    // Deleting the only source of a stored tunnel.
    const loaded = bare();
    assert.equal(key(loaded, edit(loaded, (f) => (f.source_address = ""))), "sourceRequired");
    // Both sources together commit.
    assert.equal(key(loaded, edit(loaded, (f) => (f.source_interface = "eth0"))), null);
  });

  it("checks the endpoint family against the encapsulation", () => {
    const v6 = (change: (f: TunnelForm) => void) =>
      newForm((f) => {
        f.encapsulation = "ip6gre";
        f.source_address = "2001:db8::1";
        f.remote = "2001:db8::2";
        change(f);
      });
    assert.equal(key(null, v6(() => {})), null);
    assert.deepEqual(tunnelProblem(null, v6((f) => (f.source_address = "192.0.2.1")), CAPS15), {
      key: "sourceAddressInvalid",
      values: { encapsulation: "ip6gre", family: "IPv6" },
    });
    assert.deepEqual(tunnelProblem(null, v6((f) => (f.remote = "203.0.113.1")), CAPS15), {
      key: "remoteInvalid",
      values: { encapsulation: "ip6gre", family: "IPv6" },
    });
    assert.equal(key(null, newForm((f) => (f.source_address = "2001:db8::1"))), "sourceAddressInvalid");
    for (const bad of ["192.0.2.1/32", "010.0.0.1", "x", "fe80::1%eth0"]) {
      assert.equal(key(null, newForm((f) => (f.remote = bad))), "remoteInvalid", bad);
    }
    // Any address of the right family: 0.0.0.0 (with a key) and a non-local one commit.
    assert.equal(key(null, newForm((f) => {
      f.source_address = "0.0.0.0";
      f.parameters_ip_key = "1";
    })), null);
    // Switching the family without new endpoints is refused; with them it is not.
    const loaded = bare({ encapsulation: "ipip" });
    assert.equal(key(loaded, edit(loaded, (f) => (f.encapsulation = "ip6ip6"))), "sourceAddressInvalid");
    // A stored endpoint does not block an unrelated edit.
    assert.equal(key(loaded, edit(loaded, (f) => (f.description = "x"))), null);
  });

  it("counts the description in UTF-8 bytes", () => {
    const tooLong = { key: "descriptionTooLong", values: { max: DESCRIPTION_MAX_BYTES } };
    assert.equal(key(null, newForm((f) => (f.description = ` ${"x".repeat(255)} `))), null);
    assert.deepEqual(tunnelProblem(null, newForm((f) => (f.description = "x".repeat(256))), CAPS15), tooLong);
    assert.equal(key(null, newForm((f) => (f.description = "中".repeat(85)))), null);
    assert.deepEqual(tunnelProblem(null, newForm((f) => (f.description = "中".repeat(86))), CAPS15), tooLong);
    assert.deepEqual(tunnelProblem(null, newForm((f) => (f.description = "it's")), CAPS15), {
      key: "descriptionQuote",
      values: { character: "'" },
    });
    assert.deepEqual(tunnelProblem(null, newForm((f) => (f.description = "a\nb")), CAPS15), {
      key: "descriptionMultiline",
      values: {},
    });
  });

  it("checks every range with {min}/{max} and digits only", () => {
    const erspan = (f: TunnelForm) => {
      f.encapsulation = "erspan";
      f.parameters_ip_key = "1";
      f.parameters_erspan_version = "2";
      f.parameters_erspan_direction = "egress";
    };
    const v6 = (f: TunnelForm) => {
      f.encapsulation = "ip6gre";
      f.source_address = "2001:db8::1";
      f.remote = "2001:db8::2";
    };
    const cases: [keyof TunnelForm, TunnelProblemKey, { min: number; max: number }, string[], string[], ((f: TunnelForm) => void)?][] = [
      ["mtu", "mtuRange", RANGES.mtu, ["67", "16001", "abc", "1e3", "-1"], ["1280", "16000", "1476"]],
      ["parameters_ip_tos", "tosRange", RANGES.parameters_ip_tos, ["100", "x"], ["0", "99"]],
      ["parameters_ip_ttl", "ttlRange", RANGES.parameters_ip_ttl, ["256", "-1"], ["0", "255"]],
      ["parameters_ip_key", "keyRange", RANGES.parameters_ip_key, ["4294967296", "1.5"], ["0", "4294967295"]],
      ["parameters_ipv6_hoplimit", "hoplimitRange", RANGES.parameters_ipv6_hoplimit, ["256"], ["0", "255"], v6],
      ["parameters_erspan_index", "erspanIndexRange", RANGES.parameters_erspan_index, ["64"], ["0", "63"], erspan],
      ["parameters_erspan_hw_id", "erspanHwIdRange", RANGES.parameters_erspan_hw_id, ["64", "1048575"], ["0", "63"], erspan],
      ["ip_arp_cache_timeout", "arpCacheTimeoutRange", RANGES.arp_cache_timeout, ["0", "86401"], ["1", "86400"]],
      ["ipv6_base_reachable_time", "baseReachableTimeRange", RANGES.base_reachable_time, ["0", "86401"], ["1", "86400"]],
      ["ipv6_dup_addr_detect_transmits", "dadTransmitsRange", RANGES.dup_addr_detect_transmits, ["-1", "2147483648", "x"], ["0", "5", "2147483647"]],
    ];
    for (const [field, k, range, bad, good, base] of cases) {
      const form = (value: string) => newForm((f) => {
        base?.(f);
        Object.assign(f, { [field]: value });
      });
      for (const value of bad) {
        assert.deepEqual(tunnelProblem(null, form(value), CAPS15), { key: k, values: { min: range.min, max: range.max } }, `${field}=${value}`);
      }
      for (const value of good) assert.equal(key(null, form(` ${value} `)), null, `${field}=${value}`);
    }
  });

  it("takes adjust-mss as clamp-mss-to-pmtu or 536-65534 and names the keyword", () => {
    for (const [field, k] of [["ip_adjust_mss", "ipAdjustMssInvalid"], ["ipv6_adjust_mss", "ipv6AdjustMssInvalid"]] as const) {
      for (const bad of ["535", "65535", "clamp", "1.5", CUSTOM_UNTYPED]) {
        assert.deepEqual(
          tunnelProblem(null, newForm((f) => (f[field] = bad)), CAPS15),
          { key: k, values: { ...RANGES.adjust_mss }, lists: { keywords: [CLAMP_MSS_TO_PMTU] } },
          `${field}=${bad}`,
        );
      }
      for (const good of ["536", "65534", CLAMP_MSS_TO_PMTU]) assert.equal(key(null, newForm((f) => (f[field] = good))), null);
    }
  });

  it("takes the IPv6 parameter values the lab validators take", () => {
    const v6 = (change: (f: TunnelForm) => void) =>
      newForm((f) => {
        f.encapsulation = "ip6gre";
        f.source_address = "2001:db8::1";
        f.remote = "2001:db8::2";
        change(f);
      });
    for (const good of ["inherit", "fffff", "0xfffff", "99", "089", "0x0fffff"]) {
      assert.equal(key(null, v6((f) => (f.parameters_ipv6_flowlabel = good))), null, good);
    }
    for (const bad of ["0x100000", "100000", "INHERIT", "g", CUSTOM_UNTYPED]) {
      assert.deepEqual(
        tunnelProblem(null, v6((f) => (f.parameters_ipv6_flowlabel = bad)), CAPS15),
        { key: "flowlabelInvalid", values: { ...FLOWLABEL_BOUNDS, keyword: FLOWLABEL_INHERIT } },
        bad,
      );
    }
    for (const good of ["0", "ff", "0xff", "0ff"]) assert.equal(key(null, v6((f) => (f.parameters_ipv6_tclass = good))), null, good);
    for (const bad of ["inherit", "0x100", "100", "g"]) {
      assert.deepEqual(
        tunnelProblem(null, v6((f) => (f.parameters_ipv6_tclass = bad)), CAPS15),
        { key: "tclassInvalid", values: TCLASS_BOUNDS },
        bad,
      );
    }
    for (const good of ["none", "0", "255"]) assert.equal(key(null, v6((f) => (f.parameters_ipv6_encaplimit = good))), null, good);
    for (const bad of ["256", "None", "-1", CUSTOM_UNTYPED]) {
      assert.deepEqual(
        tunnelProblem(null, v6((f) => (f.parameters_ipv6_encaplimit = bad)), CAPS15),
        { key: "encaplimitInvalid", values: { ...RANGES.parameters_ipv6_encaplimit, keyword: "none" } },
        bad,
      );
    }
  });

  it("checks the 6rd prefixes like the lab", () => {
    const sit = (change: (f: TunnelForm) => void) => newForm((f) => {
      f.encapsulation = "sit";
      change(f);
    });
    assert.equal(key(null, sit((f) => (f.sixrd_prefix = "2001:db8::1/32"))), "sixrdPrefixInvalid");
    assert.equal(key(null, sit((f) => (f.sixrd_prefix = "192.0.2.0/24"))), "sixrdPrefixInvalid");
    assert.equal(key(null, sit((f) => (f.sixrd_relay_prefix = "192.0.2.1/24"))), "sixrdRelayPrefixInvalid");
    assert.equal(key(null, sit((f) => (f.sixrd_relay_prefix = "2001:db8::/32"))), "sixrdRelayPrefixInvalid");
    assert.equal(key(null, sit((f) => {
      f.sixrd_prefix = "2001:db8::/32";
      f.sixrd_relay_prefix = "192.0.2.0/24";
    })), null);
  });

  it("requires a key on ERSPAN and on gre from 0.0.0.0", () => {
    assert.deepEqual(
      tunnelProblem(null, newForm((f) => (f.encapsulation = "erspan")), CAPS15),
      { key: "keyRequired", values: { encapsulation: "erspan" } },
    );
    assert.equal(key(null, newForm((f) => (f.source_address = "0.0.0.0"))), "anySourceNeedsKey");
    assert.equal(key(null, newForm((f) => {
      f.encapsulation = "gretap";
      f.source_address = "0.0.0.0";
    })), null);
    const loaded = fullIp6erspan();
    assert.equal(key(loaded, edit(loaded, (f) => (f.parameters_ip_key = ""))), "keyRequired");
  });

  it("takes no-pmtu-discovery only with TTL 0, and ignore-df only with no-pmtu-discovery", () => {
    assert.deepEqual(
      tunnelProblem(null, newForm((f) => (f.parameters_ip_no_pmtu_discovery = true)), CAPS15),
      { key: "noPmtuDiscoveryNeedsTtl", values: { ttl: "0" } },
    );
    assert.equal(key(null, newForm((f) => {
      f.parameters_ip_no_pmtu_discovery = true;
      f.parameters_ip_ttl = "64";
    })), "noPmtuDiscoveryNeedsTtl");
    assert.equal(key(null, newForm((f) => {
      f.parameters_ip_no_pmtu_discovery = true;
      f.parameters_ip_ttl = "0";
    })), null);
    const tap = (change: (f: TunnelForm) => void) => newForm((f) => {
      f.encapsulation = "gretap";
      change(f);
    });
    assert.equal(key(null, tap((f) => (f.parameters_ip_ignore_df = true))), "ignoreDfNeedsNoPmtuDiscovery");
    assert.equal(key(null, tap((f) => {
      f.parameters_ip_ignore_df = true;
      f.parameters_ip_no_pmtu_discovery = true;
      f.parameters_ip_ttl = "0";
    })), null);
    // Clearing the TTL of a stored no-pmtu-discovery tunnel is refused.
    const loaded = fullGretap();
    assert.equal(key(loaded, edit(loaded, (f) => (f.parameters_ip_ttl = ""))), "noPmtuDiscoveryNeedsTtl");
    assert.equal(key(loaded, edit(loaded, (f) => (f.parameters_ip_no_pmtu_discovery = false))), "ignoreDfNeedsNoPmtuDiscovery");
  });

  it("checks the ERSPAN version rules with the served default", () => {
    const erspan = (change: (f: TunnelForm) => void) => newForm((f) => {
      f.encapsulation = "erspan";
      f.parameters_ip_key = "1";
      change(f);
    });
    assert.equal(key(null, erspan(() => {})), null);
    assert.equal(key(null, erspan((f) => (f.parameters_erspan_index = "63"))), null);
    // Version 1 (the default) takes no hw-id or direction.
    assert.equal(key(null, erspan((f) => (f.parameters_erspan_hw_id = "1"))), "erspanVersion1Fields");
    assert.equal(key(null, erspan((f) => {
      f.parameters_erspan_version = "1";
      f.parameters_erspan_direction = "ingress";
    })), "erspanVersion1Fields");
    // Version 2 requires a direction.
    assert.equal(key(null, erspan((f) => (f.parameters_erspan_version = "2"))), "erspanVersion2NeedsDirection");
    assert.equal(key(null, erspan((f) => {
      f.parameters_erspan_version = "2";
      f.parameters_erspan_direction = "egress";
      f.parameters_erspan_hw_id = "63";
    })), null);
  });

  it("checks added addresses like the lab, the IPv6 network rule by version", () => {
    for (const bad of ["192.0.2.0/24", "192.0.2.5", "192.0.2.5/33"]) {
      for (const c of [CAPS14, CAPS15]) assert.equal(key(null, newForm((f) => (f.addresses = [bad])), {}, c), "addressInvalid", bad);
    }
    assert.equal(key(null, newForm((f) => (f.addresses = ["2001:db8:5::/64"])), {}, CAPS14), "addressInvalid");
    assert.equal(key(null, newForm((f) => (f.addresses = ["2001:db8:5::/64"])), {}, CAPS15), null);
    for (const c of [CAPS14, CAPS15]) assert.equal(key(null, newForm((f) => (f.addresses = ["2001:db8:5::/127"])), {}, c), null);
    for (const bad of ["2001:db8::/48", "2001:db8:6::1/64"]) {
      assert.equal(key(null, newForm((f) => (f.ipv6_address_eui64 = [bad]))), "eui64Invalid", bad);
    }
    // A stored value the device holds does not block an unrelated edit.
    const loaded = bare({ ipv6_address_eui64: ["2001:db8:6::1/64"] });
    assert.equal(key(loaded, edit(loaded, (f) => (f.description = "edited")), {}, CAPS14), null);
  });

  it("keeps an MTU below 1280 only with IPv6 off", () => {
    const low = String(IPV6_MIN_MTU - 1);
    assert.deepEqual(tunnelProblem(null, newForm((f) => (f.mtu = low)), CAPS15), {
      key: "mtuNeedsIpv6Off",
      values: { min: IPV6_MIN_MTU },
    });
    const off = (change: (f: TunnelForm) => void = () => {}) =>
      newForm((f) => {
        f.mtu = low;
        f.ipv6_address_no_default_link_local = true;
        change(f);
      });
    assert.equal(key(null, off()), null);
    assert.equal(key(null, off((f) => (f.addresses = ["2001:db8::5/64"]))), "mtuNeedsIpv6Off");
    assert.equal(key(null, off((f) => (f.ipv6_address_eui64 = ["2001:db8::/64"]))), "mtuNeedsIpv6Off");
    assert.equal(key(null, off((f) => (f.ipv6_address_autoconf = true))), "mtuNeedsIpv6Off");
    assert.equal(key(null, off((f) => (f.addresses = ["192.0.2.5/24"]))), null);
    const loaded = bare({ mtu: low, ipv6_address_no_default_link_local: true });
    assert.equal(key(loaded, edit(loaded, (f) => (f.description = "x"))), null);
    assert.equal(key(loaded, edit(loaded, (f) => (f.ipv6_address_no_default_link_local = false))), "mtuNeedsIpv6Off");
  });

  it("rejects mirror with redirect and mirror to itself", () => {
    assert.equal(key(null, newForm((f) => {
      f.mirror_ingress = "eth0";
      f.redirect = "eth1";
    })), "mirrorWithRedirect");
    assert.equal(key(null, newForm((f) => {
      f.name = "tun4";
      f.mirror_ingress = " tun4 ";
    })), "mirrorSelf");
    const loaded = bare();
    assert.equal(key(loaded, edit(loaded, (f) => (f.mirror_egress = "tun0"))), "mirrorSelf");
    assert.equal(key(loaded, edit(loaded, (f) => (f.mirror_egress = "tun1"))), null);
  });

  describe("two tunnels on the same endpoints", () => {
    const other = (over: Partial<TunnelInterface>) => bare({ name: "tun9", ...over });
    const at = (form: TunnelForm, theirs: TunnelInterface) =>
      tunnelProblem(null, { ...form, name: "tun5" }, CAPS15, { others: [theirs] });

    it("refuses the GRE-family cases the lab refuses, naming the other tunnel", () => {
      // Same source and remote, no key.
      assert.deepEqual(at(newForm(), other({})), { key: "endpointsInUse", values: { name: "tun9" } });
      // Same source and key, different remote.
      assert.equal(at(newForm((f) => {
        f.parameters_ip_key = "5";
        f.remote = "203.0.113.7";
      }), other({ parameters_ip_key: "5" }))?.key, "endpointsInUse");
      // gre without a key beside gre with one, same source and remote.
      assert.equal(at(newForm(), other({ parameters_ip_key: "5" }))?.key, "endpointsInUse");
      // Two source-interface-only tunnels with the same key.
      const ifOnly = (f: TunnelForm) => {
        f.source_address = "";
        f.source_interface = "eth0";
        f.parameters_ip_key = "5";
      };
      assert.equal(at(newForm(ifOnly), other({ source_address: null, source_interface: "eth1", parameters_ip_key: "5" }))?.key, "endpointsInUse");
      // gre and gretap on the same endpoints.
      assert.equal(at(newForm((f) => (f.encapsulation = "gretap")), other({}))?.key, "endpointsInUse");
      // An IPv6 spelling is the same address.
      const v6 = (f: TunnelForm) => {
        f.encapsulation = "ip6gre";
        f.source_address = "2001:DB8::1";
        f.remote = "2001:db8::2";
      };
      assert.equal(at(newForm(v6), other({ encapsulation: "ip6gre", source_address: "2001:db8::1", remote: "2001:db8:0::2" }))?.key, "endpointsInUse");
    });

    it("lets the GRE-family cases the lab commits through", () => {
      // Different keys.
      assert.equal(at(newForm((f) => (f.parameters_ip_key = "5")), other({ parameters_ip_key: "6" })), null);
      // Different remotes without keys.
      assert.equal(at(newForm((f) => (f.remote = "203.0.113.7")), other({})), null);
      // A GRE-family tunnel and another kind.
      assert.equal(at(newForm(), other({ encapsulation: "ipip" })), null);
    });

    it("refuses the other kinds only on the same kernel link kind and every endpoint", () => {
      const kind = (ours: string, theirs: string, change: (f: TunnelForm) => void = () => {}, over: Partial<TunnelInterface> = {}) =>
        at(newForm((f) => {
          f.encapsulation = ours;
          if (ours.startsWith("ip6") || ours === "ipip6") {
            f.source_address = "2001:db8::1";
            f.remote = "2001:db8::2";
          }
          if (ours.includes("erspan")) f.parameters_ip_key = "5";
          change(f);
        }), other({
          encapsulation: theirs,
          ...(theirs.startsWith("ip6") || theirs === "ipip6" ? { source_address: "2001:db8::1", remote: "2001:db8::2" } : {}),
          ...(theirs.includes("erspan") ? { parameters_ip_key: "5" } : {}),
          ...over,
        }))?.key ?? null;
      for (const [ours, theirs] of [["ipip", "ipip"], ["sit", "sit"], ["ip6ip6", "ipip6"], ["ip6gre", "ip6gre"],
        ["ip6gretap", "ip6gretap"], ["erspan", "erspan"], ["ip6erspan", "ip6erspan"]]) {
        assert.equal(kind(ours, theirs), "endpointsInUse", `${ours}/${theirs}`);
      }
      for (const [ours, theirs] of [["ipip", "sit"], ["ip6gre", "ip6gretap"], ["erspan", "gre"]]) {
        assert.equal(kind(ours, theirs), null, `${ours}/${theirs}`);
      }
      assert.equal(kind("ip6gre", "ip6gre", (f) => (f.parameters_ip_key = "1"), { parameters_ip_key: "2" }), null);
      assert.equal(kind("ipip", "ipip", (f) => (f.remote = "203.0.113.7")), null);
    });

    it("does not let a stored collision block an unrelated edit, and checks a changed endpoint", () => {
      const ours = bare();
      const theirs = other({});
      assert.equal(tunnelProblem(ours, edit(ours, (f) => (f.description = "x")), CAPS15, { others: [theirs] }), null);
      const moved = bare({ remote: "203.0.113.7" });
      assert.equal(
        tunnelProblem(moved, edit(moved, (f) => (f.remote = "203.0.113.1")), CAPS15, { others: [theirs] })?.key,
        "endpointsInUse",
      );
      // The tunnel itself is never the other one.
      assert.equal(tunnelProblem(ours, edit(ours, (f) => (f.remote = "203.0.113.1 ")), CAPS15, { others: [ours] }), null);
    });
  });

  it("returns every keyed problem, each with a message in both locales or the label of its range", () => {
    const keyed = new Set<TunnelProblemKey>([
      "capabilitiesMissing", "nameRequired", "namePattern", "nameExists", "encapsulationRequired", "sourceRequired", "sourceAddressRequired",
      "sourceAddressInvalid", "remoteRequired", "remoteInvalid", "endpointsInUse", "descriptionQuote", "descriptionTooLong",
      "descriptionMultiline", "mtuRange",
      "addressInvalid", "eui64Invalid", "mtuNeedsIpv6Off", "tosRange", "ttlRange", "keyRange", "keyRequired",
      "anySourceNeedsKey", "noPmtuDiscoveryNeedsTtl", "ignoreDfNeedsNoPmtuDiscovery", "encaplimitInvalid",
      "hoplimitRange", "flowlabelInvalid", "tclassInvalid", "erspanIndexRange", "erspanHwIdRange",
      "erspanVersion1Fields", "erspanVersion2NeedsDirection", "sixrdPrefixInvalid", "sixrdRelayPrefixInvalid",
      "ipAdjustMssInvalid", "arpCacheTimeoutRange", "ipv6AdjustMssInvalid", "baseReachableTimeRange", "dadTransmitsRange",
      "mirrorSelf", "mirrorWithRedirect",
    ]);
    const modal = readFileSync(new URL("../../components/interfaces/TunnelModal.tsx", import.meta.url), "utf8");
    const read = (locale: string, name: string) =>
      JSON.parse(readFileSync(new URL(`../../../messages/${locale}/${name}`, import.meta.url), "utf8"));
    const ranged = rangeLabelKeys(modal);
    for (const k of keyed) {
      // Every key has its tab.
      assert.match(modal, new RegExp(`\\n  ${k}: "`), k);
    }
    for (const locale of ["en", "zh-CN"]) {
      const catalog = read(locale, "tunnel.json");
      for (const k of keyed) {
        // An empty name renders the shared common message.
        if (k === "nameRequired") assert.equal(typeof read(locale, "common.json").interfaceNameRequired, "string");
        else if (k === "capabilitiesMissing") assert.equal(typeof read(locale, "common.json")[k], "string", `${locale} ${k}`);
        else if (isDescriptionProblem(k) || isMirrorProblem(k)) assert.equal(typeof read(locale, "common.json")[k], "string", `${locale} ${k}`);
        else if (SHARED_KEYS.includes(k)) assert.equal(typeof read(locale, "ethernet.json").errors[k], "string", `${locale} ${k}`);
        else if (ranged.has(k)) assert.equal(catalog.modal.errors[k], undefined, `${locale} ${k}`);
        else assert.equal(typeof catalog.modal.errors[k], "string", `${locale} ${k}`);
      }
      for (const [k, placeholders] of [
        ["encaplimitInvalid", ["{min}", "{max}", "{keyword}"]],
        ["flowlabelInvalid", ["{min}", "{max}", "{keyword}"]],
        ["tclassInvalid", ["{min}", "{max}"]],
      ] as const) {
        for (const p of placeholders) assert.ok(catalog.modal.errors[k].includes(p), `${locale} ${k} ${p}`);
      }
      assert.ok(catalog.modal.errors.endpointsInUse.includes("{name}"), locale);
    }
  });

  it("keeps both catalogs on the same keys in the same order", () => {
    const keys = (value: unknown, prefix = ""): string[] =>
      typeof value === "object" && value !== null
        ? Object.entries(value).flatMap(([k, v]) => keys(v, `${prefix}${k}.`))
        : [prefix];
    const read = (locale: string) =>
      JSON.parse(readFileSync(new URL(`../../../messages/${locale}/tunnel.json`, import.meta.url), "utf8"));
    assert.deepEqual(keys(read("zh-CN")), keys(read("en")));
  });

  it("reads only catalog keys that exist", () => {
    const en = JSON.parse(readFileSync(new URL("../../../messages/en/tunnel.json", import.meta.url), "utf8"));
    const has = (path: string) => path.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], en) !== undefined;
    for (const file of ["TunnelModal.tsx"]) {
      const source = readFileSync(new URL(`../../components/interfaces/${file}`, import.meta.url), "utf8");
      const used = [...source.matchAll(/\bt(?:\.rich)?\("([a-zA-Z0-9.]+)"/g)].map((m) => m[1]);
      assert.ok(used.length > 0, file);
      for (const k of used) assert.ok(has(k), `${file} ${k}`);
    }
  });

  it("refuses every save while the capabilities are missing", () => {
    assert.deepEqual(tunnelProblem(null, newForm(), null), { key: "capabilitiesMissing" });
    assert.equal(key(bare(), tunnelForm(bare()), {}, null), "capabilitiesMissing");
  });

  it("follows the served bounds", () => {
    const served = { ...CAPS15, ranges: { ...RANGES, mtu: { min: 1400, max: 1401 }, adjust_mss: { min: 600, max: 700 } }, values: { ...CAPS15.values, adjust_mss_keywords: ["other"] } };
    const at = (value: string) => tunnelProblem(null, newForm((f) => (f.mtu = value)), served);
    for (const value of ["1400", "1401"]) assert.equal(at(value), null, value);
    for (const value of ["1399", "1402"]) assert.deepEqual(at(value), { key: "mtuRange", values: { min: 1400, max: 1401 } }, value);
    const mss = (value: string) => tunnelProblem(null, newForm((f) => (f.ip_adjust_mss = value)), served);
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

describe("service", () => {
  function stub() {
    const sent: [string, TunnelBatchOperation[]][] = [];
    const service = Object.create(tunnelService) as typeof tunnelService;
    service.batchConfigure = async (name: string, operations: TunnelBatchOperation[]) => {
      sent.push([name, operations]);
      return { success: true };
    };
    return { service, sent };
  }

  it("sends the exact normalized diff", async () => {
    const { service, sent } = stub();
    const loaded = bare({ addresses: ["192.0.2.5/24"] });
    await service.updateInterface(loaded, tunnelForm(loaded));
    await service.updateInterface(
      loaded,
      edit(loaded, (f) => {
        f.description = "  uplink ";
        f.addresses = [" 192.0.2.5/24 ", " 192.0.2.6/24"];
        f.ip_arp_cache_timeout = " ";
      }),
    );
    await service.createInterface(newForm((f) => {
      f.name = " tun3 ";
      f.remote = "";
    }));
    await service.deleteInterface("tun0");
    assert.deepEqual(sent, [
      ["tun0", []],
      [
        "tun0",
        [
          { op: "set_interface_description", value: "uplink" },
          { op: "set_interface_address", value: "192.0.2.6/24" },
        ],
      ],
      ["tun3", [{ op: "set_encapsulation", value: "gre" }, { op: "set_source_address", value: "192.0.2.1" }]],
      ["tun0", [{ op: "delete_interface" }]],
    ]);
  });

  it("deletes the tunnel with a name-only op", () => {
    assert.deepEqual(tunnelDeleteOps(), [{ op: "delete_interface" }]);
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
      assert.deepEqual(await tunnelService.batchConfigure("tun0", []), { success: true });
      assert.deepEqual(posts, []);
    });
  });

  it("posts once with the interface field and returns the result, with no refresh after it", async () => {
    await withPost({ success: true }, async (posts) => {
      assert.deepEqual(await tunnelService.batchConfigure("tun0", [{ op: "set_interface_disable" }]), { success: true });
      assert.deepEqual(posts, [["/vyos/tunnel/batch", { interface: "tun0", operations: [{ op: "set_interface_disable" }] }]]);
    });
  });

  it("throws the device error on a rejected commit", async () => {
    await withPost({ success: false, error: "Commit failed" }, async () => {
      await assert.rejects(tunnelService.batchConfigure("tun0", [{ op: "delete_interface" }]), (err: unknown) => {
        assert.deepEqual(err, { message: "Commit failed", status: 200, details: { detail: "Commit failed" } });
        assert.equal(caughtMessage(err, "fallback"), "Commit failed");
        return true;
      });
    });
  });
});

describe("TunnelModal source", () => {
  const modal = readFileSync(new URL("../../components/interfaces/TunnelModal.tsx", import.meta.url), "utf8");

  it("renders both adjust-mss leaves with the shared field and keeps no mode helper of its own", () => {
    assert.equal(modal.match(/<AdjustMssField\b/g)?.length, 2);
    assert.equal(modal.split("range={ranges?.adjust_mss}").length, 3);
    assert.equal(modal.split("keywords={capabilities?.values.adjust_mss_keywords}").length, 3);
    assert.doesNotMatch(modal, /getMssMode|mssMode|MssCustom|IsCustom|clamp-mss-to-pmtu/);
  });

  it("checks and saves the form with the add-box text merged in", () => {
    assert.match(modal, /const saved = withDrafts\(form, drafts\);/);
    assert.match(modal, /tunnelProblem\(original, saved, capabilities/);
    assert.match(modal, /tunnelService\.updateInterface\(original, saved\)/);
    assert.match(modal, /tunnelService\.createInterface\(saved\)/);
  });

  it("uses text inputs for numbers and lists no CLI value of its own", () => {
    assert.doesNotMatch(modal, /type="number"/);
    assert.doesNotMatch(modal, /<SelectItem value="[a-z0-9]/);
    assert.match(modal, /tunnelValues\(capabilities, "encapsulation"\)/);
  });
});
