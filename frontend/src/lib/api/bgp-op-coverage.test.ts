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
 * Builder ops no save path sends, each with its lab reason. Anything else the
 * builder has and the screen never sends is a missing control.
 */
const NEVER_EMITTED = [
  // bgpd aborts when a stored discard value is removed or changed (#1952).
  "set_neighbor_path_attribute_discard",
  "set_peer_group_path_attribute_discard",
  "delete_neighbor_path_attribute_discard",
  "delete_peer_group_path_attribute_discard",
  // The leaf delete leaves a bare parent (or is refused alone): the parent delete is sent.
  "delete_parameters_conditional_advertisement_timer",
  "delete_sid_vpn_per_vrf_export",
  "delete_neighbor_interface_source_interface",
  "delete_af_l2vpn_evpn_mac_vrf_soo",
  "delete_af_l2vpn_evpn_ead_es_frag_evi_limit",
  // The distance trio is set together: clearing it deletes the distance node.
  "delete_af_distance_external",
  "delete_af_distance_internal",
  "delete_af_distance_local",
  // `advertise <family>` holds only `unicast`: turning it off deletes `advertise <family>`.
  "delete_af_l2vpn_evpn_advertise_ipv4_unicast",
  "delete_af_l2vpn_evpn_advertise_ipv6_unicast",
];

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
    assert.deepEqual(never, [...NEVER_EMITTED].filter((name) => builderOps.has(name)).sort());
  });

  it("sends the same ops below a VRF, renamed", async () => {
    const { global, vrf } = await emitted();
    const renamed = global.map((name) => (name === "delete_bgp" ? "delete_vrf_bgp" : name.replace(/^(set|delete)_/, "$1_vrf_bgp_"))).sort();
    assert.deepEqual(vrf, renamed);
  });
});
