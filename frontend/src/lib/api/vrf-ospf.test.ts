import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { OspfConfig, OspfInterface } from "./ospf";
import { EMPTY_AUTH } from "./ospf-save-ops";
import { vrfOspfOperation, vrfService, type VrfBatchOperation } from "./vrf";

const FRONTEND = fileURLToPath(new URL("../../..", import.meta.url));
const OSPF_DIR = join(FRONTEND, "src/components/ospf");

function stub(result: { success: boolean; error?: string } = { success: true }) {
  const sent: VrfBatchOperation[][] = [];
  const service = Object.create(vrfService) as typeof vrfService;
  service.batchConfigure = async (ops: VrfBatchOperation[]) => {
    sent.push(ops);
    return result;
  };
  return { ospf: service.ospf("RED"), sent };
}

function iface(partial: Partial<OspfInterface> = {}): OspfInterface {
  return {
    name: "eth0",
    passive_disable: false,
    bfd: false,
    mtu_ignore: false,
    authentication: { ...EMPTY_AUTH },
    ldp_sync: false,
    ldp_sync_disable: false,
    ...partial,
  };
}

function config(partial: Partial<OspfConfig> = {}): OspfConfig {
  return {
    configured: true,
    parameters: { opaque_lsa: false, rfc1583_compatibility: false },
    areas: [],
    interfaces: [],
    redistribute: [],
    default_information: { enabled: false, always: false },
    distance: { ospf: {} },
    timers_throttle_spf: {},
    max_metric_router_lsa: { administrative: false },
    graceful_restart: {
      enabled: false,
      helper: { enable: false, router_ids: [], no_strict_lsa_checking: false, planned_only: false },
    },
    neighbors: [],
    access_lists: [],
    mpls_te: { enable: false },
    summary_addresses: [],
    segment_routing: { prefixes: [] },
    log_adjacency_changes_detail: false,
    passive_interface_default: false,
    capability_opaque: false,
    ldp_sync: false,
    ...partial,
  };
}

describe("vrfOspfOperation", () => {
  it("puts vrf_ospf in the op name and the VRF in front of the value", () => {
    assert.deepEqual(vrfOspfOperation("RED", { op: "set_router_id", value: "192.0.2.1" }), {
      op: "set_vrf_ospf_router_id",
      value: "RED,192.0.2.1",
    });
    assert.deepEqual(vrfOspfOperation("RED", { op: "set_area_range_cost", value: "0,10.0.0.0/16,5" }), {
      op: "set_vrf_ospf_area_range_cost",
      value: "RED,0,10.0.0.0/16,5",
    });
    assert.deepEqual(vrfOspfOperation("RED", { op: "delete_interface_cost", value: "eth0" }), {
      op: "delete_vrf_ospf_interface_cost",
      value: "RED,eth0",
    });
  });

  it("sends only the VRF for an op without a value", () => {
    assert.deepEqual(vrfOspfOperation("RED", { op: "delete_distance_ospf" }), { op: "delete_vrf_ospf_distance_ospf", value: "RED" });
    assert.deepEqual(vrfOspfOperation("RED", { op: "set_graceful_restart", value: null }), {
      op: "set_vrf_ospf_graceful_restart",
      value: "RED",
    });
  });

  it("maps the protocol delete onto the VRF protocol node", () => {
    assert.deepEqual(vrfOspfOperation("RED", { op: "delete_ospf" }), { op: "delete_vrf_ospf", value: "RED" });
  });

  it("refuses an op that is neither a set nor a delete", () => {
    assert.throws(() => vrfOspfOperation("RED", { op: "update_router_id", value: "192.0.2.1" }), /Not a set or delete op: update_router_id/);
    assert.throws(() => vrfOspfOperation("RED", { op: "delete" }), /Not a set or delete op: delete/);
  });

  it("keeps a comma inside the last value", () => {
    assert.deepEqual(
      vrfOspfOperation("RED", { op: "set_interface_authentication_md5_key_id_md5_key", value: "eth0,1,a,b" }),
      { op: "set_vrf_ospf_interface_authentication_md5_key_id_md5_key", value: "RED,eth0,1,a,b" },
    );
  });
});

describe("vrfService.ospf", () => {
  it("sends the global save ops through the VRF batch", async () => {
    const { ospf, sent } = stub();
    await ospf.createInterface(iface({ area: "0", cost: 10 }), false);
    const stored = { protocol: "static", metric: "10", metric_type: null, route_map: null, table: null };
    await ospf.updateRedistribute(stored, { ...stored, metric: "20" });
    await ospf.removeRedistribute({ protocol: "table", table: "100" });
    await ospf.deleteOspf();
    assert.deepEqual(sent, [
      [
        { op: "set_vrf_ospf_interface", value: "RED,eth0" },
        { op: "set_vrf_ospf_interface_area", value: "RED,eth0,0" },
        { op: "set_vrf_ospf_interface_cost", value: "RED,eth0,10" },
      ],
      [{ op: "set_vrf_ospf_redistribute_metric", value: "RED,static,20" }],
      [{ op: "delete_vrf_ospf_redistribute_table", value: "RED,100" }],
      [{ op: "delete_vrf_ospf", value: "RED" }],
    ]);
  });

  it("sends the advanced tab as one VRF batch when no prefix-SID flag is dropped", async () => {
    const { ospf, sent } = stub();
    const original = config({ refresh_timers: 10 });
    await ospf.updateAdvanced(original, {
      timers: { delay: 50 },
      distance: { ospf: {} },
      maxMetric: { administrative: false },
      gracefulRestart: original.graceful_restart,
      mplsTe: { enable: false },
      misc: { ldp_sync: false, refresh_timers: null, capability_opaque: false },
      accessLists: [],
      neighbors: [],
      summaryAddresses: [{ prefix: "10.0.0.0/16", tag: 5, no_advertise: false }],
      segmentRouting: { prefixes: [] },
    });
    assert.deepEqual(sent, [
      [
        { op: "set_vrf_ospf_timers_throttle_spf_delay", value: "RED,50" },
        { op: "delete_vrf_ospf_refresh_timers", value: "RED" },
        { op: "set_vrf_ospf_summary_address", value: "RED,10.0.0.0/16" },
        { op: "set_vrf_ospf_summary_address_tag", value: "RED,10.0.0.0/16,5" },
      ],
    ]);
  });

  it("sends typed numbers without their padding and names a stored area and table as stored", async () => {
    const { ospf, sent } = stub();
    const stored = { area_id: "01", area_type_no_summary: false, networks: [], ranges: [], virtual_links: [] };
    await ospf.updateArea(stored, { ...stored, ranges: [{ prefix: "10.0.0.0/16", cost: "05", not_advertise: false }] }, false);
    await ospf.createArea({ ...stored, area_id: "02" }, false);
    await ospf.addRedistribute({ protocol: "table", table: "0100", metric: "010" });
    assert.deepEqual(sent, [
      [
        { op: "set_vrf_ospf_area_range", value: "RED,01,10.0.0.0/16" },
        { op: "set_vrf_ospf_area_range_cost", value: "RED,01,10.0.0.0/16,5" },
      ],
      [{ op: "set_vrf_ospf_area", value: "RED,2" }],
      [
        { op: "set_vrf_ospf_redistribute_table", value: "RED,100" },
        { op: "set_vrf_ospf_redistribute_table_metric", value: "RED,100,10" },
      ],
    ]);
  });

  it("sends nothing for an unchanged form", async () => {
    const { ospf, sent } = stub();
    const loaded = iface({ authentication: { md5_key_ids: { "1": "***" }, plaintext_password: null, null: false } });
    assert.deepEqual(await ospf.updateInterface(loaded, { ...loaded }, false), { success: true, data: null });
    assert.deepEqual(sent, []);
  });

  it("throws the device error of a rejected commit", async () => {
    const { ospf } = stub({ success: false, error: "Commit failed" });
    await assert.rejects(ospf.deleteOspf(), { message: "Commit failed" });
  });
});

describe("OSPF screen as the VRF tab", () => {
  const content = readFileSync(join(OSPF_DIR, "OspfContent.tsx"), "utf8");
  const ifaceModal = readFileSync(join(OSPF_DIR, "OspfInterfaceModal.tsx"), "utf8");

  it("sends every save through the scoped service", () => {
    assert.match(content, /const service: OspfWriteService = scope\?\.service \?\? ospfService;/);
    // The global service is only read for its two reads.
    const calls = content.match(/ospfService\.\w+/g) ?? [];
    assert.deepEqual([...new Set(calls)].sort(), ["ospfService.getCapabilities", "ospfService.getConfig"]);
  });

  it("hides the leaves the daemon refuses below a VRF on their capability flag", () => {
    for (const flag of ["ldp_sync", "opaque_lsa", "mpls_te", "segment_routing"]) {
      assert.match(content, new RegExp(`capabilities\\?\\.features\\?\\.${flag}\\?\\.supported === true`), flag);
    }
    assert.match(ifaceModal, /capabilities\?\.features\?\.ldp_sync\?\.supported === true/);
    for (const src of [content, ifaceModal]) assert.doesNotMatch(src, /supported \?\? true/);
  });

  it("does not let a hidden section block the advanced save", () => {
    assert.match(content, /ospfAdvancedProblem\(draft, capabilities, \{\n\s*segmentRouting: segmentRoutingSupported,\n\s*ldpSync: ldpSyncSupported,\n\s*\}\)/);
  });

  it("shows a failed pick-list load and keeps a 403 silent", () => {
    assert.match(content, /const PICKS = \["routeMaps", "accessLists", "bfdProfiles", "routingTables"\] as const;/);
    assert.match(content, /readPickLists\(PICKS, pickListText\)/);
  });

  it("offers only the VRF's member interfaces on Add", () => {
    // The daemon refuses an interface that is not a member of the VRF.
    assert.match(content, /memberInterfaces=\{scope\?\.interfaces\}/);
    assert.match(ifaceModal, /memberInterfaces === undefined \|\| memberInterfaces\.includes\(iface\.name\)/);
    const tab = readFileSync(join(OSPF_DIR, "..", "vrf", "VrfOspfTab.tsx"), "utf8");
    assert.match(tab, /interfaces: vrf\.interfaces,/);
  });
});

describe("OSPF dialogs", () => {
  const files = readdirSync(OSPF_DIR).filter((f) => f.endsWith(".tsx"));

  it("seed their fields from props and are remounted with a new key on every open", () => {
    for (const file of ["OspfAreaModal.tsx", "OspfInterfaceModal.tsx", "OspfRedistributeModal.tsx"]) {
      assert.doesNotMatch(readFileSync(join(OSPF_DIR, file), "utf8"), /useEffect/, file);
    }
    const page = readFileSync(join(OSPF_DIR, "OspfContent.tsx"), "utf8");
    for (const [modal, key] of [["OspfAreaModal", "area"], ["OspfInterfaceModal", "iface"], ["OspfRedistributeModal", "redist"]]) {
      assert.match(page, new RegExp(`<${modal}\\n\\s*key=\\{\`${key}-\\$\\{modalKey\\}\`\\}`), modal);
    }
    assert.equal(page.match(/setModalKey\(\(k\) => k \+ 1\);/g)?.length, 3);
  });

  it("ignore a close while the commit runs", () => {
    const dialogs = files.filter((f) => /<(Alert)?Dialog\b/.test(readFileSync(join(OSPF_DIR, f), "utf8")));
    assert.deepEqual(dialogs.sort(), [
      "OspfAreaModal.tsx",
      "OspfInterfaceModal.tsx",
      "OspfRedistributeModal.tsx",
    ]);
    for (const file of dialogs) {
      const src = readFileSync(join(OSPF_DIR, file), "utf8");
      assert.match(src, /<(Alert)?Dialog open=\{open\} onOpenChange=\{handleOpenChange\}>/, file);
      assert.match(src, /if \(!next && (!loading\) handleClose\(\);|loading\) return;)/, file);
    }
  });

  it("scroll the area and interface forms inside a capped dialog", () => {
    for (const file of ["OspfAreaModal.tsx", "OspfInterfaceModal.tsx"]) {
      const src = readFileSync(join(OSPF_DIR, file), "utf8");
      assert.match(src, /<DialogContent className="max-w-\w+ max-h-\[85vh\] flex flex-col overflow-hidden">/, file);
      // A Radix ScrollArea viewport has no height to fill here, so it neither scrolls nor clips.
      assert.match(src, /<div className="flex-1 min-h-0 overflow-y-auto pr-4">/, file);
      assert.doesNotMatch(src, /<ScrollArea\b/, file);
    }
  });
});
