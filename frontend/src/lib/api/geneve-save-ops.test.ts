import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  NO_DRAFTS,
  geneveCreateOps,
  geneveDeleteOps,
  geneveForm,
  geneveProblem,
  geneveUpdateOps,
  geneveValues,
  withDrafts,
  type GeneveForm,
  type GeneveProblemKey,
  type GeneveSaveContext,
  geneveDefault,
} from "./geneve-save-ops";
import { DESCRIPTION_MAX_BYTES, isDescriptionProblem } from "../validators/description";
import { isMirrorProblem } from "../mirror-redirect";
import { CUSTOM_UNTYPED } from "../keyword-value-mode";
import { IPV6_MIN_MTU } from "../validators/ipv6-min-mtu";
import { CLAMP_MSS_TO_PMTU } from "../validators/adjust-mss";
import { firstFreeName } from "../free-name";
import {
  geneveService,
  type GeneveBatchOperation,
  type GeneveCapabilities,
  type GeneveRanges,
  type GeneveInterface,
} from "./geneve";
import { apiClient } from "./client";
import { caughtMessage } from "../api-error";
import { rangeLabelKeys } from "@/lib/test-source";

/** The messages of the `ethernet` catalog every interface type with served bounds shares. */
const SHARED_KEYS: readonly string[] = ["ipAdjustMssInvalid", "ipv6AdjustMssInvalid"];

/** As the backend serves them. */
const RANGES: GeneveRanges = {
  mtu: { min: 1200, max: 16000 },
  vni: { min: 0, max: 16777214 },
  port: { min: 1, max: 65535 },
  parameters_ip_tos: { min: 0, max: 99 },
  parameters_ip_ttl: { min: 0, max: 255 },
  adjust_mss: { min: 536, max: 65534 },
  arp_cache_timeout: { min: 1, max: 86400 },
  base_reachable_time: { min: 1, max: 86400 },
  dup_addr_detect_transmits: { min: 0, max: 2147483647 },
};

function caps(v15: boolean): GeneveCapabilities {
  const f = (supported: boolean) => ({ supported, description: "" });
  return {
    version: v15 ? "1.5" : "1.4",
    features: {
      address: f(true),
      mac: f(true),
      ipv6_address_interface_identifier: f(v15),
      address_ipv6_network: f(v15),
    },
    values: {
      source_validation: ["strict", "loose", "disable"],
      parameters_ip_df: ["set", "unset", "inherit"],
      ipv6_accept_dad: ["0", "1", "2"],
      adjust_mss_keywords: [CLAMP_MSS_TO_PMTU],
    },
    defaults: { port: "6081" },
    ranges: RANGES,
  };
}
const CAPS14 = caps(false);
const CAPS15 = caps(true);

/** A loaded interface with only the required remote and VNI. */
function bare(over: Partial<GeneveInterface> = {}): GeneveInterface {
  return {
    name: "gnv0",
    type: "geneve",
    addresses: [],
    description: null,
    vrf: null,
    mtu: null,
    mac: null,
    disable: false,
    remote: "192.0.2.10",
    vni: "100",
    port: null,
    parameters_ip_df: null,
    parameters_ip_tos: null,
    parameters_ip_ttl: null,
    parameters_ip_innerproto: false,
    parameters_ipv6_flowlabel: null,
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
    ipv6_adjust_mss: null,
    ipv6_base_reachable_time: null,
    ipv6_disable_forwarding: false,
    ipv6_dup_addr_detect_transmits: null,
    ipv6_source_validation: null,
    ipv6_address_autoconf: false,
    ipv6_address_eui64: [],
    ipv6_address_no_default_link_local: false,
    ipv6_address_interface_identifier: null,
    mirror_configured: false,
    mirror_ingress: null,
    mirror_egress: null,
    redirect: null,
    ...over,
  };
}

/**
 * Every optional leaf filled. Mirror rather than redirect (the lab rejects
 * both), an IPv6 remote so the flow label commits, and no innerproto because
 * it fails beside no-default-link-local.
 */
function full(): GeneveInterface {
  return bare({
    addresses: ["192.0.2.5/24", "2001:db8::5/64"],
    description: "overlay",
    vrf: "blue",
    mtu: "9000",
    mac: "00:11:22:33:44:55",
    disable: true,
    remote: "2001:db8::10",
    vni: "200",
    port: "6082",
    parameters_ip_df: "set",
    parameters_ip_tos: "10",
    parameters_ip_ttl: "64",
    parameters_ipv6_flowlabel: "0x1234",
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
    ipv6_adjust_mss: "1400",
    ipv6_base_reachable_time: "30",
    ipv6_disable_forwarding: true,
    ipv6_dup_addr_detect_transmits: "2",
    ipv6_source_validation: "loose",
    ipv6_address_autoconf: true,
    ipv6_address_eui64: ["2001:db8:6::/64"],
    ipv6_address_no_default_link_local: true,
    ipv6_address_interface_identifier: "::1",
    mirror_configured: true,
    mirror_ingress: "eth0",
    mirror_egress: "eth1",
  });
}

function edit(loaded: GeneveInterface | null, change: (f: GeneveForm) => void): GeneveForm {
  const f = geneveForm(loaded);
  change(f);
  return f;
}

/** A create form with the required leaves filled. */
function newForm(change: (f: GeneveForm) => void = () => {}): GeneveForm {
  return edit(null, (f) => {
    f.remote = "192.0.2.10";
    f.vni = "100";
    change(f);
  });
}

const names = (ops: GeneveBatchOperation[]) => ops.map((o) => o.op);

describe("geneveForm", () => {
  it("defaults the name to the next free gnvN", () => {
    assert.equal(firstFreeName("gnv", []), "gnv0");
    assert.equal(firstFreeName("gnv", ["gnv0", "gnv2"]), "gnv1");
    assert.equal(geneveForm(null, ["gnv0"]).name, "gnv1");
  });

  it("reads every loaded leaf", () => {
    const f = geneveForm(full());
    assert.equal(f.remote, "2001:db8::10");
    assert.equal(f.parameters_ipv6_flowlabel, "0x1234");
    assert.deepEqual(f.ipv6_address_eui64, ["2001:db8:6::/64"]);
    assert.equal(f.ip_proxy_arp_pvlan, true);
    assert.equal(f.ipv6_address_interface_identifier, "::1");
  });
});

describe("geneveValues", () => {
  it("reads value lists only from capabilities", () => {
    assert.deepEqual(geneveValues(CAPS14, "parameters_ip_df"), ["set", "unset", "inherit"]);
    assert.deepEqual(geneveValues(null, "ipv6_accept_dad"), []);
    assert.deepEqual(geneveValues({ ...CAPS14, values: undefined } as unknown as GeneveCapabilities, "source_validation"), []);
  });
});

describe("geneveCreateOps", () => {
  it("sends remote and vni plus the filled leaves, trimmed", () => {
    const form = newForm((f) => {
      f.name = "gnv3";
      f.remote = " 192.0.2.10 ";
      f.vni = " 100 ";
      f.description = "  core ";
      f.addresses = [" 192.0.2.5/24 ", "192.0.2.5/24", " "];
      f.disable = true;
    });
    assert.deepEqual(geneveCreateOps(form, CAPS14), [
      { op: "set_remote", value: "192.0.2.10" },
      { op: "set_vni", value: "100" },
      { op: "set_interface_description", value: "core" },
      { op: "set_interface_address", value: "192.0.2.5/24" },
      { op: "set_interface_disable" },
    ]);
  });

  it("sends the interface identifier only where the device has it", () => {
    const form = newForm((f) => (f.ipv6_address_interface_identifier = "::1"));
    assert.deepEqual(names(geneveCreateOps(form, CAPS14)), ["set_remote", "set_vni"]);
    assert.deepEqual(names(geneveCreateOps(form, null)), ["set_remote", "set_vni"]);
    assert.deepEqual(geneveCreateOps(form, CAPS15).at(-1), { op: "set_ipv6_address_interface_identifier", value: "::1" });
  });
});

describe("geneveUpdateOps", () => {
  it("emits nothing for an untouched form", () => {
    assert.deepEqual(geneveUpdateOps(full(), geneveForm(full()), CAPS15), []);
    assert.deepEqual(geneveUpdateOps(full(), geneveForm(full()), CAPS14), []);
    assert.deepEqual(geneveUpdateOps(bare(), geneveForm(bare()), null), []);
  });

  it("changes remote and vni with a set, never a delete", () => {
    const loaded = bare();
    assert.deepEqual(geneveUpdateOps(loaded, edit(loaded, (f) => {
      f.remote = "192.0.2.11";
      f.vni = "0";
    }), CAPS14), [
      { op: "set_remote", value: "192.0.2.11" },
      { op: "set_vni", value: "0" },
    ]);
    // A cleared required leaf is a save problem; the emit never deletes it.
    const cleared = edit(loaded, (f) => {
      f.remote = "";
      f.vni = "";
    });
    assert.equal(geneveProblem(loaded, cleared, CAPS14)?.key, "remoteRequired");
    assert.deepEqual(geneveUpdateOps(loaded, cleared, CAPS14), []);
  });

  it("diffs multi leaves by value and never re-sets kept values", () => {
    const loaded = bare({ addresses: ["192.0.2.5/24", "192.0.2.6/24"], ipv6_address_eui64: ["2001:db8::/64"] });
    const form = edit(loaded, (f) => {
      f.addresses = ["192.0.2.6/24", "192.0.2.7/24"];
      f.ipv6_address_eui64 = [];
    });
    assert.deepEqual(geneveUpdateOps(loaded, form, CAPS14), [
      { op: "delete_interface_address", value: "192.0.2.5/24" },
      { op: "set_interface_address", value: "192.0.2.7/24" },
      { op: "delete_ipv6_address_eui64", value: "2001:db8::/64" },
    ]);
  });

  it("sets a changed leaf without deleting it first, deletes a cleared one", () => {
    const loaded = bare({ mtu: "1500", vrf: "blue", ip_source_validation: "loose", port: "6082" });
    const form = edit(loaded, (f) => {
      f.mtu = "9000";
      f.vrf = "";
      f.ip_source_validation = "";
      f.port = " ";
    });
    assert.deepEqual(geneveUpdateOps(loaded, form, CAPS14), [
      { op: "delete_port" },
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
    assert.deepEqual(geneveUpdateOps(loaded, form, CAPS14), [{ op: "delete_mirror" }]);
  });

  it("removes a bare mirror node so redirect can be set", () => {
    const loaded = bare({ mirror_configured: true });
    const form = edit(loaded, (f) => (f.redirect = "eth2"));
    assert.equal(geneveProblem(loaded, form, CAPS14), null);
    assert.deepEqual(geneveUpdateOps(loaded, form, CAPS14), [
      { op: "delete_mirror" },
      { op: "set_redirect", value: "eth2" },
    ]);
  });

  it("leaves a bare mirror node alone on an unrelated edit", () => {
    const loaded = bare({ mirror_configured: true });
    assert.deepEqual(geneveUpdateOps(loaded, edit(loaded, (f) => (f.description = "x")), CAPS14), [
      { op: "set_interface_description", value: "x" },
    ]);
  });

  it("deletes one mirror leaf while the other stays", () => {
    const loaded = bare({ mirror_configured: true, mirror_ingress: "eth0", mirror_egress: "eth1" });
    const form = edit(loaded, (f) => (f.mirror_egress = ""));
    assert.deepEqual(geneveUpdateOps(loaded, form, CAPS14), [{ op: "delete_mirror_egress" }]);
  });

  it("clears every optional leaf of a full interface", () => {
    const loaded = full();
    const form = edit(loaded, (f) => {
      const empty = geneveForm(null);
      Object.assign(f, empty, { name: "gnv0", remote: f.remote, vni: f.vni });
    });
    assert.deepEqual(geneveUpdateOps(loaded, form, CAPS15), [
      { op: "delete_port" },
      { op: "delete_interface_description" },
      { op: "delete_interface_address", value: "192.0.2.5/24" },
      { op: "delete_interface_address", value: "2001:db8::5/64" },
      { op: "delete_interface_mtu" },
      { op: "delete_interface_vrf" },
      { op: "delete_mac" },
      { op: "delete_interface_disable" },
      { op: "delete_parameters_ip_df" },
      { op: "delete_parameters_ip_tos" },
      { op: "delete_parameters_ip_ttl" },
      { op: "delete_parameters_ipv6_flowlabel" },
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
      { op: "delete_ipv6_address_eui64", value: "2001:db8:6::/64" },
      { op: "delete_ipv6_address_no_default_link_local" },
      { op: "delete_ipv6_address_interface_identifier" },
      { op: "delete_mirror" },
    ]);
  });

  it("leaves the hidden 1.5 interface identifier alone on 1.4 or with no capabilities", () => {
    const loaded = full();
    const form = edit(loaded, (f) => (f.ipv6_address_interface_identifier = ""));
    assert.deepEqual(geneveUpdateOps(loaded, form, CAPS14), []);
    assert.deepEqual(geneveUpdateOps(loaded, form, null), []);
  });

  it("turns innerproto on and off", () => {
    const loaded = bare();
    assert.deepEqual(geneveUpdateOps(loaded, edit(loaded, (f) => (f.parameters_ip_innerproto = true)), CAPS14), [
      { op: "set_parameters_ip_innerproto" },
    ]);
    const on = bare({ parameters_ip_innerproto: true });
    assert.deepEqual(geneveUpdateOps(on, edit(on, (f) => (f.parameters_ip_innerproto = false)), CAPS14), [
      { op: "delete_parameters_ip_innerproto" },
    ]);
  });
});

describe("withDrafts", () => {
  it("adds text typed but not added", () => {
    const f = withDrafts(newForm(), { addresses: " 192.0.2.9/24 ", ipv6_address_eui64: "" });
    assert.deepEqual(f.addresses, ["192.0.2.9/24"]);
    assert.deepEqual(geneveCreateOps(f, CAPS14).at(-1), { op: "set_interface_address", value: "192.0.2.9/24" });
    assert.deepEqual(withDrafts(newForm(), NO_DRAFTS).addresses, []);
  });
});

describe("geneveProblem", () => {
  const key = (
    original: GeneveInterface | null,
    form: GeneveForm,
    ctx: GeneveSaveContext = {},
    c: GeneveCapabilities | null = CAPS15,
  ): GeneveProblemKey | null => geneveProblem(original, form, c, ctx)?.key ?? null;

  it("checks the name on create only", () => {
    assert.equal(key(null, newForm((f) => (f.name = " "))), "nameRequired");
    assert.equal(key(null, newForm((f) => (f.name = "geneve0"))), "namePattern");
    assert.equal(key(null, newForm((f) => (f.name = "gnv"))), "namePattern");
    assert.deepEqual(geneveProblem(null, newForm((f) => (f.name = " gnv0 ")), CAPS15, { others: [bare()] }), {
      key: "nameExists",
      values: { name: "gnv0" },
    });
    assert.equal(key(null, newForm((f) => (f.name = " gnv1 ")), { others: [bare()] }), null);
    assert.equal(key(bare(), geneveForm(bare()), { others: [] }), null);
  });

  it("requires remote and vni", () => {
    assert.equal(key(null, edit(null, (f) => (f.vni = "1"))), "remoteRequired");
    assert.equal(key(null, edit(null, (f) => (f.remote = "192.0.2.1"))), "vniRequired");
    for (const bad of ["192.0.2", "010.0.0.1", "2001:db8::1/64", "host.example", "fe80::1%eth0"]) {
      assert.equal(key(null, newForm((f) => (f.remote = bad))), "remoteInvalid", bad);
    }
    assert.equal(key(null, newForm((f) => (f.remote = "2001:db8::1"))), null);
  });

  it("checks every range with {min}/{max} and digits only", () => {
    const cases: [keyof GeneveForm, GeneveProblemKey, { min: number; max: number }, string[], string[]][] = [
      ["vni", "vniRange", RANGES.vni, ["16777215", "-1", "1e3"], ["0", "16777214"]],
      ["port", "portRange", RANGES.port, ["0", "65536", "6081.0"], ["1", "65535"]],
      ["mtu", "mtuRange", RANGES.mtu, ["1199", "16001", "abc"], ["16000"]],
      ["parameters_ip_tos", "tosRange", RANGES.parameters_ip_tos, ["100", "x"], ["0", "99"]],
      ["parameters_ip_ttl", "ttlRange", RANGES.parameters_ip_ttl, ["256"], ["0", "255"]],
      ["ip_arp_cache_timeout", "arpCacheTimeoutRange", RANGES.arp_cache_timeout, ["0", "86401"], ["1", "86400"]],
      ["ipv6_base_reachable_time", "baseReachableTimeRange", RANGES.base_reachable_time, ["0", "86401"], ["1", "86400"]],
      ["ipv6_dup_addr_detect_transmits", "dadTransmitsRange", RANGES.dup_addr_detect_transmits, ["-1", "2147483648"], ["0", "2147483647"]],
    ];
    for (const [field, k, range, bad, good] of cases) {
      for (const value of bad) {
        assert.deepEqual(
          geneveProblem(null, newForm((f) => Object.assign(f, { [field]: value })), CAPS15),
          { key: k, values: { min: range.min, max: range.max } },
          `${field}=${value}`,
        );
      }
      for (const value of good) {
        assert.equal(key(null, newForm((f) => Object.assign(f, { [field]: ` ${value} ` }))), null, `${field}=${value}`);
      }
    }
  });

  it("takes adjust-mss as a number up to 65534 or the clamp keyword, and names both in the problem", () => {
    for (const [field, k] of [["ip_adjust_mss", "ipAdjustMssInvalid"], ["ipv6_adjust_mss", "ipv6AdjustMssInvalid"]] as const) {
      for (const value of ["535", "65535", "clamp", "1e3", CUSTOM_UNTYPED]) {
        assert.deepEqual(
          geneveProblem(null, newForm((f) => (f[field] = value)), CAPS15),
          { key: k, values: { ...RANGES.adjust_mss }, lists: { keywords: [CLAMP_MSS_TO_PMTU] } },
          `${field}=${value}`,
        );
      }
      for (const value of ["536", "65534", CLAMP_MSS_TO_PMTU]) {
        assert.equal(key(null, newForm((f) => (f[field] = ` ${value} `))), null, `${field}=${value}`);
      }
    }
  });

  it("rejects bad numeric text instead of deleting the leaf", () => {
    const loaded = bare({ mtu: "1500" });
    const form = edit(loaded, (f) => (f.mtu = "64e"));
    assert.equal(key(loaded, form), "mtuRange");
  });

  it("limits the description to DESCRIPTION_MAX_BYTES UTF-8 bytes after trim", () => {
    assert.deepEqual(geneveProblem(null, newForm((f) => (f.description = "x".repeat(DESCRIPTION_MAX_BYTES + 1))), CAPS15), {
      key: "descriptionTooLong",
      values: { max: DESCRIPTION_MAX_BYTES },
    });
    assert.equal(key(null, newForm((f) => (f.description = ` ${"x".repeat(DESCRIPTION_MAX_BYTES)} `))), null);
    // 85 CJK characters are 255 bytes; 86 are 258 and the lab refuses them.
    assert.equal(key(null, newForm((f) => (f.description = "中".repeat(85)))), null);
    assert.equal(key(null, newForm((f) => (f.description = "中".repeat(86)))), "descriptionTooLong");
    assert.deepEqual(geneveProblem(null, newForm((f) => (f.description = "it's")), CAPS15), {
      key: "descriptionQuote",
      values: { character: "'" },
    });
    assert.deepEqual(geneveProblem(null, newForm((f) => (f.description = "a\nb")), CAPS15), {
      key: "descriptionMultiline",
      values: {},
    });
  });

  it("checks added addresses like the lab", () => {
    for (const bad of ["192.0.2.0/24", "192.0.2.5", "dhcp", "192.0.2.5/33", "x/24"]) {
      assert.equal(key(null, newForm((f) => (f.addresses = [bad]))), "addressInvalid", bad);
    }
    for (const good of ["192.0.2.5/24", "2001:db8::5/64", "192.0.2.0/31", "192.0.2.5/32"]) {
      for (const c of [CAPS14, CAPS15]) assert.equal(key(null, newForm((f) => (f.addresses = [good])), {}, c), null, good);
    }
  });

  it("refuses the IPv6 network addresses each version refuses", () => {
    const at = (value: string, c: GeneveCapabilities) => key(null, newForm((f) => (f.addresses = [value])), {}, c);
    // 1.4 (`ip-host`): an all-zero host below /127; /127 and /128 commit.
    assert.equal(at("2001:db8:5::/64", CAPS14), "addressInvalid");
    assert.equal(at("2001:db8:5::/127", CAPS14), null);
    assert.equal(at("2001:db8:5::/128", CAPS14), null);
    assert.equal(at("2001:db8::5/64", CAPS14), null);
    // 1.5 takes the /64 network but fails at apply on a /127 network.
    assert.equal(at("2001:db8:5::/64", CAPS15), null);
    assert.equal(at("2001:db8:5::/127", CAPS15), "addressInvalid");
    assert.equal(at("2001:db8:5::1/127", CAPS15), null);
    assert.deepEqual(geneveProblem(null, newForm((f) => (f.addresses = ["2001:db8:5::/64"])), CAPS14), {
      key: "addressInvalid",
      values: { value: "2001:db8:5::/64" },
    });
    // A network address the device already stored does not block an edit.
    const loaded = bare({ addresses: ["2001:db8:5::/64"] });
    const form = edit(loaded, (f) => (f.description = "edited"));
    assert.equal(key(loaded, form, {}, CAPS14), null);
    assert.deepEqual(geneveUpdateOps(loaded, form, CAPS14), [{ op: "set_interface_description", value: "edited" }]);
  });

  it("does not block an edit on a value the device already stored", () => {
    // 1.4 commits an eui64 prefix with host bits; 1.5 rejects it at set.
    const loaded = bare({ ipv6_address_eui64: ["2001:db8:6::1/64"] });
    for (const c of [CAPS14, CAPS15]) {
      const form = edit(loaded, (f) => (f.description = "edited"));
      assert.equal(key(loaded, form, {}, c), null);
      assert.deepEqual(geneveUpdateOps(loaded, form, c), [{ op: "set_interface_description", value: "edited" }]);
    }
    assert.equal(key(loaded, edit(loaded, (f) => f.ipv6_address_eui64.push("2001:db8:7::1/64"))), "eui64Invalid");
  });

  it("accepts only an IPv6 /64 with no host bits as an added EUI-64 prefix", () => {
    for (const bad of ["2001:db8::/48", "2001:db8:6::1/64", "192.0.2.0/64", "2001:db8::"]) {
      assert.equal(key(null, newForm((f) => (f.ipv6_address_eui64 = [bad]))), "eui64Invalid", bad);
    }
    assert.equal(key(null, newForm((f) => (f.ipv6_address_eui64 = ["2001:db8:0:1::/64"]))), null);
  });

  it("checks the MAC and the 1.5 interface identifier", () => {
    assert.equal(key(null, newForm((f) => (f.mac = "00:11:22:33:44"))), "macInvalid");
    assert.equal(key(null, newForm((f) => (f.mac = " 00:11:22:33:44:55 "))), null);
    assert.equal(key(null, newForm((f) => (f.ipv6_address_interface_identifier = "1"))), "interfaceIdentifierInvalid");
    assert.equal(key(null, newForm((f) => (f.ipv6_address_interface_identifier = "::1:2:3:4"))), null);
    assert.equal(key(null, newForm((f) => (f.ipv6_address_interface_identifier = "1")), {}, CAPS14), null);
  });

  it("keeps an MTU below 1280 only with IPv6 off", () => {
    const low = String(IPV6_MIN_MTU - 1);
    assert.deepEqual(geneveProblem(null, newForm((f) => (f.mtu = low)), CAPS15), {
      key: "mtuNeedsIpv6Off",
      values: { min: IPV6_MIN_MTU },
    });
    const off = (change: (f: GeneveForm) => void = () => {}) =>
      newForm((f) => {
        f.mtu = low;
        f.ipv6_address_no_default_link_local = true;
        change(f);
      });
    assert.equal(key(null, off()), null);
    assert.equal(key(null, off((f) => (f.addresses = ["2001:db8::5/64"]))), "mtuNeedsIpv6Off");
    assert.equal(key(null, off((f) => (f.ipv6_address_eui64 = ["2001:db8::/64"]))), "mtuNeedsIpv6Off");
    assert.equal(key(null, off((f) => (f.ipv6_address_autoconf = true))), "mtuNeedsIpv6Off");
    // The interface identifier (1.5 only) keeps IPv6 on too; 1.4 never sends it.
    assert.equal(key(null, off((f) => (f.ipv6_address_interface_identifier = "::1")), {}, CAPS15), "mtuNeedsIpv6Off");
    assert.equal(key(null, off((f) => (f.ipv6_address_interface_identifier = "::1")), {}, CAPS14), null);
    assert.equal(key(null, off((f) => (f.addresses = ["192.0.2.5/24"]))), null);
    assert.equal(key(null, newForm((f) => (f.mtu = String(IPV6_MIN_MTU)))), null);
  });

  it("rejects innerproto with no-default-link-local", () => {
    assert.equal(
      key(null, newForm((f) => {
        f.parameters_ip_innerproto = true;
        f.ipv6_address_no_default_link_local = true;
      })),
      "innerprotoWithNoLinkLocal",
    );
    assert.equal(key(null, newForm((f) => (f.parameters_ip_innerproto = true))), null);
  });

  it("takes a 0x-hex, octal or decimal flow label with an IPv6 remote only", () => {
    const v6 = (label: string) =>
      newForm((f) => {
        f.remote = "2001:db8::10";
        f.parameters_ipv6_flowlabel = label;
      });
    for (const good of ["0x1234", "0xfffff", "0x0", "0x0fffff", "1234", "99999", "077", "00", "0"]) {
      assert.equal(key(null, v6(good)), null, good);
    }
    for (const bad of [
      "fffff", "abcde", "0fffff", "089", "0x100000", "1048575", "1048576", "inherit", "fffff0", "0xg", "-1", "0X12",
    ]) {
      assert.deepEqual(geneveProblem(null, v6(bad), CAPS15), { key: "flowlabelInvalid", values: { max: "0xfffff" } }, bad);
    }
    assert.equal(key(null, newForm((f) => (f.parameters_ipv6_flowlabel = "0x1234"))), "flowlabelNeedsIpv6Remote");
    // Moving the remote from IPv6 to IPv4 while a flow label is set fails too.
    const loaded = bare({ remote: "2001:db8::10", parameters_ipv6_flowlabel: "0x1234" });
    assert.equal(key(loaded, edit(loaded, (f) => (f.remote = "192.0.2.10"))), "flowlabelNeedsIpv6Remote");
  });

  it("rejects mirror with redirect and mirror to itself", () => {
    assert.equal(
      key(null, newForm((f) => {
        f.mirror_ingress = "eth0";
        f.redirect = "eth1";
      })),
      "mirrorWithRedirect",
    );
    assert.equal(key(null, newForm((f) => (f.mirror_egress = "gnv0"))), "mirrorSelf");
    const loaded = bare();
    assert.equal(key(loaded, edit(loaded, (f) => (f.mirror_ingress = "gnv0"))), "mirrorSelf");
    assert.equal(key(loaded, edit(loaded, (f) => (f.mirror_ingress = "gnv1"))), null);
  });

  it("rejects a VRF or an address on a bridge member", () => {
    const loaded = bare();
    assert.equal(key(loaded, edit(loaded, (f) => (f.vrf = "blue")), { bridgeMember: true }), "bridgeMemberVrf");
    assert.equal(
      key(loaded, edit(loaded, (f) => (f.addresses = ["192.0.2.5/24"])), { bridgeMember: true }),
      "bridgeMemberAddress",
    );
    assert.equal(key(loaded, edit(loaded, (f) => (f.description = "x")), { bridgeMember: true }), null);
  });

  it("returns every keyed problem, each with a message in both locales or the label of its range", () => {
    const loaded = bare();
    const cases: [GeneveProblemKey, GeneveInterface | null, (f: GeneveForm) => void, GeneveSaveContext?][] = [
      ["nameRequired", null, (f) => (f.name = "")],
      ["namePattern", null, (f) => (f.name = "eth0")],
      ["nameExists", null, (f) => (f.name = "gnv0"), { others: [bare()] }],
      ["descriptionQuote", null, (f) => (f.description = "it's")],
      ["descriptionTooLong", null, (f) => (f.description = "x".repeat(DESCRIPTION_MAX_BYTES + 1))],
      ["descriptionMultiline", null, (f) => (f.description = "a\nb")],
      ["remoteRequired", null, (f) => (f.remote = "")],
      ["remoteInvalid", null, (f) => (f.remote = "x")],
      ["vniRequired", null, (f) => (f.vni = "")],
      ["vniRange", null, (f) => (f.vni = "16777215")],
      ["portRange", null, (f) => (f.port = "0")],
      ["mtuRange", null, (f) => (f.mtu = "1199")],
      ["macInvalid", null, (f) => (f.mac = "zz")],
      ["bridgeMemberVrf", loaded, (f) => (f.vrf = "blue"), { bridgeMember: true }],
      ["addressInvalid", null, (f) => (f.addresses = ["192.0.2.0/24"])],
      ["bridgeMemberAddress", loaded, (f) => (f.addresses = ["192.0.2.5/24"]), { bridgeMember: true }],
      ["eui64Invalid", null, (f) => (f.ipv6_address_eui64 = ["2001:db8::1/64"])],
      ["interfaceIdentifierInvalid", null, (f) => (f.ipv6_address_interface_identifier = "x")],
      ["mtuNeedsIpv6Off", null, (f) => (f.mtu = "1200")],
      ["ipAdjustMssInvalid", null, (f) => (f.ip_adjust_mss = "1")],
      ["arpCacheTimeoutRange", null, (f) => (f.ip_arp_cache_timeout = "0")],
      ["ipv6AdjustMssInvalid", null, (f) => (f.ipv6_adjust_mss = "1")],
      ["baseReachableTimeRange", null, (f) => (f.ipv6_base_reachable_time = "0")],
      ["dadTransmitsRange", null, (f) => (f.ipv6_dup_addr_detect_transmits = "x")],
      ["tosRange", null, (f) => (f.parameters_ip_tos = "100")],
      ["ttlRange", null, (f) => (f.parameters_ip_ttl = "256")],
      ["flowlabelInvalid", null, (f) => (f.parameters_ipv6_flowlabel = "inherit")],
      ["flowlabelNeedsIpv6Remote", null, (f) => (f.parameters_ipv6_flowlabel = "0x1")],
      ["innerprotoWithNoLinkLocal", null, (f) => {
        f.parameters_ip_innerproto = true;
        f.ipv6_address_no_default_link_local = true;
      }],
      ["mirrorSelf", null, (f) => (f.mirror_ingress = "gnv0")],
      ["mirrorWithRedirect", null, (f) => {
        f.mirror_egress = "eth0";
        f.redirect = "eth1";
      }],
    ];
    const ranged = rangeLabelKeys(readFileSync(new URL("../../components/interfaces/GeneveModal.tsx", import.meta.url), "utf8"));
    const seen = new Set<GeneveProblemKey>();
    for (const [expected, original, change, ctx] of cases) {
      const f = original ? geneveForm(original) : newForm();
      change(f);
      assert.equal(key(original, f, ctx ?? {}), expected, expected);
      seen.add(expected);
    }
    for (const locale of ["en", "zh-CN"]) {
      const read = (name: string) =>
        JSON.parse(readFileSync(new URL(`../../../messages/${locale}/${name}`, import.meta.url), "utf8"));
      const catalog = read("geneve.json");
      for (const k of seen) {
        // An empty name renders the shared common message.
        if (k === "nameRequired") assert.equal(typeof read("common.json").interfaceNameRequired, "string");
        else if (k === "capabilitiesMissing") assert.equal(typeof read("common.json")[k], "string", `${locale} ${k}`);
        else if (isDescriptionProblem(k) || isMirrorProblem(k)) assert.equal(typeof read("common.json")[k], "string", `${locale} ${k}`);
        else if (SHARED_KEYS.includes(k)) assert.equal(typeof read("ethernet.json").errors[k], "string", `${locale} ${k}`);
        else if (ranged.has(k)) assert.equal(catalog.modal.errors[k], undefined, `${locale} ${k}`);
        else assert.equal(typeof catalog.modal.errors[k], "string", `${locale} ${k}`);
      }
    }
    assert.equal(seen.size, cases.length);
  });

  it("refuses every save while the capabilities are missing", () => {
    assert.deepEqual(geneveProblem(null, newForm(), null), { key: "capabilitiesMissing" });
    assert.equal(key(bare(), geneveForm(bare()), {}, null), "capabilitiesMissing");
  });

  it("follows the served bounds", () => {
    const served = { ...CAPS15, ranges: { ...RANGES, mtu: { min: 1400, max: 1401 }, adjust_mss: { min: 600, max: 700 } }, values: { ...CAPS15.values, adjust_mss_keywords: ["other"] } };
    const at = (value: string) => geneveProblem(null, newForm((f) => (f.mtu = value)), served);
    for (const value of ["1400", "1401"]) assert.equal(at(value), null, value);
    for (const value of ["1399", "1402"]) assert.deepEqual(at(value), { key: "mtuRange", values: { min: 1400, max: 1401 } }, value);
    const mss = (value: string) => geneveProblem(null, newForm((f) => (f.ip_adjust_mss = value)), served);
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
    const form = { ...geneveForm(full()), name: "gnv5" };
    assert.equal(geneveProblem(null, form, CAPS15), null);
    assert.deepEqual(geneveCreateOps(form, CAPS15), [
      { op: "set_remote", value: "2001:db8::10" },
      { op: "set_vni", value: "200" },
      { op: "set_port", value: "6082" },
      { op: "set_interface_description", value: "overlay" },
      { op: "set_interface_address", value: "192.0.2.5/24" },
      { op: "set_interface_address", value: "2001:db8::5/64" },
      { op: "set_interface_mtu", value: "9000" },
      { op: "set_interface_vrf", value: "blue" },
      { op: "set_mac", value: "00:11:22:33:44:55" },
      { op: "set_interface_disable" },
      { op: "set_parameters_ip_df", value: "set" },
      { op: "set_parameters_ip_tos", value: "10" },
      { op: "set_parameters_ip_ttl", value: "64" },
      { op: "set_parameters_ipv6_flowlabel", value: "0x1234" },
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
      { op: "set_ipv6_address_interface_identifier", value: "::1" },
      { op: "set_mirror_ingress", value: "eth0" },
      { op: "set_mirror_egress", value: "eth1" },
    ]);
  });

  it("creates with redirect instead of mirror", () => {
    const form = newForm((f) => (f.redirect = "eth2"));
    assert.deepEqual(geneveCreateOps(form, CAPS14).at(-1), { op: "set_redirect", value: "eth2" });
  });

  it("swaps mirror for redirect", () => {
    const loaded = full();
    const form = edit(loaded, (f) => {
      f.mirror_ingress = "";
      f.mirror_egress = "";
      f.redirect = "eth4";
    });
    assert.equal(geneveProblem(loaded, form, CAPS15), null);
    assert.deepEqual(geneveUpdateOps(loaded, form, CAPS14), [
      { op: "delete_mirror" },
      { op: "set_redirect", value: "eth4" },
    ]);
  });
});

describe("service", () => {
  function stub() {
    const sent: [string, GeneveBatchOperation[]][] = [];
    const service = Object.create(geneveService) as typeof geneveService;
    service.batchConfigure = async (name: string, operations: GeneveBatchOperation[]) => {
      sent.push([name, operations]);
      return { success: true };
    };
    return { service, sent };
  }

  it("sends the exact normalized diff", async () => {
    const { service, sent } = stub();
    const loaded = bare({ addresses: ["192.0.2.5/24"] });
    await service.updateInterface(loaded, geneveForm(loaded), CAPS15);
    await service.updateInterface(
      loaded,
      edit(loaded, (f) => {
        f.description = "  uplink ";
        f.addresses = [" 192.0.2.5/24 ", " 192.0.2.6/24"];
        f.remote = " 192.0.2.10 ";
        f.parameters_ip_tos = " ";
      }),
      CAPS15,
    );
    await service.createInterface(newForm((f) => {
      f.name = " gnv3 ";
      f.disable = true;
    }), CAPS14);
    await service.deleteInterface("gnv0");
    assert.deepEqual(sent, [
      ["gnv0", []],
      [
        "gnv0",
        [
          { op: "set_interface_description", value: "uplink" },
          { op: "set_interface_address", value: "192.0.2.6/24" },
        ],
      ],
      ["gnv3", [{ op: "set_remote", value: "192.0.2.10" }, { op: "set_vni", value: "100" }, { op: "set_interface_disable" }]],
      ["gnv0", [{ op: "delete_interface" }]],
    ]);
  });

  it("deletes the interface with a name-only op", () => {
    assert.deepEqual(geneveDeleteOps(), [{ op: "delete_interface" }]);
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
      assert.deepEqual(await geneveService.batchConfigure("gnv0", []), { success: true });
      assert.deepEqual(posts, []);
    });
  });

  it("posts once and returns the result, with no refresh after it", async () => {
    await withPost({ success: true }, async (posts) => {
      assert.deepEqual(await geneveService.batchConfigure("gnv0", [{ op: "set_interface_disable" }]), { success: true });
      assert.deepEqual(posts, [
        ["/vyos/geneve/batch", { interface: "gnv0", operations: [{ op: "set_interface_disable" }] }],
      ]);
    });
  });

  it("throws the device error on a rejected commit", async () => {
    await withPost({ success: false, error: "Commit failed" }, async () => {
      await assert.rejects(geneveService.batchConfigure("gnv0", [{ op: "delete_interface" }]), (err: unknown) => {
        assert.deepEqual(err, { message: "Commit failed", status: 200, details: { detail: "Commit failed" } });
        // The dialogs show it through caughtMessage, never a transport string.
        assert.equal(caughtMessage(err, "fallback"), "Commit failed");
        return true;
      });
    });
  });
});

describe("screen", () => {
  const modal = readFileSync(new URL("../../components/interfaces/GeneveModal.tsx", import.meta.url), "utf8");

  it("shows the device's default port from capabilities, else the range", () => {
    assert.equal(modal.includes("DEFAULT_PORT"), false);
    assert.equal(modal.includes('const defaultPort = geneveDefault(capabilities, "port");'), true);
    assert.equal(geneveDefault(CAPS15, "port"), "6081");
    assert.equal(geneveDefault(null, "port"), "");
  });

  it("renders both adjust-mss fields with the shared control and no local mode helper", () => {
    assert.equal(modal.split("<AdjustMssField").length, 3);
    assert.equal(modal.split("range={ranges?.adjust_mss}").length, 3);
    assert.equal(modal.split("keywords={capabilities?.values.adjust_mss_keywords}").length, 3);
    assert.equal(modal.includes('from "@/components/interfaces/AdjustMssField"'), true);
    assert.equal(/\bmssMode\b|MssCustom|mssLabels|CLAMP_MSS_TO_PMTU|<SelectItem/.test(modal), false);
  });
});
