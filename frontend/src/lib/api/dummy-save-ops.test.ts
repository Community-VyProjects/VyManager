import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  NO_DRAFTS,
  dummyCreateOps,
  dummyDeleteOps,
  dummyForm,
  dummyProblem,
  dummyUpdateOps,
  withDrafts,
  type DummyForm,
  type DummyProblemKey,
  type DummySaveContext,
} from "./dummy-save-ops";
import { DESCRIPTION_MAX_BYTES, isDescriptionProblem } from "../validators/description";
import { isMirrorProblem } from "../mirror-redirect";
import {
  dummyService,
  type DummyBatchOperation,
  type DummyCapabilities,
  type DummyRanges,
  type DummyInterface,
} from "./dummy";
import { apiClient } from "./client";
import { firstFreeName } from "../free-name";

/** As the backend serves them. */
const RANGES: DummyRanges = {
  mtu: { min: 68, max: 16000 },
};

function caps(v15: boolean): DummyCapabilities {
  const f = (supported: boolean) => ({ supported, description: "" });
  return {
    version: v15 ? "1.5" : "1.4",
    features: { address: f(true), address_ipv6_network: f(v15), mac: f(v15), netns: f(v15) },
    values: { source_validation: ["strict", "loose", "disable"] },
    ranges: RANGES,
  };
}
const CAPS14 = caps(false);
const CAPS15 = caps(true);

/** A loaded interface with nothing but its name and one address. */
function bare(over: Partial<DummyInterface> = {}): DummyInterface {
  return {
    name: "dum0",
    type: "dummy",
    addresses: ["10.0.0.1/32"],
    description: null,
    vrf: null,
    mtu: null,
    disable: false,
    ip_disable_forwarding: false,
    ip_source_validation: null,
    ipv6_disable_forwarding: false,
    ipv6_address_eui64: [],
    ipv6_address_no_default_link_local: false,
    mirror_configured: false,
    mirror_ingress: null,
    mirror_egress: null,
    redirect: null,
    mac: null,
    netns: null,
    ...over,
  };
}

/** Every leaf filled (mirror rather than redirect: the lab rejects both). */
function full(): DummyInterface {
  return bare({
    addresses: ["10.0.0.1/32", "2001:db8::1/64"],
    description: "loopback-ish",
    vrf: "blue",
    mtu: "9000",
    disable: true,
    ip_disable_forwarding: true,
    ip_source_validation: "strict",
    ipv6_disable_forwarding: true,
    ipv6_address_eui64: ["2001:db8:1::/64"],
    ipv6_address_no_default_link_local: true,
    mirror_configured: true,
    mirror_ingress: "eth0",
    mirror_egress: "eth1",
    mac: "00:11:22:33:44:55",
    netns: "ns1",
  });
}

function edit(loaded: DummyInterface | null, change: (f: DummyForm) => void): DummyForm {
  const f = dummyForm(loaded);
  change(f);
  return f;
}

const names = (ops: DummyBatchOperation[]) => ops.map((o) => o.op);

describe("dummyForm", () => {
  it("defaults the name to the next free dumN", () => {
    assert.equal(firstFreeName("dum", []), "dum0");
    assert.equal(firstFreeName("dum", ["dum0", "dum2"]), "dum1");
    assert.equal(dummyForm(null, ["dum0"]).name, "dum1");
  });

  it("reads every loaded leaf", () => {
    const f = dummyForm(full());
    assert.equal(f.netns, "ns1");
    assert.equal(f.mac, "00:11:22:33:44:55");
    assert.deepEqual(f.ipv6_address_eui64, ["2001:db8:1::/64"]);
    assert.equal(f.disable, true);
  });
});

describe("dummyCreateOps", () => {
  it("emits only the filled leaves, trimmed", () => {
    const form = edit(null, (f) => {
      f.name = "dum3";
      f.description = "  core ";
      f.addresses = [" 10.0.0.1/32 ", "10.0.0.1/32", " "];
      f.mtu = " 1500 ";
      f.disable = true;
    });
    assert.deepEqual(dummyCreateOps(form, CAPS14), [
      { op: "set_interface" },
      { op: "set_interface_description", value: "core" },
      { op: "set_interface_address", value: "10.0.0.1/32" },
      { op: "set_interface_mtu", value: "1500" },
      { op: "set_interface_disable" },
    ]);
  });

  it("sends mac and netns only where the device has them", () => {
    const form = edit(null, (f) => {
      f.mac = "00:11:22:33:44:55";
      f.netns = "ns1";
    });
    assert.deepEqual(dummyCreateOps(form, CAPS14), [{ op: "set_interface" }]);
    assert.deepEqual(dummyCreateOps(form, null), [{ op: "set_interface" }]);
    assert.deepEqual(dummyCreateOps(form, CAPS15), [
      { op: "set_interface" },
      { op: "set_mac", value: "00:11:22:33:44:55" },
      { op: "set_netns", value: "ns1" },
    ]);
  });
});

describe("dummyUpdateOps", () => {
  it("emits nothing for an untouched form", () => {
    assert.deepEqual(dummyUpdateOps(full(), dummyForm(full()), CAPS15), []);
    assert.deepEqual(dummyUpdateOps(full(), dummyForm(full()), CAPS14), []);
  });

  it("diffs multi leaves by value and never re-sets kept values", () => {
    const loaded = bare({ addresses: ["10.0.0.1/32", "10.0.0.2/32"], ipv6_address_eui64: ["2001:db8::/64"] });
    const form = edit(loaded, (f) => {
      f.addresses = ["10.0.0.2/32", "10.0.0.3/32"];
      f.ipv6_address_eui64 = [];
    });
    assert.deepEqual(dummyUpdateOps(loaded, form, CAPS14), [
      { op: "delete_interface_address", value: "10.0.0.1/32" },
      { op: "set_interface_address", value: "10.0.0.3/32" },
      { op: "delete_ipv6_address_eui64", value: "2001:db8::/64" },
    ]);
  });

  it("sets a changed leaf without deleting it first, deletes a cleared one", () => {
    const loaded = bare({ mtu: "1500", vrf: "blue", ip_source_validation: "loose" });
    const form = edit(loaded, (f) => {
      f.mtu = "9000";
      f.vrf = "";
      f.ip_source_validation = "";
    });
    assert.deepEqual(dummyUpdateOps(loaded, form, CAPS14), [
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
    assert.deepEqual(dummyUpdateOps(loaded, form, CAPS14), [{ op: "delete_mirror" }]);
  });

  it("removes a bare mirror node so redirect can be set", () => {
    const loaded = bare({ mirror_configured: true });
    const form = edit(loaded, (f) => {
      f.redirect = "eth2";
    });
    assert.deepEqual(dummyUpdateOps(loaded, form, CAPS14), [
      { op: "delete_mirror" },
      { op: "set_redirect", value: "eth2" },
    ]);
  });

  it("deletes one mirror leaf while the other stays", () => {
    const loaded = bare({ mirror_configured: true, mirror_ingress: "eth0", mirror_egress: "eth1" });
    const form = edit(loaded, (f) => {
      f.mirror_egress = "";
    });
    assert.deepEqual(dummyUpdateOps(loaded, form, CAPS14), [{ op: "delete_mirror_egress" }]);
  });

  it("clears every leaf of a full interface", () => {
    const loaded = full();
    const form = { ...dummyForm(null), name: "dum0" };
    assert.deepEqual(dummyUpdateOps(loaded, form, CAPS15), [
      { op: "delete_interface_description" },
      { op: "delete_interface_address", value: "10.0.0.1/32" },
      { op: "delete_interface_address", value: "2001:db8::1/64" },
      { op: "delete_interface_mtu" },
      { op: "delete_interface_vrf" },
      { op: "delete_interface_disable" },
      { op: "delete_ip_disable_forwarding" },
      { op: "delete_ip_source_validation" },
      { op: "delete_ipv6_disable_forwarding" },
      { op: "delete_ipv6_address_eui64", value: "2001:db8:1::/64" },
      { op: "delete_ipv6_address_no_default_link_local" },
      { op: "delete_mirror" },
      { op: "delete_mac" },
      { op: "delete_netns" },
    ]);
  });

  it("leaves hidden 1.5 leaves alone on 1.4 or with no capabilities", () => {
    const loaded = full();
    const form = edit(loaded, (f) => {
      f.mac = "";
      f.netns = "";
    });
    assert.deepEqual(dummyUpdateOps(loaded, form, CAPS14), []);
    assert.deepEqual(dummyUpdateOps(loaded, form, null), []);
  });

  it("turns flags on and off", () => {
    const loaded = bare({ ipv6_address_no_default_link_local: true });
    const form = edit(loaded, (f) => {
      f.ipv6_address_no_default_link_local = false;
      f.ipv6_disable_forwarding = true;
      f.ip_disable_forwarding = true;
    });
    assert.deepEqual(names(dummyUpdateOps(loaded, form, CAPS14)), [
      "set_ip_disable_forwarding",
      "set_ipv6_disable_forwarding",
      "delete_ipv6_address_no_default_link_local",
    ]);
  });
});

describe("withDrafts", () => {
  it("adds text typed but not added", () => {
    const f = withDrafts(dummyForm(null), { addresses: " 10.0.0.9/32 ", ipv6_address_eui64: "" });
    assert.deepEqual(f.addresses, ["10.0.0.9/32"]);
    assert.deepEqual(dummyCreateOps(f, CAPS14), [
      { op: "set_interface" },
      { op: "set_interface_address", value: "10.0.0.9/32" },
    ]);
    assert.deepEqual(withDrafts(dummyForm(null), NO_DRAFTS).addresses, []);
  });
});

describe("dummyProblem", () => {
  const key = (
    original: DummyInterface | null,
    form: DummyForm,
    ctx: DummySaveContext = {},
    c: DummyCapabilities | null = CAPS15,
  ): DummyProblemKey | null => dummyProblem(original, form, c, ctx)?.key ?? null;
  const create = (change: (f: DummyForm) => void) =>
    edit(null, (f) => {
      f.addresses = ["10.0.0.1/32"];
      change(f);
    });

  it("checks the name on create only", () => {
    assert.equal(key(null, create((f) => (f.name = " "))), "nameRequired");
    assert.equal(key(null, create((f) => (f.name = "dummy0"))), "namePattern");
    assert.equal(key(null, create((f) => (f.name = "dum"))), "namePattern");
    assert.deepEqual(dummyProblem(null, create((f) => (f.name = " dum0 ")), CAPS15, { others: [bare()] }), {
      key: "nameExists",
      values: { name: "dum0" },
    });
    assert.equal(key(null, create((f) => (f.name = " dum1 ")), { others: [bare()] }), null);
    assert.equal(key(bare(), dummyForm(bare()), { others: [] }), null);
  });

  it("creates a bare interface with set_interface alone", () => {
    assert.equal(key(null, dummyForm(null)), null);
    assert.deepEqual(dummyCreateOps(dummyForm(null), CAPS15), [{ op: "set_interface" }]);
  });

  it("limits the description to DESCRIPTION_MAX_BYTES UTF-8 bytes after trim", () => {
    assert.deepEqual(dummyProblem(null, create((f) => (f.description = "x".repeat(DESCRIPTION_MAX_BYTES + 1))), CAPS15), {
      key: "descriptionTooLong",
      values: { max: DESCRIPTION_MAX_BYTES },
    });
    assert.equal(key(null, create((f) => (f.description = ` ${"x".repeat(DESCRIPTION_MAX_BYTES)} `))), null);
    // 85 CJK characters are 255 bytes; both labs refuse 86.
    assert.equal(key(null, create((f) => (f.description = "中".repeat(85)))), null);
    assert.equal(key(null, create((f) => (f.description = "中".repeat(86)))), "descriptionTooLong");
    const loaded = bare();
    assert.equal(
      key(loaded, edit(loaded, (f) => (f.description = "x".repeat(DESCRIPTION_MAX_BYTES + 1)))),
      "descriptionTooLong",
    );
    assert.deepEqual(dummyProblem(null, create((f) => (f.description = "it's")), CAPS15), {
      key: "descriptionQuote",
      values: { character: "'" },
    });
    assert.deepEqual(dummyProblem(null, create((f) => (f.description = "a\nb")), CAPS15), {
      key: "descriptionMultiline",
      values: {},
    });
  });

  it("checks addresses like the lab validator", () => {
    for (const bad of [
      "10.0.0.0/24", "10.0.0.255/24", "10.0.1.255/23", "10.0.0.1", "10.0.0.1/33", "10.0.0.1/024", "010.0.0.1/24",
      "fe80::1", "x/24", "::ffff:10.0.0.1/128", "fe80::1%eth0/64",
      // 1.5 `interface-address` refusals (lab commit fails at set).
      "224.0.0.1/24", "0.1.2.3/8", "255.255.255.255/32", "::1/128", "::/0", "ff02::1/64",
    ]) {
      assert.equal(key(null, create((f) => (f.addresses = [bad]))), "addressInvalid", bad);
    }
    for (const good of ["10.0.0.1/24", "10.0.0.254/24", "10.0.0.255/23", "10.0.0.0/31", "10.0.0.1/31", "10.0.0.0/32", "2001:db8::1/64", "2001:db8::/64"]) {
      assert.equal(key(null, create((f) => (f.addresses = [good]))), null, good);
    }
  });

  it("refuses an IPv6 network address below /127 only where 1.4 ip-host does", () => {
    // Lab: `address 2001:db8::/64` fails `ip-host` on 1.4 and commits on 1.5; a /127 commits on both.
    assert.equal(key(null, create((f) => (f.addresses = ["2001:db8::/64"])), {}, CAPS14), "addressInvalid");
    assert.equal(key(null, create((f) => (f.addresses = ["2001:db8::/64"])), {}, CAPS15), null);
    for (const c of [CAPS14, CAPS15]) {
      assert.equal(key(null, create((f) => (f.addresses = ["2001:db8::/127"])), {}, c), null);
      assert.equal(key(null, create((f) => (f.addresses = ["2001:db8::1/64"])), {}, c), null);
    }
  });

  it("does not block an unrelated edit on a value 1.4 stored", () => {
    // 1.4 commits a broadcast address and an eui64 prefix with host bits; 1.5
    // rejects both at set. Kept as they are, they pass.
    const loaded = bare({
      addresses: ["10.0.0.255/24"],
      ipv6_address_eui64: ["2001:db8::1/64"],
    });
    for (const c of [CAPS14, CAPS15]) {
      const form = edit(loaded, (f) => (f.description = "edited"));
      assert.equal(key(loaded, form, {}, c), null);
      assert.deepEqual(dummyUpdateOps(loaded, form, c), [{ op: "set_interface_description", value: "edited" }]);
    }
    // Adding a new value with host bits is still checked.
    assert.equal(
      key(loaded, edit(loaded, (f) => f.ipv6_address_eui64.push("2001:db8:1::1/64"))),
      "eui64Invalid",
    );
    assert.equal(key(loaded, edit(loaded, (f) => f.addresses.push("10.0.2.255/24"))), "addressInvalid");
    // A stored IPv6 network address 1.5 committed is not re-checked under the 1.4 flag.
    const network = bare({ addresses: ["2001:db8::/64"] });
    assert.equal(key(network, edit(network, (f) => (f.description = "edited")), {}, CAPS14), null);
  });

  it("checks the MTU range with digits only", () => {
    for (const bad of ["67", "16001", "1.5e3", "1500.0", "abc"]) {
      assert.deepEqual(dummyProblem(null, create((f) => (f.mtu = bad)), CAPS15), {
        key: "mtuRange",
        values: { ...RANGES.mtu },
      }, bad);
    }
    assert.equal(key(null, create((f) => (f.mtu = " 68 "))), null);
    assert.equal(key(null, create((f) => (f.mtu = "16000"))), null);
  });

  it("accepts only an IPv6 /64 network as an EUI-64 prefix", () => {
    for (const bad of ["2001:db8::/48", "2001:db8::1/64", "10.0.0.0/64", "2001:db8::"]) {
      assert.equal(key(null, create((f) => (f.ipv6_address_eui64 = [bad]))), "eui64Invalid", bad);
    }
    assert.equal(key(null, create((f) => (f.ipv6_address_eui64 = ["2001:db8:0:1::/64"]))), null);
  });

  it("checks the MAC only where the device has it", () => {
    assert.equal(key(null, create((f) => (f.mac = "00:11:22:33:44"))), "macInvalid");
    assert.equal(key(null, create((f) => (f.mac = "00:11:22:33:44:5G"))), "macInvalid");
    assert.equal(key(null, create((f) => (f.mac = " 00:11:22:33:44:55 "))), null);
    assert.equal(key(null, create((f) => (f.mac = "00:11:22:33:44")), {}, CAPS14), null);
  });

  it("rejects mirror with redirect", () => {
    assert.equal(
      key(null, create((f) => {
        f.mirror_ingress = "eth0";
        f.redirect = "eth1";
      })),
      "mirrorWithRedirect",
    );
  });

  it("rejects a VRF or an address on a bridge member", () => {
    const loaded = bare({ addresses: [] });
    assert.equal(key(loaded, edit(loaded, (f) => (f.vrf = "blue")), { bridgeMember: true }), "bridgeMemberVrf");
    assert.equal(
      key(loaded, edit(loaded, (f) => (f.addresses = ["10.0.0.1/32"])), { bridgeMember: true }),
      "bridgeMemberAddress",
    );
    assert.equal(key(loaded, edit(loaded, (f) => (f.description = "x")), { bridgeMember: true }), null);
  });

  it("returns every keyed problem, each with a message in both locales or the label of its range", () => {
    const loaded = bare({ addresses: [] });
    const cases: [DummyProblemKey, DummyInterface | null, (f: DummyForm) => void, DummySaveContext?][] = [
      ["nameRequired", null, (f) => (f.name = "")],
      ["namePattern", null, (f) => (f.name = "eth0")],
      ["nameExists", null, (f) => (f.name = "dum0"), { others: [bare()] }],
      ["descriptionQuote", null, (f) => (f.description = "it's")],
      ["descriptionTooLong", null, (f) => (f.description = "x".repeat(DESCRIPTION_MAX_BYTES + 1))],
      ["descriptionMultiline", null, (f) => (f.description = "a\nb")],
      ["addressInvalid", null, (f) => (f.addresses = ["10.0.0.0/24"])],
      ["mtuRange", null, (f) => (f.mtu = "67")],
      ["eui64Invalid", null, (f) => (f.ipv6_address_eui64 = ["2001:db8::1/64"])],
      ["macInvalid", null, (f) => (f.mac = "zz")],
      ["mirrorSelf", null, (f) => (f.mirror_egress = "dum0")],
      ["mirrorWithRedirect", null, (f) => {
        f.mirror_egress = "eth0";
        f.redirect = "eth1";
      }],
      ["bridgeMemberVrf", loaded, (f) => (f.vrf = "blue"), { bridgeMember: true }],
      ["bridgeMemberAddress", loaded, (f) => (f.addresses = ["10.0.0.1/32"]), { bridgeMember: true }],
    ];
    const seen = new Set<DummyProblemKey>();
    for (const [expected, original, change, ctx] of cases) {
      const f = dummyForm(original);
      change(f);
      assert.equal(key(original, f, ctx ?? {}), expected, expected);
      seen.add(expected);
    }
    for (const locale of ["en", "zh-CN"]) {
      const read = (name: string) =>
        JSON.parse(readFileSync(new URL(`../../../messages/${locale}/${name}`, import.meta.url), "utf8"));
      const catalog = read("dummy.json");
      for (const k of seen) {
        // An empty name renders the shared common message.
        if (k === "nameRequired") assert.equal(typeof read("common.json").interfaceNameRequired, "string");
        else if (k === "capabilitiesMissing") assert.equal(typeof read("common.json")[k], "string", `${locale} ${k}`);
        else if (isDescriptionProblem(k) || isMirrorProblem(k)) assert.equal(typeof read("common.json")[k], "string", `${locale} ${k}`);
        else if (k === "mtuRange") assert.equal(catalog.modal.errors[k], undefined, `${locale} ${k}`);
        else assert.equal(typeof catalog.modal.errors[k], "string", `${locale} ${k}`);
      }
    }
    assert.equal(seen.size, cases.length);
  });

  it("refuses every save while the capabilities are missing", () => {
    assert.deepEqual(dummyProblem(null, create(() => {}), null), { key: "capabilitiesMissing" });
    assert.equal(key(bare(), dummyForm(bare()), {}, null), "capabilitiesMissing");
  });

  it("follows the served bounds", () => {
    const served = { ...CAPS15, ranges: { ...RANGES, mtu: { min: 1400, max: 1401 } } };
    const at = (value: string) => dummyProblem(null, create((f) => (f.mtu = value)), served);
    for (const value of ["1400", "1401"]) assert.equal(at(value), null, value);
    for (const value of ["1399", "1402"]) assert.deepEqual(at(value), { key: "mtuRange", values: { min: 1400, max: 1401 } }, value);
  });
});

describe("every field", () => {
  it("creates with every field set", () => {
    const form = { ...dummyForm(full()), name: "dum5" };
    assert.equal(dummyProblem(null, form, CAPS15), null);
    assert.deepEqual(dummyCreateOps(form, CAPS15), [
      { op: "set_interface" },
      { op: "set_interface_description", value: "loopback-ish" },
      { op: "set_interface_address", value: "10.0.0.1/32" },
      { op: "set_interface_address", value: "2001:db8::1/64" },
      { op: "set_interface_mtu", value: "9000" },
      { op: "set_interface_vrf", value: "blue" },
      { op: "set_interface_disable" },
      { op: "set_ip_disable_forwarding" },
      { op: "set_ip_source_validation", value: "strict" },
      { op: "set_ipv6_disable_forwarding" },
      { op: "set_ipv6_address_eui64", value: "2001:db8:1::/64" },
      { op: "set_ipv6_address_no_default_link_local" },
      { op: "set_mirror_ingress", value: "eth0" },
      { op: "set_mirror_egress", value: "eth1" },
      { op: "set_mac", value: "00:11:22:33:44:55" },
      { op: "set_netns", value: "ns1" },
    ]);
  });

  it("creates with redirect instead of mirror", () => {
    const form = edit(null, (f) => (f.redirect = "eth2"));
    assert.deepEqual(dummyCreateOps(form, CAPS14), [{ op: "set_interface" }, { op: "set_redirect", value: "eth2" }]);
  });

  it("changes every field", () => {
    const loaded = full();
    const form = edit(loaded, (f) => {
      f.description = "changed";
      f.addresses = ["10.0.0.2/32", "2001:db8::1/64"];
      f.mtu = "1500";
      f.vrf = "red";
      f.disable = false;
      f.ip_disable_forwarding = false;
      f.ip_source_validation = "loose";
      f.ipv6_disable_forwarding = false;
      f.ipv6_address_eui64 = ["2001:db8:2::/64"];
      f.ipv6_address_no_default_link_local = false;
      f.mirror_ingress = "eth2";
      f.mirror_egress = "eth3";
      f.mac = "00:11:22:33:44:66";
      f.netns = "ns2";
    });
    assert.equal(dummyProblem(loaded, form, CAPS15), null);
    assert.deepEqual(dummyUpdateOps(loaded, form, CAPS15), [
      { op: "set_interface_description", value: "changed" },
      { op: "delete_interface_address", value: "10.0.0.1/32" },
      { op: "set_interface_address", value: "10.0.0.2/32" },
      { op: "set_interface_mtu", value: "1500" },
      { op: "set_interface_vrf", value: "red" },
      { op: "delete_interface_disable" },
      { op: "delete_ip_disable_forwarding" },
      { op: "set_ip_source_validation", value: "loose" },
      { op: "delete_ipv6_disable_forwarding" },
      { op: "delete_ipv6_address_eui64", value: "2001:db8:1::/64" },
      { op: "set_ipv6_address_eui64", value: "2001:db8:2::/64" },
      { op: "delete_ipv6_address_no_default_link_local" },
      { op: "set_mirror_ingress", value: "eth2" },
      { op: "set_mirror_egress", value: "eth3" },
      { op: "set_mac", value: "00:11:22:33:44:66" },
      { op: "set_netns", value: "ns2" },
    ]);
  });

  it("swaps mirror for redirect", () => {
    const loaded = full();
    const form = edit(loaded, (f) => {
      f.mirror_ingress = "";
      f.mirror_egress = "";
      f.redirect = "eth4";
    });
    assert.deepEqual(dummyUpdateOps(loaded, form, CAPS14), [
      { op: "delete_mirror" },
      { op: "set_redirect", value: "eth4" },
    ]);
  });
});

describe("service", () => {
  function stub() {
    const sent: [string, DummyBatchOperation[]][] = [];
    const service = Object.create(dummyService) as typeof dummyService;
    service.batchConfigure = async (name: string, operations: DummyBatchOperation[]) => {
      sent.push([name, operations]);
      return { success: true };
    };
    return { service, sent };
  }

  it("sends the exact normalized diff", async () => {
    const { service, sent } = stub();
    const loaded = bare();
    await service.updateInterface(loaded, dummyForm(loaded), CAPS15);
    await service.updateInterface(
      loaded,
      edit(loaded, (f) => {
        f.description = "  uplink ";
        f.addresses = [" 10.0.0.1/32 ", " 10.0.0.2/32"];
        f.netns = " ns1 ";
      }),
      CAPS15,
    );
    await service.createInterface(edit(null, (f) => {
      f.name = " dum3 ";
      f.disable = true;
    }), CAPS14);
    await service.deleteInterface("dum0");
    assert.deepEqual(sent, [
      ["dum0", []],
      [
        "dum0",
        [
          { op: "set_interface_description", value: "uplink" },
          { op: "set_interface_address", value: "10.0.0.2/32" },
          { op: "set_netns", value: "ns1" },
        ],
      ],
      ["dum3", [{ op: "set_interface" }, { op: "set_interface_disable" }]],
      ["dum0", [{ op: "delete_interface" }]],
    ]);
  });

  it("deletes the interface with a name-only op", () => {
    assert.deepEqual(dummyDeleteOps(), [{ op: "delete_interface" }]);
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
      assert.deepEqual(await dummyService.batchConfigure("dum0", []), { success: true });
      assert.deepEqual(posts, []);
    });
  });

  it("posts once and returns the result, with no refresh after it", async () => {
    await withPost({ success: true }, async (posts) => {
      assert.deepEqual(await dummyService.batchConfigure("dum0", [{ op: "set_interface_disable" }]), { success: true });
      assert.deepEqual(posts, [
        ["/vyos/dummy/batch", { interface: "dum0", operations: [{ op: "set_interface_disable" }] }],
      ]);
    });
  });

  it("throws the device error on a rejected commit", async () => {
    await withPost({ success: false, error: "Commit failed" }, async () => {
      await assert.rejects(dummyService.batchConfigure("dum0", [{ op: "delete_interface" }]), {
        message: "Commit failed",
      });
    });
  });
});
