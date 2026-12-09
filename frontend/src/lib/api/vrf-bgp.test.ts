import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { BgpNeighbor, BgpPeerGroup } from "./bgp";
import { BLANK_PEER_AF } from "./bgp-save-ops";
import { vrfBgpOperation, vrfService, type VrfBatchOperation } from "./vrf";

function stub(result: { success: boolean; error?: string } = { success: true }) {
  const sent: VrfBatchOperation[][] = [];
  const service = Object.create(vrfService) as typeof vrfService;
  service.batchConfigure = async (ops: VrfBatchOperation[]) => {
    sent.push(ops);
    return result;
  };
  return { bgp: service.bgp("RED"), sent };
}

const BFD = { enabled: false, check_control_plane_failure: false, profile: null, strict: false, strict_hold_time: null };
const CAPABILITY = { dynamic: false, extended_nexthop: false, software_version: false };

function peerGroup(patch: Partial<BgpPeerGroup> = {}): BgpPeerGroup {
  return {
    name: "PG",
    remote_as: "65002",
    description: null,
    update_source: null,
    password: null,
    port: null,
    shutdown: false,
    passive: false,
    solo: false,
    override_capability: false,
    disable_capability_negotiation: false,
    disable_connected_check: false,
    ebgp_multihop: null,
    graceful_restart: null,
    local_as: { asn: null, no_prepend_replace_as: false },
    local_role: null,
    local_role_strict: false,
    bfd: BFD,
    link_state: false,
    capability: CAPABILITY,
    ttl_security_hops: null,
    address_families: {},
    ...patch,
  };
}

function neighbor(patch: Partial<BgpNeighbor> = {}): BgpNeighbor {
  return {
    address: "eth1",
    remote_as: null,
    description: null,
    peer_group: null,
    update_source: null,
    password: null,
    port: null,
    shutdown: false,
    passive: false,
    solo: false,
    enforce_first_as: false,
    override_capability: false,
    strict_capability_match: false,
    disable_capability_negotiation: false,
    disable_connected_check: false,
    ebgp_multihop: null,
    advertisement_interval: null,
    graceful_restart: null,
    local_as: { asn: null, no_prepend_replace_as: false },
    local_role: null,
    local_role_strict: false,
    bfd: BFD,
    link_state: false,
    capability: CAPABILITY,
    timers: { connect: null, keepalive: null, holdtime: null },
    ttl_security_hops: null,
    interface: null,
    address_families: {},
    ...patch,
  };
}

describe("vrfBgpOperation", () => {
  it("puts vrf_bgp in the op name and the VRF in front of the value", () => {
    assert.deepEqual(vrfBgpOperation("RED", { op: "set_system_as", value: "65001" }), { op: "set_vrf_bgp_system_as", value: "RED,65001" });
    assert.deepEqual(
      vrfBgpOperation("RED", { op: "set_af_distance_prefix", value: "ipv4-unicast,10.0.0.0/8,90" }),
      { op: "set_vrf_bgp_af_distance_prefix", value: "RED,ipv4-unicast,10.0.0.0/8,90" },
    );
    assert.deepEqual(
      vrfBgpOperation("RED", { op: "delete_neighbor", value: "192.0.2.1" }),
      { op: "delete_vrf_bgp_neighbor", value: "RED,192.0.2.1" },
    );
  });

  it("sends only the VRF for an op without a value", () => {
    assert.deepEqual(vrfBgpOperation("RED", { op: "delete_system_as" }), { op: "delete_vrf_bgp_system_as", value: "RED" });
    assert.deepEqual(
      vrfBgpOperation("RED", { op: "set_af_l2vpn_evpn_advertise_default_gw" }),
      { op: "set_vrf_bgp_af_l2vpn_evpn_advertise_default_gw", value: "RED" },
    );
  });

  it("maps the protocol delete onto the VRF protocol node", () => {
    assert.deepEqual(vrfBgpOperation("RED", { op: "delete_bgp" }), { op: "delete_vrf_bgp", value: "RED" });
  });

  it("refuses an op that is neither a set nor a delete", () => {
    assert.throws(() => vrfBgpOperation("RED", { op: "update_system_as", value: "1" }), /Not a set or delete op: update_system_as/);
    assert.throws(() => vrfBgpOperation("RED", { op: "delete" }), /Not a set or delete op: delete/);
  });

  it("keeps a space-separated value in the last part", () => {
    assert.deepEqual(
      vrfBgpOperation("RED", { op: "set_af_route_target_vpn_both", value: "ipv4-unicast,65001:1 65001:2" }),
      { op: "set_vrf_bgp_af_route_target_vpn_both", value: "RED,ipv4-unicast,65001:1 65001:2" },
    );
  });
});

describe("vrfService.bgp", () => {
  it("sends the global save ops through the VRF batch", async () => {
    const { bgp, sent } = stub();
    await bgp.addNetwork("ipv4-unicast", "10.1.0.0/16", "RM", true);
    await bgp.createPeerGroup(peerGroup({ port: 1179 }));
    await bgp.deleteBgp();
    assert.deepEqual(sent, [
      [
        { op: "set_vrf_bgp_af_network", value: "RED,ipv4-unicast,10.1.0.0/16" },
        { op: "set_vrf_bgp_af_network_route_map", value: "RED,ipv4-unicast,10.1.0.0/16,RM" },
        { op: "set_vrf_bgp_af_network_backdoor", value: "RED,ipv4-unicast,10.1.0.0/16" },
      ],
      [
        { op: "set_vrf_bgp_peer_group", value: "RED,PG" },
        { op: "set_vrf_bgp_peer_group_remote_as", value: "RED,PG,65002" },
        { op: "set_vrf_bgp_peer_group_port", value: "RED,PG,1179" },
      ],
      [{ op: "delete_vrf_bgp", value: "RED" }],
    ]);
  });

  it("creates, edits and deletes an interface neighbor", async () => {
    const { bgp, sent } = stub();
    const v6only = { remote_as: null, peer_group: null, v6only: true, v6only_remote_as: "external", v6only_peer_group: null };
    const standard = { remote_as: null, peer_group: "PG", v6only: false, v6only_remote_as: null, v6only_peer_group: null };
    await bgp.createNeighbor(neighbor({ interface: v6only }));
    await bgp.updateNeighbor(neighbor({ interface: v6only }), neighbor({ interface: standard, description: "uplink" }));
    // An unchanged interface node sends nothing.
    await bgp.updateNeighbor(neighbor({ interface: standard }), neighbor({ interface: standard }));
    await bgp.deleteNeighbor("eth1");
    assert.deepEqual(sent, [
      [
        { op: "set_vrf_bgp_neighbor", value: "RED,eth1" },
        { op: "set_vrf_bgp_neighbor_interface_v6only_remote_as", value: "RED,eth1,external" },
      ],
      [
        { op: "delete_vrf_bgp_neighbor_interface_v6only", value: "RED,eth1" },
        { op: "set_vrf_bgp_neighbor_interface_peer_group", value: "RED,eth1,PG" },
        { op: "set_vrf_bgp_neighbor_description", value: "RED,eth1,uplink" },
      ],
      [{ op: "delete_vrf_bgp_neighbor", value: "RED,eth1" }],
    ]);
  });

  it("sends nothing for an unchanged edit", async () => {
    const { bgp, sent } = stub();
    const pg = peerGroup({ port: 179 });
    const result = await bgp.updatePeerGroup(pg, peerGroup({ port: 179 }));
    assert.equal(result.success, true);
    assert.deepEqual(sent, []);
  });

  it("sets and clears the peer-group port", async () => {
    const { bgp, sent } = stub();
    await bgp.updatePeerGroup(peerGroup(), peerGroup({ port: 1179 }));
    await bgp.updatePeerGroup(peerGroup({ port: 1179 }), peerGroup());
    assert.deepEqual(sent, [
      [{ op: "set_vrf_bgp_peer_group_port", value: "RED,PG,1179" }],
      [{ op: "delete_vrf_bgp_peer_group_port", value: "RED,PG" }],
    ]);
  });

  it("toggles backdoor on a configured network and writes peer-group AF leaves", async () => {
    const { bgp, sent } = stub();
    await bgp.setNetworkBackdoor("ipv4-unicast", "10.1.0.0/16", true);
    await bgp.setNetworkBackdoor("ipv4-unicast", "10.1.0.0/16", false);
    const af = {
      ...BLANK_PEER_AF,
      prefix_list_import: "PL",
      conditionally_advertise_advertise_map: "ADV",
      conditionally_advertise_non_exist_map: "NX",
    };
    await bgp.updatePeerGroup(peerGroup(), peerGroup({ address_families: { "ipv4-unicast": af } }));
    assert.deepEqual(sent, [
      [{ op: "set_vrf_bgp_af_network_backdoor", value: "RED,ipv4-unicast,10.1.0.0/16" }],
      [{ op: "delete_vrf_bgp_af_network_backdoor", value: "RED,ipv4-unicast,10.1.0.0/16" }],
      [
        { op: "set_vrf_bgp_peer_group_af", value: "RED,PG,ipv4-unicast" },
        { op: "set_vrf_bgp_peer_group_af_prefix_list_import", value: "RED,PG,ipv4-unicast,PL" },
        { op: "set_vrf_bgp_peer_group_af_conditionally_advertise_advertise_map", value: "RED,PG,ipv4-unicast,ADV" },
        { op: "set_vrf_bgp_peer_group_af_conditionally_advertise_non_exist_map", value: "RED,PG,ipv4-unicast,NX" },
      ],
    ]);
  });

  it("hands back a refused commit for the screen to show", async () => {
    const { bgp } = stub({ success: false, error: "Commit failed" });
    assert.deepEqual(await bgp.deleteBgp(), { success: false, error: "Commit failed" });
  });
});
