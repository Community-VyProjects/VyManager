import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { BgpService, type BgpBatchOperation } from "./bgp";
import { driveEverySavePath } from "./bgp-test-fixtures";
import { vrfService, type VrfBatchOperation } from "./vrf";

/** `def set_*` / `def delete_*` / `def create_*` of the backend builder: the ops the batch route takes. */
const builderOps = new Set(
  [...readFileSync("../backend/vyos_builders/bgp/bgp_batch_builder.py", "utf8").matchAll(/^    def ((?:set|delete|create)_\w+)\(/gm)].map(
    (match) => match[1],
  ),
);

/**
 * Builder ops no save path sends, each with the reason it can never be what
 * an accepted form emits. Anything else the builder has and the screen never
 * sends is a missing control.
 */
const NEVER_EMITTED: Record<string, string> = {
  set_neighbor_path_attribute_discard: "bgpd aborts when a stored path-attribute discard value is set, changed or removed (#1952): the list is read-only",
  set_peer_group_path_attribute_discard: "bgpd aborts when a stored path-attribute discard value is set, changed or removed (#1952): the list is read-only",
  delete_neighbor_path_attribute_discard: "bgpd aborts when a stored path-attribute discard value is set, changed or removed (#1952): the list is read-only",
  delete_peer_group_path_attribute_discard: "bgpd aborts when a stored path-attribute discard value is set, changed or removed (#1952): the list is read-only",
  delete_system_as: "system-as is required while BGP exists: the overview check refuses a blank one, and BGP goes with delete_bgp",
  delete_bmp_target_address: "a BMP target needs its address: the check refuses a blank one, and the target goes with delete_bmp_target",
  delete_parameters_update_delay_max_delay: "establish-wait needs max-delay (the check refuses it alone), so max-delay is cleared only with the whole update-delay node",
  delete_af_distance_external: "the lab refuses a partial distance trio: it is cleared whole, with the distance node",
  delete_af_distance_internal: "the lab refuses a partial distance trio: it is cleared whole, with the distance node",
  delete_af_distance_local: "the lab refuses a partial distance trio: it is cleared whole, with the distance node",
  delete_neighbor_interface_source_interface: "source-interface is all the `interface` node of an address neighbor holds, and the lab refuses it on an interface neighbor: delete_neighbor_interface is sent",
  delete_parameters_conditional_advertisement_timer: "`parameters conditional-advertisement` holds only `timer`: clearing it leaves `parameters conditional-advertisement` empty, so the delete of `parameters conditional-advertisement` (or of a node above it) is sent",
  delete_parameters_default_local_pref: "`parameters default` holds only `local-pref`: clearing it leaves `parameters default` empty, so the delete of `parameters default` (or of a node above it) is sent",
  delete_srv6_locator: "`srv6` holds only `locator`: clearing it leaves `srv6` empty, so the delete of `srv6` (or of a node above it) is sent",
  delete_sid_vpn_per_vrf_export: "`sid` holds only `vpn per-vrf export`: clearing it leaves `sid` empty, so the delete of `sid` (or of a node above it) is sent",
  delete_interface_mpls: "`mpls` is all an `interface <if>` entry holds: delete_interface is sent",
  delete_af_export_vpn: "`address-family <afi> export` holds only `vpn`: clearing it leaves `address-family <afi> export` empty, so the delete of `address-family <afi> export` (or of a node above it) is sent",
  delete_af_label_vpn: "`address-family <afi> label` holds only `vpn`: clearing it leaves `address-family <afi> label` empty, so the delete of `address-family <afi> label` (or of a node above it) is sent",
  delete_af_nexthop_vpn: "`address-family <afi> nexthop` holds only `vpn`: clearing it leaves `address-family <afi> nexthop` empty, so the delete of `address-family <afi> nexthop` (or of a node above it) is sent",
  delete_af_nexthop_vpn_export: "`address-family <afi> nexthop` holds only `vpn export`: clearing it leaves `address-family <afi> nexthop` empty, so the delete of `address-family <afi> nexthop` (or of a node above it) is sent",
  delete_af_rd_vpn: "`address-family <afi> rd` holds only `vpn`: clearing it leaves `address-family <afi> rd` empty, so the delete of `address-family <afi> rd` (or of a node above it) is sent",
  delete_af_rd_vpn_export: "`address-family <afi> rd` holds only `vpn export`: clearing it leaves `address-family <afi> rd` empty, so the delete of `address-family <afi> rd` (or of a node above it) is sent",
  delete_af_sid_vpn: "`address-family <afi> sid` holds only `vpn`: clearing it leaves `address-family <afi> sid` empty, so the delete of `address-family <afi> sid` (or of a node above it) is sent",
  delete_af_sid_vpn_export: "`address-family <afi> sid` holds only `vpn export`: clearing it leaves `address-family <afi> sid` empty, so the delete of `address-family <afi> sid` (or of a node above it) is sent",
  delete_af_route_target_vpn: "`address-family <afi> route-target` holds only `vpn`: clearing it leaves `address-family <afi> route-target` empty, so the delete of `address-family <afi> route-target` (or of a node above it) is sent",
  delete_af_route_map_vrf_import: "`address-family <afi> route-map vrf` holds only `import`: clearing it leaves `address-family <afi> route-map vrf` empty, so the delete of `address-family <afi> route-map vrf` (or of a node above it) is sent",
  delete_af_local_install: "local-install is all a flowspec address family holds: the family (delete_af) or the address-family node is deleted",
  delete_af_l2vpn_evpn_advertise_ipv4_unicast: "`advertise ipv4` holds only `unicast`: clearing it leaves `advertise ipv4` empty, so the delete of `advertise ipv4` (or of a node above it) is sent",
  delete_af_l2vpn_evpn_advertise_ipv6_unicast: "`advertise ipv6` holds only `unicast`: clearing it leaves `advertise ipv6` empty, so the delete of `advertise ipv6` (or of a node above it) is sent",
  delete_af_l2vpn_evpn_mac_vrf_soo: "`mac-vrf` holds only `soo`: clearing it leaves `mac-vrf` empty, so the delete of `mac-vrf` (or of a node above it) is sent",
  delete_af_l2vpn_evpn_ead_es_frag_evi_limit: "`ead-es-frag` holds only `evi-limit`: clearing it leaves `ead-es-frag` empty, so the delete of `ead-es-frag` (or of a node above it) is sent",
  delete_neighbor_af_soft_reconfiguration_inbound: "`neighbor address-family <afi> soft-reconfiguration` holds only `inbound`: clearing it leaves `neighbor address-family <afi> soft-reconfiguration` empty, so the delete of `neighbor address-family <afi> soft-reconfiguration` (or of a node above it) is sent",
  delete_neighbor_af_nexthop_local_unchanged: "`neighbor address-family <afi> nexthop-local` holds only `unchanged`: clearing it leaves `neighbor address-family <afi> nexthop-local` empty, so the delete of `neighbor address-family <afi> nexthop-local` (or of a node above it) is sent",
  delete_neighbor_af_capability_orf: "`neighbor address-family <afi> capability` holds only `orf`: clearing it leaves `neighbor address-family <afi> capability` empty, so the delete of `neighbor address-family <afi> capability` (or of a node above it) is sent",
  delete_peer_group_af_soft_reconfiguration_inbound: "`peer-group address-family <afi> soft-reconfiguration` holds only `inbound`: clearing it leaves `peer-group address-family <afi> soft-reconfiguration` empty, so the delete of `peer-group address-family <afi> soft-reconfiguration` (or of a node above it) is sent",
  delete_peer_group_af_nexthop_local_unchanged: "`peer-group address-family <afi> nexthop-local` holds only `unchanged`: clearing it leaves `peer-group address-family <afi> nexthop-local` empty, so the delete of `peer-group address-family <afi> nexthop-local` (or of a node above it) is sent",
  delete_peer_group_af_capability_orf: "`peer-group address-family <afi> capability` holds only `orf`: clearing it leaves `peer-group address-family <afi> capability` empty, so the delete of `peer-group address-family <afi> capability` (or of a node above it) is sent",
  delete_parameters_bestpath_peer_type_multipath_relax: "`bestpath peer-type` holds only `multipath-relax`, and the lab fails the commit of a bare `peer-type`: delete_parameters_bestpath_peer_type (or a node above it) is sent",
  delete_sid_vpn: "`sid` holds only `vpn per-vrf export`: clearing the export empties `sid`, so delete_sid is sent",
  delete_sid_vpn_per_vrf: "`sid` holds only `vpn per-vrf export`: clearing the export empties `sid`, so delete_sid is sent",
  delete_neighbor_af_capability_orf_prefix_list: "`neighbor address-family <afi> capability` holds only `orf prefix-list`: clearing both directions empties `capability`, so its delete is sent",
  delete_peer_group_af_capability_orf_prefix_list: "`peer-group address-family <afi> capability` holds only `orf prefix-list`: clearing both directions empties `capability`, so its delete is sent",
};

async function emitted(): Promise<{ global: string[]; vrf: string[] }> {
  const global: BgpBatchOperation[] = [];
  await driveEverySavePath(
    new BgpService(async (operations) => {
      global.push(...operations);
      return { success: true };
    }),
  );
  const vrf: VrfBatchOperation[] = [];
  const stubbed = Object.create(vrfService) as typeof vrfService;
  stubbed.batchConfigure = async (operations: VrfBatchOperation[]) => {
    vrf.push(...operations);
    return { success: true };
  };
  await driveEverySavePath(stubbed.bgp("RED"));
  const names = (ops: { op: string }[]) => [...new Set(ops.map((operation) => operation.op))].sort();
  return { global: names(global), vrf: names(vrf) };
}

describe("BGP op coverage", () => {
  it("sends only ops the builder has", async () => {
    const { global } = await emitted();
    assert.ok(builderOps.size > 0);
    assert.deepEqual(global.filter((name) => !builderOps.has(name)), []);
  });

  it("reaches every builder op but the ones the lab rules out", async () => {
    const { global } = await emitted();
    const never = [...builderOps].filter((name) => !global.includes(name)).sort();
    assert.deepEqual(never, Object.keys(NEVER_EMITTED).sort());
  });

  it("posts only forms the screen's own save checks accept", async () => {
    // The drive throws on a form its check refuses.
    await assert.doesNotReject(emitted());
  });

  it("sends the same ops below a VRF, renamed", async () => {
    const { global, vrf } = await emitted();
    const renamed = global.map((name) => (name === "delete_bgp" ? "delete_vrf_bgp" : name.replace(/^(set|delete)_/, "$1_vrf_bgp_"))).sort();
    assert.deepEqual(vrf, renamed);
  });
});
