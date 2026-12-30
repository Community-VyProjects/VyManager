/**
 * NHRP diff saves: every emit and save check in nhrp-save-ops.ts, plus the
 * service posting nothing for an empty diff and throwing on a refused commit.
 * The two capability sets are what the builder serves for VyOS 1.4 and 1.5.
 * Run: node --experimental-test-module-mocks --import tsx --test src/lib/api/nhrp-save-ops.test.ts
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { apiClient } from "./client";
import {
  nhrpService,
  type NhrpBatchOperation,
  type NhrpCapabilities,
  type NhrpConfig,
  type NhrpDynamicMap,
  type NhrpFeatureKey,
  type NhrpMapEntry,
  type NhrpNhsEntry,
  type NhrpShortcutTarget,
  type NhrpTunnel,
} from "./nhrp";
import {
  nhrpDeleteDynamicMapOps,
  nhrpDeleteMapOps,
  nhrpDeleteNhsOps,
  nhrpDeleteShortcutTargetOps,
  nhrpDeleteTunnelOps,
  nhrpDynamicMapDraft,
  nhrpDynamicMapOps,
  nhrpDynamicMapProblem,
  nhrpMapDraft,
  nhrpMapOps,
  nhrpMapProblem,
  nhrpNhsDraft,
  nhrpNhsOps,
  nhrpNhsProblem,
  nhrpRemoveOps,
  nhrpShortcutTargetDraft,
  nhrpShortcutTargetOps,
  nhrpShortcutTargetProblem,
  nhrpTunnelDraft,
  nhrpTunnelOps,
  nhrpTunnelProblem,
  type NhrpDynamicMapDraft,
  type NhrpMapDraft,
  type NhrpNhsDraft,
  type NhrpShortcutTargetDraft,
  type NhrpTunnelDraft,
} from "./nhrp-save-ops";
import { MASKED_SECRET } from "../save-ops";

const ALWAYS: NhrpFeatureKey[] = ["nhrp", "authentication", "holding_time", "map", "multicast", "redirect", "shortcut"];
const ONLY_14: NhrpFeatureKey[] = [
  "map_cisco", "map_register", "dynamic_map", "non_caching", "shortcut_destination", "shortcut_target",
];
const ONLY_15: NhrpFeatureKey[] = ["nhs", "mtu", "network_id", "registration_no_unique"];

function features(on: NhrpFeatureKey[]): NhrpCapabilities["features"] {
  const all = [...ALWAYS, ...ONLY_14, ...ONLY_15];
  return Object.fromEntries(
    all.map((key) => [key, { supported: ALWAYS.includes(key) || on.includes(key), description: "" }]),
  ) as NhrpCapabilities["features"];
}

const CAPS_14: NhrpCapabilities = {
  version: "1.4.3",
  features: features(ONLY_14),
  values: { multicast: ["dynamic", "nhs"], map_nbma: [], nhs_tunnel_ip: [] },
  multicast_multi: false,
  multicast_address: false,
  map_nbma_required: true,
  map_prefix_length: true,
  typed_addresses: false,
  ranges: {},
};

const CAPS_15: NhrpCapabilities = {
  version: "1.5-rolling",
  features: features(ONLY_15),
  values: { multicast: ["dynamic"], map_nbma: ["local"], nhs_tunnel_ip: ["dynamic"] },
  multicast_multi: true,
  multicast_address: true,
  map_nbma_required: false,
  map_prefix_length: false,
  typed_addresses: true,
  ranges: {
    holding_time: { min: 1, max: 65000 },
    mtu: { min: 68, max: 16000 },
    network_id: { min: 1, max: 4294967295 },
  },
};

const MAP_14: NhrpMapEntry = { tunnel_ip: "10.0.0.2/24", nbma_address: "192.0.2.2", cisco: true, register: false };
const MAP_15: NhrpMapEntry = { tunnel_ip: "10.0.0.2", nbma_address: "192.0.2.2", cisco: false, register: false };
const BARE_MAP_15: NhrpMapEntry = { tunnel_ip: "10.0.0.3", nbma_address: null, cisco: false, register: false };
const DYNAMIC_MAP: NhrpDynamicMap = { network: "10.1.0.0/24", nbma_domain_name: "hub.example.com" };
const TARGET: NhrpShortcutTarget = { target: "10.2.0.0/16", holding_time: "300" };
const BARE_TARGET: NhrpShortcutTarget = { target: "10.3.0.0/16", holding_time: null };
const NHS: NhrpNhsEntry = { tunnel_ip: "10.0.0.1", nbma_addresses: ["192.0.2.1", "2001:db8::1"] };
const BARE_NHS: NhrpNhsEntry = { tunnel_ip: "dynamic", nbma_addresses: [] };

const BLANK: NhrpTunnel = {
  name: "tun9",
  authentication: null,
  holding_time: null,
  maps: [],
  dynamic_maps: [],
  nhs_entries: [],
  multicast: [],
  mtu: null,
  network_id: null,
  redirect: false,
  registration_no_unique: false,
  shortcut: false,
  non_caching: false,
  shortcut_destination: false,
  shortcut_targets: [],
};

const TUN_14: NhrpTunnel = {
  ...BLANK,
  name: "tun0",
  authentication: MASKED_SECRET,
  holding_time: "600",
  maps: [MAP_14],
  dynamic_maps: [DYNAMIC_MAP],
  multicast: ["dynamic"],
  redirect: true,
  shortcut: true,
  non_caching: true,
  shortcut_destination: true,
  shortcut_targets: [TARGET, BARE_TARGET],
};

const TUN_15: NhrpTunnel = {
  ...BLANK,
  name: "tun0",
  authentication: MASKED_SECRET,
  holding_time: "700",
  maps: [MAP_15, BARE_MAP_15],
  nhs_entries: [NHS, BARE_NHS],
  multicast: ["dynamic", "192.0.2.9", "2001:DB8::9"],
  mtu: "1400",
  network_id: "7",
  redirect: true,
  registration_no_unique: true,
  shortcut: true,
};

function tunnel(patch: Partial<NhrpTunnelDraft> = {}, from: NhrpTunnel | null = TUN_15): NhrpTunnelDraft {
  return { ...nhrpTunnelDraft(from), ...patch };
}

function map(patch: Partial<NhrpMapDraft> = {}, from: NhrpMapEntry | null = MAP_15): NhrpMapDraft {
  return { ...nhrpMapDraft(from), ...patch };
}

function nhs(patch: Partial<NhrpNhsDraft> = {}, from: NhrpNhsEntry | null = NHS): NhrpNhsDraft {
  return { ...nhrpNhsDraft(from), ...patch };
}

function dynamicMap(patch: Partial<NhrpDynamicMapDraft> = {}, from: NhrpDynamicMap | null = DYNAMIC_MAP): NhrpDynamicMapDraft {
  return { ...nhrpDynamicMapDraft(from), ...patch };
}

function target(patch: Partial<NhrpShortcutTargetDraft> = {}, from: NhrpShortcutTarget | null = TARGET): NhrpShortcutTargetDraft {
  return { ...nhrpShortcutTargetDraft(from), ...patch };
}

const names = (ops: NhrpBatchOperation[]) => ops.map((o) => o.op);

const CLEARED: Partial<NhrpTunnelDraft> = {
  authentication: "",
  holdingTime: "",
  mtu: "",
  networkId: "",
  multicast: [],
  redirect: false,
  shortcut: false,
  nonCaching: false,
  shortcutDestination: false,
  registrationNoUnique: false,
};

describe("drafts", () => {
  it("loads a stored pass phrase as the mask and none as blank", () => {
    assert.equal(nhrpTunnelDraft(TUN_15).authentication, MASKED_SECRET);
    assert.equal(nhrpTunnelDraft(BLANK).authentication, "");
    assert.equal(nhrpTunnelDraft(null).name, "");
  });

  it("emits nothing for an untouched save", () => {
    assert.deepEqual(nhrpTunnelOps(TUN_14, tunnel({}, TUN_14), CAPS_14), []);
    assert.deepEqual(nhrpTunnelOps(TUN_15, tunnel(), CAPS_15), []);
    assert.deepEqual(nhrpTunnelOps(BLANK, tunnel({}, BLANK), CAPS_15), []);
    assert.deepEqual(nhrpMapOps("tun0", MAP_14, map({}, MAP_14), CAPS_14), []);
    assert.deepEqual(nhrpMapOps("tun0", MAP_15, map(), CAPS_15), []);
    assert.deepEqual(nhrpMapOps("tun0", BARE_MAP_15, map({}, BARE_MAP_15), CAPS_15), []);
    assert.deepEqual(nhrpNhsOps("tun0", NHS, nhs(), CAPS_15), []);
    assert.deepEqual(nhrpDynamicMapOps("tun0", DYNAMIC_MAP, dynamicMap(), CAPS_14), []);
    assert.deepEqual(nhrpShortcutTargetOps("tun0", TARGET, target(), CAPS_14), []);
  });

  it("passes the stored rows through every check", () => {
    assert.equal(nhrpTunnelProblem(TUN_14, tunnel({}, TUN_14), CAPS_14), null);
    assert.equal(nhrpTunnelProblem(TUN_15, tunnel(), CAPS_15), null);
    assert.equal(nhrpMapProblem(TUN_14, MAP_14, map({}, MAP_14), CAPS_14), null);
    assert.equal(nhrpMapProblem(TUN_15, MAP_15, map(), CAPS_15), null);
    assert.equal(nhrpMapProblem(TUN_15, BARE_MAP_15, map({}, BARE_MAP_15), CAPS_15), null);
    assert.equal(nhrpNhsProblem(TUN_15, NHS, nhs(), CAPS_15), null);
    assert.equal(nhrpNhsProblem(TUN_15, BARE_NHS, nhs({}, BARE_NHS), CAPS_15), null);
    assert.equal(nhrpDynamicMapProblem(TUN_14, DYNAMIC_MAP, dynamicMap()), null);
    assert.equal(nhrpShortcutTargetProblem(TUN_14, TARGET, target()), null);
    assert.equal(nhrpShortcutTargetProblem(TUN_14, BARE_TARGET, target({}, BARE_TARGET)), null);
  });
});

describe("tunnel", () => {
  it("creates a 1.4 tunnel with every leaf it has", () => {
    const draft = tunnel({ name: " tun3 ", authentication: "s3cr,t" }, TUN_14);
    assert.equal(nhrpTunnelProblem(null, draft, CAPS_14), null);
    assert.deepEqual(nhrpTunnelOps(null, draft, CAPS_14), [
      { op: "set_tunnel", value: "tun3" },
      { op: "set_authentication", value: "tun3,s3cr,t" },
      { op: "set_holding_time", value: "tun3,600" },
      { op: "set_multicast", value: "tun3,dynamic" },
      { op: "set_redirect", value: "tun3" },
      { op: "set_shortcut", value: "tun3" },
      { op: "set_non_caching", value: "tun3" },
      { op: "set_shortcut_destination", value: "tun3" },
    ]);
  });

  it("creates a 1.5 tunnel with every leaf it has", () => {
    const draft = tunnel({ name: "tun3", authentication: "secret" });
    assert.equal(nhrpTunnelProblem(null, draft, CAPS_15), null);
    assert.deepEqual(nhrpTunnelOps(null, draft, CAPS_15), [
      { op: "set_tunnel", value: "tun3" },
      { op: "set_authentication", value: "tun3,secret" },
      { op: "set_holding_time", value: "tun3,700" },
      { op: "set_mtu", value: "tun3,1400" },
      { op: "set_network_id", value: "tun3,7" },
      { op: "set_multicast", value: "tun3,dynamic" },
      { op: "set_multicast", value: "tun3,192.0.2.9" },
      { op: "set_multicast", value: "tun3,2001:DB8::9" },
      { op: "set_redirect", value: "tun3" },
      { op: "set_shortcut", value: "tun3" },
      { op: "set_registration_no_unique", value: "tun3" },
    ]);
  });

  it("creates a bare tunnel and needs a picked interface", () => {
    assert.deepEqual(nhrpTunnelOps(null, tunnel({ name: "tun3" }, null), CAPS_14), [{ op: "set_tunnel", value: "tun3" }]);
    assert.deepEqual(nhrpTunnelOps(null, tunnel({ name: "tun3" }, null), CAPS_15), [{ op: "set_tunnel", value: "tun3" }]);
    assert.deepEqual(nhrpTunnelProblem(null, tunnel({ name: "  " }, null), CAPS_15), { problem: "tunnelRequired", params: {} });
    assert.equal(nhrpTunnelProblem(null, tunnel({ name: "tun3" }, null), CAPS_15), null);
  });

  it("deletes every cleared leaf and never the tunnel", () => {
    assert.deepEqual(nhrpTunnelOps(TUN_14, tunnel(CLEARED, TUN_14), CAPS_14), [
      { op: "delete_authentication", value: "tun0" },
      { op: "delete_holding_time", value: "tun0" },
      { op: "delete_all_multicast", value: "tun0" },
      { op: "delete_redirect", value: "tun0" },
      { op: "delete_shortcut", value: "tun0" },
      { op: "delete_non_caching", value: "tun0" },
      { op: "delete_shortcut_destination", value: "tun0" },
    ]);
    assert.deepEqual(nhrpTunnelOps(TUN_15, tunnel(CLEARED), CAPS_15), [
      { op: "delete_authentication", value: "tun0" },
      { op: "delete_holding_time", value: "tun0" },
      { op: "delete_mtu", value: "tun0" },
      { op: "delete_network_id", value: "tun0" },
      { op: "delete_all_multicast", value: "tun0" },
      { op: "delete_redirect", value: "tun0" },
      { op: "delete_shortcut", value: "tun0" },
      { op: "delete_registration_no_unique", value: "tun0" },
    ]);
    assert.equal(nhrpTunnelProblem(TUN_15, tunnel(CLEARED), CAPS_15), null);
  });

  it("sets only the changed leaf of an edit", () => {
    assert.deepEqual(nhrpTunnelOps(TUN_15, tunnel({ mtu: " 1300 " }), CAPS_15), [{ op: "set_mtu", value: "tun0,1300" }]);
    assert.deepEqual(nhrpTunnelOps(TUN_14, tunnel({ nonCaching: false }, TUN_14), CAPS_14), [
      { op: "delete_non_caching", value: "tun0" },
    ]);
  });

  it("never sends a leaf the device lacks, even when the draft holds it", () => {
    // A 1.5 draft (mtu, network id, registration flag) saved against 1.4 capabilities, and the reverse.
    const only15 = ["set_mtu", "set_network_id", "set_registration_no_unique"];
    const only14 = ["set_non_caching", "set_shortcut_destination"];
    const full = tunnel({ name: "tun3", authentication: "", nonCaching: true, shortcutDestination: true, multicast: [] });
    const on14 = names(nhrpTunnelOps(null, full, CAPS_14));
    const on15 = names(nhrpTunnelOps(null, full, CAPS_15));
    for (const op of only15) {
      assert.ok(!on14.includes(op), op);
      assert.ok(on15.includes(op), op);
    }
    for (const op of only14) {
      assert.ok(on14.includes(op), op);
      assert.ok(!on15.includes(op), op);
    }
    const cleared14 = names(nhrpTunnelOps(TUN_15, tunnel(CLEARED), CAPS_14));
    assert.ok(!cleared14.some((op) => /mtu|network_id|registration/.test(op)), cleared14.join());
    const cleared15 = names(nhrpTunnelOps(TUN_14, tunnel(CLEARED, TUN_14), CAPS_15));
    assert.ok(!cleared15.some((op) => /non_caching|shortcut_destination/.test(op)), cleared15.join());
    // A hidden field is not checked either.
    assert.equal(nhrpTunnelProblem(TUN_14, tunnel({ mtu: "abc", networkId: "0" }, TUN_14), CAPS_14), null);
  });
});

describe("pass phrase", () => {
  it("keeps the stored one for the mask, deletes on blank and sets new text", () => {
    assert.deepEqual(nhrpTunnelOps(TUN_15, tunnel({ authentication: MASKED_SECRET }), CAPS_15), []);
    assert.deepEqual(nhrpTunnelOps(TUN_15, tunnel({ authentication: "   " }), CAPS_15), [
      { op: "delete_authentication", value: "tun0" },
    ]);
    assert.deepEqual(nhrpTunnelOps(TUN_15, tunnel({ authentication: "n3w" }), CAPS_15), [
      { op: "set_authentication", value: "tun0,n3w" },
    ]);
    assert.deepEqual(nhrpTunnelOps(BLANK, tunnel({ authentication: "" }, BLANK), CAPS_15), []);
  });

  it("rejects the mask as a new pass phrase and never sends it", () => {
    assert.equal(nhrpTunnelProblem(TUN_15, tunnel({ authentication: MASKED_SECRET }), CAPS_15), null);
    assert.deepEqual(nhrpTunnelProblem(BLANK, tunnel({ authentication: MASKED_SECRET }, BLANK), CAPS_15), { problem: "secretIsMask", params: {} });
    assert.deepEqual(nhrpTunnelProblem(null, tunnel({ name: "tun3", authentication: MASKED_SECRET }, null), CAPS_14), { problem: "secretIsMask", params: {} });
    assert.deepEqual(nhrpTunnelOps(BLANK, tunnel({ authentication: MASKED_SECRET }, BLANK), CAPS_15), []);
  });

  it("refuses text around the mask of a stored pass phrase, before the length", () => {
    const retype = { problem: "secretContainsMask", params: {} };
    // Typed behind, before or on both sides of the loaded mask, a pasted phrase that holds it, too long with it.
    for (const typed of ["***abcde", "ab***", "a***b", "***pass", "****", "***abcdefgh", "abcdefgh***", "*** x"]) {
      for (const [from, caps] of [[TUN_14, CAPS_14], [TUN_15, CAPS_15]] as const) {
        assert.deepEqual(nhrpTunnelProblem(from, tunnel({ authentication: typed }, from), caps), retype, typed);
      }
    }
    // Exactly the mask keeps the stored one: no problem and nothing sent.
    assert.equal(nhrpTunnelProblem(TUN_15, tunnel({ authentication: MASKED_SECRET }), CAPS_15), null);
    assert.deepEqual(nhrpTunnelOps(TUN_15, tunnel({ authentication: MASKED_SECRET }), CAPS_15), []);
  });

  it("sets text that does not contain the mask as typed, and deletes on a cleared field", () => {
    for (const typed of ["a*b*c*", "**ab", "ab**", "a**b*", "**"]) {
      const draft = tunnel({ authentication: typed });
      assert.equal(nhrpTunnelProblem(TUN_15, draft, CAPS_15), null, typed);
      assert.deepEqual(nhrpTunnelOps(TUN_15, draft, CAPS_15), [{ op: "set_authentication", value: `tun0,${typed}` }]);
    }
    assert.equal(nhrpTunnelProblem(TUN_15, tunnel({ authentication: "" }), CAPS_15), null);
    assert.deepEqual(nhrpTunnelOps(TUN_15, tunnel({ authentication: "" }), CAPS_15), [
      { op: "delete_authentication", value: "tun0" },
    ]);
  });

  it("lets a tunnel without a stored pass phrase set one that contains the mask", () => {
    for (const typed of ["***abcde", "ab***", "a***b", "****"]) {
      const draft = tunnel({ authentication: typed }, BLANK);
      assert.equal(nhrpTunnelProblem(BLANK, draft, CAPS_15), null, typed);
      assert.deepEqual(nhrpTunnelOps(BLANK, draft, CAPS_15), [{ op: "set_authentication", value: `tun9,${typed}` }]);
    }
    assert.equal(nhrpTunnelProblem(null, tunnel({ name: "tun3", authentication: "***pass" }, null), CAPS_14), null);
    assert.deepEqual(nhrpTunnelProblem(BLANK, tunnel({ authentication: MASKED_SECRET }, BLANK), CAPS_15), { problem: "secretIsMask", params: {} });
    assert.deepEqual(nhrpTunnelProblem(BLANK, tunnel({ authentication: "***abcdef" }, BLANK), CAPS_15), { problem: "passPhraseInvalid", params: { max: 8 } });
  });

  // The same table as the builder's tests: 1-8 UTF-8 bytes, no ASCII whitespace (both labs).
  const ACCEPTED = ["a", "12345678", "p@ss,w0r", "ääää", "\u{1F600}".repeat(2), "a\u00a0b", "a\u3000b", "\u00a0", "***abcde"];
  const REJECTED = [
    "ninechars", "has space", "tab\tx", "new\nline", "a\rb", "a\fb", "a\vb",
    "äääää", "ääääääää", "\u{1F600}".repeat(3), "\u{1F600}".repeat(8), "1234567ä",
  ];

  it("takes 1 to 8 UTF-8 bytes without ASCII whitespace, as the builder does", () => {
    // Tunnels without a stored pass phrase, so the table's `***abcde` is a phrase and not the mask rule.
    for (const [stored, caps] of [[TUN_14, CAPS_14], [TUN_15, CAPS_15]] as const) {
      const from: NhrpTunnel = { ...stored, authentication: null };
      for (const ok of ACCEPTED) {
        assert.equal(nhrpTunnelProblem(from, tunnel({ authentication: ok }, from), caps), null, ok);
        assert.deepEqual(nhrpTunnelOps(from, tunnel({ authentication: ok }, from), caps), [
          { op: "set_authentication", value: `tun0,${ok}` },
        ]);
      }
      for (const bad of REJECTED) {
        assert.deepEqual(
          nhrpTunnelProblem(from, tunnel({ authentication: bad }, from), caps),
          { problem: "passPhraseInvalid", params: { max: 8 } },
          bad,
        );
      }
    }
  });

  it("treats only ASCII whitespace as blank, which removes the stored pass phrase", () => {
    for (const blank of ["", " \t\n\r\f\v "]) {
      assert.equal(nhrpTunnelProblem(TUN_14, tunnel({ authentication: blank }, TUN_14), CAPS_14), null);
      assert.deepEqual(nhrpTunnelOps(TUN_14, tunnel({ authentication: blank }, TUN_14), CAPS_14), [
        { op: "delete_authentication", value: "tun0" },
      ]);
    }
  });
});

describe("numbers", () => {
  const check15 = (patch: Partial<NhrpTunnelDraft>) => nhrpTunnelProblem(TUN_15, tunnel(patch), CAPS_15);

  it("checks both sides of every served range", () => {
    for (const holdingTime of ["1", "65000"]) assert.equal(check15({ holdingTime }), null, holdingTime);
    for (const holdingTime of ["0", "65001"]) {
      assert.deepEqual(check15({ holdingTime }), { problem: "holdingTimeRange", params: { min: 1, max: 65000 } }, holdingTime);
    }
    for (const mtu of ["68", "16000"]) assert.equal(check15({ mtu }), null, mtu);
    for (const mtu of ["67", "16001"]) assert.deepEqual(check15({ mtu }), { problem: "mtuRange", params: { min: 68, max: 16000 } }, mtu);
    for (const networkId of ["1", "4294967295"]) assert.equal(check15({ networkId }), null, networkId);
    for (const networkId of ["0", "4294967296"]) {
      assert.deepEqual(check15({ networkId }), { problem: "networkIdRange", params: { min: 1, max: 4294967295 } }, networkId);
    }
  });

  it("reports bad text as a problem, never as a delete", () => {
    for (const bad of ["64e", "1.5", "-1", "1 2", "٣"]) {
      assert.deepEqual(check15({ holdingTime: bad }), { problem: "holdingTimeRange", params: { min: 1, max: 65000 } }, bad);
      assert.deepEqual(check15({ mtu: bad }), { problem: "mtuRange", params: { min: 68, max: 16000 } }, bad);
      assert.deepEqual(check15({ networkId: bad }), { problem: "networkIdRange", params: { min: 1, max: 4294967295 } }, bad);
      assert.deepEqual(nhrpTunnelOps(TUN_15, tunnel({ mtu: bad }), CAPS_15), [{ op: "set_mtu", value: `tun0,${bad}` }]);
    }
  });

  it("takes any digits where the lab serves no range", () => {
    const check14 = (holdingTime: string) => nhrpTunnelProblem(TUN_14, tunnel({ holdingTime }, TUN_14), CAPS_14);
    for (const ok of ["0", "65001", "99999999999"]) assert.equal(check14(ok), null, ok);
    for (const bad of ["abc", "64e", "1.5", "-1"]) assert.deepEqual(check14(bad), { problem: "holdingTimeInvalid", params: {} }, bad);
  });
});

describe("multicast", () => {
  it("holds one keyword on 1.4: a set replaces it and unset deletes the leaf", () => {
    assert.deepEqual(nhrpTunnelOps(TUN_14, tunnel({ multicast: ["nhs"] }, TUN_14), CAPS_14), [
      { op: "set_multicast", value: "tun0,nhs" },
    ]);
    assert.deepEqual(nhrpTunnelOps(TUN_14, tunnel({ multicast: [] }, TUN_14), CAPS_14), [
      { op: "delete_all_multicast", value: "tun0" },
    ]);
    assert.deepEqual(nhrpTunnelOps(BLANK, tunnel({ multicast: ["dynamic"] }, BLANK), CAPS_14), [
      { op: "set_multicast", value: "tun9,dynamic" },
    ]);
    assert.deepEqual(nhrpTunnelOps(BLANK, tunnel({ multicast: [] }, BLANK), CAPS_14), []);
  });

  it("reads the multicast shape and keywords from the served capabilities", () => {
    // One fact or list changed at a time on the other version's capabilities.
    const single15 = { ...CAPS_15, multicast_multi: false };
    assert.deepEqual(nhrpTunnelOps(TUN_15, tunnel({ multicast: ["192.0.2.7"] }), single15), [
      { op: "set_multicast", value: "tun0,192.0.2.7" },
    ]);
    const multi14 = { ...CAPS_14, multicast_multi: true };
    assert.deepEqual(nhrpTunnelOps(TUN_14, tunnel({ multicast: ["nhs"] }, TUN_14), multi14), [
      { op: "delete_multicast", value: "tun0,dynamic" },
      { op: "set_multicast", value: "tun0,nhs" },
    ]);
    const keywordsOnly15 = { ...CAPS_15, multicast_address: false };
    assert.equal(nhrpTunnelProblem(TUN_15, tunnel({ multicastDraft: "host.example" }), keywordsOnly15), null);
    const address14 = { ...CAPS_14, multicast_address: true };
    assert.deepEqual(nhrpTunnelProblem(TUN_14, tunnel({ multicast: ["host.example"] }, TUN_14), address14), { problem: "multicastAddressInvalid", params: { value: "host.example" }, lists: { keywords: ["dynamic", "nhs"] } });
    assert.equal(nhrpTunnelProblem(TUN_14, tunnel({ multicast: ["nhs"] }, TUN_14), address14), null);
    const values = (patch: Partial<NhrpCapabilities["values"]>) => ({ ...CAPS_15, values: { ...CAPS_15.values, ...patch } });
    assert.equal(nhrpTunnelProblem(BLANK, tunnel({ multicast: ["other"] }, BLANK), values({ multicast: ["other"] })), null);
    assert.deepEqual(nhrpTunnelProblem(BLANK, tunnel({ multicast: ["dynamic"] }, BLANK), values({ multicast: [] })), { problem: "multicastAddressInvalid", params: { value: "dynamic" }, lists: { keywords: [] } });
    assert.equal(nhrpMapProblem(TUN_15, MAP_15, map({ nbma: "auto" }), values({ map_nbma: ["auto"] })), null);
    assert.deepEqual(nhrpMapProblem(TUN_15, MAP_15, map({ nbma: "local" }), values({ map_nbma: ["auto"] })), { problem: "nbmaInvalid", params: {}, lists: { keywords: ["auto"] } });
    assert.equal(nhrpNhsProblem(BLANK, null, nhs({ tunnelIp: "any" }, null), values({ nhs_tunnel_ip: ["any"] })), null);
    assert.deepEqual(nhrpNhsProblem(BLANK, null, nhs({ tunnelIp: "dynamic" }, null), values({ nhs_tunnel_ip: ["any"] })), { problem: "nhsTunnelIpInvalid", params: {}, lists: { keywords: ["any"] } });
  });

  it("sets and deletes single values on 1.5 and merges text not added yet", () => {
    const draft = tunnel({ multicast: ["dynamic", "2001:db8::9", " 192.0.2.7 "], multicastDraft: " 192.0.2.8 " });
    assert.equal(nhrpTunnelProblem(TUN_15, draft, CAPS_15), null);
    // 2001:DB8::9 is stored in another case: kept, not replaced.
    assert.deepEqual(nhrpTunnelOps(TUN_15, draft, CAPS_15), [
      { op: "delete_multicast", value: "tun0,192.0.2.9" },
      { op: "set_multicast", value: "tun0,192.0.2.7" },
      { op: "set_multicast", value: "tun0,192.0.2.8" },
    ]);
    assert.deepEqual(nhrpTunnelOps(TUN_15, tunnel({ multicastDraft: "dynamic" }), CAPS_15), []);
  });

  it("deletes the whole list when it was emptied, and only then", () => {
    assert.deepEqual(nhrpTunnelOps(TUN_15, tunnel({ multicast: [" "] }), CAPS_15), [
      { op: "delete_all_multicast", value: "tun0" },
    ]);
    assert.deepEqual(nhrpTunnelOps(TUN_15, tunnel({ multicast: [], multicastDraft: "dynamic" }), CAPS_15), [
      { op: "delete_multicast", value: "tun0,192.0.2.9" },
      { op: "delete_multicast", value: "tun0,2001:DB8::9" },
    ]);
    assert.deepEqual(nhrpTunnelOps(BLANK, tunnel({ multicast: [] }, BLANK), CAPS_15), []);
  });

  it("takes a served keyword or an address on 1.5", () => {
    for (const bad of ["nhs", "10.0.0.0/24", "010.0.0.1", "fe80::1%eth0", "host.example"]) {
      assert.deepEqual(nhrpTunnelProblem(TUN_15, tunnel({ multicast: ["dynamic"], multicastDraft: bad }), CAPS_15), { problem: "multicastAddressInvalid", params: { value: bad }, lists: { keywords: ["dynamic"] } });
    }
  });
});

describe("tunnel delete", () => {
  const one: NhrpConfig = { configured: true, tunnels: [TUN_15] };
  const two: NhrpConfig = { configured: true, tunnels: [TUN_15, BLANK] };

  it("deletes the protocol with the last tunnel, on both versions", () => {
    assert.deepEqual(nhrpDeleteTunnelOps(one, "tun0"), [{ op: "delete_nhrp" }]);
    assert.deepEqual(nhrpDeleteTunnelOps({ tunnels: [TUN_14] }, "tun0"), [{ op: "delete_nhrp" }]);
  });

  it("deletes only the tunnel while another one stays", () => {
    assert.deepEqual(nhrpDeleteTunnelOps(two, "tun0"), [{ op: "delete_tunnel", value: "tun0" }]);
    assert.deepEqual(nhrpDeleteTunnelOps(two, "tun9"), [{ op: "delete_tunnel", value: "tun9" }]);
  });

  it("removes NHRP with the protocol delete", () => {
    assert.deepEqual(nhrpRemoveOps(), [{ op: "delete_nhrp" }]);
  });
});

describe("static map", () => {
  it("reads each map rule from its served fact, not from the feature flags", () => {
    // One fact flipped at a time on the other version's capabilities.
    const required15 = { ...CAPS_15, map_nbma_required: true };
    assert.deepEqual(nhrpMapProblem(TUN_15, null, map({ tunnelIp: "10.0.0.9" }, null), required15), { problem: "nbmaRequired", params: {} });
    assert.deepEqual(nhrpMapOps("tun0", MAP_15, map({ nbma: "" }), required15), []);
    const optional14 = { ...CAPS_14, map_nbma_required: false };
    assert.equal(nhrpMapProblem(TUN_14, null, map({ tunnelIp: "10.0.0.9" }, null), optional14), null);
    assert.deepEqual(nhrpMapOps("tun0", MAP_14, map({ nbma: "" }, MAP_14), optional14), [
      { op: "delete_map_nbma", value: "tun0,10.0.0.2/24" },
    ]);
    const prefix15 = { ...CAPS_15, map_prefix_length: true };
    assert.equal(nhrpMapProblem(TUN_15, null, map({ tunnelIp: "10.0.0.9/24" }, null), prefix15), null);
    const plain14 = { ...CAPS_14, map_prefix_length: false };
    assert.deepEqual(nhrpMapProblem(TUN_14, null, map({ tunnelIp: "10.0.0.9/24", nbma: "x" }, null), plain14), { problem: "mapTunnelIpInvalid", params: {} });
    const typed14 = { ...CAPS_14, typed_addresses: true };
    assert.deepEqual(nhrpMapProblem(TUN_14, MAP_14, map({ nbma: "hub.example.com" }, MAP_14), typed14), { problem: "nbmaInvalid", params: {}, lists: { keywords: [] } });
    const text15 = { ...CAPS_15, typed_addresses: false };
    assert.equal(nhrpMapProblem(TUN_15, MAP_15, map({ nbma: "hub.example.com" }), text15), null);
  });

  it("creates a 1.4 map with its NBMA address in one batch", () => {
    const draft = map({ tunnelIp: " 10.0.0.9/24 ", nbma: " hub.example.com ", cisco: true, register: true }, null);
    assert.equal(nhrpMapProblem(TUN_14, null, draft, CAPS_14), null);
    assert.deepEqual(nhrpMapOps("tun0", null, draft, CAPS_14), [
      { op: "set_map", value: "tun0,10.0.0.9/24" },
      { op: "set_map_nbma", value: "tun0,10.0.0.9/24,hub.example.com" },
      { op: "set_map_cisco", value: "tun0,10.0.0.9/24" },
      { op: "set_map_register", value: "tun0,10.0.0.9/24" },
    ]);
  });

  it("requires the 1.4 NBMA address and never deletes it", () => {
    assert.deepEqual(nhrpMapProblem(TUN_14, null, map({ tunnelIp: "10.0.0.9" }, null), CAPS_14), { problem: "nbmaRequired", params: {} });
    assert.deepEqual(nhrpMapProblem(TUN_14, MAP_14, map({ nbma: "  " }, MAP_14), CAPS_14), { problem: "nbmaRequired", params: {} });
    assert.deepEqual(nhrpMapProblem(TUN_14, MAP_14, map({ nbma: "a b" }, MAP_14), CAPS_14), { problem: "nbmaWordInvalid", params: {} });
    assert.deepEqual(nhrpMapOps("tun0", MAP_14, map({ nbma: "" }, MAP_14), CAPS_14), []);
    assert.deepEqual(nhrpMapOps("tun0", MAP_14, map({ nbma: "192.0.2.3", cisco: false, register: true }, MAP_14), CAPS_14), [
      { op: "set_map_nbma", value: "tun0,10.0.0.2/24,192.0.2.3" },
      { op: "delete_map_cisco", value: "tun0,10.0.0.2/24" },
      { op: "set_map_register", value: "tun0,10.0.0.2/24" },
    ]);
  });

  it("deletes each 1.4 flag that was unset, and only that one", () => {
    const both: NhrpMapEntry = { ...MAP_14, cisco: true, register: true };
    assert.deepEqual(nhrpMapOps("tun0", both, map({ register: false }, both), CAPS_14), [
      { op: "delete_map_register", value: "tun0,10.0.0.2/24" },
    ]);
    assert.deepEqual(nhrpMapOps("tun0", both, map({ cisco: false }, both), CAPS_14), [
      { op: "delete_map_cisco", value: "tun0,10.0.0.2/24" },
    ]);
    assert.deepEqual(nhrpMapOps("tun0", both, map({ cisco: false, register: false }, both), CAPS_14), [
      { op: "delete_map_cisco", value: "tun0,10.0.0.2/24" },
      { op: "delete_map_register", value: "tun0,10.0.0.2/24" },
    ]);
  });

  it("takes a 1.4 tunnel IP with or without a prefix length", () => {
    const check = (tunnelIp: string) => nhrpMapProblem(TUN_14, null, map({ tunnelIp, nbma: "192.0.2.1" }, null), CAPS_14);
    for (const ok of ["10.0.0.9", "10.0.0.9/24", "10.0.0.9/0", "10.0.0.9/32"]) assert.equal(check(ok), null, ok);
    for (const bad of ["10.0.0", "010.0.0.9", "10.0.0.9/33", "10.0.0.9/024", "10.0.0.9/", "2001:db8::1", "a,b", "10.0.0.9/24/1"]) {
      assert.deepEqual(check(bad), { problem: "mapTunnelIpPrefixInvalid", params: {} }, bad);
    }
    assert.deepEqual(check(" "), { problem: "tunnelIpRequired", params: {} });
  });

  it("creates a bare 1.5 map and takes the keyword or an IPv4 address", () => {
    const bare = map({ tunnelIp: "10.0.0.9" }, null);
    assert.equal(nhrpMapProblem(TUN_15, null, bare, CAPS_15), null);
    assert.deepEqual(nhrpMapOps("tun0", null, bare, CAPS_15), [{ op: "set_map", value: "tun0,10.0.0.9" }]);
    const local = map({ tunnelIp: "10.0.0.9", nbma: "local" }, null);
    assert.equal(nhrpMapProblem(TUN_15, null, local, CAPS_15), null);
    assert.deepEqual(nhrpMapOps("tun0", null, local, CAPS_15), [
      { op: "set_map", value: "tun0,10.0.0.9" },
      { op: "set_map_nbma", value: "tun0,10.0.0.9,local" },
    ]);
    for (const bad of ["2001:db8::1", "hub.example.com", "192.0.2.1/24", "192.0.2.01", "dynamic"]) {
      assert.deepEqual(nhrpMapProblem(TUN_15, MAP_15, map({ nbma: bad }), CAPS_15), { problem: "nbmaInvalid", params: {}, lists: { keywords: ["local"] } }, bad);
    }
  });

  it("is IPv4 only on 1.5, with no prefix length", () => {
    const check = (tunnelIp: string) => nhrpMapProblem(TUN_15, null, map({ tunnelIp }, null), CAPS_15);
    for (const bad of ["10.0.0.9/24", "2001:db8::1", "010.0.0.9", "local"]) {
      assert.deepEqual(check(bad), { problem: "mapTunnelIpInvalid", params: {} }, bad);
    }
  });

  it("deletes a cleared 1.5 NBMA address", () => {
    assert.deepEqual(nhrpMapOps("tun0", MAP_15, map({ nbma: " " }), CAPS_15), [
      { op: "delete_map_nbma", value: "tun0,10.0.0.2" },
    ]);
    assert.deepEqual(nhrpMapOps("tun0", MAP_15, map({ nbma: "local" }), CAPS_15), [
      { op: "set_map_nbma", value: "tun0,10.0.0.2,local" },
    ]);
  });

  it("never sends the 1.4 flags on 1.5", () => {
    const draft = map({ tunnelIp: "10.0.0.9", cisco: true, register: true }, null);
    assert.deepEqual(names(nhrpMapOps("tun0", null, draft, CAPS_15)), ["set_map"]);
    assert.deepEqual(names(nhrpMapOps("tun0", null, { ...draft, nbma: "x" }, CAPS_14)), [
      "set_map", "set_map_nbma", "set_map_cisco", "set_map_register",
    ]);
  });

  it("rejects a tunnel IP the tunnel already maps", () => {
    assert.deepEqual(nhrpMapProblem(TUN_15, null, map({ tunnelIp: " 10.0.0.2 " }, null), CAPS_15), { problem: "mapExists", params: {} });
    assert.deepEqual(nhrpMapProblem(TUN_14, null, map({ tunnelIp: "10.0.0.2/24", nbma: "x" }, null), CAPS_14), { problem: "mapExists", params: {} });
    assert.equal(nhrpMapProblem(BLANK, null, map({ tunnelIp: "10.0.0.2" }, null), CAPS_15), null);
  });

  it("deletes the map node with the last map and the map otherwise, on both versions", () => {
    assert.deepEqual(nhrpDeleteMapOps(TUN_15, "10.0.0.2"), [{ op: "delete_map", value: "tun0,10.0.0.2" }]);
    assert.deepEqual(nhrpDeleteMapOps({ name: "tun0", maps: [MAP_15] }, "10.0.0.2"), [
      { op: "delete_all_maps", value: "tun0" },
    ]);
    assert.deepEqual(nhrpDeleteMapOps(TUN_14, "10.0.0.2/24"), [{ op: "delete_all_maps", value: "tun0" }]);
    assert.deepEqual(nhrpDeleteMapOps({ name: "tun0", maps: [MAP_14, MAP_15] }, "10.0.0.2/24"), [
      { op: "delete_map", value: "tun0,10.0.0.2/24" },
    ]);
  });
});

describe("stored values the checks would reject", () => {
  // Values a device can hold (set by CLI, or before a rule existed) that a new entry may not use.
  const mapped = "::ffff:192.0.2.1";
  const odd15: NhrpTunnel = {
    ...TUN_15,
    mtu: "99999",
    network_id: "00000000007",
    multicast: ["dynamic", mapped],
    maps: [{ ...MAP_15, nbma_address: "2001:db8::2" }],
    nhs_entries: [{ tunnel_ip: "10.0.0.1", nbma_addresses: [mapped, "192.0.2.1"] }],
  };
  const odd14: NhrpTunnel = {
    ...TUN_14,
    holding_time: "abc",
    maps: [{ ...MAP_14, nbma_address: "a b" }],
    dynamic_maps: [{ network: "10.1.0.0/24", nbma_domain_name: "a b" }],
    shortcut_targets: [{ target: "10.2.0.0/16", holding_time: "abc" }],
  };

  it("are rejected as new entries", () => {
    assert.equal(nhrpTunnelProblem(TUN_15, tunnel({ multicastDraft: mapped }), CAPS_15)?.problem, "multicastAddressInvalid");
    assert.equal(nhrpNhsProblem(TUN_15, NHS, nhs({ nbmaDraft: mapped }), CAPS_15)?.problem, "nhsNbmaInvalid");
    assert.equal(nhrpTunnelProblem(TUN_14, tunnel({ holdingTime: "abc" }, TUN_14), CAPS_14)?.problem, "holdingTimeInvalid");
  });

  it("do not block a save that keeps them", () => {
    assert.equal(nhrpTunnelProblem(odd15, tunnel({ redirect: false }, odd15), CAPS_15), null);
    assert.deepEqual(nhrpTunnelOps(odd15, tunnel({ redirect: false }, odd15), CAPS_15), [
      { op: "delete_redirect", value: "tun0" },
    ]);
    // Changed to another bad value they are a problem; the other stored one still is not.
    assert.deepEqual(nhrpTunnelProblem(odd15, tunnel({ mtu: "99998" }, odd15), CAPS_15), { problem: "mtuRange", params: { min: 68, max: 16000 } });
    assert.deepEqual(nhrpTunnelProblem(odd15, tunnel({ networkId: "4294967296" }, odd15), CAPS_15), { problem: "networkIdRange", params: { min: 1, max: 4294967295 } });
    // Padding is not counted as digits: the stored value is 7, and this one is 8 and sent as 8.
    assert.equal(nhrpTunnelProblem(odd15, tunnel({ networkId: "00000000008" }, odd15), CAPS_15), null);
    assert.deepEqual(nhrpTunnelOps(odd15, tunnel({ networkId: "00000000008" }, odd15), CAPS_15), [
      { op: "set_network_id", value: "tun0,8" },
    ]);
    assert.deepEqual(nhrpTunnelOps(odd15, tunnel({ networkId: "7" }, odd15), CAPS_15), []);
    assert.equal(nhrpTunnelProblem(odd15, tunnel({ networkId: "8" }, odd15), CAPS_15), null);
    assert.equal(nhrpTunnelProblem(odd15, tunnel({ mtu: "1300" }, odd15), CAPS_15), null);
    assert.deepEqual(nhrpTunnelOps(odd15, tunnel({ mtu: "1300" }, odd15), CAPS_15), [{ op: "set_mtu", value: "tun0,1300" }]);
    assert.equal(nhrpTunnelProblem(odd14, tunnel({ redirect: false }, odd14), CAPS_14), null);
    const [oddMap15] = odd15.maps;
    assert.equal(nhrpMapProblem(odd15, oddMap15, map({}, oddMap15), CAPS_15), null);
    const [oddMap14] = odd14.maps;
    assert.equal(nhrpMapProblem(odd14, oddMap14, map({ cisco: false }, oddMap14), CAPS_14), null);
    const [oddNhs] = odd15.nhs_entries;
    assert.equal(nhrpNhsProblem(odd15, oddNhs, nhs({ nbmaDraft: "192.0.2.7" }, oddNhs), CAPS_15), null);
    const [oddDynamic] = odd14.dynamic_maps;
    assert.equal(nhrpDynamicMapProblem(odd14, oddDynamic, dynamicMap({}, oddDynamic)), null);
    const [oddTarget] = odd14.shortcut_targets;
    assert.equal(nhrpShortcutTargetProblem(odd14, oddTarget, target({}, oddTarget)), null);
  });

  it("can be deleted", () => {
    const draft = tunnel({ multicast: ["dynamic"] }, odd15);
    assert.equal(nhrpTunnelProblem(odd15, draft, CAPS_15), null);
    assert.deepEqual(nhrpTunnelOps(odd15, draft, CAPS_15), [{ op: "delete_multicast", value: `tun0,${mapped}` }]);
    const [oddNhs] = odd15.nhs_entries;
    const nhsDraft = nhs({ nbmaAddresses: ["192.0.2.1"] }, oddNhs);
    assert.equal(nhrpNhsProblem(odd15, oddNhs, nhsDraft, CAPS_15), null);
    assert.deepEqual(nhrpNhsOps("tun0", oddNhs, nhsDraft, CAPS_15), [
      { op: "delete_nhs_nbma", value: `tun0,10.0.0.1,${mapped}` },
    ]);
    const [oddMap15] = odd15.maps;
    assert.equal(nhrpMapProblem(odd15, oddMap15, map({ nbma: "" }, oddMap15), CAPS_15), null);
    assert.deepEqual(nhrpMapOps("tun0", oddMap15, map({ nbma: "" }, oddMap15), CAPS_15), [
      { op: "delete_map_nbma", value: "tun0,10.0.0.2" },
    ]);
    assert.equal(nhrpTunnelProblem(odd14, tunnel({ holdingTime: "" }, odd14), CAPS_14), null);
    assert.deepEqual(nhrpTunnelOps(odd14, tunnel({ holdingTime: "" }, odd14), CAPS_14), [
      { op: "delete_holding_time", value: "tun0" },
    ]);
    const [oddTarget] = odd14.shortcut_targets;
    assert.equal(nhrpShortcutTargetProblem(odd14, oddTarget, target({ holdingTime: "" }, oddTarget)), null);
  });
});

describe("NHS", () => {
  it("creates a bare entry, a keyword entry and one with addresses", () => {
    const bare = nhs({ tunnelIp: " 10.0.0.9 " }, null);
    assert.equal(nhrpNhsProblem(TUN_15, null, bare, CAPS_15), null);
    assert.deepEqual(nhrpNhsOps("tun0", null, bare, CAPS_15), [{ op: "set_nhs", value: "tun0,10.0.0.9" }]);
    const full = nhs({ tunnelIp: "dynamic", nbmaAddresses: ["192.0.2.1"], nbmaDraft: " 2001:db8::2 " }, null);
    assert.equal(nhrpNhsProblem(BLANK, null, full, CAPS_15), null);
    assert.deepEqual(nhrpNhsOps("tun9", null, full, CAPS_15), [
      { op: "set_nhs", value: "tun9,dynamic" },
      { op: "set_nhs_nbma", value: "tun9,dynamic,192.0.2.1" },
      { op: "set_nhs_nbma", value: "tun9,dynamic,2001:db8::2" },
    ]);
  });

  it("takes the keyword or an IPv4 tunnel IP, and any address as NBMA", () => {
    for (const bad of ["2001:db8::1", "10.0.0.9/24", "010.0.0.9", "local"]) {
      assert.deepEqual(nhrpNhsProblem(TUN_15, null, nhs({ tunnelIp: bad }, null), CAPS_15), { problem: "nhsTunnelIpInvalid", params: {}, lists: { keywords: ["dynamic"] } });
    }
    assert.deepEqual(nhrpNhsProblem(TUN_15, null, nhs({ tunnelIp: "" }, null), CAPS_15), { problem: "tunnelIpRequired", params: {} });
    for (const bad of ["dynamic", "192.0.2.1/32", "fe80::1%eth0", "host.example"]) {
      assert.deepEqual(nhrpNhsProblem(TUN_15, NHS, nhs({ nbmaDraft: bad }), CAPS_15), { problem: "nhsNbmaInvalid", params: { value: bad } });
    }
  });

  it("checks malformed text next to a stored address it does not equal", () => {
    // Stored: NHS nbma `2001:db8::1`, tunnel multicast `2001:DB8::9`; a second `::` is not that address.
    assert.deepEqual(nhrpNhsProblem(TUN_15, NHS, nhs({ nbmaDraft: "2001:db8::1::2" }), CAPS_15), { problem: "nhsNbmaInvalid", params: { value: "2001:db8::1::2" } });
    assert.equal(nhrpTunnelProblem(TUN_15, tunnel({ multicastDraft: "2001:db8::9::2" }), CAPS_15)?.problem, "multicastAddressInvalid");
    assert.equal(nhrpNhsProblem(TUN_15, NHS, nhs({ nbmaDraft: "2001:DB8:0::1" }), CAPS_15), null);
  });

  it("rejects a tunnel IP the tunnel already has", () => {
    assert.deepEqual(nhrpNhsProblem(TUN_15, null, nhs({ tunnelIp: "10.0.0.1" }, null), CAPS_15), { problem: "nhsExists", params: {} });
    assert.deepEqual(nhrpNhsProblem(TUN_15, null, nhs({ tunnelIp: "dynamic" }, null), CAPS_15), { problem: "nhsExists", params: {} });
  });

  it("sets and deletes single NBMA addresses and deletes the list when emptied", () => {
    assert.deepEqual(nhrpNhsOps("tun0", NHS, nhs({ nbmaAddresses: ["2001:DB8::1", "192.0.2.5"] }), CAPS_15), [
      { op: "delete_nhs_nbma", value: "tun0,10.0.0.1,192.0.2.1" },
      { op: "set_nhs_nbma", value: "tun0,10.0.0.1,192.0.2.5" },
    ]);
    assert.deepEqual(nhrpNhsOps("tun0", NHS, nhs({ nbmaAddresses: [] }), CAPS_15), [
      { op: "delete_nhs_all_nbma", value: "tun0,10.0.0.1" },
    ]);
    assert.deepEqual(nhrpNhsOps("tun0", BARE_NHS, nhs({}, BARE_NHS), CAPS_15), []);
  });

  it("deletes the node with the last entry and the entry otherwise", () => {
    assert.deepEqual(nhrpDeleteNhsOps(TUN_15, "10.0.0.1"), [{ op: "delete_nhs", value: "tun0,10.0.0.1" }]);
    assert.deepEqual(nhrpDeleteNhsOps({ name: "tun0", nhs_entries: [NHS] }, "10.0.0.1"), [
      { op: "delete_all_nhs", value: "tun0" },
    ]);
  });

  it("sends nothing where the device has no NHS", () => {
    assert.deepEqual(nhrpNhsOps("tun0", null, nhs({ tunnelIp: "10.0.0.9", nbmaAddresses: ["192.0.2.1"] }, null), CAPS_14), []);
    assert.deepEqual(nhrpNhsOps("tun0", NHS, nhs({ nbmaAddresses: [] }), CAPS_14), []);
  });
});

describe("dynamic map", () => {
  it("creates the network with its domain name in one batch", () => {
    const draft = dynamicMap({ network: " 10.9.0.0/16 ", nbmaDomainName: " hub.example.com " }, null);
    assert.equal(nhrpDynamicMapProblem(TUN_14, null, draft), null);
    assert.deepEqual(nhrpDynamicMapOps("tun0", null, draft, CAPS_14), [
      { op: "set_dynamic_map", value: "tun0,10.9.0.0/16" },
      { op: "set_dynamic_map_nbma_domain", value: "tun0,10.9.0.0/16,hub.example.com" },
    ]);
  });

  it("requires the domain name and only ever sets it", () => {
    assert.deepEqual(nhrpDynamicMapProblem(TUN_14, DYNAMIC_MAP, dynamicMap({ nbmaDomainName: " " })), { problem: "domainRequired", params: {} });
    assert.deepEqual(nhrpDynamicMapProblem(TUN_14, DYNAMIC_MAP, dynamicMap({ nbmaDomainName: "a b" })), { problem: "domainInvalid", params: {} });
    assert.deepEqual(nhrpDynamicMapOps("tun0", DYNAMIC_MAP, dynamicMap({ nbmaDomainName: "" }), CAPS_14), []);
    assert.deepEqual(nhrpDynamicMapOps("tun0", DYNAMIC_MAP, dynamicMap({ nbmaDomainName: "spoke.example.com" }), CAPS_14), [
      { op: "set_dynamic_map_nbma_domain", value: "tun0,10.1.0.0/24,spoke.example.com" },
    ]);
  });

  it("checks the network of an Add", () => {
    const check = (network: string) => nhrpDynamicMapProblem(TUN_14, null, dynamicMap({ network, nbmaDomainName: "x" }, null));
    assert.deepEqual(check(""), { problem: "networkRequired", params: {} });
    for (const bad of ["10.9.0.0", "10.9.0.0/33", "2001:db8::/32", "a,b/24"]) assert.deepEqual(check(bad), { problem: "networkInvalid", params: {} }, bad);
    assert.deepEqual(check("10.1.0.0/24"), { problem: "dynamicMapExists", params: {} });
    assert.equal(check("10.9.0.0/0"), null);
  });

  it("deletes by network and sends nothing where the device has no dynamic map", () => {
    assert.deepEqual(nhrpDeleteDynamicMapOps("tun0", "10.1.0.0/24"), [{ op: "delete_dynamic_map", value: "tun0,10.1.0.0/24" }]);
    const draft = dynamicMap({ network: "10.9.0.0/16", nbmaDomainName: "x" }, null);
    assert.deepEqual(nhrpDynamicMapOps("tun0", null, draft, CAPS_15), []);
  });
});

describe("shortcut target", () => {
  it("creates a bare target or one with a holding time", () => {
    const bare = target({ target: " 10.9.0.0/16 " }, null);
    assert.equal(nhrpShortcutTargetProblem(TUN_14, null, bare), null);
    assert.deepEqual(nhrpShortcutTargetOps("tun0", null, bare, CAPS_14), [{ op: "set_shortcut_target", value: "tun0,10.9.0.0/16" }]);
    assert.deepEqual(nhrpShortcutTargetOps("tun0", null, target({ target: "10.9.0.0/16", holdingTime: " 120 " }, null), CAPS_14), [
      { op: "set_shortcut_target", value: "tun0,10.9.0.0/16" },
      { op: "set_shortcut_target_holding_time", value: "tun0,10.9.0.0/16,120" },
    ]);
  });

  it("sets a changed holding time and deletes a cleared one", () => {
    assert.deepEqual(nhrpShortcutTargetOps("tun0", TARGET, target({ holdingTime: "301" }), CAPS_14), [
      { op: "set_shortcut_target_holding_time", value: "tun0,10.2.0.0/16,301" },
    ]);
    assert.deepEqual(nhrpShortcutTargetOps("tun0", TARGET, target({ holdingTime: " " }), CAPS_14), [
      { op: "delete_shortcut_target_holding_time", value: "tun0,10.2.0.0/16" },
    ]);
  });

  it("reports bad holding time text as a problem, never as a delete", () => {
    for (const bad of ["64e", "1.5", "-1"]) {
      assert.deepEqual(nhrpShortcutTargetProblem(TUN_14, TARGET, target({ holdingTime: bad })), { problem: "holdingTimeInvalid", params: {} }, bad);
    }
    assert.equal(nhrpShortcutTargetProblem(TUN_14, TARGET, target({ holdingTime: "0" })), null);
  });

  it("checks the target of an Add", () => {
    const check = (value: string) => nhrpShortcutTargetProblem(TUN_14, null, target({ target: value }, null));
    assert.deepEqual(check(" "), { problem: "targetRequired", params: {} });
    for (const bad of ["10.9.0.0", "10.9.0.0/33", "2001:db8::/32"]) assert.deepEqual(check(bad), { problem: "targetInvalid", params: {} }, bad);
    assert.deepEqual(check("10.2.0.0/16"), { problem: "targetExists", params: {} });
  });

  it("deletes by target and sends nothing where the device has no shortcut target", () => {
    assert.deepEqual(nhrpDeleteShortcutTargetOps("tun0", "10.2.0.0/16"), [
      { op: "delete_shortcut_target", value: "tun0,10.2.0.0/16" },
    ]);
    assert.deepEqual(nhrpShortcutTargetOps("tun0", null, target({ target: "10.9.0.0/16", holdingTime: "5" }, null), CAPS_15), []);
  });
});

describe("service", () => {
  type Call = { endpoint: string; body: unknown };
  let calls: Call[] = [];
  let reply: { success: boolean; error?: string } = { success: true };
  const originalPost = apiClient.post.bind(apiClient);

  beforeEach(() => {
    calls = [];
    reply = { success: true };
    apiClient.post = (async (endpoint: string, body?: unknown) => {
      calls.push({ endpoint, body });
      return reply;
    }) as typeof apiClient.post;
  });

  afterEach(() => {
    apiClient.post = originalPost;
  });

  it("posts nothing for an empty diff", async () => {
    assert.deepEqual(await nhrpService.saveTunnel(TUN_15, tunnel(), CAPS_15), { success: true });
    assert.deepEqual(await nhrpService.saveMap("tun0", MAP_15, map(), CAPS_15), { success: true });
    assert.deepEqual(await nhrpService.saveNhs("tun0", NHS, nhs(), CAPS_15), { success: true });
    assert.deepEqual(await nhrpService.saveDynamicMap("tun0", DYNAMIC_MAP, dynamicMap(), CAPS_14), { success: true });
    assert.deepEqual(await nhrpService.saveShortcutTarget("tun0", TARGET, target(), CAPS_14), { success: true });
    assert.equal(calls.length, 0);
  });

  it("trims values, keeps the mask and treats a blank pass phrase as none", async () => {
    const service = Object.create(nhrpService) as typeof nhrpService;
    const sent: NhrpBatchOperation[][] = [];
    service.batchConfigure = async (operations: NhrpBatchOperation[]) => {
      sent.push(operations);
      return { success: true };
    };
    await service.saveTunnel(TUN_15, tunnel({ holdingTime: " 900 ", authentication: MASKED_SECRET }), CAPS_15);
    await service.saveTunnel(TUN_15, tunnel({ authentication: "  " }), CAPS_15);
    await service.saveTunnel(null, tunnel({ name: " tun3 ", authentication: "  " }, null), CAPS_14);
    await service.saveMap("tun0", null, map({ tunnelIp: " 10.0.0.9 ", nbma: " local " }, null), CAPS_15);
    await service.saveNhs("tun0", BARE_NHS, nhs({ nbmaDraft: " 192.0.2.4 " }, BARE_NHS), CAPS_15);
    await service.saveDynamicMap("tun0", DYNAMIC_MAP, dynamicMap({ nbmaDomainName: " h.example " }), CAPS_14);
    await service.saveShortcutTarget("tun0", BARE_TARGET, target({ holdingTime: " 30 " }, BARE_TARGET), CAPS_14);
    await service.deleteTunnel({ configured: true, tunnels: [TUN_15, BLANK] }, "tun9");
    await service.deleteTunnel({ configured: true, tunnels: [TUN_15] }, "tun0");
    await service.deleteMap(TUN_15, "10.0.0.2");
    await service.deleteMap(TUN_14, "10.0.0.2/24");
    await service.deleteNhs(TUN_15, "dynamic");
    await service.deleteDynamicMap("tun0", "10.1.0.0/24");
    await service.deleteShortcutTarget("tun0", "10.2.0.0/16");
    await service.removeNhrp();
    assert.deepEqual(sent, [
      [{ op: "set_holding_time", value: "tun0,900" }],
      [{ op: "delete_authentication", value: "tun0" }],
      [{ op: "set_tunnel", value: "tun3" }],
      [{ op: "set_map", value: "tun0,10.0.0.9" }, { op: "set_map_nbma", value: "tun0,10.0.0.9,local" }],
      [{ op: "set_nhs_nbma", value: "tun0,dynamic,192.0.2.4" }],
      [{ op: "set_dynamic_map_nbma_domain", value: "tun0,10.1.0.0/24,h.example" }],
      [{ op: "set_shortcut_target_holding_time", value: "tun0,10.3.0.0/16,30" }],
      [{ op: "delete_tunnel", value: "tun9" }],
      [{ op: "delete_nhrp" }],
      [{ op: "delete_map", value: "tun0,10.0.0.2" }],
      [{ op: "delete_all_maps", value: "tun0" }],
      [{ op: "delete_nhs", value: "tun0,dynamic" }],
      [{ op: "delete_dynamic_map", value: "tun0,10.1.0.0/24" }],
      [{ op: "delete_shortcut_target", value: "tun0,10.2.0.0/16" }],
      [{ op: "delete_nhrp" }],
    ]);
  });

  it("posts one batch to the batch route", async () => {
    await nhrpService.removeNhrp();
    assert.deepEqual(calls, [{ endpoint: "/vyos/nhrp/batch", body: { operations: [{ op: "delete_nhrp" }] } }]);
  });

  it("rejects with the device error of a refused batch, or an empty message", async () => {
    reply = { success: false, error: "Commit failed" };
    await assert.rejects(nhrpService.removeNhrp(), { message: "Commit failed" });
    reply = { success: false };
    await assert.rejects(nhrpService.deleteTunnel({ configured: true, tunnels: [] }, "tun0"), { message: "" });
  });
});

describe("shared range check", () => {
  const mtu = (value: string) => nhrpTunnelProblem(TUN_15, tunnel({ mtu: value }), CAPS_15);
  const holding14 = (holdingTime: string) => nhrpTunnelProblem(TUN_14, tunnel({ holdingTime }, TUN_14), CAPS_14);
  const target14 = (holdingTime: string) => nhrpShortcutTargetProblem(TUN_14, TARGET, target({ holdingTime }));

  it("takes a blank and both edges of the served range", () => {
    for (const ok of ["", "  ", "68", "16000", " 1400 "]) assert.equal(mtu(ok), null, ok);
  });

  it("refuses a value outside the range or not a plain whole number", () => {
    for (const bad of ["67", "16001", "+1400", "-1400", "1e3", "1400.5", "12345678901"]) {
      assert.deepEqual(mtu(bad), { problem: "mtuRange", params: { min: 68, max: 16000 } }, bad);
    }
  });

  it("takes digits of any length, and nothing else, for a holding time with no served range", () => {
    for (const check of [holding14, target14]) {
      for (const ok of ["", "  ", "0", " 7 ", "007", "65001", "12345678901"]) assert.equal(check(ok), null, ok);
      for (const bad of ["+5", "-5", "1e3", "1.5", "5 5", "abc", "٣"]) {
        assert.deepEqual(check(bad), { problem: "holdingTimeInvalid", params: {} }, bad);
      }
    }
  });
});

describe("padded whole numbers", () => {
  const mtu = (value: string) => nhrpTunnelProblem(TUN_15, tunnel({ mtu: value }), CAPS_15);

  it("sends nothing for a padded number equal to the stored one", () => {
    const padded = tunnel({ holdingTime: "0700", mtu: " 01400 ", networkId: "007" });
    assert.equal(nhrpTunnelProblem(TUN_15, padded, CAPS_15), null);
    assert.deepEqual(nhrpTunnelOps(TUN_15, padded, CAPS_15), []);
    assert.deepEqual(nhrpShortcutTargetOps("tun0", TARGET, target({ holdingTime: "0300" }), CAPS_14), []);
  });

  it("sends nothing for a plain number against a stored padded one", () => {
    const stored: NhrpTunnel = { ...TUN_15, holding_time: "0700", mtu: "01400", network_id: "007" };
    const plain = tunnel({ holdingTime: "700", mtu: "1400", networkId: "7" }, stored);
    assert.equal(nhrpTunnelProblem(stored, plain, CAPS_15), null);
    assert.deepEqual(nhrpTunnelOps(stored, plain, CAPS_15), []);
    const storedTarget: NhrpShortcutTarget = { ...TARGET, holding_time: "0300" };
    assert.deepEqual(nhrpShortcutTargetOps("tun0", storedTarget, target({ holdingTime: "300" }, storedTarget), CAPS_14), []);
  });

  it("sends a new padded number without its zeros", () => {
    assert.deepEqual(nhrpTunnelOps(TUN_15, tunnel({ holdingTime: "0800", mtu: "01300", networkId: "009" }), CAPS_15), [
      { op: "set_holding_time", value: "tun0,800" },
      { op: "set_mtu", value: "tun0,1300" },
      { op: "set_network_id", value: "tun0,9" },
    ]);
    assert.deepEqual(nhrpShortcutTargetOps("tun0", TARGET, target({ holdingTime: " 0600 " }), CAPS_14), [
      { op: "set_shortcut_target_holding_time", value: "tun0,10.2.0.0/16,600" },
    ]);
    // 1.4 serves no holding-time range: digits of any length, still sent as the number.
    assert.deepEqual(nhrpTunnelOps(TUN_14, tunnel({ holdingTime: "00012345678901" }, TUN_14), CAPS_14), [
      { op: "set_holding_time", value: "tun0,12345678901" },
    ]);
  });

  it("checks the range on the number, whatever its padding", () => {
    assert.equal(mtu("016000"), null);
    assert.deepEqual(mtu("016001"), { problem: "mtuRange", params: { min: 68, max: 16000 } });
    assert.deepEqual(mtu("067"), { problem: "mtuRange", params: { min: 68, max: 16000 } });
    assert.equal(mtu("00000001400"), null);
    assert.equal(nhrpTunnelProblem(TUN_15, tunnel({ holdingTime: "065000" }), CAPS_15), null);
    assert.deepEqual(nhrpTunnelProblem(TUN_15, tunnel({ holdingTime: "065001" }), CAPS_15), { problem: "holdingTimeRange", params: { min: 1, max: 65000 } });
  });

  it("keeps a blank unset and text that is not digits as typed", () => {
    assert.deepEqual(nhrpTunnelOps(TUN_15, tunnel({ mtu: "  " }), CAPS_15), [{ op: "delete_mtu", value: "tun0" }]);
    assert.deepEqual(nhrpTunnelOps(TUN_15, tunnel({ mtu: "+01400" }), CAPS_15), [{ op: "set_mtu", value: "tun0,+01400" }]);
    assert.deepEqual(mtu("+01400"), { problem: "mtuRange", params: { min: 68, max: 16000 } });
  });

  it("sends a pass phrase and a domain name of digits with a leading zero as typed", () => {
    assert.equal(nhrpTunnelProblem(TUN_15, tunnel({ authentication: "007" }), CAPS_15), null);
    assert.deepEqual(nhrpTunnelOps(TUN_15, tunnel({ authentication: "007" }), CAPS_15), [
      { op: "set_authentication", value: "tun0,007" },
    ]);
    assert.deepEqual(nhrpDynamicMapOps("tun0", DYNAMIC_MAP, dynamicMap({ nbmaDomainName: "007" }), CAPS_14), [
      { op: "set_dynamic_map_nbma_domain", value: "tun0,10.1.0.0/24,007" },
    ]);
  });
});
