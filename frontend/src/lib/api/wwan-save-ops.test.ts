import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  isOwnProblem,
  wwanDefault,
  wwanDeleteOps,
  wwanForm,
  wwanProblem,
  wwanSaveOps,
  wwanSubCapabilities,
  wwanSupports,
  type WwanForm,
  type WwanProblem,
} from "./wwan-save-ops";
import { wwanService, type WwanCapabilities, type WwanFeature, type WwanInterface } from "./wwan";
import { MASKED_SECRET } from "./authentication-save-ops";
import { NO_DRAFTS, withDrafts } from "./ethernet-save-ops";
import { IPV6_MIN_MTU } from "../validators/ipv6-min-mtu";
import { apiClient } from "./client";
import { caughtMessage, thrownMessage } from "../api-error";
import type { EthernetOp } from "./types/ethernet";

// ============================================================================
// Fixtures
// ============================================================================

/** The capabilities `get_capabilities` serves (1.4.3 with `v15` false, rolling 1.5 with it true). */
function caps(v15: boolean): WwanCapabilities {
  const f = (supported: boolean) => ({ supported, description: "" });
  const r = (min: number, max: number) => ({ min, max });
  return {
    version: v15 ? "1.5" : "1.4.3",
    features: {
      address_ipv6_network: f(v15),
      dhcpv6_no_request_dns: f(v15),
      dhcpv6_no_request_domain_name: f(v15),
      ipv6_interface_identifier: f(v15),
    },
    values: {
      source_validation: ["strict", "loose", "disable"],
      accept_dad: ["0", "1", "2"],
      address_keywords: ["dhcp", "dhcpv6"],
      adjust_mss_keywords: ["clamp-mss-to-pmtu"],
    },
    ranges: {
      mtu: r(68, 1500),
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
    },
    defaults: { mtu: "1430", dhcpv6_pd_length: "64" },
    limits: { authentication_username: 128, authentication_password: v15 ? 512 : 128 },
  };
}
const CAPS14 = caps(false);
const CAPS15 = caps(true);
const NO_OTHERS: string[] = [];

/** A loaded wwan0 with its APN and nothing else, as GET /config sends it. */
function wwan(over: Partial<WwanInterface> = {}): WwanInterface {
  return {
    name: "wwan0",
    type: "wwan",
    addresses: [],
    description: null,
    mtu: null,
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
    apn: "internet",
    connect_on_demand: false,
    authentication: null,
    ...over,
  };
}

/** A loaded wwan0 with a stored username and password (the password comes back as the mask). */
const withLogin = () => wwan({ authentication: { username: "user", password: MASKED_SECRET } });

/** The form of `loaded` (null: a new wwan1 with an APN) after `change`. */
function edit(loaded: WwanInterface | null, change: (f: WwanForm) => void): WwanForm {
  const form = structuredClone(wwanForm(loaded));
  if (!loaded) {
    form.name = "wwan1";
    form.apn = "internet";
  }
  change(form);
  return form;
}

const op = (name: string, ...args: string[]): EthernetOp => ({ op: name, args });
const names = (ops: EthernetOp[]) => ops.map((o) => o.op);
const key = (p: WwanProblem | null) => p?.key ?? null;

/** The problem of a create after `change`. */
function create(change: (f: WwanForm) => void, others = NO_OTHERS, c: WwanCapabilities | null = CAPS15) {
  return wwanProblem(null, edit(null, change), c, others);
}

/** The problem and the ops of an edit of `loaded` after `change`. */
function saved(loaded: WwanInterface, change: (f: WwanForm) => void, c = CAPS15) {
  const form = edit(loaded, change);
  return { problem: wwanProblem(loaded, form, c, NO_OTHERS), ops: wwanSaveOps(loaded, form, c) };
}

// ============================================================================
// Emit
// ============================================================================

describe("wwanSaveOps", () => {
  it("creates with set_apn first, never the bare set_interface and never a MAC", () => {
    assert.deepEqual(wwanSaveOps(null, edit(null, () => {}), CAPS15), [op("set_apn", "internet")]);
    const ops = wwanSaveOps(
      null,
      edit(null, (f) => {
        f.apn = " a-b.c_d ";
        f.description = " uplink ";
        f.addresses = [" 2001:db8::1/64 ", "dhcp", "2001:db8::1/64"];
        f.mtu = "1400";
        f.mac = "00:53:00:00:00:01";
        f.vrf = "red";
        f.disable = true;
        f.disable_link_detect = true;
        f.username = " user ";
        f.password = " pa:ss ";
        f.connect_on_demand = true;
      }),
      CAPS15,
    );
    assert.deepEqual(ops, [
      op("set_apn", "a-b.c_d"),
      op("set_interface_description", "uplink"),
      op("set_interface_address", "2001:db8::1/64"),
      op("set_interface_address", "dhcp"),
      op("set_interface_mtu", "1400"),
      op("set_interface_vrf", "red"),
      op("set_interface_disable"),
      op("set_disable_link_detect"),
      op("set_authentication_username", "user"),
      // The password is sent as typed, spaces included.
      op("set_authentication_password", " pa:ss "),
      op("set_connect_on_demand"),
    ]);
    assert.ok(!names(ops).some((name) => name === "set_interface" || name.includes("mac")));
  });

  it("emits nothing for an untouched edit", () => {
    const loaded = wwan({
      description: "x",
      connect_on_demand: true,
      authentication: { username: "user", password: MASKED_SECRET },
      mirror: { configured: true, ingress: "eth3", egress: null },
    });
    loaded.dhcpv6_options.pd = [{ id: "7", length: null, interfaces: [] }];
    loaded.ipv6.accept_dad = "9";
    assert.deepEqual(wwanSaveOps(loaded, wwanForm(loaded), CAPS15), []);
    assert.deepEqual(wwanSaveOps(loaded, wwanForm(loaded), CAPS14), []);
    assert.equal(wwanProblem(loaded, wwanForm(loaded), CAPS15, NO_OTHERS), null);
  });

  it("changes the APN and never deletes it", () => {
    const loaded = wwan();
    assert.deepEqual(saved(loaded, (f) => { f.apn = "iot"; }).ops, [op("set_apn", "iot")]);
    assert.deepEqual(saved(loaded, (f) => { f.apn = "  "; }).ops, []);
  });

  it("sets a changed leaf and deletes a cleared one, never both, and never re-creates the interface", () => {
    const loaded = wwan({
      description: "old",
      mtu: "1400",
      vrf: "red",
      disable: true,
      disable_link_detect: true,
      connect_on_demand: true,
      addresses: ["192.0.2.1/24", "dhcp"],
      redirect: "eth4",
    });
    loaded.ip.adjust_mss = "1400";
    loaded.ip.disable_forwarding = true;
    const ops = saved(loaded, (f) => {
      f.description = "";
      f.mtu = "1430";
      f.vrf = "";
      f.disable = false;
      f.disable_link_detect = false;
      f.connect_on_demand = false;
      f.addresses = ["dhcp", "192.0.2.2/24"];
      f.redirect = "";
      f.ip.adjust_mss = "";
    }).ops;
    assert.deepEqual(ops, [
      op("delete_interface_description"),
      op("delete_interface_address", "192.0.2.1/24"),
      op("set_interface_address", "192.0.2.2/24"),
      op("set_interface_mtu", "1430"),
      op("delete_interface_vrf"),
      op("delete_interface_disable"),
      op("delete_disable_link_detect"),
      op("delete_redirect"),
      op("delete_ip_adjust_mss"),
      op("delete_connect_on_demand"),
    ]);
    assert.ok(!names(ops).includes("delete_interface") && !names(ops).includes("set_apn"));
  });

  it("deletes a section the edit empties as one node, and a bare mirror before a redirect", () => {
    const loaded = wwan({ mirror: { configured: true, ingress: "eth1", egress: "eth2" } });
    loaded.dhcp_options.mtu = true;
    loaded.dhcp_options.reject = ["192.0.2.9"];
    loaded.dhcpv6_options.rapid_commit = true;
    loaded.ip.enable_proxy_arp = true;
    loaded.ipv6.address_autoconf = true;
    loaded.ipv6.address_eui64 = ["2001:db8:1::/64"];
    const empty = wwanForm(null);
    const ops = saved(loaded, (f) => {
      f.dhcp_options = structuredClone(empty.dhcp_options);
      f.dhcpv6_options = structuredClone(empty.dhcpv6_options);
      f.ip = structuredClone(empty.ip);
      f.ipv6 = structuredClone(empty.ipv6);
      f.mirror_ingress = "";
      f.mirror_egress = "";
    }).ops;
    assert.deepEqual(ops, [
      op("delete_mirror"),
      op("delete_dhcp_options"),
      op("delete_dhcpv6_options"),
      op("delete_ip"),
      op("delete_ipv6"),
    ]);
    // The `ipv6 address` group alone, while another ipv6 leaf stays.
    loaded.ipv6.disable_forwarding = true;
    assert.deepEqual(
      saved(loaded, (f) => { f.ipv6.address_autoconf = false; f.ipv6.address_eui64 = []; }).ops,
      [op("delete_ipv6_address")],
    );
    // A bare `mirror` node still blocks a redirect, so it goes with the save that sets one.
    const bare = wwan({ mirror: { configured: true, ingress: null, egress: null } });
    assert.deepEqual(saved(bare, (f) => { f.redirect = "eth5"; }).ops, [op("delete_mirror"), op("set_redirect", "eth5")]);
    assert.deepEqual(saved(bare, (f) => { f.description = "x"; }).ops, [op("set_interface_description", "x")]);
  });

  it("sends the DHCP `mtu` leaf as a flag", () => {
    assert.deepEqual(saved(wwan(), (f) => { f.dhcp_options.mtu = true; }).ops, [op("set_dhcp_options_mtu")]);
    const loaded = wwan();
    loaded.dhcp_options.mtu = true;
    loaded.dhcp_options.host_name = "host1";
    assert.deepEqual(saved(loaded, (f) => { f.dhcp_options.mtu = false; }).ops, [op("delete_dhcp_options_mtu")]);
  });

  it("sends no version-only leaf to a device that lacks it", () => {
    const change = (f: WwanForm) => {
      f.dhcpv6_options.no_request_dns = true;
      f.dhcpv6_options.no_request_domain_name = true;
      f.ipv6.address_interface_identifier = "::1:2";
    };
    assert.deepEqual(saved(wwan(), change, CAPS15).ops, [
      op("set_dhcpv6_options_no_request_dns"),
      op("set_dhcpv6_options_no_request_domain_name"),
      op("set_ipv6_address_interface_identifier", "::1:2"),
    ]);
    assert.deepEqual(saved(wwan(), change, CAPS14), { problem: null, ops: [] });
    // Each flag gates its own leaf, on the emit and on the check.
    const only = (feature: WwanFeature): WwanCapabilities => ({
      ...CAPS14,
      features: { ...CAPS14.features, [feature]: { supported: true, description: "" } },
    });
    assert.deepEqual(names(saved(wwan(), change, only("dhcpv6_no_request_dns")).ops), ["set_dhcpv6_options_no_request_dns"]);
    assert.deepEqual(names(saved(wwan(), change, only("dhcpv6_no_request_domain_name")).ops), [
      "set_dhcpv6_options_no_request_domain_name",
    ]);
    assert.deepEqual(names(saved(wwan(), change, only("ipv6_interface_identifier")).ops), [
      "set_ipv6_address_interface_identifier",
    ]);
    assert.equal(key(saved(wwan(), (f) => { f.ipv6.address_interface_identifier = "1:2"; }, CAPS15).problem), "interfaceIdentifierInvalid");
    assert.equal(saved(wwan(), (f) => { f.ipv6.address_interface_identifier = "1:2"; }, CAPS14).problem, null);
    assert.equal(wwanSupports(null, "dhcpv6_no_request_dns"), false);
  });

  it("deletes the whole interface with a name-only op", () => {
    assert.deepEqual(wwanDeleteOps(), [op("delete_interface")]);
  });
});

describe("the WWAN username and password", () => {
  it("sets both on a create and refuses one without the other", () => {
    assert.equal(key(create((f) => { f.username = "user"; })), "authenticationIncomplete");
    assert.equal(key(create((f) => { f.password = "secret"; })), "authenticationIncomplete");
    assert.equal(create((f) => { f.username = "user"; f.password = "secret"; }), null);
    const problem = create((f) => { f.username = "user"; });
    assert.ok(problem && isOwnProblem(problem));
    assert.deepEqual(problem, { area: "connection", source: "authentication", key: "authenticationIncomplete" });
  });

  it("keeps a stored password the form left as the mask", () => {
    const loaded = withLogin();
    assert.equal(wwanForm(loaded).password, MASKED_SECRET);
    assert.deepEqual(saved(loaded, (f) => { f.username = "other"; }), {
      problem: null,
      ops: [op("set_authentication_username", "other")],
    });
    assert.deepEqual(saved(loaded, (f) => { f.password = "new:secret"; }), {
      problem: null,
      ops: [op("set_authentication_password", "new:secret")],
    });
  });

  it("removes the node when both are cleared and never deletes one leaf", () => {
    const loaded = withLogin();
    assert.deepEqual(saved(loaded, (f) => { f.username = ""; f.password = ""; }), {
      problem: null,
      ops: [op("delete_authentication")],
    });
    assert.equal(key(saved(loaded, (f) => { f.password = ""; }).problem), "authenticationIncomplete");
    assert.equal(key(saved(loaded, (f) => { f.username = " "; }).problem), "authenticationIncomplete");
    for (const change of [
      (f: WwanForm) => { f.username = ""; f.password = ""; },
      (f: WwanForm) => { f.username = "other"; f.password = "x"; },
    ]) {
      const ops = names(saved(loaded, change).ops);
      assert.ok(!ops.includes("delete_authentication_username") && !ops.includes("delete_authentication_password"));
    }
  });

  it("never takes the mask as a new password, nor a value typed around a stored one", () => {
    assert.deepEqual(create((f) => { f.username = "user"; f.password = MASKED_SECRET; }), {
      area: "connection",
      source: "authentication",
      key: "passwordMask",
      values: { mask: MASKED_SECRET },
    });
    const loaded = withLogin();
    for (const typed of [`${MASKED_SECRET}new`, `new${MASKED_SECRET}`, `a${MASKED_SECRET}b`, ` ${MASKED_SECRET}`]) {
      assert.equal(key(saved(loaded, (f) => { f.password = typed; }).problem), "passwordContainsMask", typed);
    }
    // Checked before the length, so the message names the way out.
    assert.equal(key(saved(loaded, (f) => { f.password = MASKED_SECRET + "x".repeat(600); }).problem), "passwordContainsMask");
    // With no stored password, a value that holds the mask is a password like any other.
    assert.equal(create((f) => { f.username = "user"; f.password = `a${MASKED_SECRET}b`; }), null);
  });

  it("reads each length limit from the served capabilities and takes ASCII only", () => {
    const login = (username: string, password: string) => (f: WwanForm) => { f.username = username; f.password = password; };
    assert.equal(create(login("u".repeat(128), "secret")), null);
    assert.deepEqual(create(login("u".repeat(129), "secret")), {
      area: "connection",
      source: "authentication",
      key: "usernameTooLong",
      values: { max: 128 },
    });
    assert.equal(create(login("user", "p".repeat(512)), NO_OTHERS, CAPS15), null);
    assert.equal(key(create(login("user", "p".repeat(513)), NO_OTHERS, CAPS15)), "passwordTooLong");
    assert.equal(create(login("user", "p".repeat(128)), NO_OTHERS, CAPS14), null);
    assert.deepEqual(create(login("user", "p".repeat(129)), NO_OTHERS, CAPS14)?.values, { max: 128 });
    // Each limit alone: neither is read from the other.
    const narrowUser = { ...CAPS15, limits: { ...CAPS15.limits, authentication_username: 4 } };
    assert.equal(key(create(login("users", "p".repeat(512)), NO_OTHERS, narrowUser)), "usernameTooLong");
    const narrowPassword = { ...CAPS15, limits: { ...CAPS15.limits, authentication_password: 4 } };
    assert.equal(key(create(login("u".repeat(128), "passw"), NO_OTHERS, narrowPassword)), "passwordTooLong");
    assert.equal(key(create(login("pé", "secret"))), "usernameNotAscii");
    assert.equal(key(create(login("user", "pé"))), "passwordNotAscii");
  });
});

describe("prefix delegation on the WWAN interface", () => {
  const stored = () => {
    const loaded = wwan();
    loaded.dhcpv6_options.pd = [{ id: "0", length: "56", interfaces: [{ name: "eth1", address: "1", sla_id: "2" }] }];
    return loaded;
  };

  it("creates a PD without an interface as the bare node, or through its length", () => {
    assert.deepEqual(
      saved(wwan(), (f) => { f.dhcpv6_options.pd = [{ id: "7", length: "", interfaces: [] }]; }),
      { problem: null, ops: [op("set_dhcpv6_options_pd", "7")] },
    );
    assert.deepEqual(
      saved(wwan(), (f) => { f.dhcpv6_options.pd = [{ id: "7", length: "60", interfaces: [] }]; }),
      { problem: null, ops: [op("set_dhcpv6_options_pd_length", "7", "60")] },
    );
  });

  it("creates a PD with interfaces through them, two of them with one SLA id", () => {
    const row = { id: "3", length: "", interfaces: [{ name: "eth1", address: "1", sla_id: "5" }, { name: "eth2", address: "", sla_id: "5" }] };
    assert.deepEqual(saved(wwan(), (f) => { f.dhcpv6_options.pd = [row]; }), {
      problem: null,
      ops: [
        op("set_dhcpv6_options_pd_interface", "3", "eth1"),
        op("set_dhcpv6_options_pd_interface_address", "3", "eth1", "1"),
        op("set_dhcpv6_options_pd_interface_sla_id", "3", "eth1", "5"),
        op("set_dhcpv6_options_pd_interface", "3", "eth2"),
        op("set_dhcpv6_options_pd_interface_sla_id", "3", "eth2", "5"),
      ],
    });
    // One interface twice is still one row too many.
    const twice = { id: "3", length: "", interfaces: [{ name: "eth1", address: "", sla_id: "" }, { name: "eth1", address: "", sla_id: "" }] };
    assert.equal(key(saved(wwan(), (f) => { f.dhcpv6_options.pd = [twice]; }).problem), "pdInterfaceDuplicate");
  });

  it("keeps the PD when its last interface goes, and removes it only with its row", () => {
    const loaded = stored();
    assert.deepEqual(saved(loaded, (f) => { f.dhcpv6_options.pd[0].interfaces = []; }), {
      problem: null,
      ops: [op("delete_dhcpv6_options_pd_interface", "0", "eth1")],
    });
    loaded.dhcpv6_options.no_release = true;
    assert.deepEqual(saved(loaded, (f) => { f.dhcpv6_options.pd = []; }).ops, [op("delete_dhcpv6_options_pd", "0")]);
    assert.deepEqual(
      saved(loaded, (f) => { f.dhcpv6_options.pd[0].length = ""; f.dhcpv6_options.pd[0].interfaces[0].address = ""; f.dhcpv6_options.pd[0].interfaces[0].sla_id = "9"; }).ops,
      [
        op("delete_dhcpv6_options_pd_length", "0"),
        op("delete_dhcpv6_options_pd_interface_address", "0", "eth1"),
        op("set_dhcpv6_options_pd_interface_sla_id", "0", "eth1", "9"),
      ],
    );
  });

  it("checks the rows from the served ranges", () => {
    const pd = (change: (row: WwanForm["dhcpv6_options"]["pd"][number]) => void) =>
      key(saved(stored(), (f) => { change(f.dhcpv6_options.pd[0]); }).problem);
    assert.equal(pd((row) => { row.id = "-1"; }), "pdIdInvalid");
    assert.equal(pd((row) => { row.length = "31"; }), "pdLengthRange");
    assert.equal(pd((row) => { row.length = "65"; }), "pdLengthRange");
    assert.equal(pd((row) => { row.interfaces[0].sla_id = "65536"; }), "pdSlaIdRange");
    assert.equal(pd((row) => { row.interfaces[0].address = "-1"; }), "pdAddressRange");
    assert.equal(pd((row) => { row.interfaces[0].name = ""; }), "pdInterfaceNameRequired");
  });
});

describe("temporary with parameters-only", () => {
  it("commits on the WWAN interface", () => {
    assert.deepEqual(
      saved(wwan(), (f) => { f.dhcpv6_options.temporary = true; f.dhcpv6_options.parameters_only = true; }),
      { problem: null, ops: [op("set_dhcpv6_options_parameters_only"), op("set_dhcpv6_options_temporary")] },
    );
  });
});

// ============================================================================
// Save checks
// ============================================================================

describe("wwanProblem", () => {
  it("passes an untouched edit and a plain create, and needs the capabilities", () => {
    assert.equal(wwanProblem(wwan(), wwanForm(wwan()), CAPS14, NO_OTHERS), null);
    assert.equal(create(() => {}), null);
    assert.deepEqual(create(() => {}, NO_OTHERS, null), { key: "capabilitiesMissing", area: "basic" });
    assert.equal(wwanSubCapabilities(null), null);
    assert.equal(wwanDefault(null, "mtu"), "");
    assert.equal(wwanDefault(CAPS14, "mtu"), "1430");
    assert.equal(wwanDefault(CAPS14, "dhcpv6_pd_length"), "64");
  });

  it("wants a new name of wwan and digits that is not configured, and locks none on edit", () => {
    assert.deepEqual(create((f) => { f.name = " "; }), { area: "connection", source: "wwan", key: "nameRequired" });
    for (const name of ["wwanX", "wwan", "eth0", "wwan0.1", "Wwan0"]) {
      assert.equal(key(create((f) => { f.name = name; })), "namePattern", name);
    }
    assert.equal(create((f) => { f.name = " wwan12 "; }), null);
    assert.deepEqual(create((f) => { f.name = "wwan0"; }, ["wwan0"]), {
      area: "connection",
      source: "wwan",
      key: "alreadyConfigured",
      values: { name: "wwan0" },
    });
    // The name of a loaded interface is not checked: the page lists it among the configured ones.
    assert.equal(wwanProblem(wwan(), wwanForm(wwan()), CAPS15, ["wwan0"]), null);
  });

  it("needs an APN of one word on create and on edit", () => {
    assert.deepEqual(create((f) => { f.apn = " "; }), { area: "connection", source: "wwan", key: "apnRequired" });
    assert.equal(key(saved(wwan(), (f) => { f.apn = ""; }).problem), "apnRequired");
    assert.equal(key(create((f) => { f.apn = "my apn"; })), "apnInvalid");
    assert.equal(create((f) => { f.apn = " a-b.c_d "; }), null);
    // A stored APN is not re-checked by an unrelated edit.
    const spaced = wwan({ apn: "my apn" });
    assert.equal(saved(spaced, (f) => { f.description = "x"; }).problem, null);
  });

  it("takes connect on demand with a VRF and with both disable flags", () => {
    assert.equal(
      create((f) => { f.connect_on_demand = true; f.vrf = "red"; f.disable = true; f.disable_link_detect = true; }),
      null,
    );
  });

  it("runs the shared checks of the shared leaves and none of the MAC", () => {
    assert.equal(create((f) => { f.mac = "not-a-mac"; }), null);
    assert.equal(key(create((f) => { f.addresses = ["192.0.2.300/24"]; })), "addressInvalid");
    assert.equal(key(create((f) => { f.addresses = ["192.0.2.0/24"]; })), "addressInvalid");
    assert.equal(key(create((f) => { f.addresses = ["192.0.2.1"]; })), "addressInvalid");
    assert.equal(create((f) => { f.addresses = ["dhcp", "dhcpv6", "192.0.2.1/24", "2001:db8::1/64"]; }), null);
    assert.equal(key(create((f) => { f.mirror_ingress = "eth2"; f.redirect = "eth3"; })), "mirrorWithRedirect");
    assert.equal(key(create((f) => { f.ip.adjust_mss = "clamp"; })), "ipAdjustMssInvalid");
    assert.equal(key(create((f) => { f.ip.adjust_mss = "535"; })), "ipAdjustMssInvalid");
    assert.equal(key(create((f) => { f.ipv6.adjust_mss = "65536"; })), "ipv6AdjustMssInvalid");
    assert.equal(create((f) => { f.ip.adjust_mss = "clamp-mss-to-pmtu"; f.ipv6.adjust_mss = "1400"; }), null);
    assert.equal(key(create((f) => { f.ip.arp_cache_timeout = "86401"; })), "range");
    assert.equal(key(create((f) => { f.ipv6.base_reachable_time = "0"; })), "range");
    assert.equal(key(create((f) => { f.ipv6.dup_addr_detect_transmits = "-1"; })), "range");
    assert.equal(key(create((f) => { f.ipv6.address_eui64 = ["2001:db8::/63"]; })), "eui64Invalid");
    assert.equal(key(create((f) => { f.ipv6.address_eui64 = ["2001:db8:3::1/64"]; })), "eui64Invalid");
    // 255 UTF-8 bytes: 85 CJK characters pass, 86 do not.
    assert.equal(create((f) => { f.description = "界".repeat(85); }), null);
    assert.deepEqual(create((f) => { f.description = "界".repeat(86); }), { key: "descriptionTooLong", area: "basic", values: { max: 255 } });
  });

  it("runs the shared checks of the DHCP client options", () => {
    const dhcp = (change: (d: WwanForm["dhcp_options"]) => void) => key(create((f) => { change(f.dhcp_options); }));
    assert.equal(dhcp((d) => { d.client_id = "a/b"; }), "clientIdInvalid");
    assert.equal(dhcp((d) => { d.user_class = "a/b"; }), "userClassInvalid");
    assert.equal(dhcp((d) => { d.vendor_class_id = "a/b"; }), "vendorClassIdInvalid");
    assert.equal(dhcp((d) => { d.client_id = "my client.1"; d.user_class = "00:01:02"; }), null);
    assert.equal(dhcp((d) => { d.host_name = "a"; }), "hostNameInvalid");
    assert.equal(dhcp((d) => { d.host_name = "-bad"; }), "hostNameInvalid");
    assert.equal(dhcp((d) => { d.host_name = "host-1.example"; }), null);
    assert.equal(dhcp((d) => { d.default_route_distance = "0"; }), "range");
    assert.equal(dhcp((d) => { d.default_route_distance = "256"; }), "range");
    assert.equal(dhcp((d) => { d.reject = ["198.51.100.7/24"]; }), "rejectInvalid");
    assert.equal(dhcp((d) => { d.reject = ["2001:db8::1"]; }), "rejectInvalid");
    assert.equal(dhcp((d) => { d.reject = ["198.51.100.7", "198.51.100.0/24"]; }), null);
  });

  it("takes an IPv6 network address only where the device does", () => {
    const network = (f: WwanForm) => { f.addresses = ["2001:db8:5::/64"]; };
    assert.equal(create(network, NO_OTHERS, CAPS15), null);
    assert.deepEqual(create(network, NO_OTHERS, CAPS14), {
      key: "addressInvalid",
      area: "basic",
      values: { value: "2001:db8:5::/64" },
    });
    assert.equal(wwanSubCapabilities(CAPS14)?.addressIpv6Network, false);
    assert.equal(wwanSubCapabilities(CAPS15)?.addressIpv6Network, true);
    // One the device already holds is not re-checked.
    const loaded = wwan({ addresses: ["2001:db8:5::/64"] });
    assert.equal(saved(loaded, (f) => { f.description = "x"; }, CAPS14).problem, null);
  });

  it("reads the MTU range from the served capabilities and rejects number text", () => {
    assert.equal(create((f) => { f.mtu = "1500"; }), null);
    assert.equal(create((f) => { f.mtu = String(IPV6_MIN_MTU); }), null);
    assert.deepEqual(create((f) => { f.mtu = "1501"; }), { key: "range", area: "basic", field: "mtu", values: { min: 68, max: 1500 } });
    // Below the served range the range speaks first, also with IPv6 off.
    assert.equal(key(create((f) => { f.mtu = "67"; f.ipv6.address_no_default_link_local = true; })), "range");
    // Bad text is a problem, never a delete of the stored leaf.
    assert.equal(key(saved(wwan({ mtu: "1400" }), (f) => { f.mtu = "64e"; }).problem), "range");
    const narrow = { ...CAPS15, ranges: { ...CAPS15.ranges, mtu: { min: 100, max: 200 } } };
    assert.deepEqual(create((f) => { f.mtu = "201"; }, NO_OTHERS, narrow)?.values, { min: 100, max: 200 });
  });

  it("takes an MTU below the IPv6 minimum only with IPv6 off on the interface", () => {
    const low = String(IPV6_MIN_MTU - 1);
    const refused = { area: "basic", source: "mtu", key: "mtuNeedsIpv6Off", values: { min: IPV6_MIN_MTU } };
    const off = (f: WwanForm) => { f.mtu = low; f.ipv6.address_no_default_link_local = true; };
    // The six lab cases.
    assert.deepEqual(create((f) => { f.mtu = low; }), refused);
    assert.equal(create(off), null);
    assert.deepEqual(create((f) => { off(f); f.addresses = ["2001:db8::1/64"]; }), refused);
    assert.deepEqual(create((f) => { off(f); f.addresses = ["dhcpv6"]; }), refused);
    assert.deepEqual(create((f) => { off(f); f.ipv6.address_eui64 = ["2001:db8:1::/64"]; }), refused);
    assert.deepEqual(create((f) => { off(f); f.ipv6.address_autoconf = true; }), refused);
    // IPv4 addresses and `dhcp` leave IPv6 off; the minimum itself needs nothing.
    assert.equal(create((f) => { off(f); f.addresses = ["192.0.2.1/24", "dhcp"]; }), null);
    assert.equal(create((f) => { f.mtu = String(IPV6_MIN_MTU); f.addresses = ["dhcpv6"]; }), null);
    // The problem is an own one on the tab of the MTU field.
    const problem = create((f) => { f.mtu = low; });
    assert.ok(problem && isOwnProblem(problem) && problem.area === "basic");
    // The address typed but not added counts.
    const drafted = withDrafts(edit(null, off), { ...NO_DRAFTS, addresses: "2001:db8::1/64" });
    assert.equal(key(wwanProblem(null, drafted, CAPS15, NO_OTHERS)), "mtuNeedsIpv6Off");
  });

  it("applies the MTU rule on an edit only when the save changes a leaf it reads", () => {
    const low = String(IPV6_MIN_MTU - 1);
    // A stored state the rule would refuse does not block an unrelated edit.
    const bad = wwan({ mtu: low, addresses: ["dhcpv6"] });
    assert.deepEqual(saved(bad, (f) => { f.description = "x"; f.vrf = "red"; f.apn = "iot"; }).problem, null);
    assert.equal(key(saved(bad, (f) => { f.addresses = ["dhcpv6", "192.0.2.1/24"]; }).problem), "mtuNeedsIpv6Off");
    assert.equal(key(saved(bad, (f) => { f.mtu = "1000"; }).problem), "mtuNeedsIpv6Off");
    assert.equal(saved(bad, (f) => { f.mtu = ""; }).problem, null);
    // Each leaf the rule reads brings it in.
    const good = wwan({ mtu: low });
    good.ipv6.address_no_default_link_local = true;
    assert.equal(saved(good, (f) => { f.description = "x"; }).problem, null);
    assert.equal(key(saved(good, (f) => { f.ipv6.address_no_default_link_local = false; }).problem), "mtuNeedsIpv6Off");
    assert.equal(key(saved(good, (f) => { f.ipv6.address_autoconf = true; }).problem), "mtuNeedsIpv6Off");
    assert.equal(key(saved(good, (f) => { f.ipv6.address_eui64 = ["2001:db8:1::/64"]; }).problem), "mtuNeedsIpv6Off");
    assert.equal(key(saved(good, (f) => { f.addresses = ["2001:db8::1/64"]; }).problem), "mtuNeedsIpv6Off");
    assert.equal(saved(good, (f) => { f.addresses = ["192.0.2.1/24"]; }).problem, null);
    assert.equal(key(saved(wwan({ mtu: "1400" }), (f) => { f.mtu = low; }).problem), "mtuNeedsIpv6Off");
  });

  it("keeps a stored accept-dad value outside the served list", () => {
    const loaded = wwan();
    loaded.ipv6.accept_dad = "9";
    assert.deepEqual(saved(loaded, (f) => { f.description = "x"; }), {
      problem: null,
      ops: [op("set_interface_description", "x")],
    });
  });

  it("checks and saves the add-box text that was typed but not added", () => {
    const loaded = wwan();
    const drafts = { ...NO_DRAFTS, addresses: " 192.0.2.1/24 ", eui64: "bad" };
    assert.equal(key(wwanProblem(loaded, withDrafts(wwanForm(loaded), drafts), CAPS15, NO_OTHERS)), "eui64Invalid");
    const ok = withDrafts(wwanForm(loaded), { ...NO_DRAFTS, addresses: " 192.0.2.1/24 ", reject: "192.0.2.9" });
    assert.deepEqual(wwanSaveOps(loaded, ok, CAPS15), [
      op("set_interface_address", "192.0.2.1/24"),
      op("set_dhcp_options_reject", "192.0.2.9"),
    ]);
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

describe("wwanService", () => {
  it("makes no POST for an empty diff", async () => {
    await withPost({ success: true }, async (posts) => {
      const loaded = withLogin();
      assert.deepEqual(await wwanService.saveInterface(loaded, wwanForm(loaded), CAPS15), { success: true });
      assert.deepEqual(await wwanService.batchConfigure("wwan0", []), { success: true });
      assert.deepEqual(posts, []);
    });
  });

  it("posts the normalized diff with colon-joined values, the last part keeping its colons", async () => {
    await withPost({ success: true }, async (posts) => {
      const form = edit(null, (f) => {
        f.name = " wwan2 ";
        f.addresses = [" 2001:db8::1/64 "];
        f.username = "user";
        f.password = "pa:ss:word";
        f.dhcp_options.mtu = true;
        f.dhcpv6_options.pd = [{ id: "0", length: "", interfaces: [{ name: "eth1", address: "", sla_id: "5" }] }];
      });
      await wwanService.saveInterface(null, form, CAPS15);
      await wwanService.deleteInterface("wwan0");
      assert.deepEqual(posts, [
        [
          "/vyos/wwan/batch",
          {
            interface: "wwan2",
            operations: [
              { op: "set_apn", value: "internet" },
              { op: "set_interface_address", value: "2001:db8::1/64" },
              { op: "set_dhcp_options_mtu" },
              { op: "set_dhcpv6_options_pd_interface", value: "0:eth1" },
              { op: "set_dhcpv6_options_pd_interface_sla_id", value: "0:eth1:5" },
              { op: "set_authentication_username", value: "user" },
              { op: "set_authentication_password", value: "pa:ss:word" },
            ],
          },
        ],
        ["/vyos/wwan/batch", { interface: "wwan0", operations: [{ op: "delete_interface" }] }],
      ]);
    });
  });

  it("throws a rejected commit's device error and never refreshes the config itself", async () => {
    await withPost({ success: false, error: "No APN configured for wwan0" }, async (posts) => {
      await assert.rejects(wwanService.batchConfigure("wwan0", [op("delete_interface")]), (err: unknown) => {
        assert.equal(thrownMessage(err, "fallback"), "No APN configured for wwan0");
        assert.equal(caughtMessage(err, "fallback"), "No APN configured for wwan0");
        return true;
      });
      assert.equal(posts.length, 1);
    });
    await withPost({ success: false, error: null }, async () => {
      await assert.rejects(wwanService.deleteInterface("wwan0"), (err: unknown) => {
        assert.equal(thrownMessage(err, "fallback"), "fallback");
        return true;
      });
    });
  });
});

// ============================================================================
// Source locks (nothing here can be rendered)
// ============================================================================

const read = (file: string) => readFileSync(file, "utf8");

describe("the WWAN screen's sources", () => {
  const modal = read("src/components/interfaces/WwanModal.tsx");
  const remove = read("src/components/interfaces/DeleteWwanModal.tsx");
  const client = read("src/lib/api/wwan.ts");
  const saveOps = read("src/lib/api/wwan-save-ops.ts");
  const page = read("src/app/network/interfaces/page.tsx");

  it("loads the stored password as the mask into a password input the browser does not fill", () => {
    const start = modal.indexOf('id="wwan-password"');
    const input = modal.slice(start, modal.indexOf("/>", modal.indexOf("onChange", start)));
    assert.ok(input.includes('type="password"'));
    assert.ok(input.includes('autoComplete="new-password"'));
    assert.ok(input.includes("if (e.target.value === MASKED_SECRET) e.target.select();"));
    assert.ok(input.includes("value={form.password}"));
    // The mask takes three of the allowed characters, so the save check reports the length, not the input.
    assert.ok(!/maxLength|showPassword|type=\{/.test(modal));
  });

  it("reads every list, range, default and limit from the capabilities", () => {
    for (const source of [modal, remove, client, saveOps]) {
      assert.ok(!/version_info|is_1_5|\?\? \[|<SelectItem|by_vrf|refreshConfig|config\/refresh/.test(source));
    }
    assert.ok(modal.includes("range={capabilities?.ranges.mtu}"));
    assert.ok(modal.includes('wwanDefault(capabilities, "mtu")'));
    assert.ok(modal.includes('wwanDefault(capabilities, "dhcpv6_pd_length")'));
    assert.ok(modal.includes("wwanSubCapabilities(capabilities)"));
    assert.ok(saveOps.includes("caps.limits.authentication_username") && saveOps.includes("caps.limits.authentication_password"));
    // No number of a served range or limit is written into the screen.
    assert.ok(!/\b(68|128|512|1430|1500|65535|86400)\b/.test(modal + saveOps));
  });

  it("is one form dialog that ignores close while saving and shows the tab of a problem", () => {
    assert.ok(modal.includes("<form noValidate onSubmit={handleSubmit}>"));
    assert.ok(modal.includes("if (!next && loading) return;"));
    assert.ok(modal.includes("setTab(problemTab(issue));"));
    assert.ok(modal.includes('if (p.source === "mtu") return tg(`modal.errors.${p.key}`, p.values);'));
    assert.ok(modal.includes("lockedIdentity(original, (i) => i.name, form.name)"));
    assert.ok(modal.includes("modalWriteKind(original)"));
    assert.ok(!modal.includes('type="number"'));
    assert.ok(remove.includes("if (!next && loading) return;"));
    assert.ok(remove.includes("<AlertDialog open={open} onOpenChange={handleOpenChange}>"));
    assert.ok(remove.includes("<FormErrorLine message={error} />"));
  });

  it("remounts both dialogs per open from the page and re-reads the device after a save or delete", () => {
    assert.match(page, /<WwanModal\s+key=\{wwanModalKey\}\s+open=\{wwanModalOpen\}\s+onOpenChange=\{setWwanModalOpen\}\s+onSuccess=\{reload\}/);
    assert.match(page, /<DeleteWwanModal\s+key=\{deleteWwanKey\}\s+open=\{deleteWwanOpen\}\s+onOpenChange=\{setDeleteWwanOpen\}\s+onSuccess=\{reload\}/);
    assert.ok(page.includes("others={wwanInterfaces.filter((i) => i.name !== editingWwan?.name).map((i) => i.name)}"));
    assert.ok(page.includes("const wwanConfig = refresh ? deviceReadOnce.then((ok) => wwanService.getConfig(!ok)) : wwanService.getConfig();"));
    assert.ok(page.includes('reads.read("wwan", wwanConfig)'));
  });

  it("has every message it shows in both languages, with the same placeholders", () => {
    const placeholders = (text: string) => (text.match(/\{[a-zA-Z]+/g) ?? []).sort().join();
    const lookup = (locale: string, file: string, path: string): string => {
      let node: unknown = JSON.parse(read(`messages/${locale}/${file}.json`));
      for (const part of path.split(".")) node = (node as Record<string, unknown>)?.[part];
      assert.equal(typeof node, "string", `${locale} ${file} ${path}`);
      return node as string;
    };
    const shown: [string, string, string][] = [
      ["wwan", "tabs.connection", ""],
      ["wwan", "validation.namePattern", ""],
      ["wwan", "validation.apnRequired", ""],
      ["wwan", "validation.apnInvalid", ""],
      ["wwan", "create.description", ""],
      ["wwan", "edit.title", "{name"],
      ["wwan", "edit.description", ""],
      ["wwan", "delete.apn", "{apn"],
      ["interfaces", "create.wwanInterface", ""],
      ["common", "alreadyConfigured", "{name"],
      ["common", "interfaceNameRequired", ""],
      ["pppoe", "routing.connectOnDemand", ""],
      ["pppoe", "modal.defaultPlaceholder", "{value"],
      ["pppoe", "modal.errors.authenticationIncomplete", ""],
      ["pppoe", "modal.errors.usernameNotAscii", ""],
      ["pppoe", "modal.errors.usernameTooLong", "{max"],
      ["pppoe", "modal.errors.passwordMask", "{mask"],
      ["pppoe", "modal.errors.passwordContainsMask", "{mask"],
      ["pppoe", "modal.errors.passwordNotAscii", ""],
      ["pppoe", "modal.errors.passwordTooLong", "{max"],
      ["geneve", "modal.errors.mtuNeedsIpv6Off", "{min"],
      ["ethernet", "modal.createFailed", ""],
      ["ethernet", "modal.editFailed", ""],
      ["ethernet", "delete.title", "{name"],
      ["ethernet", "delete.confirm", ""],
      ["ethernet", "delete.failed", ""],
    ];
    for (const [file, path, expected] of shown) {
      for (const locale of ["en", "zh-CN"]) assert.equal(placeholders(lookup(locale, file, path)), expected, `${locale} ${file} ${path}`);
    }
    // The catalog holds nothing the screen no longer reads.
    const flat = (node: unknown, prefix = ""): string[] =>
      typeof node === "string" ? [prefix] : Object.entries(node as object).flatMap(([k, v]) => flat(v, prefix ? `${prefix}.${k}` : k));
    const own = shown.filter(([file]) => file === "wwan").map(([, path]) => path);
    for (const locale of ["en", "zh-CN"]) assert.deepEqual(flat(JSON.parse(read(`messages/${locale}/wwan.json`))), own, locale);
  });
});
