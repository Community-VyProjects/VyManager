import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  NO_DRAFTS,
  vtiCreateOps,
  vtiDefault,
  vtiDeleteOps,
  vtiForm,
  vtiProblem,
  vtiUpdateOps,
  vtiValues,
  withDrafts,
  type VtiForm,
  type VtiProblemKey,
  type VtiSaveContext,
} from "./vti-save-ops";
import { DESCRIPTION_MAX_BYTES, isDescriptionProblem } from "../validators/description";
import { isMirrorProblem } from "../mirror-redirect";
import { CUSTOM_UNTYPED } from "../keyword-value-mode";
import { vtiService, type VtiBatchOperation, type VtiCapabilities, type VtiInterface, type VtiRanges } from "./vti";
import { apiClient } from "./client";
import { caughtMessage } from "../api-error";
import { CLAMP_MSS_TO_PMTU } from "../validators/adjust-mss";
import { IPV6_MIN_MTU } from "../validators/ipv6-min-mtu";
import { firstFreeName } from "../free-name";
import { rangeLabelKeys } from "@/lib/test-source";

/** The messages of the `ethernet` catalog every interface type with served bounds shares. */
const SHARED_KEYS: readonly string[] = ["ipAdjustMssInvalid", "ipv6AdjustMssInvalid"];

/** As the backend serves them. */
const RANGES: VtiRanges = {
  mtu: { min: 68, max: 16000 },
  adjust_mss: { min: 536, max: 65534 },
  arp_cache_timeout: { min: 1, max: 86400 },
  base_reachable_time: { min: 1, max: 86400 },
  dup_addr_detect_transmits: { min: 0, max: 2147483647 },
};

/** Capabilities as the 1.4.3 and the 1.5 rolling lab serve them. */
function caps(v15: boolean): VtiCapabilities {
  const f = (supported: boolean) => ({ supported, description: "" });
  return {
    version: v15 ? "2026.09.23-0027-rolling" : "1.4.3",
    features: { address: f(true), address_ipv6_network: f(v15), mirror: f(true), redirect: f(true) },
    values: { source_validation: ["strict", "loose", "disable"], ipv6_accept_dad: ["0", "1", "2"], adjust_mss_keywords: [CLAMP_MSS_TO_PMTU] },
    defaults: { mtu: "1500" },
    ranges: RANGES,
  };
}
const CAPS14 = caps(false);
const CAPS15 = caps(true);

/** A loaded interface with no leaf (a bare `interfaces vti vti0` commits on both labs). */
function bare(over: Partial<VtiInterface> = {}): VtiInterface {
  return {
    name: "vti0",
    type: "vti",
    addresses: [],
    description: null,
    mtu: null,
    disable: false,
    vrf: null,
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
    ...over,
  };
}

/** Every optional leaf filled; mirror rather than redirect (the lab rejects both). */
function full(): VtiInterface {
  return bare({
    addresses: ["192.0.2.5/24", "2001:db8::5/64"],
    description: "ipsec",
    mtu: "9000",
    disable: true,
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
  });
}

function edit(loaded: VtiInterface | null, change: (f: VtiForm) => void): VtiForm {
  const f = vtiForm(loaded);
  change(f);
  return f;
}

const newForm = (change: (f: VtiForm) => void = () => {}) => edit(null, change);
const names = (ops: VtiBatchOperation[]) => ops.map((o) => o.op);

describe("vtiForm", () => {
  it("defaults the name to the next free vtiN", () => {
    assert.equal(firstFreeName("vti", []), "vti0");
    assert.equal(firstFreeName("vti", ["vti0", "vti2"]), "vti1");
    assert.equal(vtiForm(null, ["vti0"]).name, "vti1");
  });

  it("reads every loaded leaf", () => {
    const f = vtiForm(full());
    assert.deepEqual(f.addresses, ["192.0.2.5/24", "2001:db8::5/64"]);
    assert.deepEqual(f.ipv6_address_eui64, ["2001:db8:6::/64"]);
    assert.equal(f.ip_proxy_arp_pvlan, true);
    assert.equal(f.mirror_egress, "eth1");
  });
});

describe("capabilities", () => {
  it("reads value lists and defaults only from capabilities", () => {
    assert.deepEqual(vtiValues(CAPS14, "source_validation"), ["strict", "loose", "disable"]);
    assert.deepEqual(vtiValues(null, "ipv6_accept_dad"), []);
    assert.deepEqual(vtiValues({ ...CAPS14, values: undefined } as unknown as VtiCapabilities, "source_validation"), []);
    assert.equal(vtiDefault(CAPS15, "mtu"), "1500");
    assert.equal(vtiDefault(null, "mtu"), "");
  });
});

describe("vtiCreateOps", () => {
  it("creates the bare interface from a name alone", () => {
    assert.deepEqual(vtiCreateOps(newForm((f) => (f.name = " vti3 "))), [{ op: "set_interface" }]);
  });

  it("sends the filled leaves, trimmed and de-duplicated, without set_interface", () => {
    const form = newForm((f) => {
      f.name = "vti3";
      f.description = "  core ";
      f.addresses = [" 192.0.2.5/24 ", "192.0.2.5/24", " ", "2001:DB8::5/64", "2001:db8:0::5/64"];
      f.disable = true;
    });
    assert.deepEqual(vtiCreateOps(form), [
      { op: "set_interface_description", value: "core" },
      { op: "set_interface_address", value: "192.0.2.5/24" },
      { op: "set_interface_address", value: "2001:DB8::5/64" },
      { op: "set_interface_disable" },
    ]);
  });
});

describe("vtiUpdateOps", () => {
  it("emits nothing for an untouched form", () => {
    assert.deepEqual(vtiUpdateOps(full(), vtiForm(full())), []);
    assert.deepEqual(vtiUpdateOps(bare(), vtiForm(bare())), []);
    assert.deepEqual(vtiUpdateOps(bare({ mirror_configured: true }), vtiForm(bare({ mirror_configured: true }))), []);
  });

  it("diffs multi leaves by value and never re-sets kept values", () => {
    const loaded = bare({ addresses: ["192.0.2.5/24", "192.0.2.6/24"], ipv6_address_eui64: ["2001:db8::/64"] });
    const form = edit(loaded, (f) => {
      f.addresses = ["192.0.2.6/24", "192.0.2.7/24"];
      f.ipv6_address_eui64 = ["2001:db8:1::/64"];
    });
    assert.deepEqual(vtiUpdateOps(loaded, form), [
      { op: "delete_interface_address", value: "192.0.2.5/24" },
      { op: "set_interface_address", value: "192.0.2.7/24" },
      { op: "delete_ipv6_address_eui64", value: "2001:db8::/64" },
      { op: "set_ipv6_address_eui64", value: "2001:db8:1::/64" },
    ]);
  });

  it("deletes the one of two stored spellings that was taken off, and neither on an untouched save", () => {
    const loaded = bare({ addresses: ["2001:DB8::5/64", "2001:db8::5/64"] });
    assert.deepEqual(vtiUpdateOps(loaded, edit(loaded, () => {})), []);
    assert.deepEqual(vtiUpdateOps(loaded, edit(loaded, (f) => { f.addresses = ["2001:db8::5/64"]; })), [
      { op: "delete_interface_address", value: "2001:DB8::5/64" },
    ]);
  });

  it("treats another spelling of a stored IPv6 value as the same value", () => {
    const loaded = bare({ addresses: ["2001:db8::5/64"], ipv6_address_eui64: ["2001:db8:6::/64"] });
    const form = edit(loaded, (f) => {
      f.addresses = ["2001:DB8:0::5/64"];
      f.ipv6_address_eui64 = ["2001:DB8:6:0::/64"];
    });
    assert.deepEqual(vtiUpdateOps(loaded, form), []);
    assert.equal(vtiProblem(loaded, form, CAPS14), null);
  });

  it("removes an emptied list with its node delete", () => {
    const loaded = bare({ addresses: ["192.0.2.5/24", "2001:db8::5/64"], ipv6_address_eui64: ["2001:db8::/64"] });
    const form = edit(loaded, (f) => {
      f.addresses = [];
      f.ipv6_address_eui64 = [];
    });
    assert.deepEqual(vtiUpdateOps(loaded, form), [
      { op: "delete_interface_addresses" },
      { op: "delete_ipv6_address_eui64_all" },
    ]);
  });

  it("deletes one value while others stay", () => {
    const loaded = bare({ addresses: ["192.0.2.5/24", "2001:db8::5/64"], ipv6_address_eui64: ["2001:db8::/64", "2001:db8:1::/64"] });
    const form = edit(loaded, (f) => {
      f.addresses = ["2001:db8::5/64"];
      f.ipv6_address_eui64 = ["2001:db8::/64"];
    });
    assert.deepEqual(vtiUpdateOps(loaded, form), [
      { op: "delete_interface_address", value: "192.0.2.5/24" },
      { op: "delete_ipv6_address_eui64", value: "2001:db8:1::/64" },
    ]);
  });

  it("sets a changed leaf without deleting it first, deletes a cleared one", () => {
    const loaded = bare({ mtu: "1500", vrf: "blue", ip_source_validation: "loose", description: "x" });
    const form = edit(loaded, (f) => {
      f.mtu = "9000";
      f.vrf = "";
      f.ip_source_validation = "";
      f.description = " ";
    });
    assert.deepEqual(vtiUpdateOps(loaded, form), [
      { op: "delete_interface_description" },
      { op: "set_interface_mtu", value: "9000" },
      { op: "delete_interface_vrf" },
      { op: "delete_ip_source_validation" },
    ]);
  });

  it("deletes the whole mirror node when it ends empty", () => {
    const loaded = bare({ mirror_configured: true, mirror_ingress: "eth0", mirror_egress: "eth1" });
    const form = edit(loaded, (f) => {
      f.mirror_ingress = "";
      f.mirror_egress = "";
    });
    assert.deepEqual(vtiUpdateOps(loaded, form), [{ op: "delete_mirror" }]);
  });

  it("removes a bare mirror node before setting redirect", () => {
    const loaded = bare({ mirror_configured: true });
    const form = edit(loaded, (f) => (f.redirect = "eth2"));
    assert.equal(vtiProblem(loaded, form, CAPS14), null);
    assert.deepEqual(vtiUpdateOps(loaded, form), [{ op: "delete_mirror" }, { op: "set_redirect", value: "eth2" }]);
  });

  it("leaves a bare mirror node alone on an unrelated edit", () => {
    const loaded = bare({ mirror_configured: true });
    assert.deepEqual(vtiUpdateOps(loaded, edit(loaded, (f) => (f.description = "x"))), [
      { op: "set_interface_description", value: "x" },
    ]);
  });

  it("deletes one mirror leaf while the other stays", () => {
    const loaded = bare({ mirror_configured: true, mirror_ingress: "eth0", mirror_egress: "eth1" });
    assert.deepEqual(vtiUpdateOps(loaded, edit(loaded, (f) => (f.mirror_egress = ""))), [
      { op: "delete_mirror_egress" },
    ]);
    assert.deepEqual(vtiUpdateOps(loaded, edit(loaded, (f) => (f.mirror_ingress = ""))), [
      { op: "delete_mirror_ingress" },
    ]);
  });

  it("clears every optional leaf of a full interface", () => {
    const loaded = full();
    const form = edit(loaded, (f) => Object.assign(f, vtiForm(null), { name: "vti0" }));
    assert.deepEqual(vtiUpdateOps(loaded, form), [
      { op: "delete_interface_description" },
      { op: "delete_interface_addresses" },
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
      { op: "delete_ipv6_address_eui64_all" },
      { op: "delete_ipv6_address_no_default_link_local" },
      { op: "delete_mirror" },
    ]);
  });

  it("swaps mirror for redirect in one batch", () => {
    const loaded = full();
    const form = edit(loaded, (f) => {
      f.mirror_ingress = "";
      f.mirror_egress = "";
      f.redirect = "eth4";
    });
    assert.equal(vtiProblem(loaded, form, CAPS15), null);
    assert.deepEqual(vtiUpdateOps(loaded, form), [{ op: "delete_mirror" }, { op: "set_redirect", value: "eth4" }]);
  });
});

describe("withDrafts", () => {
  it("adds text typed but not added, trimmed, once", () => {
    const f = withDrafts(newForm(), { addresses: " 192.0.2.9/24 ", ipv6_address_eui64: "" });
    assert.deepEqual(f.addresses, ["192.0.2.9/24"]);
    assert.deepEqual(vtiCreateOps(f), [{ op: "set_interface_address", value: "192.0.2.9/24" }]);
    assert.deepEqual(withDrafts(newForm(), NO_DRAFTS).addresses, []);
    const loaded = bare({ ipv6_address_eui64: ["2001:db8::/64"] });
    assert.deepEqual(withDrafts(vtiForm(loaded), { addresses: "", ipv6_address_eui64: "2001:db8::/64" }).ipv6_address_eui64, [
      "2001:db8::/64",
    ]);
    // Another spelling of a listed value is the same value to the save (valueKey), so it is not added.
    const v6 = { ...vtiForm(loaded), addresses: ["2001:db8::1/64"] };
    assert.deepEqual(withDrafts(v6, { addresses: "2001:DB8:0::1/64", ipv6_address_eui64: "2001:DB8:0::/64" }), v6);
  });
});

describe("vtiProblem", () => {
  const key = (
    original: VtiInterface | null,
    form: VtiForm,
    ctx: VtiSaveContext = {},
    c: VtiCapabilities | null = CAPS15,
  ): VtiProblemKey | null => vtiProblem(original, form, c, ctx)?.key ?? null;

  it("checks the name on create only", () => {
    assert.equal(key(null, newForm((f) => (f.name = " "))), "nameRequired");
    for (const bad of ["vti", "vtiA", "tun0", "vti0.1", "VTI0"]) assert.equal(key(null, newForm((f) => (f.name = bad))), "namePattern", bad);
    assert.deepEqual(vtiProblem(null, newForm((f) => (f.name = " vti0 ")), CAPS15, { others: [bare()] }), {
      key: "nameExists",
      values: { name: "vti0" },
    });
    assert.equal(key(null, newForm((f) => (f.name = "vti1")), { others: [bare()] }), null);
    assert.equal(key(bare(), vtiForm(bare()), { others: [] }), null);
  });

  it("counts the description in UTF-8 bytes", () => {
    const tooLong = { key: "descriptionTooLong", values: { max: DESCRIPTION_MAX_BYTES } };
    assert.equal(key(null, newForm((f) => (f.description = ` ${"x".repeat(255)} `))), null);
    assert.deepEqual(vtiProblem(null, newForm((f) => (f.description = "x".repeat(256))), CAPS15), tooLong);
    assert.equal(key(null, newForm((f) => (f.description = "中".repeat(85)))), null);
    assert.deepEqual(vtiProblem(null, newForm((f) => (f.description = "中".repeat(86))), CAPS15), tooLong);
    assert.deepEqual(vtiProblem(null, newForm((f) => (f.description = "it's")), CAPS15), {
      key: "descriptionQuote",
      values: { character: "'" },
    });
    assert.deepEqual(vtiProblem(null, newForm((f) => (f.description = "a\nb")), CAPS15), {
      key: "descriptionMultiline",
      values: {},
    });
  });

  it("checks every range with {min}/{max} and digits only", () => {
    const cases: [keyof VtiForm, VtiProblemKey, { min: number; max: number }, string[], string[]][] = [
      ["mtu", "mtuRange", RANGES.mtu, ["67", "16001", "abc", "1e3", "-1"], ["1280", "16000", "1500"]],
      ["ip_arp_cache_timeout", "arpCacheTimeoutRange", RANGES.arp_cache_timeout, ["0", "86401"], ["1", "86400"]],
      ["ipv6_base_reachable_time", "baseReachableTimeRange", RANGES.base_reachable_time, ["0", "86401"], ["1", "86400"]],
      ["ipv6_dup_addr_detect_transmits", "dadTransmitsRange", RANGES.dup_addr_detect_transmits, ["-1", "2147483648", "x"], ["0", "5", "2147483647"]],
    ];
    for (const [field, k, range, bad, good] of cases) {
      for (const value of bad) {
        assert.deepEqual(
          vtiProblem(null, newForm((f) => Object.assign(f, { [field]: value })), CAPS15),
          { key: k, values: { min: range.min, max: range.max } },
          `${field}=${value}`,
        );
      }
      for (const value of good) {
        assert.equal(key(null, newForm((f) => Object.assign(f, { [field]: ` ${value} ` }))), null, `${field}=${value}`);
      }
    }
  });

  it("takes adjust-mss as clamp-mss-to-pmtu or 536-65534 and names the keyword", () => {
    for (const [field, k] of [["ip_adjust_mss", "ipAdjustMssInvalid"], ["ipv6_adjust_mss", "ipv6AdjustMssInvalid"]] as const) {
      for (const bad of ["535", "65535", "clamp", "1.5", CUSTOM_UNTYPED]) {
        assert.deepEqual(
          vtiProblem(null, newForm((f) => (f[field] = bad)), CAPS15),
          { key: k, values: { ...RANGES.adjust_mss }, lists: { keywords: [CLAMP_MSS_TO_PMTU] } },
          `${field}=${bad}`,
        );
      }
      for (const good of ["536", "65534", CLAMP_MSS_TO_PMTU]) {
        assert.equal(key(null, newForm((f) => (f[field] = good))), null, `${field}=${good}`);
      }
    }
  });

  it("rejects bad numeric text instead of deleting the leaf", () => {
    const loaded = bare({ mtu: "1500" });
    assert.equal(key(loaded, edit(loaded, (f) => (f.mtu = "64e"))), "mtuRange");
  });

  it("checks added addresses like the lab", () => {
    for (const bad of ["192.0.2.0/24", "192.0.2.5", "dhcp", "192.0.2.5/33", "x/24"]) {
      for (const c of [CAPS14, CAPS15]) assert.equal(key(null, newForm((f) => (f.addresses = [bad])), {}, c), "addressInvalid", bad);
    }
    for (const good of ["192.0.2.5/24", "2001:db8::5/64", "192.0.2.0/31", "192.0.2.5/32"]) {
      for (const c of [CAPS14, CAPS15]) assert.equal(key(null, newForm((f) => (f.addresses = [good])), {}, c), null, good);
    }
  });

  it("refuses an IPv6 network address below /127 on 1.4 only", () => {
    const at = (value: string, c: VtiCapabilities) => key(null, newForm((f) => (f.addresses = [value])), {}, c);
    assert.deepEqual(vtiProblem(null, newForm((f) => (f.addresses = ["2001:db8:5::/64"])), CAPS14), {
      key: "addressInvalid",
      values: { value: "2001:db8:5::/64" },
    });
    assert.equal(at("2001:db8:5::/64", CAPS15), null);
    for (const c of [CAPS14, CAPS15]) {
      assert.equal(at("2001:db8:5::/127", c), null);
      assert.equal(at("2001:db8:5::/128", c), null);
    }
  });

  it("accepts only an IPv6 /64 with no host bits as an added EUI-64 prefix", () => {
    for (const bad of ["2001:db8::/48", "2001:db8:6::1/64", "192.0.2.0/64", "2001:db8::"]) {
      assert.equal(key(null, newForm((f) => (f.ipv6_address_eui64 = [bad]))), "eui64Invalid", bad);
    }
    assert.equal(key(null, newForm((f) => (f.ipv6_address_eui64 = ["2001:db8:0:1::/64", "2001:db8:0:2::/64"]))), null);
  });

  it("does not block an unrelated edit on a value the device already stored", () => {
    // 1.4 commits an eui64 prefix with host bits; the check applies to added values only.
    const loaded = bare({ ipv6_address_eui64: ["2001:db8:6::1/64"] });
    const form = edit(loaded, (f) => (f.description = "edited"));
    assert.equal(key(loaded, form, {}, CAPS14), null);
    assert.deepEqual(vtiUpdateOps(loaded, form), [{ op: "set_interface_description", value: "edited" }]);
    assert.equal(key(loaded, edit(loaded, (f) => f.ipv6_address_eui64.push("2001:db8:7::1/64")), {}, CAPS14), "eui64Invalid");
  });

  it("keeps an MTU below 1280 only with IPv6 off", () => {
    const low = String(IPV6_MIN_MTU - 1);
    assert.deepEqual(vtiProblem(null, newForm((f) => (f.mtu = low)), CAPS15), {
      key: "mtuNeedsIpv6Off",
      values: { min: IPV6_MIN_MTU },
    });
    const off = (change: (f: VtiForm) => void = () => {}) =>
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
    assert.equal(key(null, off((f) => (f.addresses = ["192.0.2.5/24"]))), null);
    assert.equal(key(null, newForm((f) => (f.mtu = String(IPV6_MIN_MTU)))), null);
    // A stored low MTU with IPv6 off: adding an IPv6 leaf is refused, an unrelated edit is not.
    const loaded = bare({ mtu: low, ipv6_address_no_default_link_local: true });
    assert.equal(key(loaded, edit(loaded, (f) => (f.description = "x"))), null);
    assert.equal(key(loaded, edit(loaded, (f) => (f.ipv6_address_autoconf = true))), "mtuNeedsIpv6Off");
    assert.equal(key(loaded, edit(loaded, (f) => (f.ipv6_address_no_default_link_local = false))), "mtuNeedsIpv6Off");
  });

  it("rejects mirror with redirect and mirror to itself", () => {
    assert.equal(
      key(null, newForm((f) => {
        f.mirror_ingress = "eth0";
        f.redirect = "eth1";
      })),
      "mirrorWithRedirect",
    );
    assert.equal(key(null, newForm((f) => (f.mirror_egress = "vti0"))), "mirrorSelf");
    assert.equal(key(null, newForm((f) => {
      f.name = "vti4";
      f.mirror_ingress = " vti4 ";
    })), "mirrorSelf");
    const loaded = bare();
    assert.equal(key(loaded, edit(loaded, (f) => (f.mirror_ingress = "vti0"))), "mirrorSelf");
    assert.equal(key(loaded, edit(loaded, (f) => (f.mirror_ingress = "vti1"))), null);
  });

  it("returns every keyed problem, each with a message in both locales or the label of its range", () => {
    const loaded = bare();
    const cases: [VtiProblemKey, VtiInterface | null, (f: VtiForm) => void, VtiSaveContext?, (VtiCapabilities | null)?][] = [
      ["capabilitiesMissing", null, () => {}, {}, null],
      ["nameRequired", null, (f) => (f.name = "")],
      ["namePattern", null, (f) => (f.name = "eth0")],
      ["nameExists", null, (f) => (f.name = "vti0"), { others: [bare()] }],
      ["descriptionQuote", null, (f) => (f.description = "it's")],
      ["descriptionTooLong", null, (f) => (f.description = "x".repeat(DESCRIPTION_MAX_BYTES + 1))],
      ["descriptionMultiline", null, (f) => (f.description = "a\nb")],
      ["mtuRange", null, (f) => (f.mtu = "67")],
      ["addressInvalid", null, (f) => (f.addresses = ["192.0.2.0/24"])],
      ["eui64Invalid", null, (f) => (f.ipv6_address_eui64 = ["2001:db8::1/64"])],
      ["mtuNeedsIpv6Off", null, (f) => (f.mtu = "1200")],
      ["ipAdjustMssInvalid", null, (f) => (f.ip_adjust_mss = "1")],
      ["arpCacheTimeoutRange", null, (f) => (f.ip_arp_cache_timeout = "0")],
      ["ipv6AdjustMssInvalid", null, (f) => (f.ipv6_adjust_mss = "1")],
      ["baseReachableTimeRange", null, (f) => (f.ipv6_base_reachable_time = "0")],
      ["dadTransmitsRange", null, (f) => (f.ipv6_dup_addr_detect_transmits = "x")],
      ["mirrorSelf", loaded, (f) => (f.mirror_ingress = "vti0")],
      ["mirrorWithRedirect", null, (f) => {
        f.mirror_egress = "eth0";
        f.redirect = "eth1";
      }],
    ];
    const ranged = rangeLabelKeys(readFileSync(new URL("../../components/interfaces/VtiModal.tsx", import.meta.url), "utf8"));
    const seen = new Set<VtiProblemKey>();
    for (const [expected, original, change, ctx, c] of cases) {
      const f = vtiForm(original);
      change(f);
      assert.equal(key(original, f, ctx ?? {}, c === undefined ? CAPS15 : c), expected, expected);
      seen.add(expected);
    }
    assert.equal(seen.size, cases.length);
    const read = (locale: string, name: string) =>
      JSON.parse(readFileSync(new URL(`../../../messages/${locale}/${name}`, import.meta.url), "utf8"));
    for (const locale of ["en", "zh-CN"]) {
      const catalog = read(locale, "vti.json");
      for (const k of seen) {
        // An empty name renders the shared common message.
        if (k === "nameRequired") assert.equal(typeof read(locale, "common.json").interfaceNameRequired, "string");
        else if (k === "capabilitiesMissing") assert.equal(typeof read(locale, "common.json")[k], "string", `${locale} ${k}`);
        else if (isDescriptionProblem(k) || isMirrorProblem(k)) assert.equal(typeof read(locale, "common.json")[k], "string", `${locale} ${k}`);
        else if (SHARED_KEYS.includes(k)) assert.equal(typeof read(locale, "ethernet.json").errors[k], "string", `${locale} ${k}`);
        else if (ranged.has(k)) assert.equal(catalog.modal.errors[k], undefined, `${locale} ${k}`);
        else assert.equal(typeof catalog.modal.errors[k], "string", `${locale} ${k}`);
      }
    }
  });

  it("keeps both catalogs on the same keys in the same order", () => {
    const keys = (value: unknown, prefix = ""): string[] =>
      typeof value === "object" && value !== null
        ? Object.entries(value).flatMap(([k, v]) => keys(v, `${prefix}${k}.`))
        : [prefix];
    const read = (locale: string) =>
      JSON.parse(readFileSync(new URL(`../../../messages/${locale}/vti.json`, import.meta.url), "utf8"));
    assert.deepEqual(keys(read("zh-CN")), keys(read("en")));
  });

  it("refuses every save while the capabilities are missing", () => {
    assert.deepEqual(vtiProblem(null, newForm(), null), { key: "capabilitiesMissing" });
    assert.equal(key(bare(), vtiForm(bare()), {}, null), "capabilitiesMissing");
  });

  it("follows the served bounds", () => {
    const served = { ...CAPS15, ranges: { ...RANGES, mtu: { min: 1400, max: 1401 }, adjust_mss: { min: 600, max: 700 } }, values: { ...CAPS15.values, adjust_mss_keywords: ["other"] } };
    const at = (value: string) => vtiProblem(null, newForm((f) => (f.mtu = value)), served);
    for (const value of ["1400", "1401"]) assert.equal(at(value), null, value);
    for (const value of ["1399", "1402"]) assert.deepEqual(at(value), { key: "mtuRange", values: { min: 1400, max: 1401 } }, value);
    const mss = (value: string) => vtiProblem(null, newForm((f) => (f.ip_adjust_mss = value)), served);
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
    const form = { ...vtiForm(full()), name: "vti5" };
    assert.equal(vtiProblem(null, form, CAPS15), null);
    assert.deepEqual(vtiCreateOps(form), [
      { op: "set_interface_description", value: "ipsec" },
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
      { op: "set_mirror_ingress", value: "eth0" },
      { op: "set_mirror_egress", value: "eth1" },
    ]);
  });

  it("creates with redirect instead of mirror", () => {
    assert.deepEqual(names(vtiCreateOps(newForm((f) => (f.redirect = "eth2")))), ["set_redirect"]);
  });
});

describe("service", () => {
  function stub() {
    const sent: [string, VtiBatchOperation[]][] = [];
    const service = Object.create(vtiService) as typeof vtiService;
    service.batchConfigure = async (name: string, operations: VtiBatchOperation[]) => {
      sent.push([name, operations]);
      return { success: true };
    };
    return { service, sent };
  }

  it("sends the exact normalized diff", async () => {
    const { service, sent } = stub();
    const loaded = bare({ addresses: ["192.0.2.5/24"] });
    await service.updateInterface(loaded, vtiForm(loaded));
    await service.updateInterface(
      loaded,
      edit(loaded, (f) => {
        f.description = "  uplink ";
        f.addresses = [" 192.0.2.5/24 ", " 192.0.2.6/24"];
        f.ip_arp_cache_timeout = " ";
      }),
    );
    await service.createInterface(newForm((f) => (f.name = " vti3 ")));
    await service.deleteInterface("vti0");
    assert.deepEqual(sent, [
      ["vti0", []],
      [
        "vti0",
        [
          { op: "set_interface_description", value: "uplink" },
          { op: "set_interface_address", value: "192.0.2.6/24" },
        ],
      ],
      ["vti3", [{ op: "set_interface" }]],
      ["vti0", [{ op: "delete_interface" }]],
    ]);
  });

  it("deletes the interface with a name-only op", () => {
    assert.deepEqual(vtiDeleteOps(), [{ op: "delete_interface" }]);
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
      assert.deepEqual(await vtiService.batchConfigure("vti0", []), { success: true });
      assert.deepEqual(posts, []);
    });
  });

  it("posts once and returns the result, with no refresh after it", async () => {
    await withPost({ success: true }, async (posts) => {
      assert.deepEqual(await vtiService.batchConfigure("vti0", [{ op: "set_interface_disable" }]), { success: true });
      assert.deepEqual(posts, [["/vyos/vti/batch", { interface: "vti0", operations: [{ op: "set_interface_disable" }] }]]);
    });
  });

  it("throws the device error on a rejected commit", async () => {
    await withPost({ success: false, error: "Commit failed" }, async () => {
      await assert.rejects(vtiService.batchConfigure("vti0", [{ op: "delete_interface" }]), (err: unknown) => {
        assert.deepEqual(err, { message: "Commit failed", status: 200, details: { detail: "Commit failed" } });
        // The dialogs show it through caughtMessage, never a transport string.
        assert.equal(caughtMessage(err, "fallback"), "Commit failed");
        return true;
      });
    });
  });
});

describe("VtiModal source", () => {
  const modal = readFileSync(new URL("../../components/interfaces/VtiModal.tsx", import.meta.url), "utf8");

  it("renders both adjust-mss leaves with the shared field and keeps no mode helper of its own", () => {
    assert.equal(modal.match(/<AdjustMssField\b/g)?.length, 2);
    assert.equal(modal.split("range={ranges?.adjust_mss}").length, 3);
    assert.equal(modal.split("keywords={capabilities?.values.adjust_mss_keywords}").length, 3);
    assert.doesNotMatch(modal, /getMssMode|mssMode|MssCustom|IsCustom|clamp-mss-to-pmtu/);
  });

  it("checks and saves the form with the add-box text merged in", () => {
    assert.match(modal, /const saved = withDrafts\(form, drafts\);/);
    assert.match(modal, /vtiProblem\(original, saved, capabilities/);
    assert.match(modal, /vtiService\.updateInterface\(original, saved\)/);
    assert.match(modal, /vtiService\.createInterface\(saved\)/);
  });
});

