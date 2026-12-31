import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  HOST_UNIQ_MAX_BYTES,
  nextPdInstance,
  pppoeCreateOps,
  pppoeDefault,
  pppoeDeleteOps,
  pppoeDhcpv6Address,
  pppoeForm,
  pppoeLimit,
  pppoeProblem,
  pppoeSupports,
  pppoeUpdateOps,
  pppoeValues,
  type PppoeForm,
  type PppoeProblemKey,
  type PppoeSaveContext,
} from "./pppoe-save-ops";
import { DESCRIPTION_MAX_BYTES } from "../validators/description";
import { CUSTOM_UNTYPED } from "../keyword-value-mode";
import { CLAMP_MSS_TO_PMTU } from "../validators/adjust-mss";
import { firstFreeName } from "../free-name";
import {
  pppoeService,
  type PppoeBatchOperation,
  type PppoeCapabilities,
  type PppoeDhcpv6Options,
  type PppoeInterface,
  type PppoeRanges,
} from "./pppoe";
import { apiClient } from "./client";
import { caughtMessage } from "../api-error";
import { MASKED_SECRET } from "../save-ops";

const ONLY_1_5 = [
  "address_dhcpv6",
  "dhcpv6_no_request_dns",
  "dhcpv6_no_request_domain_name",
  "ipv6_address_interface_identifier",
] as const;

/** The nine ops a 1.4 device answers with a 400 (`delete_addresses` is never emitted at all). */
const OPS_1_5 = [
  "set_address",
  "delete_address",
  "delete_addresses",
  "set_dhcpv6_no_request_dns",
  "delete_dhcpv6_no_request_dns",
  "set_dhcpv6_no_request_domain_name",
  "delete_dhcpv6_no_request_domain_name",
  "set_ipv6_address_interface_identifier",
  "delete_ipv6_address_interface_identifier",
];

/** As the backend serves them. */
const RANGES: PppoeRanges = {
  mtu: { min: 1280, max: 1500 },
  mru: { min: 128, max: 16384 },
  default_route_distance: { min: 1, max: 255 },
  holdoff: { min: 0, max: 86400 },
  idle_timeout: { min: 0, max: 86400 },
  adjust_mss: { min: 536, max: 65534 },
  pd_id: { min: 0, max: 4294967295 },
  pd_length: { min: 32, max: 64 },
  pd_interface_address: { min: 0, max: 4294967295 },
  pd_sla_id: { min: 0, max: 65535 },
};

function caps(v15: boolean, on: Partial<Record<(typeof ONLY_1_5)[number], boolean>> = {}): PppoeCapabilities {
  const f = (supported: boolean) => ({ supported, description: "" });
  return {
    version: v15 ? "1.5" : "1.4",
    features: {
      mirror: f(true),
      address_dhcpv6: f(on.address_dhcpv6 ?? v15),
      dhcpv6_no_request_dns: f(on.dhcpv6_no_request_dns ?? v15),
      dhcpv6_no_request_domain_name: f(on.dhcpv6_no_request_domain_name ?? v15),
      ipv6_address_interface_identifier: f(on.ipv6_address_interface_identifier ?? v15),
    },
    values: { address: v15 ? ["dhcpv6"] : [], source_validation: ["strict", "loose", "disable"], adjust_mss_keywords: ["clamp-mss-to-pmtu"] },
    ranges: RANGES,
    defaults: { mtu: "1492", default_route_distance: "1", dhcpv6_pd_length: "64" },
    limits: { authentication_username: 128, authentication_password: v15 ? 512 : 128 },
  };
}
const CAPS14 = caps(false);
const CAPS15 = caps(true);

const NO_DHCPV6: PppoeDhcpv6Options = {
  duid: null,
  no_release: false,
  no_request_dns: false,
  no_request_domain_name: false,
  parameters_only: false,
  rapid_commit: false,
  temporary: false,
  pd: [],
};

/** A loaded interface with only the required source interface. */
function bare(over: Partial<PppoeInterface> = {}): PppoeInterface {
  return {
    name: "pppoe0",
    type: "pppoe",
    description: null,
    disabled: false,
    access_concentrator: null,
    service_name: null,
    source_interface: "eth0",
    vrf: null,
    redirect: null,
    connect_on_demand: false,
    default_route_distance: null,
    no_default_route: false,
    no_peer_dns: false,
    holdoff: null,
    idle_timeout: null,
    host_uniq: null,
    mtu: null,
    mru: null,
    local_address: null,
    remote_address: null,
    addresses: [],
    authentication: null,
    dhcpv6_options: null,
    ip: { adjust_mss: null, disable_forwarding: false, source_validation: null },
    ipv6: { adjust_mss: null, disable_forwarding: false, address_autoconf: false, address_interface_identifier: null },
    mirror_configured: false,
    mirror_ingress: null,
    mirror_egress: null,
    ...over,
  };
}

/** A loaded interface with every leaf set (a 1.5 device). */
function full(): PppoeInterface {
  return bare({
    description: "uplink",
    disabled: true,
    access_concentrator: "ac-1",
    service_name: "isp",
    vrf: "red",
    default_route_distance: "10",
    no_default_route: true,
    no_peer_dns: true,
    holdoff: "30",
    idle_timeout: "60",
    host_uniq: "cafe",
    mtu: "1400",
    mru: "1400",
    local_address: "192.0.2.1",
    remote_address: "192.0.2.2",
    addresses: ["dhcpv6"],
    authentication: { username: "user", password: MASKED_SECRET },
    dhcpv6_options: {
      duid: "00:01",
      no_release: true,
      no_request_dns: true,
      no_request_domain_name: true,
      parameters_only: true,
      rapid_commit: true,
      temporary: true,
      pd: [
        { instance: "0", length: "56", interfaces: [{ name: "eth1", address: "1", sla_id: "2" }, { name: "eth2", address: null, sla_id: null }] },
        { instance: "3", length: null, interfaces: [] },
      ],
    },
    ip: { adjust_mss: "1400", disable_forwarding: true, source_validation: "strict" },
    ipv6: { adjust_mss: CLAMP_MSS_TO_PMTU, disable_forwarding: true, address_autoconf: true, address_interface_identifier: "::1" },
    mirror_configured: true,
    mirror_ingress: "eth3",
    mirror_egress: "eth4",
  });
}

function edit(loaded: PppoeInterface, change: (f: PppoeForm) => void): PppoeForm {
  const form = pppoeForm(loaded);
  change(form);
  return form;
}

function newForm(change: (f: PppoeForm) => void = () => {}): PppoeForm {
  const form = pppoeForm(null);
  form.source_interface = "eth0";
  change(form);
  return form;
}

const names = (ops: PppoeBatchOperation[]) => ops.map((o) => o.op);

function key(
  original: PppoeInterface | null,
  form: PppoeForm,
  c: PppoeCapabilities | null = CAPS15,
  ctx: PppoeSaveContext = {},
): PppoeProblemKey | null {
  return pppoeProblem(original, form, c, ctx)?.problem ?? null;
}

describe("capability helpers", () => {
  it("reads flags, values, defaults and limits, and nothing from a missing object", () => {
    assert.equal(pppoeSupports(CAPS15, "address_dhcpv6"), true);
    assert.equal(pppoeSupports(CAPS14, "address_dhcpv6"), false);
    assert.equal(pppoeSupports(null, "address_dhcpv6"), false);
    assert.deepEqual(pppoeValues(CAPS15, "source_validation"), ["strict", "loose", "disable"]);
    assert.deepEqual(pppoeValues(null, "source_validation"), []);
    assert.equal(pppoeDefault(CAPS14, "mtu"), "1492");
    assert.equal(pppoeDefault(null, "mtu"), "");
    assert.equal(pppoeLimit(CAPS14, "authentication_password"), 128);
    assert.equal(pppoeLimit(CAPS15, "authentication_password"), 512);
    assert.equal(pppoeLimit(null, "authentication_password"), null);
    assert.equal(pppoeDhcpv6Address(CAPS15), "dhcpv6");
    assert.equal(pppoeDhcpv6Address(CAPS14), "");
    assert.equal(pppoeDhcpv6Address(null), "");
  });

  it("serves each 1.5 flag on its own", () => {
    for (const flag of ONLY_1_5) {
      const only = caps(false, { [flag]: true });
      for (const other of ONLY_1_5) assert.equal(pppoeSupports(only, other), other === flag, `${flag}/${other}`);
    }
  });
});

describe("form", () => {
  it("names a new interface after the first free pppoeN", () => {
    assert.equal(firstFreeName("pppoe", []), "pppoe0");
    assert.equal(firstFreeName("pppoe", ["pppoe0", "pppoe2"]), "pppoe1");
    assert.equal(pppoeForm(null, ["pppoe0"]).name, "pppoe1");
  });

  it("loads the masked password and the nested sections", () => {
    const form = pppoeForm(full());
    assert.equal(form.password, MASKED_SECRET);
    assert.equal(form.ipv6_adjust_mss, CLAMP_MSS_TO_PMTU);
    assert.deepEqual(form.addresses, ["dhcpv6"]);
    assert.deepEqual(form.pd[0], {
      instance: "0",
      length: "56",
      interfaces: [{ name: "eth1", address: "1", sla_id: "2" }, { name: "eth2", address: "", sla_id: "" }],
    });
    assert.equal(pppoeForm(bare()).password, "");
  });

  it("gives a new PD row the lowest id no current or loaded row uses", () => {
    const row = (instance: string) => ({ instance, length: "", interfaces: [] });
    assert.equal(nextPdInstance([], [], CAPS15), "0");
    assert.equal(nextPdInstance([row("0"), row("2")], [], CAPS15), "1");
    assert.equal(nextPdInstance([row(" 0 "), row("x")], [], CAPS15), "1");
    // Instance 0 was loaded and removed in this edit: its id stays reserved.
    assert.equal(nextPdInstance([row("1")], [row("0"), row("1")], CAPS15), "2");
    // The id starts at the served minimum; none is offered while the range is full or unknown.
    const ids = (min: number, max: number) => ({ ...CAPS15, ranges: { ...RANGES, pd_id: { min, max } } });
    assert.equal(nextPdInstance([], [], ids(5, 9)), "5");
    assert.equal(nextPdInstance([row("5")], [], ids(5, 5)), "");
    assert.equal(nextPdInstance([], [], null), "");
  });
});

describe("create", () => {
  it("sends only the source interface for an otherwise empty form", () => {
    assert.deepEqual(pppoeCreateOps(newForm(), CAPS14), [{ op: "set_source_interface", value: "eth0" }]);
  });

  it("sets every filled leaf, the clamp keyword through the one adjust-mss op", () => {
    const ops = pppoeCreateOps({ ...pppoeForm(full()), password: "secret" }, CAPS15);
    assert.deepEqual(ops, [
      { op: "set_source_interface", value: "eth0" },
      { op: "set_interface_description", value: "uplink" },
      { op: "set_interface_disable" },
      { op: "set_access_concentrator", value: "ac-1" },
      { op: "set_service_name", value: "isp" },
      { op: "set_vrf", value: "red" },
      { op: "set_authentication_username", value: "user" },
      { op: "set_authentication_password", value: "secret" },
      { op: "set_mtu", value: "1400" },
      { op: "set_mru", value: "1400" },
      { op: "set_local_address", value: "192.0.2.1" },
      { op: "set_remote_address", value: "192.0.2.2" },
      { op: "set_holdoff", value: "30" },
      { op: "set_idle_timeout", value: "60" },
      { op: "set_host_uniq", value: "cafe" },
      { op: "set_no_default_route" },
      { op: "set_default_route_distance", value: "10" },
      { op: "set_no_peer_dns" },
      { op: "set_ip_adjust_mss", value: "1400" },
      { op: "set_ip_disable_forwarding" },
      { op: "set_ip_source_validation", value: "strict" },
      { op: "set_address", value: "dhcpv6" },
      { op: "set_ipv6_adjust_mss", value: CLAMP_MSS_TO_PMTU },
      { op: "set_ipv6_disable_forwarding" },
      { op: "set_ipv6_address_autoconf" },
      { op: "set_ipv6_address_interface_identifier", value: "::1" },
      { op: "set_dhcpv6_duid", value: "00:01" },
      { op: "set_dhcpv6_no_release" },
      { op: "set_dhcpv6_no_request_dns" },
      { op: "set_dhcpv6_no_request_domain_name" },
      { op: "set_dhcpv6_parameters_only" },
      { op: "set_dhcpv6_rapid_commit" },
      { op: "set_dhcpv6_temporary" },
      { op: "set_dhcpv6_pd_length", value: "0:56" },
      { op: "set_dhcpv6_pd_interface_address", value: "0:eth1:1" },
      { op: "set_dhcpv6_pd_interface_sla_id", value: "0:eth1:2" },
      { op: "set_dhcpv6_pd_interface", value: "0:eth2" },
      { op: "set_dhcpv6_pd_instance", value: "3" },
      { op: "set_mirror_ingress", value: "eth3" },
      { op: "set_mirror_egress", value: "eth4" },
    ]);
  });

  it("never sends a 1.5-only op to a 1.4 device, or with capabilities missing", () => {
    for (const c of [CAPS14, null]) {
      const ops = names(pppoeCreateOps({ ...pppoeForm(full()), password: "secret" }, c));
      for (const op of OPS_1_5) assert.equal(ops.includes(op), false, op);
      assert.equal(ops.includes("set_dhcpv6_no_release"), true);
    }
  });

  it("gates each 1.5-only leaf on its own flag", () => {
    const form = { ...pppoeForm(full()), password: "secret" };
    const expected: Record<(typeof ONLY_1_5)[number], string> = {
      address_dhcpv6: "set_address",
      dhcpv6_no_request_dns: "set_dhcpv6_no_request_dns",
      dhcpv6_no_request_domain_name: "set_dhcpv6_no_request_domain_name",
      ipv6_address_interface_identifier: "set_ipv6_address_interface_identifier",
    };
    for (const flag of ONLY_1_5) {
      const only = { ...caps(false, { [flag]: true }), values: CAPS15.values };
      const sent = names(pppoeCreateOps(form, only)).filter((op) => OPS_1_5.includes(op));
      assert.deepEqual(sent, [expected[flag]], flag);
    }
  });
});

describe("update", () => {
  it("emits nothing for an untouched form", () => {
    for (const loaded of [bare(), full(), bare({ mirror_configured: true }), bare({ dhcpv6_options: NO_DHCPV6 })]) {
      for (const c of [CAPS14, CAPS15, null]) {
        assert.deepEqual(pppoeUpdateOps(loaded, pppoeForm(loaded), c), []);
        assert.equal(key(loaded, pppoeForm(loaded), c), c ? null : "capabilitiesMissing");
      }
    }
  });

  it("ignores padding and never deletes the interface or the source interface", () => {
    const loaded = full();
    const ops = pppoeUpdateOps(loaded, edit(loaded, (f) => {
      f.description = " uplink ";
      f.mtu = " 1400 ";
      f.username = " user ";
      f.source_interface = " ";
    }), CAPS15);
    assert.deepEqual(ops, []);
    assert.deepEqual(
      pppoeUpdateOps(loaded, edit(loaded, (f) => { f.source_interface = " eth9 "; }), CAPS15),
      [{ op: "set_source_interface", value: "eth9" }],
    );
  });

  it("deletes each cleared top-level leaf", () => {
    const loaded = full();
    const ops = pppoeUpdateOps(loaded, edit(loaded, (f) => {
      f.description = " ";
      f.disabled = false;
      f.access_concentrator = "";
      f.service_name = "";
      f.vrf = "";
      f.mtu = "";
      f.mru = "";
      f.local_address = "";
      f.remote_address = "";
      f.holdoff = "";
      f.idle_timeout = "";
      f.host_uniq = "";
      f.no_default_route = false;
      f.default_route_distance = "";
      f.no_peer_dns = false;
    }), CAPS15);
    assert.deepEqual(names(ops), [
      "delete_interface_description",
      "delete_interface_disable",
      "delete_access_concentrator",
      "delete_service_name",
      "delete_vrf",
      "delete_mtu",
      "delete_mru",
      "delete_local_address",
      "delete_remote_address",
      "delete_holdoff",
      "delete_idle_timeout",
      "delete_host_uniq",
      "delete_no_default_route",
      "delete_default_route_distance",
      "delete_no_peer_dns",
    ]);
    assert.equal(ops.every((o) => o.value === undefined), true);
  });

  it("toggles connect-on-demand and redirect", () => {
    const loaded = bare({ connect_on_demand: true, redirect: "eth5" });
    assert.deepEqual(
      pppoeUpdateOps(loaded, edit(loaded, (f) => { f.connect_on_demand = false; f.redirect = ""; }), CAPS14),
      [{ op: "delete_connect_on_demand" }, { op: "delete_redirect" }],
    );
    assert.deepEqual(
      pppoeUpdateOps(bare(), edit(bare(), (f) => { f.connect_on_demand = true; f.redirect = "eth5"; }), CAPS14),
      [{ op: "set_connect_on_demand" }, { op: "set_redirect", value: "eth5" }],
    );
  });
});

describe("authentication", () => {
  const stored = () => bare({ authentication: { username: "user", password: MASKED_SECRET } });

  it("keeps the stored password while the mask is untouched", () => {
    assert.deepEqual(
      pppoeUpdateOps(stored(), edit(stored(), (f) => { f.username = "other"; }), CAPS14),
      [{ op: "set_authentication_username", value: "other" }],
    );
  });

  it("sets a new password as typed, untrimmed, and never the mask", () => {
    assert.deepEqual(
      pppoeUpdateOps(stored(), edit(stored(), (f) => { f.password = " new pass "; }), CAPS14),
      [{ op: "set_authentication_password", value: " new pass " }],
    );
    const sent = pppoeUpdateOps(stored(), edit(stored(), (f) => { f.username = "x"; f.description = "d"; }), CAPS14);
    assert.equal(sent.some((o) => o.value === MASKED_SECRET), false);
  });

  it("removes the node when both are cleared, never one leaf", () => {
    const ops = pppoeUpdateOps(stored(), edit(stored(), (f) => { f.username = " "; f.password = ""; }), CAPS14);
    assert.deepEqual(ops, [{ op: "delete_authentication" }]);
    assert.equal(key(stored(), edit(stored(), (f) => { f.username = ""; f.password = ""; })), null);
  });

  it("refuses one without the other", () => {
    assert.equal(key(stored(), edit(stored(), (f) => { f.password = ""; })), "authenticationIncomplete");
    assert.equal(key(stored(), edit(stored(), (f) => { f.username = " "; })), "authenticationIncomplete");
    assert.equal(key(null, newForm((f) => { f.username = "user"; })), "authenticationIncomplete");
    assert.equal(key(null, newForm((f) => { f.password = "secret"; })), "authenticationIncomplete");
    assert.equal(key(null, newForm((f) => { f.username = "user"; f.password = "secret"; })), null);
  });

  it("refuses text typed around the mask on a stored password, naming the mask", () => {
    for (const typed of ["***new", "new***", "a***b", "******"]) {
      const issue = pppoeProblem(stored(), edit(stored(), (f) => { f.password = typed; }), CAPS14);
      assert.deepEqual(issue, { problem: "secretContainsMask", params: {} }, typed);
    }
    // Checked before the length check.
    const long = `${MASKED_SECRET}${"a".repeat(600)}`;
    assert.equal(key(stored(), edit(stored(), (f) => { f.password = long; }), CAPS14), "secretContainsMask");
  });

  it("lets an interface with no stored password take any valid one but the mask itself", () => {
    assert.equal(key(bare(), edit(bare(), (f) => { f.username = "u"; f.password = "a***b"; })), null);
    assert.deepEqual(
      pppoeUpdateOps(bare(), edit(bare(), (f) => { f.username = "u"; f.password = "a***b"; }), CAPS14),
      [{ op: "set_authentication_username", value: "u" }, { op: "set_authentication_password", value: "a***b" }],
    );
    assert.equal(key(bare(), edit(bare(), (f) => { f.username = "u"; f.password = MASKED_SECRET; })), "secretIsMask");
    assert.equal(key(null, newForm((f) => { f.username = "u"; f.password = MASKED_SECRET; })), "secretIsMask");
  });

  it("checks ASCII and the device's length limits", () => {
    const with_ = (username: string, password: string) => newForm((f) => { f.username = username; f.password = password; });
    assert.equal(key(null, with_("usér", "p")), "usernameNotAscii");
    assert.equal(key(null, with_("u", "pä")), "passwordNotAscii");
    assert.equal(key(null, with_("u".repeat(128), "p"), CAPS14), null);
    assert.deepEqual(pppoeProblem(null, with_("u".repeat(129), "p"), CAPS14), { problem: "usernameTooLong", params: { max: 128 } });
    assert.equal(key(null, with_("u".repeat(129), "p"), CAPS15), "usernameTooLong");
    assert.equal(key(null, with_("u", "p".repeat(128)), CAPS14), null);
    assert.deepEqual(pppoeProblem(null, with_("u", "p".repeat(129)), CAPS14), { problem: "passwordTooLong", params: { max: 128 } });
    assert.equal(key(null, with_("u", "p".repeat(512)), CAPS15), null);
    assert.deepEqual(pppoeProblem(null, with_("u", "p".repeat(513)), CAPS15), { problem: "passwordTooLong", params: { max: 512 } });
    // The limits come from the capabilities, each from its own key.
    const swapped = { ...CAPS14, limits: { authentication_username: 4, authentication_password: 8 } };
    assert.deepEqual(pppoeProblem(null, with_("u".repeat(5), "p"), swapped), { problem: "usernameTooLong", params: { max: 4 } });
    assert.equal(key(null, with_("u".repeat(4), "p".repeat(8)), swapped), null);
    assert.deepEqual(pppoeProblem(null, with_("u", "p".repeat(9)), swapped), { problem: "passwordTooLong", params: { max: 8 } });
  });
});

describe("ip and ipv6 sections", () => {
  it("sets the number or the keyword through one op and deletes when cleared", () => {
    const loaded = bare({ ip: { adjust_mss: "1400", disable_forwarding: true, source_validation: null } });
    assert.deepEqual(
      pppoeUpdateOps(loaded, edit(loaded, (f) => { f.ip_adjust_mss = CLAMP_MSS_TO_PMTU; }), CAPS14),
      [{ op: "set_ip_adjust_mss", value: CLAMP_MSS_TO_PMTU }],
    );
    assert.deepEqual(
      pppoeUpdateOps(loaded, edit(loaded, (f) => { f.ip_adjust_mss = ""; }), CAPS14),
      [{ op: "delete_ip_adjust_mss" }],
    );
    assert.deepEqual(
      pppoeUpdateOps(loaded, edit(loaded, (f) => { f.ip_disable_forwarding = false; f.ip_source_validation = "loose"; }), CAPS14),
      [{ op: "delete_ip_disable_forwarding" }, { op: "set_ip_source_validation", value: "loose" }],
    );
  });

  it("deletes the whole ip node when its last leaf goes", () => {
    const loaded = bare({ ip: { adjust_mss: "1400", disable_forwarding: true, source_validation: "strict" } });
    assert.deepEqual(
      pppoeUpdateOps(loaded, edit(loaded, (f) => {
        f.ip_adjust_mss = "";
        f.ip_disable_forwarding = false;
        f.ip_source_validation = "";
      }), CAPS14),
      [{ op: "delete_ip_settings" }],
    );
    const one = bare({ ip: { adjust_mss: null, disable_forwarding: false, source_validation: "strict" } });
    assert.deepEqual(
      pppoeUpdateOps(one, edit(one, (f) => { f.ip_source_validation = ""; }), CAPS14),
      [{ op: "delete_ip_settings" }],
    );
    assert.deepEqual(
      pppoeUpdateOps(loaded, edit(loaded, (f) => { f.ip_source_validation = ""; }), CAPS14),
      [{ op: "delete_ip_source_validation" }],
    );
  });

  it("deletes the highest emptied ipv6 container", () => {
    const loaded = full();
    assert.deepEqual(
      pppoeUpdateOps(loaded, edit(loaded, (f) => {
        f.ipv6_adjust_mss = "";
        f.ipv6_disable_forwarding = false;
        f.ipv6_address_autoconf = false;
        f.ipv6_address_interface_identifier = "";
      }), CAPS15),
      [{ op: "delete_ipv6_settings" }],
    );
    assert.deepEqual(
      pppoeUpdateOps(loaded, edit(loaded, (f) => {
        f.ipv6_adjust_mss = "";
        f.ipv6_address_autoconf = false;
        f.ipv6_address_interface_identifier = "";
      }), CAPS15),
      [{ op: "delete_ipv6_adjust_mss" }, { op: "delete_ipv6_address" }],
    );
    assert.deepEqual(
      pppoeUpdateOps(loaded, edit(loaded, (f) => { f.ipv6_address_autoconf = false; f.ipv6_disable_forwarding = false; }), CAPS15),
      [{ op: "delete_ipv6_disable_forwarding" }, { op: "delete_ipv6_address_autoconf" }],
    );
    assert.deepEqual(
      pppoeUpdateOps(loaded, edit(loaded, (f) => { f.ipv6_address_interface_identifier = " "; }), CAPS15),
      [{ op: "delete_ipv6_address_interface_identifier" }],
    );
    assert.deepEqual(
      pppoeUpdateOps(loaded, edit(loaded, (f) => { f.ipv6_address_interface_identifier = "::2"; }), CAPS15),
      [{ op: "set_ipv6_address_interface_identifier", value: "::2" }],
    );
  });

  it("keeps a section that still holds a leaf the screen hides", () => {
    // A 1.5 interface saved with the flags off or capabilities missing: the
    // interface identifier and the two no-request flags are not shown.
    const loaded = full();
    for (const c of [CAPS14, null]) {
      const ops = pppoeUpdateOps(loaded, edit(loaded, (f) => {
        f.ipv6_adjust_mss = "";
        f.ipv6_disable_forwarding = false;
        f.ipv6_address_autoconf = false;
        f.ipv6_address_interface_identifier = "";
        f.dhcpv6_duid = "";
        f.dhcpv6_no_release = false;
        f.dhcpv6_no_request_dns = false;
        f.dhcpv6_no_request_domain_name = false;
        f.dhcpv6_parameters_only = false;
        f.dhcpv6_rapid_commit = false;
        f.dhcpv6_temporary = false;
        f.pd = [];
        f.addresses = [];
      }), c);
      assert.deepEqual(names(ops), [
        "delete_ipv6_adjust_mss",
        "delete_ipv6_disable_forwarding",
        "delete_ipv6_address_autoconf",
        "delete_dhcpv6_duid",
        "delete_dhcpv6_no_release",
        "delete_dhcpv6_parameters_only",
        "delete_dhcpv6_rapid_commit",
        "delete_dhcpv6_temporary",
        "delete_dhcpv6_pd",
      ]);
    }
    // One hidden flag alone keeps the section.
    const dns = bare({ dhcpv6_options: { ...NO_DHCPV6, duid: "00:01", no_request_dns: true } });
    for (const c of [caps(true, { dhcpv6_no_request_dns: false }), null]) {
      assert.deepEqual(
        pppoeUpdateOps(dns, edit(dns, (f) => { f.dhcpv6_duid = ""; f.dhcpv6_no_request_dns = false; }), c),
        [{ op: "delete_dhcpv6_duid" }],
      );
    }
    const domain = bare({ dhcpv6_options: { ...NO_DHCPV6, duid: "00:01", no_request_domain_name: true } });
    assert.deepEqual(
      pppoeUpdateOps(domain, edit(domain, (f) => { f.dhcpv6_duid = ""; }), caps(true, { dhcpv6_no_request_domain_name: false })),
      [{ op: "delete_dhcpv6_duid" }],
    );
  });
});

describe("address dhcpv6", () => {
  it("sets the capability value when checked and deletes that value when unchecked", () => {
    assert.deepEqual(
      pppoeUpdateOps(bare(), edit(bare(), (f) => { f.addresses = ["dhcpv6"]; }), CAPS15),
      [{ op: "set_address", value: "dhcpv6" }],
    );
    const on = bare({ addresses: ["dhcpv6"] });
    assert.deepEqual(
      pppoeUpdateOps(on, edit(on, (f) => { f.addresses = []; }), CAPS15),
      [{ op: "delete_address", value: "dhcpv6" }],
    );
    assert.deepEqual(pppoeUpdateOps(on, pppoeForm(on), CAPS15), []);
    assert.deepEqual(pppoeUpdateOps(bare(), pppoeForm(bare()), CAPS15), []);
  });

  it("is never sent to a device without the leaf", () => {
    const on = bare({ addresses: ["dhcpv6"] });
    for (const c of [CAPS14, null, { ...CAPS15, values: { ...CAPS15.values, address: [] } }]) {
      assert.deepEqual(pppoeUpdateOps(on, edit(on, (f) => { f.addresses = []; }), c), []);
      assert.deepEqual(pppoeUpdateOps(bare(), edit(bare(), (f) => { f.addresses = ["dhcpv6"]; }), c), []);
    }
  });
});

describe("dhcpv6 options and prefix delegation", () => {
  it("toggles each leaf", () => {
    const loaded = full();
    assert.deepEqual(
      pppoeUpdateOps(loaded, edit(loaded, (f) => {
        f.dhcpv6_duid = "00:02";
        f.dhcpv6_no_release = false;
        f.dhcpv6_no_request_dns = false;
        f.dhcpv6_no_request_domain_name = false;
        f.dhcpv6_parameters_only = false;
        f.dhcpv6_rapid_commit = false;
        f.dhcpv6_temporary = false;
      }), CAPS15),
      [
        { op: "set_dhcpv6_duid", value: "00:02" },
        { op: "delete_dhcpv6_no_release" },
        { op: "delete_dhcpv6_no_request_dns" },
        { op: "delete_dhcpv6_no_request_domain_name" },
        { op: "delete_dhcpv6_parameters_only" },
        { op: "delete_dhcpv6_rapid_commit" },
        { op: "delete_dhcpv6_temporary" },
      ],
    );
  });

  it("deletes the whole section when the edit empties it", () => {
    const loaded = full();
    const ops = pppoeUpdateOps(loaded, edit(loaded, (f) => {
      f.dhcpv6_duid = "";
      f.dhcpv6_no_release = false;
      f.dhcpv6_no_request_dns = false;
      f.dhcpv6_no_request_domain_name = false;
      f.dhcpv6_parameters_only = false;
      f.dhcpv6_rapid_commit = false;
      f.dhcpv6_temporary = false;
      f.pd = [];
    }), CAPS15);
    assert.deepEqual(ops, [{ op: "delete_dhcpv6_options" }]);
    const pdOnly = bare({ dhcpv6_options: { ...NO_DHCPV6, pd: [{ instance: "0", length: null, interfaces: [] }] } });
    assert.deepEqual(pppoeUpdateOps(pdOnly, edit(pdOnly, (f) => { f.pd = []; }), CAPS14), [{ op: "delete_dhcpv6_options" }]);
  });

  it("deletes pd as one node when every instance goes and other leaves stay", () => {
    const loaded = full();
    assert.deepEqual(pppoeUpdateOps(loaded, edit(loaded, (f) => { f.pd = []; }), CAPS15), [{ op: "delete_dhcpv6_pd" }]);
  });

  it("diffs instances and delegated interfaces without re-creating a kept one", () => {
    const loaded = full();
    const ops = pppoeUpdateOps(loaded, edit(loaded, (f) => {
      f.pd = [
        {
          instance: " 0 ",
          length: "",
          interfaces: [
            { name: "eth1", address: "", sla_id: "7" },
            { name: " eth5 ", address: " 0 ", sla_id: "" },
            { name: "eth6", address: "", sla_id: "" },
          ],
        },
        { instance: "4", length: "60", interfaces: [] },
        { instance: "5", length: "", interfaces: [] },
        { instance: "", length: "", interfaces: [{ name: "", address: "", sla_id: "" }] },
      ];
    }), CAPS15);
    assert.deepEqual(ops, [
      { op: "delete_dhcpv6_pd_instance", value: "3" },
      { op: "delete_dhcpv6_pd_length", value: "0" },
      { op: "delete_dhcpv6_pd_interface", value: "0:eth2" },
      { op: "delete_dhcpv6_pd_interface_address", value: "0:eth1" },
      { op: "set_dhcpv6_pd_interface_sla_id", value: "0:eth1:7" },
      { op: "set_dhcpv6_pd_interface_address", value: "0:eth5:0" },
      { op: "set_dhcpv6_pd_interface", value: "0:eth6" },
      { op: "set_dhcpv6_pd_length", value: "4:60" },
      { op: "set_dhcpv6_pd_instance", value: "5" },
    ]);
  });

  it("reaches the remaining leaf ops", () => {
    const loaded = full();
    assert.deepEqual(
      pppoeUpdateOps(loaded, edit(loaded, (f) => {
        f.pd[0].length = "48";
        f.pd[0].interfaces[0].address = "9";
        f.pd[0].interfaces[0].sla_id = "";
      }), CAPS15),
      [
        { op: "set_dhcpv6_pd_length", value: "0:48" },
        { op: "set_dhcpv6_pd_interface_address", value: "0:eth1:9" },
        { op: "delete_dhcpv6_pd_interface_sla_id", value: "0:eth1" },
      ],
    );
    // The last delegated interface of an instance goes alone; the instance stays.
    const one = bare({
      dhcpv6_options: { ...NO_DHCPV6, pd: [{ instance: "0", length: null, interfaces: [{ name: "eth1", address: null, sla_id: null }] }] },
    });
    assert.deepEqual(
      pppoeUpdateOps(one, edit(one, (f) => { f.pd[0].interfaces = []; }), CAPS14),
      [{ op: "delete_dhcpv6_pd_interface", value: "0:eth1" }],
    );
  });

  it("refuses bad rows instead of dropping them", () => {
    const pd = (rows: PppoeForm["pd"]) => newForm((f) => { f.pd = rows; });
    const iface = (name: string, address = "", sla_id = "") => ({ name, address, sla_id });
    assert.equal(key(null, pd([{ instance: " ", length: "56", interfaces: [] }])), "pdInstanceRequired");
    assert.equal(key(null, pd([{ instance: "", length: "", interfaces: [iface("eth1")] }])), "pdInstanceRequired");
    assert.equal(key(null, pd([{ instance: "", length: "", interfaces: [iface("")] }])), null);
    for (const [instance, ok] of [["0", true], ["4294967295", true], ["4294967296", false], ["a", false], ["-1", false]] as const) {
      assert.equal(key(null, pd([{ instance, length: "", interfaces: [] }])), ok ? null : "pdInstanceRange", instance);
    }
    assert.deepEqual(pppoeProblem(null, pd([{ instance: "4294967296", length: "", interfaces: [] }]), CAPS15), { problem: "pdInstanceRange", params: { instance: "4294967296", ...RANGES.pd_id } });
    const narrow = { ...CAPS15, ranges: { ...RANGES, pd_id: { min: 2, max: 3 }, pd_interface_address: { min: 4, max: 5 } } };
    assert.equal(pppoeProblem(null, pd([{ instance: "1", length: "", interfaces: [] }]), narrow)?.problem, "pdInstanceRange");
    assert.equal(pppoeProblem(null, pd([{ instance: "2", length: "", interfaces: [iface("eth1", "3")] }]), narrow)?.problem, "pdAddressRange");
    assert.deepEqual(
      pppoeProblem(null, pd([{ instance: "1", length: "", interfaces: [] }, { instance: " 1 ", length: "", interfaces: [] }]), CAPS15),
      { problem: "pdInstanceDuplicate", params: { instance: "1" } },
    );
    for (const [length, ok] of [["32", true], ["64", true], ["31", false], ["65", false], ["64e", false], ["4.5", false]] as const) {
      assert.equal(key(null, pd([{ instance: "1", length, interfaces: [] }])), ok ? null : "pdLengthRange", length);
    }
    assert.deepEqual(pppoeProblem(null, pd([{ instance: "1", length: "65", interfaces: [] }]), CAPS15), { problem: "pdLengthRange", params: { instance: "1", ...RANGES.pd_length } });
    assert.equal(key(null, pd([{ instance: "1", length: "", interfaces: [iface("", "1")] }])), "pdInterfaceRequired");
    assert.equal(key(null, pd([{ instance: "1", length: "", interfaces: [iface(" ", "", "1")] }])), "pdInterfaceRequired");
    assert.deepEqual(
      pppoeProblem(null, pd([{ instance: "1", length: "", interfaces: [iface("eth1"), iface(" eth1 ")] }]), CAPS15),
      { problem: "pdInterfaceDuplicate", params: { instance: "1", name: "eth1" } },
    );
    // The same interface and the same sla-id may sit in two instances or two rows.
    assert.equal(key(null, pd([
      { instance: "1", length: "", interfaces: [iface("eth1", "0", "5"), iface("eth2", "0", "5")] },
      { instance: "2", length: "", interfaces: [iface("eth1")] },
    ])), null);
    for (const [address, ok] of [["0", true], ["4294967295", true], ["4294967296", false], ["x", false], ["-1", false]] as const) {
      assert.equal(key(null, pd([{ instance: "1", length: "", interfaces: [iface("eth1", address)] }])), ok ? null : "pdAddressRange", address);
    }
    assert.deepEqual(pppoeProblem(null, pd([{ instance: "1", length: "", interfaces: [iface("eth1", "x")] }]), CAPS15), { problem: "pdAddressRange", params: { instance: "1", name: "eth1", ...RANGES.pd_interface_address } });
    for (const [sla, ok] of [["0", true], ["65535", true], ["65536", false], ["1e1", false]] as const) {
      assert.equal(key(null, pd([{ instance: "1", length: "", interfaces: [iface("eth1", "", sla)] }])), ok ? null : "pdSlaIdRange", sla);
    }
    assert.deepEqual(pppoeProblem(null, pd([{ instance: "1", length: "", interfaces: [iface("eth1", "", "70000")] }]), CAPS15), { problem: "pdSlaIdRange", params: { instance: "1", name: "eth1", ...RANGES.pd_sla_id } });
  });
});

describe("mirror and redirect", () => {
  const mirrored = () => bare({ mirror_configured: true, mirror_ingress: "eth1", mirror_egress: "eth2" });

  it("deletes one cleared leaf while the other stays", () => {
    assert.deepEqual(
      pppoeUpdateOps(mirrored(), edit(mirrored(), (f) => { f.mirror_ingress = ""; }), CAPS14),
      [{ op: "delete_mirror_ingress" }],
    );
    assert.deepEqual(
      pppoeUpdateOps(mirrored(), edit(mirrored(), (f) => { f.mirror_egress = ""; }), CAPS14),
      [{ op: "delete_mirror_egress" }],
    );
  });

  it("deletes the node when both end empty", () => {
    assert.deepEqual(
      pppoeUpdateOps(mirrored(), edit(mirrored(), (f) => { f.mirror_ingress = ""; f.mirror_egress = ""; }), CAPS14),
      [{ op: "delete_mirror" }],
    );
  });

  it("removes a bare mirror node before setting redirect, and leaves it alone otherwise", () => {
    const bareMirror = bare({ mirror_configured: true });
    assert.deepEqual(
      pppoeUpdateOps(bareMirror, edit(bareMirror, (f) => { f.redirect = "eth5"; }), CAPS14),
      [{ op: "delete_mirror" }, { op: "set_redirect", value: "eth5" }],
    );
    assert.deepEqual(
      pppoeUpdateOps(bareMirror, edit(bareMirror, (f) => { f.description = "d"; }), CAPS14),
      [{ op: "set_interface_description", value: "d" }],
    );
    assert.deepEqual(
      pppoeUpdateOps(bareMirror, edit(bareMirror, (f) => { f.mirror_ingress = "eth1"; }), CAPS14),
      [{ op: "set_mirror_ingress", value: "eth1" }],
    );
  });

  it("refuses mirror or redirect to itself and mirror with redirect", () => {
    assert.equal(key(bare(), edit(bare(), (f) => { f.mirror_ingress = "pppoe0"; })), "mirrorSelf");
    assert.equal(key(bare(), edit(bare(), (f) => { f.mirror_egress = " pppoe0 "; })), "mirrorSelf");
    assert.equal(key(null, newForm((f) => { f.name = "pppoe7"; f.mirror_egress = "pppoe7"; })), "mirrorSelf");
    assert.equal(key(bare(), edit(bare(), (f) => { f.redirect = "pppoe0"; })), "redirectSelf");
    assert.equal(key(null, newForm((f) => { f.name = "pppoe7"; f.redirect = "pppoe7"; })), "redirectSelf");
    assert.equal(key(bare(), edit(bare(), (f) => { f.mirror_ingress = "eth1"; f.redirect = "eth2"; })), "mirrorWithRedirect");
    assert.equal(key(mirrored(), edit(mirrored(), (f) => { f.redirect = "eth5"; })), "mirrorWithRedirect");
    assert.equal(key(mirrored(), edit(mirrored(), (f) => { f.mirror_ingress = ""; f.mirror_egress = ""; f.redirect = "eth5"; })), null);
  });
});

describe("save checks", () => {
  it("checks the name on create only", () => {
    assert.equal(key(null, newForm((f) => { f.name = " "; })), "nameRequired");
    assert.equal(key(null, newForm((f) => { f.name = "ppp0"; })), "namePattern");
    assert.equal(key(null, newForm((f) => { f.name = "pppoe"; })), "namePattern");
    assert.equal(key(null, newForm((f) => { f.name = "pppoe1x"; })), "namePattern");
    assert.deepEqual(
      pppoeProblem(null, newForm((f) => { f.name = " pppoe1 "; }), CAPS14, { existingNames: ["pppoe0", "pppoe1"] }),
      { problem: "nameExists", params: { name: "pppoe1" } },
    );
    assert.equal(key(null, newForm((f) => { f.name = "pppoe2"; }), CAPS14, { existingNames: ["pppoe0", "pppoe1"] }), null);
    // An edit keeps its name, whatever the other interfaces are called.
    assert.equal(key(bare(), pppoeForm(bare()), CAPS14, { existingNames: ["pppoe0"] }), null);
  });

  it("requires the source interface on create and edit", () => {
    assert.equal(key(null, pppoeForm(null)), "sourceInterfaceRequired");
    assert.equal(key(bare(), edit(bare(), (f) => { f.source_interface = " "; })), "sourceInterfaceRequired");
  });

  it("checks the text leaves against the lab validators", () => {
    const set = (change: (f: PppoeForm) => void) => key(null, newForm(change));
    assert.equal(set((f) => { f.description = "d".repeat(DESCRIPTION_MAX_BYTES); }), null);
    assert.equal(set((f) => { f.description = "d".repeat(DESCRIPTION_MAX_BYTES + 1); }), "descriptionTooLong");
    // The limit is in UTF-8 bytes: 85 CJK characters are 255 bytes, 86 are 258 and the lab refuses them.
    assert.equal(set((f) => { f.description = "中".repeat(85); }), null);
    assert.equal(set((f) => { f.description = "中".repeat(86); }), "descriptionTooLong");
    assert.deepEqual(pppoeProblem(null, newForm((f) => { f.description = "it's"; }), CAPS15), { problem: "descriptionQuote", params: { character: "'" } });
    assert.deepEqual(pppoeProblem(null, newForm((f) => { f.description = "a\nb"; }), CAPS15), { problem: "descriptionMultiline", params: {} });
    assert.equal(set((f) => { f.access_concentrator = "ac_1-A"; }), null);
    assert.equal(set((f) => { f.access_concentrator = "ac 1"; }), "accessConcentratorInvalid");
    assert.equal(set((f) => { f.access_concentrator = "ac.1"; }), "accessConcentratorInvalid");
    assert.equal(set((f) => { f.service_name = "isp1"; }), null);
    assert.equal(set((f) => { f.service_name = "isp-1"; }), "serviceNameInvalid");
    assert.equal(set((f) => { f.local_address = "192.0.2.1"; f.remote_address = "192.0.2.2"; }), null);
    assert.equal(set((f) => { f.local_address = "192.0.2.1/24"; }), "localAddressInvalid");
    assert.equal(set((f) => { f.local_address = "2001:db8::1"; }), "localAddressInvalid");
    assert.equal(set((f) => { f.remote_address = "192.0.2.256"; }), "remoteAddressInvalid");
    assert.equal(set((f) => { f.remote_address = "010.0.0.1"; }), "remoteAddressInvalid");
    assert.equal(set((f) => { f.host_uniq = "ab"; }), null);
    assert.equal(set((f) => { f.host_uniq = "ab".repeat(HOST_UNIQ_MAX_BYTES); }), null);
    assert.equal(set((f) => { f.host_uniq = "ab".repeat(HOST_UNIQ_MAX_BYTES + 1); }), "hostUniqInvalid");
    assert.equal(set((f) => { f.host_uniq = "abc"; }), "hostUniqInvalid");
    assert.equal(set((f) => { f.host_uniq = "zz"; }), "hostUniqInvalid");
    assert.equal(set((f) => { f.dhcpv6_duid = "00"; }), null);
    assert.equal(set((f) => { f.dhcpv6_duid = "00:01:aB"; }), null);
    assert.equal(set((f) => { f.dhcpv6_duid = "00:1"; }), "duidInvalid");
    assert.equal(set((f) => { f.dhcpv6_duid = "0001"; }), "duidInvalid");
    assert.equal(set((f) => { f.ipv6_address_interface_identifier = "::1:2:3:4"; }), null);
    assert.equal(set((f) => { f.ipv6_address_interface_identifier = "1::1"; }), "interfaceIdentifierInvalid");
    // Hidden on 1.4, so not checked there.
    assert.equal(key(null, newForm((f) => { f.ipv6_address_interface_identifier = "1::1"; }), CAPS14), null);
  });

  it("checks every numeric leaf with its served range, and bad text is a problem, not a delete", () => {
    const table: [keyof PppoeForm, PppoeProblemKey, { min: number; max: number }][] = [
      ["mtu", "mtuRange", RANGES.mtu],
      ["mru", "mruRange", RANGES.mru],
      ["holdoff", "holdoffRange", RANGES.holdoff],
      ["idle_timeout", "idleTimeoutRange", RANGES.idle_timeout],
      ["default_route_distance", "defaultRouteDistanceRange", RANGES.default_route_distance],
    ];
    for (const [field, problemKey, range] of table) {
      // An MRU must also fit the MTU, so the MTU rides along at its top.
      const with_ = (value: string) => newForm((f) => {
        if (field === "mru") f.mtu = String(RANGES.mtu.max);
        Object.assign(f, { [field]: value });
      });
      const top = field === "mru" ? RANGES.mtu.max : range.max;
      assert.equal(key(null, with_(String(range.min))), null, `${field} min`);
      assert.equal(key(null, with_(String(top))), null, `${field} max`);
      assert.deepEqual(pppoeProblem(null, with_(String(range.max + 1)), CAPS15), { problem: problemKey, params: { ...range } }, field);
      if (range.min > 0) assert.equal(key(null, with_(String(range.min - 1))), problemKey, `${field} below`);
      for (const bad of ["64e", "1e3", "12.5", "-1", "abc"]) assert.equal(key(null, with_(bad)), problemKey, `${field} ${bad}`);
    }
    // adjust-mss: up to 65534 (65535 fails at apply) or the clamp keyword; the problem names both.
    for (const [field, problemKey] of [["ip_adjust_mss", "ipAdjustMssInvalid"], ["ipv6_adjust_mss", "ipv6AdjustMssInvalid"]] as const) {
      for (const bad of ["535", "65535", "clamp", "1e3", CUSTOM_UNTYPED]) {
        assert.deepEqual(
          pppoeProblem(null, newForm((f) => { f[field] = bad; }), CAPS15),
          { problem: problemKey, params: { ...RANGES.adjust_mss }, lists: { keywords: [CLAMP_MSS_TO_PMTU] } },
          `${field} ${bad}`,
        );
      }
      for (const good of ["536", "65534", CLAMP_MSS_TO_PMTU]) {
        assert.equal(key(null, newForm((f) => { f[field] = ` ${good} `; })), null, `${field} ${good}`);
      }
    }
    // A number field holding bad text on an edit blocks the save; it never turns into the leaf delete.
    const loaded = bare({ holdoff: "30" });
    assert.equal(key(loaded, edit(loaded, (f) => { f.holdoff = "64e"; })), "holdoffRange");
  });

  it("follows the served ranges and keywords", () => {
    const served: PppoeCapabilities = {
      ...CAPS15,
      ranges: { ...RANGES, holdoff: { min: 5, max: 6 }, adjust_mss: { min: 600, max: 700 } },
      values: { ...CAPS15.values, adjust_mss_keywords: ["other"] },
    };
    const holdoff = newForm((f) => { f.holdoff = "7"; });
    assert.deepEqual(pppoeProblem(null, holdoff, served), { problem: "holdoffRange", params: { min: 5, max: 6 } });
    assert.equal(pppoeProblem(null, holdoff, CAPS15), null);
    const mss = (value: string) => pppoeProblem(null, newForm((f) => { f.ipv6_adjust_mss = value; }), served);
    assert.deepEqual(mss("536"), { problem: "ipv6AdjustMssInvalid", params: { min: 600, max: 700 }, lists: { keywords: ["other"] } });
    assert.equal(mss("other"), null);
  });

  it("refuses a save while the capabilities are not loaded", () => {
    assert.deepEqual(pppoeProblem(null, newForm(() => {}), null), { problem: "capabilitiesMissing", params: {} });
    assert.deepEqual(pppoeProblem(bare(), pppoeForm(bare()), null), { problem: "capabilitiesMissing", params: {} });
  });

  it("applies the MTU range only to a changed MTU", () => {
    const low = bare({ mtu: "1000" });
    assert.equal(key(low, edit(low, (f) => { f.description = "d"; })), null);
    assert.equal(key(low, edit(low, (f) => { f.mtu = "1001"; })), "mtuRange");
    assert.equal(key(low, edit(low, (f) => { f.mtu = "1280"; })), null);
    assert.equal(key(low, edit(low, (f) => { f.mtu = ""; })), null);
    assert.equal(key(null, newForm((f) => { f.mtu = "1279"; })), "mtuRange");
  });

  it("keeps the MRU at or below the effective MTU when the save changes either", () => {
    assert.deepEqual(pppoeProblem(null, newForm((f) => { f.mru = "1500"; }), CAPS14), { problem: "mruAboveMtu", params: { mtu: "1492" } });
    assert.equal(key(null, newForm((f) => { f.mru = "1492"; })), null);
    assert.equal(key(null, newForm((f) => { f.mtu = "1400"; f.mru = "1400"; })), null);
    assert.equal(key(null, newForm((f) => { f.mtu = "1400"; f.mru = "1401"; })), "mruAboveMtu");
    const loaded = bare({ mru: "1492" });
    assert.deepEqual(pppoeProblem(loaded, edit(loaded, (f) => { f.mtu = "1400"; }), CAPS14), { problem: "mruAboveMtu", params: { mtu: "1400" } });
    assert.equal(key(loaded, edit(loaded, (f) => { f.mtu = "1400"; f.mru = ""; })), null);
    // Clearing the MTU falls back to the device default.
    const both = bare({ mtu: "1500", mru: "1500" });
    assert.equal(key(both, edit(both, (f) => { f.mtu = ""; })), "mruAboveMtu");
    // A stored pair the save leaves alone does not block an unrelated edit.
    const odd = bare({ mtu: "1300", mru: "1400" });
    assert.equal(key(odd, edit(odd, (f) => { f.description = "d"; })), null);
    // The default is read from the capabilities.
    assert.equal(key(null, newForm((f) => { f.mru = "1500"; }), { ...CAPS14, defaults: { ...CAPS14.defaults, mtu: "1500" } }), null);
  });

  it("refuses connect-on-demand together with a VRF", () => {
    assert.equal(key(null, newForm((f) => { f.connect_on_demand = true; f.vrf = "red"; })), "onDemandWithVrf");
    assert.equal(key(null, newForm((f) => { f.connect_on_demand = true; f.idle_timeout = "60"; })), null);
    assert.equal(key(null, newForm((f) => { f.vrf = "red"; f.idle_timeout = "60"; })), null);
  });
});

describe("delete", () => {
  it("deletes the interface as one node", () => {
    assert.deepEqual(pppoeDeleteOps(), [{ op: "delete_interface" }]);
  });
});

describe("service", () => {
  function stub() {
    const sent: [string, PppoeBatchOperation[]][] = [];
    const service = Object.create(pppoeService) as typeof pppoeService;
    service.batchConfigure = async (name: string, operations: PppoeBatchOperation[]) => {
      sent.push([name, operations]);
      return { success: true };
    };
    return { service, sent };
  }

  it("sends the exact normalized diff", async () => {
    const { service, sent } = stub();
    const loaded = bare({ authentication: { username: "user", password: MASKED_SECRET } });
    await service.updateInterface(loaded, pppoeForm(loaded), CAPS15);
    await service.updateInterface(
      loaded,
      edit(loaded, (f) => {
        f.description = "  uplink ";
        f.username = " user ";
        f.password = MASKED_SECRET;
        f.mtu = " ";
        f.pd = [{ instance: " 1 ", length: " 56 ", interfaces: [{ name: " ", address: "", sla_id: "" }] }];
      }),
      CAPS15,
    );
    await service.createInterface(newForm((f) => {
      f.name = " pppoe3 ";
      f.username = " u ";
      f.password = " p ";
    }), CAPS14);
    await service.deleteInterface("pppoe0");
    assert.deepEqual(sent, [
      ["pppoe0", []],
      ["pppoe0", [
        { op: "set_interface_description", value: "uplink" },
        { op: "set_dhcpv6_pd_length", value: "1:56" },
      ]],
      ["pppoe3", [
        { op: "set_source_interface", value: "eth0" },
        { op: "set_authentication_username", value: "u" },
        { op: "set_authentication_password", value: " p " },
      ]],
      ["pppoe0", [{ op: "delete_interface" }]],
    ]);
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
      assert.deepEqual(await pppoeService.batchConfigure("pppoe0", []), { success: true });
      assert.deepEqual(posts, []);
    });
  });

  it("posts once and returns the result, with no refresh after it", async () => {
    await withPost({ success: true }, async (posts) => {
      assert.deepEqual(await pppoeService.batchConfigure("pppoe0", [{ op: "set_interface_disable" }]), { success: true });
      assert.deepEqual(posts, [
        ["/vyos/pppoe/batch", { interface: "pppoe0", operations: [{ op: "set_interface_disable" }] }],
      ]);
    });
  });

  it("throws the device error of a rejected commit", async () => {
    await withPost({ success: false, error: "Physical source-interface required" }, async () => {
      await assert.rejects(pppoeService.batchConfigure("pppoe0", [{ op: "set_interface_disable" }]), (err: unknown) => {
        const detail = "Physical source-interface required";
        assert.deepEqual(err, { message: detail, status: 200, details: { detail } });
        // The dialogs show it through caughtMessage, never a transport string.
        assert.equal(caughtMessage(err, "fallback"), detail);
        return true;
      });
    });
    await withPost({ success: false }, async () => {
      // No device text: the dialog's translated fallback.
      await assert.rejects(pppoeService.batchConfigure("pppoe0", [{ op: "set_interface_disable" }]), (err: unknown) => {
        assert.equal(caughtMessage(err, "fallback"), "fallback");
        return true;
      });
    });
  });
});

describe("source locks", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

  const client = read("./pppoe.ts");
  const saveOps = read("./pppoe-save-ops.ts");
  const modal = read("../../components/interfaces/PppoeModal.tsx");
  const deleteActions = read("../../components/interfaces/useInterfaceDeleteActions.tsx");
  const page = read("../../app/network/interfaces/page.tsx");

  it("has no refresh call, no version sniffing and no removed op", () => {
    for (const source of [client, saveOps, modal, deleteActions]) {
      assert.equal(source.includes("/vyos/config/refresh"), false);
      assert.equal(source.includes("refreshConfig"), false);
      assert.equal(source.includes("version_info"), false);
      assert.equal(source.includes("is_1_5"), false);
      assert.equal(source.includes("clamp_to_pmtu"), false);
    }
  });

  it("never names the three ops the device rejects, nor the address node delete", () => {
    for (const op of [
      "delete_source_interface",
      "delete_authentication_username",
      "delete_authentication_password",
      "delete_addresses",
    ]) {
      assert.equal(saveOps.includes(`"${op}"`), false, op);
    }
  });

  it("keeps the password input a masked field that cannot truncate", () => {
    const start = modal.indexOf('id="pppoe-pass"');
    assert.notEqual(start, -1);
    const input = modal.slice(start, modal.indexOf("/>", start));
    assert.match(modal.slice(0, start), /<SecretInput\s+$/);
    assert.equal(input.includes("value={form.password}"), true);
    assert.equal(modal.includes("maxLength={DESCRIPTION_MAX_BYTES}"), true);
    assert.equal(modal.split("maxLength").length, 2);
  });

  it("reads lists, defaults and gates from the capabilities", () => {
    assert.equal(modal.includes('names={pppoeValues(capabilities, "source_validation")}'), true);
    // No literal Select: both adjust-mss fields are the shared control.
    assert.equal(modal.includes("<SelectItem "), false);
    const fields = modal.match(/<AdjustMssField[\s\S]*?\/>/g) ?? [];
    assert.equal(fields.length, 2);
    for (const field of fields) {
      assert.match(field, /range=\{ranges\?\.adjust_mss\}/);
      assert.match(field, /keywords=\{capabilities\?\.values\.adjust_mss_keywords\}/);
    }
    assert.equal(modal.includes('from "@/components/interfaces/AdjustMssField"'), true);
    assert.equal(/\bmssMode\b|MssCustom/.test(modal), false);
    assert.equal(modal.includes("Checkbox id={`${id}-clamp`}"), false);
    assert.equal(modal.includes('type="number"'), false);
    assert.equal(modal.includes("<form noValidate"), true);
    assert.equal(modal.includes("<FormErrorLine message={error} />"), true);
    assert.equal(deleteActions.includes("() => pppoeService.deleteInterface(iface.name),"), true);
    for (const leaf of ["mtu", "default_route_distance", "dhcpv6_pd_length"]) {
      assert.equal(modal.includes(`defaultText("${leaf}"`), true, leaf);
    }
    assert.equal(modal.includes("const dhcpv6Address = pppoeDhcpv6Address(capabilities);"), true);
    assert.equal(modal.includes("{dhcpv6Address && checkField("), true);
    for (const literal of ['"1492"', '"strict"', '"clamp-mss-to-pmtu"', "?? true", "?? ["]) {
      assert.equal(modal.includes(literal), false, literal);
    }
  });

  it("ignores close while a save or delete runs", () => {
    assert.equal(modal.includes("if (!next && loading) return;"), true);
    assert.equal(modal.includes("onOpenChange={handleOpenChange}"), true);
    assert.equal(modal.includes("onOpenChange={onOpenChange}"), false);
    assert.equal(modal.includes("instanceof Error"), false);
    // The delete is the page's shared confirm, which ignores a close while it runs.
    assert.equal(page.includes('return confirmOf(pppoeInterfaces, subject.name, loadData, deleteActions.pppoe);'), true);
  });

  it("offers every interface but itself as the source interface", () => {
    const start = modal.indexOf('id="pppoe-source"');
    assert.notEqual(start, -1);
    const select = modal.slice(start, modal.indexOf("/>", start));
    assert.equal(select.includes("filter={notSelf}"), true);
    assert.equal(select.includes("interfaces="), false);
    assert.equal(select.includes("placeholder="), false);
    assert.equal(modal.includes("availableEthernet"), false);
    assert.equal(page.includes("pppoeSourceInterfaces"), false);
    assert.equal(page.includes("availableEthernet"), false);
  });

  it("remounts the dialog per open from the page", () => {
    const modalMount = page.indexOf("<PppoeModal");
    assert.notEqual(modalMount, -1);
    assert.equal(page.slice(modalMount, modalMount + 80).includes("key={pppoeModalKey}"), true);
  });
});
