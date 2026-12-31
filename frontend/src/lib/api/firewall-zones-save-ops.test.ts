import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  fromPolicyDraft,
  fromPolicyOps,
  intraZoneDraft,
  intraZoneOps,
  intraZoneProblem,
  zoneDraft,
  zoneProblem,
  zoneProvisionRequest,
  zoneUpdateOps,
  type ZoneDraft,
} from "./firewall-zones-save-ops";
import { firewallZonesService } from "./firewall-zones";
import type { FirewallZone, ZoneBatchRequest, ZonesCapabilities, VyOSResponse } from "./types/firewall-zones";
import { apiClient } from "./client";

const CAPS_15: ZonesCapabilities = {
  features: { default_firewall: { supported: true } },
  values: { default_action: ["drop", "reject"], intra_zone_action: ["accept", "drop"] },
};
const CAPS_14: ZonesCapabilities = {
  features: { default_firewall: { supported: false } },
  values: { default_action: ["drop", "reject"], intra_zone_action: ["accept", "drop"] },
};

const LAN: FirewallZone = {
  name: "LAN",
  description: "inside",
  default_action: "drop",
  default_log: true,
  local_zone: false,
  interfaces: ["eth1", "eth2"],
  vrfs: ["BLUE"],
  default_firewall: { name: "LAN-DEF", ipv6_name: "LAN-DEF-V6" },
  from_zones: [{ from_zone: "WAN", firewall_name: "WAN-LAN", firewall_ipv6_name: "WAN-LAN-V6" }],
  intra_zone_filtering: { action: null, firewall_name: "LAN-LAN", firewall_ipv6_name: "LAN-LAN-V6" },
};

const BARE: FirewallZone = {
  name: "DMZ",
  description: null,
  default_action: null,
  default_log: false,
  local_zone: false,
  interfaces: ["eth3"],
  vrfs: [],
  default_firewall: null,
  from_zones: [],
  intra_zone_filtering: null,
};

const LOCAL: FirewallZone = { ...BARE, name: "ROUTER", local_zone: true, interfaces: [] };

function edit(zone: FirewallZone, patch: Partial<ZoneDraft>): ZoneDraft {
  return { ...zoneDraft(zone), ...patch };
}

describe("zoneUpdateOps", () => {
  it("emits nothing for an unchanged draft on both versions", () => {
    assert.deepEqual(zoneUpdateOps(LAN, zoneDraft(LAN), CAPS_15), []);
    assert.deepEqual(zoneUpdateOps(LAN, zoneDraft(LAN), CAPS_14), []);
    assert.deepEqual(zoneUpdateOps(BARE, zoneDraft(BARE), CAPS_15), []);
  });

  it("sets each unset leaf", () => {
    const ops = zoneUpdateOps(BARE, edit(BARE, {
      description: " edge ",
      defaultAction: "reject",
      defaultLog: true,
      interfaces: ["eth3", " eth4 "],
      vrfs: ["RED"],
      defaultFirewallName: "DMZ-DEF",
      defaultFirewallIpv6Name: "DMZ-DEF-V6",
    }), CAPS_15);
    assert.deepEqual(ops, [
      { op: "set_zone_description", value: "edge" },
      { op: "set_zone_default_action", value: "reject" },
      { op: "set_zone_default_log" },
      { op: "set_zone_interface", value: "eth4" },
      { op: "set_zone_vrf", value: "RED" },
      { op: "set_zone_default_firewall_name", value: "DMZ-DEF" },
      { op: "set_zone_default_firewall_ipv6_name", value: "DMZ-DEF-V6" },
    ]);
  });

  it("changes a single-value leaf with the set alone (no delete-then-set)", () => {
    const ops = zoneUpdateOps(LAN, edit(LAN, {
      description: "outside",
      defaultAction: "reject",
      defaultFirewallName: "OTHER",
    }), CAPS_15);
    assert.deepEqual(ops, [
      { op: "set_zone_description", value: "outside" },
      { op: "set_zone_default_action", value: "reject" },
      { op: "set_zone_default_firewall_name", value: "OTHER" },
    ]);
  });

  it("deletes each cleared leaf that was set", () => {
    const ops = zoneUpdateOps(LAN, edit(LAN, {
      description: "   ",
      defaultAction: "",
      defaultLog: false,
      interfaces: ["eth2"],
      vrfs: [],
    }), CAPS_15);
    assert.deepEqual(ops, [
      { op: "delete_zone_description" },
      { op: "delete_zone_default_action" },
      { op: "delete_zone_default_log" },
      { op: "delete_zone_interface", value: "eth1" },
      { op: "delete_zone_vrf", value: "BLUE" },
    ]);
  });

  it("never deletes a leaf that is not set", () => {
    const ops = zoneUpdateOps(BARE, edit(BARE, { description: " ", defaultAction: "", vrfs: [] }), CAPS_15);
    assert.deepEqual(ops, []);
  });

  it("sends a trimmed description and keeps a whitespace-only one out", () => {
    assert.deepEqual(zoneUpdateOps(BARE, edit(BARE, { description: "  dmz  " }), CAPS_15), [
      { op: "set_zone_description", value: "dmz" },
    ]);
    assert.deepEqual(zoneUpdateOps(LAN, edit(LAN, { description: " inside " }), CAPS_15), []);
  });

  it("diffs the member lists: interface and vrf are multi-value leaves", () => {
    const ops = zoneUpdateOps(LAN, edit(LAN, { interfaces: ["eth2", "eth5", "eth5"], vrfs: ["BLUE", "RED"] }), CAPS_15);
    assert.deepEqual(ops, [
      { op: "delete_zone_interface", value: "eth1" },
      { op: "set_zone_interface", value: "eth5" },
      { op: "set_zone_vrf", value: "RED" },
    ]);
  });

  it("drops the default-firewall node when both names are cleared: a default-firewall with no name fails verify", () => {
    const ops = zoneUpdateOps(LAN, edit(LAN, { defaultFirewallName: "", defaultFirewallIpv6Name: " " }), CAPS_15);
    assert.deepEqual(ops, [{ op: "delete_zone_default_firewall" }]);
  });

  it("deletes only the leaf when one of two default-firewall names is cleared", () => {
    assert.deepEqual(zoneUpdateOps(LAN, edit(LAN, { defaultFirewallIpv6Name: "" }), CAPS_15), [
      { op: "delete_zone_default_firewall_ipv6_name" },
    ]);
    assert.deepEqual(zoneUpdateOps(LAN, edit(LAN, { defaultFirewallName: "" }), CAPS_15), [
      { op: "delete_zone_default_firewall_name" },
    ]);
  });

  it("does not delete a default-firewall the zone does not have", () => {
    assert.deepEqual(zoneUpdateOps(BARE, edit(BARE, { defaultFirewallName: "" }), CAPS_15), []);
    const half: FirewallZone = { ...BARE, default_firewall: { name: "X", ipv6_name: null } };
    assert.deepEqual(zoneUpdateOps(half, edit(half, { defaultFirewallName: "" }), CAPS_15), [
      { op: "delete_zone_default_firewall" },
    ]);
  });

  it("emits no default-firewall op on 1.4 even when the draft carries names", () => {
    const ops = zoneUpdateOps(BARE, edit(BARE, { defaultFirewallName: "A", defaultFirewallIpv6Name: "B" }), CAPS_14);
    assert.deepEqual(ops, []);
    assert.deepEqual(zoneUpdateOps(LAN, edit(LAN, { defaultFirewallName: "", defaultFirewallIpv6Name: "" }), CAPS_14), []);
    assert.deepEqual(zoneUpdateOps(BARE, edit(BARE, { defaultFirewallName: "A" }), null), []);
  });
});

describe("fromPolicyOps", () => {
  const original = LAN.from_zones[0];

  it("emits nothing for an unchanged draft", () => {
    assert.deepEqual(fromPolicyOps(original, fromPolicyDraft("WAN", original)), []);
    assert.deepEqual(fromPolicyOps(null, fromPolicyDraft("WAN", null)), []);
  });

  it("creates the entry with its rulesets", () => {
    assert.deepEqual(fromPolicyOps(null, { fromZone: "DMZ", firewallName: " DMZ-LAN ", firewallIpv6Name: "DMZ-LAN-V6" }), [
      { op: "set_zone_from", value: "DMZ" },
      { op: "set_zone_from_firewall_name", value: "DMZ:DMZ-LAN" },
      { op: "set_zone_from_firewall_ipv6_name", value: "DMZ:DMZ-LAN-V6" },
    ]);
  });

  it("changes a ruleset with the set alone", () => {
    assert.deepEqual(fromPolicyOps(original, { ...fromPolicyDraft("WAN", original), firewallName: "OTHER" }), [
      { op: "set_zone_from_firewall_name", value: "WAN:OTHER" },
    ]);
  });

  it("removes the from entry when both rulesets are cleared: deleting from <zone> commits", () => {
    assert.deepEqual(fromPolicyOps(original, { fromZone: "WAN", firewallName: "", firewallIpv6Name: " " }), [
      { op: "delete_zone_from", value: "WAN" },
    ]);
  });

  it("deletes one ruleset on a partial clear, only when it was set", () => {
    assert.deepEqual(fromPolicyOps(original, { ...fromPolicyDraft("WAN", original), firewallIpv6Name: "" }), [
      { op: "delete_zone_from_firewall_ipv6_name", value: "WAN" },
    ]);
    const v4only = { from_zone: "WAN", firewall_name: "WAN-LAN", firewall_ipv6_name: null };
    assert.deepEqual(fromPolicyOps(v4only, { fromZone: "WAN", firewallName: "WAN-LAN", firewallIpv6Name: "" }), []);
  });
});

describe("intraZoneOps", () => {
  const rulesets = LAN.intra_zone_filtering!;

  it("emits nothing for an unchanged draft", () => {
    assert.deepEqual(intraZoneOps(rulesets, intraZoneDraft(rulesets)), []);
    assert.deepEqual(intraZoneOps(null, intraZoneDraft(null)), []);
    const accept = { action: "accept" };
    assert.deepEqual(intraZoneOps(accept, intraZoneDraft(accept)), []);
  });

  it("sets an action on a zone without filtering", () => {
    assert.deepEqual(intraZoneOps(null, { mode: "action", action: "drop", firewallName: "", firewallIpv6Name: "" }), [
      { op: "set_zone_intra_zone_action", value: "drop" },
    ]);
  });

  it("switches from rulesets to an action, deleting only the set rulesets", () => {
    assert.deepEqual(intraZoneOps(rulesets, { ...intraZoneDraft(rulesets), mode: "action", action: "accept" }), [
      { op: "set_zone_intra_zone_action", value: "accept" },
      { op: "delete_zone_intra_zone_firewall_name" },
      { op: "delete_zone_intra_zone_firewall_ipv6_name" },
    ]);
  });

  it("switches from an action to rulesets", () => {
    const accept = { action: "accept" };
    assert.deepEqual(
      intraZoneOps(accept, { mode: "rulesets", action: "accept", firewallName: "A", firewallIpv6Name: "" }),
      [{ op: "delete_zone_intra_zone_action" }, { op: "set_zone_intra_zone_firewall_name", value: "A" }]
    );
  });

  it("changes a ruleset with the set alone and deletes a partial clear", () => {
    assert.deepEqual(intraZoneOps(rulesets, { ...intraZoneDraft(rulesets), firewallName: "NEW", firewallIpv6Name: "" }), [
      { op: "set_zone_intra_zone_firewall_name", value: "NEW" },
      { op: "delete_zone_intra_zone_firewall_ipv6_name" },
    ]);
  });

  it("removes intra-zone-filtering when every leaf is cleared, only when it exists: deleting it commits", () => {
    assert.deepEqual(intraZoneOps(rulesets, { ...intraZoneDraft(rulesets), mode: "none" }), [
      { op: "delete_zone_intra_zone_filtering" },
    ]);
    assert.deepEqual(intraZoneOps(null, { mode: "rulesets", action: "", firewallName: " ", firewallIpv6Name: "" }), []);
  });
});

describe("save checks", () => {
  const zones = [LAN, BARE, LOCAL];

  it("checks a new zone name as typed against the zone name syntax, untrimmed", () => {
    const base = { ...zoneDraft(null), interfaces: ["eth9"] };
    assert.deepEqual(zoneProblem(null, { ...base, name: "  " }, zones), { problem: "nameRequired", params: {} });
    assert.deepEqual(zoneProblem(null, { ...base, name: " DMZ2" }, zones), { problem: "nameInvalid", params: {} });
    assert.deepEqual(zoneProblem(null, { ...base, name: "DMZ2 " }, zones), { problem: "nameInvalid", params: {} });
    assert.deepEqual(zoneProblem(null, { ...base, name: "-DMZ" }, zones), { problem: "nameInvalid", params: {} });
    assert.deepEqual(zoneProblem(null, { ...base, name: "zöne" }, zones), { problem: "nameInvalid", params: {} });
    assert.deepEqual(zoneProblem(null, { ...base, name: "DMZ" }, zones), { problem: "nameExists", params: { name: "DMZ" } });
    assert.equal(zoneProblem(null, { ...base, name: "GUEST_1.a-b" }, zones), null);
  });

  it("rejects LOCAL for the first zone, whose provision also creates the local zone LOCAL", () => {
    const base = { ...zoneDraft(null), interfaces: ["eth9"] };
    assert.deepEqual(zoneProblem(null, { ...base, name: "LOCAL" }, []), { problem: "nameExists", params: { name: "LOCAL" } });
    assert.equal(zoneProblem(null, { ...base, name: "LAN" }, []), null);
    // With a local zone named ROUTER on the device, LOCAL is free.
    assert.equal(zoneProblem(null, { ...base, name: "LOCAL" }, [LOCAL]), null);
  });

  it("requires an interface or VRF: a non-local zone without members fails verify", () => {
    assert.deepEqual(zoneProblem(null, { ...zoneDraft(null), name: "NEW", interfaces: [" "] }, zones), {
      problem: "memberRequired",
      params: {},
    });
    assert.deepEqual(zoneProblem(BARE, edit(BARE, { interfaces: [] }), zones), { problem: "memberRequired", params: {} });
    assert.equal(zoneProblem(BARE, edit(BARE, { interfaces: [], vrfs: ["RED"] }), zones), null);
    assert.equal(zoneProblem(LOCAL, zoneDraft(LOCAL), zones), null);
  });

  it("rejects an added member another zone holds: an interface or VRF in two zones fails", () => {
    assert.deepEqual(zoneProblem(BARE, edit(BARE, { interfaces: ["eth3", "eth1"] }), zones), {
      problem: "memberInUse",
      params: { name: "eth1" },
    });
    assert.deepEqual(zoneProblem(null, { ...zoneDraft(null), name: "NEW", vrfs: ["BLUE"] }, zones), {
      problem: "memberInUse",
      params: { name: "BLUE" },
    });
    assert.equal(zoneProblem(LAN, zoneDraft(LAN), zones), null);
    // An interface and a VRF are separate lists: a VRF named like another zone's interface is free.
    assert.equal(zoneProblem(BARE, edit(BARE, { vrfs: ["eth1"] }), zones), null);
  });

  it("takes a changed description of one line without quotes, up to 255 UTF-8 bytes", () => {
    const described = (description: string, original = BARE) => zoneProblem(original, edit(original, { description }), zones);
    assert.equal(described("中".repeat(85)), null);
    assert.deepEqual(described("中".repeat(86)), { problem: "descriptionTooLong", params: { max: 255 } });
    assert.deepEqual(described("it's"), { problem: "descriptionQuote", params: { character: "'" } });
    assert.deepEqual(described("a\nb"), { problem: "descriptionMultiline", params: {} });
    assert.deepEqual(described("a\nb", LOCAL), { problem: "descriptionMultiline", params: {} });
    assert.deepEqual(zoneProblem(null, { ...zoneDraft(null), name: "NEW", interfaces: ["eth9"], description: 'a"b' }, zones), {
      problem: "descriptionQuote",
      params: { character: '"' },
    });
    // The stored one never blocks another change.
    const stored = { ...BARE, description: "it's" };
    assert.equal(zoneProblem(stored, edit(stored, { defaultLog: true }), zones), null);
  });

  it("requires a ruleset in the rulesets mode", () => {
    assert.equal(intraZoneProblem({ mode: "rulesets", action: "drop", firewallName: " ", firewallIpv6Name: "" }), "rulesetRequired");
    assert.equal(intraZoneProblem({ mode: "none", action: "", firewallName: "", firewallIpv6Name: "" }), null);
  });
});

describe("zoneProvisionRequest", () => {
  it("trims and leaves an unset default action unset", () => {
    const draft = { ...zoneDraft(null), name: "NEW", description: "  ", interfaces: [" eth9 "], vrfs: ["RED"] };
    assert.deepEqual(zoneProvisionRequest(draft, ["LAN"], false, CAPS_15), {
      zone_name: "NEW",
      description: null,
      default_log: false,
      interfaces: ["eth9"],
      vrfs: ["RED"],
      existing_zones: ["LAN"],
      is_first_zone: false,
    });
    assert.equal(zoneProvisionRequest({ ...draft, defaultAction: "reject" }, [], true, CAPS_15).default_action, "reject");
  });

  it("sends the default-firewall rulesets only on 1.5 and only when set", () => {
    const draft = { ...zoneDraft(null), name: "NEW", interfaces: ["eth9"], defaultFirewallName: " A ", defaultFirewallIpv6Name: "" };
    const v15 = zoneProvisionRequest(draft, [], true, CAPS_15);
    assert.equal(v15.default_firewall_name, "A");
    assert.equal("default_firewall_ipv6_name" in v15, false);
    const v14 = zoneProvisionRequest({ ...draft, defaultFirewallIpv6Name: "B" }, [], true, CAPS_14);
    assert.equal("default_firewall_name" in v14, false);
    assert.equal("default_firewall_ipv6_name" in v14, false);
  });
});

describe("firewallZonesService", () => {
  function stub(result: VyOSResponse) {
    const sent: ZoneBatchRequest[] = [];
    const service = Object.create(firewallZonesService) as typeof firewallZonesService;
    service.batchConfigure = async (request: ZoneBatchRequest) => {
      sent.push(request);
      return result;
    };
    return { service, sent };
  }

  it("saves a zone edit under the loaded name with a trimmed description", async () => {
    const { service, sent } = stub({ success: true });
    await service.saveZone(BARE, edit(BARE, { description: " dmz " }), CAPS_15);
    assert.deepEqual(sent, [{ zone_name: "DMZ", operations: [{ op: "set_zone_description", value: "dmz" }] }]);
  });

  it("saves a from-zone policy on the destination zone", async () => {
    const { service, sent } = stub({ success: true });
    await service.saveFromPolicy("LAN", LAN.from_zones[0], { fromZone: "WAN", firewallName: "", firewallIpv6Name: "" });
    assert.deepEqual(sent, [{ zone_name: "LAN", operations: [{ op: "delete_zone_from", value: "WAN" }] }]);
  });

  it("saves intra-zone filtering on its zone", async () => {
    const { service, sent } = stub({ success: true });
    await service.saveIntraZone("DMZ", null, { mode: "action", action: "accept", firewallName: "", firewallIpv6Name: "" });
    assert.deepEqual(sent, [{ zone_name: "DMZ", operations: [{ op: "set_zone_intra_zone_action", value: "accept" }] }]);
  });

  it("skips the POST for an empty batch", async () => {
    const post = apiClient.post;
    let called = false;
    apiClient.post = (async () => {
      called = true;
      return { success: true };
    }) as typeof apiClient.post;
    try {
      const result = await firewallZonesService.saveZone(LAN, zoneDraft(LAN), CAPS_15);
      assert.equal(result.success, true);
      assert.equal(called, false);
    } finally {
      apiClient.post = post;
    }
  });

  it("throws an ApiError with the device detail on a rejected commit", async () => {
    const post = apiClient.post;
    const calls: unknown[] = [];
    apiClient.post = (async (endpoint: string, body: unknown) => {
      calls.push(endpoint);
      void body;
      return { success: false, data: null, error: "Commit failed\nverify" };
    }) as typeof apiClient.post;
    try {
      await assert.rejects(
        firewallZonesService.saveIntraZone("LAN", LAN.intra_zone_filtering!, { ...intraZoneDraft(null) }),
        { message: "Commit failed\nverify" }
      );
      await assert.rejects(firewallZonesService.deprovisionZone("LAN", ["DMZ"], false), { message: "Commit failed\nverify" });
      await assert.rejects(
        firewallZonesService.provisionZone({ ...zoneDraft(null), name: "NEW", interfaces: ["eth9"] }, [], true, CAPS_15),
        { message: "Commit failed\nverify" }
      );
      apiClient.post = (async () => ({ success: false, error: null })) as typeof apiClient.post;
      await assert.rejects(firewallZonesService.deprovisionZone("LAN", [], true), { message: "" });
    } finally {
      apiClient.post = post;
    }
    assert.deepEqual(calls, [
      "/vyos/firewall/zones/batch",
      "/vyos/firewall/zones/deprovision",
      "/vyos/firewall/zones/provision",
    ]);
  });
});
