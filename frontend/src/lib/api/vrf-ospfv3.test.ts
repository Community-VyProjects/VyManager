import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { caughtMessage } from "../api-error";
import { Ospfv3Service, type Ospfv3Config, type Ospfv3Interface } from "./ospfv3";
import { vrfOspfv3Operation, vrfService, type VrfBatchOperation } from "./vrf";

const FRONTEND = fileURLToPath(new URL("../../..", import.meta.url));
const OSPFV3_DIR = join(FRONTEND, "src/components/ospfv3");

function stub(result: { success: boolean; error?: string } = { success: true }) {
  const sent: VrfBatchOperation[][] = [];
  const service = Object.create(vrfService) as typeof vrfService;
  service.batchConfigure = async (ops: VrfBatchOperation[]) => {
    sent.push(ops);
    return result;
  };
  return { ospfv3: service.ospfv3("RED"), sent };
}

function iface(partial: Partial<Ospfv3Interface> = {}): Ospfv3Interface {
  return { name: "eth0", passive: false, bfd: false, mtu_ignore: false, ...partial };
}

function config(partial: Partial<Ospfv3Config> = {}): Ospfv3Config {
  return {
    configured: true,
    parameters: {},
    areas: [],
    interfaces: [],
    redistribute: [],
    default_information: { enabled: false, always: false },
    distance: { ospfv3: {} },
    graceful_restart: {
      enabled: false,
      helper: { enable: false, router_ids: [], lsa_check_disable: false, planned_only: false },
    },
    log_adjacency_changes_detail: false,
    ...partial,
  };
}

describe("vrfOspfv3Operation", () => {
  it("puts vrf_ospfv3 in the op name and the VRF in front of the value", () => {
    assert.deepEqual(vrfOspfv3Operation("RED", { op: "set_area_export_list", value: "0,AL" }), {
      op: "set_vrf_ospfv3_area_export_list",
      value: "RED,0,AL",
    });
    assert.deepEqual(vrfOspfv3Operation("RED", { op: "delete_interface_cost", value: "eth0" }), {
      op: "delete_vrf_ospfv3_interface_cost",
      value: "RED,eth0",
    });
  });

  it("sends only the VRF for an op without a value", () => {
    assert.deepEqual(vrfOspfv3Operation("RED", { op: "set_log_adjacency_changes" }), {
      op: "set_vrf_ospfv3_log_adjacency_changes",
      value: "RED",
    });
    assert.deepEqual(vrfOspfv3Operation("RED", { op: "delete_distance_ospfv3", value: null }), {
      op: "delete_vrf_ospfv3_distance_ospfv3",
      value: "RED",
    });
  });

  it("maps the protocol delete onto the VRF protocol node", () => {
    assert.deepEqual(vrfOspfv3Operation("RED", { op: "delete_ospfv3" }), { op: "delete_vrf_ospfv3", value: "RED" });
  });

  it("refuses an op that is neither a set nor a delete", () => {
    assert.throws(() => vrfOspfv3Operation("RED", { op: "update_router_id", value: "192.0.2.1" }), /Not a set or delete op: update_router_id/);
  });
});

describe("vrfService.ospfv3", () => {
  it("creates, updates and deletes an area through the VRF batch", async () => {
    const { ospfv3, sent } = stub();
    const area = {
      area_id: "0",
      area_type: "stub",
      area_type_no_summary: true,
      nssa_default_information_originate: false,
      ranges: [{ prefix: "2001:db8::/64", advertise: true, not_advertise: false }],
      export_list: "AL",
      import_list: null,
    };
    await ospfv3.createArea(area);
    await ospfv3.updateArea(area, { ...area, export_list: null, import_list: "IL" });
    await ospfv3.deleteArea("0");
    assert.deepEqual(sent, [
      [
        { op: "set_vrf_ospfv3_area", value: "RED,0" },
        { op: "set_vrf_ospfv3_area_type_stub", value: "RED,0" },
        { op: "set_vrf_ospfv3_area_type_stub_no_summary", value: "RED,0" },
        { op: "set_vrf_ospfv3_area_range", value: "RED,0,2001:db8::/64" },
        { op: "set_vrf_ospfv3_area_range_advertise", value: "RED,0,2001:db8::/64" },
        { op: "set_vrf_ospfv3_area_export_list", value: "RED,0,AL" },
      ],
      [
        { op: "delete_vrf_ospfv3_area_export_list", value: "RED,0" },
        { op: "set_vrf_ospfv3_area_import_list", value: "RED,0,IL" },
      ],
      [{ op: "delete_vrf_ospfv3_area", value: "RED,0" }],
    ]);
  });

  it("creates, updates and deletes an interface through the VRF batch", async () => {
    const { ospfv3, sent } = stub();
    const stored = iface({ area: "0", cost: 10, bfd: true, bfd_profile: "P" });
    await ospfv3.createInterface(stored);
    await ospfv3.updateInterface(stored, { ...stored, cost: null, bfd: false, passive: true });
    await ospfv3.deleteInterface("eth0");
    assert.deepEqual(sent, [
      [
        { op: "set_vrf_ospfv3_interface", value: "RED,eth0" },
        { op: "set_vrf_ospfv3_interface_area", value: "RED,eth0,0" },
        { op: "set_vrf_ospfv3_interface_cost", value: "RED,eth0,10" },
        { op: "set_vrf_ospfv3_interface_bfd", value: "RED,eth0" },
        { op: "set_vrf_ospfv3_interface_bfd_profile", value: "RED,eth0,P" },
      ],
      [
        { op: "delete_vrf_ospfv3_interface_cost", value: "RED,eth0" },
        { op: "set_vrf_ospfv3_interface_passive", value: "RED,eth0" },
        { op: "delete_vrf_ospfv3_interface_bfd", value: "RED,eth0" },
      ],
      [{ op: "delete_vrf_ospfv3_interface", value: "RED,eth0" }],
    ]);
  });

  it("adds, updates and removes a redistribute entry through the VRF batch", async () => {
    const { ospfv3, sent } = stub();
    const stored = { protocol: "static", metric: "10", metric_type: "2", route_map: null };
    await ospfv3.addRedistribute(stored);
    await ospfv3.updateRedistribute(stored, { ...stored, metric: null, route_map: "RM" });
    await ospfv3.removeRedistribute("static");
    assert.deepEqual(sent, [
      [
        { op: "set_vrf_ospfv3_redistribute", value: "RED,static" },
        { op: "set_vrf_ospfv3_redistribute_metric", value: "RED,static,10" },
        { op: "set_vrf_ospfv3_redistribute_metric_type", value: "RED,static,2" },
      ],
      [
        { op: "delete_vrf_ospfv3_redistribute_metric", value: "RED,static" },
        { op: "set_vrf_ospfv3_redistribute_route_map", value: "RED,static,RM" },
      ],
      [{ op: "delete_vrf_ospfv3_redistribute", value: "RED,static" }],
    ]);
  });

  it("sends the parameters and default-information saves with the VRF alone on valueless ops", async () => {
    const { ospfv3, sent } = stub();
    await ospfv3.updateParameters(config(), {
      router_id: "192.0.2.1",
      log_adjacency_changes: true,
      log_adjacency_changes_detail: true,
      auto_cost_reference_bandwidth: 1000,
    });
    await ospfv3.updateParameters(
      config({ parameters: { router_id: "192.0.2.1" }, log_adjacency_changes: true }),
      { router_id: null, log_adjacency_changes: false, log_adjacency_changes_detail: false, auto_cost_reference_bandwidth: null },
    );
    const off = { enabled: false, always: false };
    await ospfv3.updateDefaultInformation(off, { enabled: true, always: true, metric: 5, metric_type: 1, route_map: "RM" });
    await ospfv3.updateDefaultInformation({ enabled: true, always: true }, off);
    assert.deepEqual(sent, [
      [
        { op: "set_vrf_ospfv3_router_id", value: "RED,192.0.2.1" },
        { op: "set_vrf_ospfv3_log_adjacency_changes", value: "RED" },
        { op: "set_vrf_ospfv3_log_adjacency_changes_detail", value: "RED" },
        { op: "set_vrf_ospfv3_auto_cost_reference_bandwidth", value: "RED,1000" },
      ],
      [
        { op: "delete_vrf_ospfv3_router_id", value: "RED" },
        { op: "delete_vrf_ospfv3_log_adjacency_changes", value: "RED" },
      ],
      [
        { op: "set_vrf_ospfv3_default_information_originate", value: "RED" },
        { op: "set_vrf_ospfv3_default_information_originate_always", value: "RED" },
        { op: "set_vrf_ospfv3_default_information_originate_metric", value: "RED,5" },
        { op: "set_vrf_ospfv3_default_information_originate_metric_type", value: "RED,1" },
        { op: "set_vrf_ospfv3_default_information_originate_route_map", value: "RED,RM" },
      ],
      [{ op: "delete_vrf_ospfv3_default_information_originate", value: "RED" }],
    ]);
  });

  it("sends distance and graceful restart as one VRF batch", async () => {
    const { ospfv3, sent } = stub();
    const original = config();
    await ospfv3.updateAdvanced(original, {
      distance: { global_value: 100, ospfv3: { external: 110, inter_area: 120, intra_area: 130 } },
      gracefulRestart: {
        enabled: true,
        grace_period: 60,
        helper: {
          enable: true,
          router_ids: ["192.0.2.9"],
          lsa_check_disable: true,
          planned_only: true,
          supported_grace_time: 30,
        },
      },
    });
    assert.deepEqual(sent, [
      [
        { op: "set_vrf_ospfv3_distance_global", value: "RED,100" },
        { op: "set_vrf_ospfv3_distance_ospfv3_external", value: "RED,110" },
        { op: "set_vrf_ospfv3_distance_ospfv3_inter_area", value: "RED,120" },
        { op: "set_vrf_ospfv3_distance_ospfv3_intra_area", value: "RED,130" },
        { op: "set_vrf_ospfv3_graceful_restart", value: "RED" },
        { op: "set_vrf_ospfv3_graceful_restart_grace_period", value: "RED,60" },
        { op: "set_vrf_ospfv3_graceful_restart_helper_enable", value: "RED" },
        { op: "set_vrf_ospfv3_graceful_restart_helper_enable_router_id", value: "RED,192.0.2.9" },
        { op: "set_vrf_ospfv3_graceful_restart_helper_lsa_check_disable", value: "RED" },
        { op: "set_vrf_ospfv3_graceful_restart_helper_planned_only", value: "RED" },
        { op: "set_vrf_ospfv3_graceful_restart_helper_supported_grace_time", value: "RED,30" },
      ],
    ]);
  });

  it("deletes the whole VRF OSPFv3 node", async () => {
    const { ospfv3, sent } = stub();
    await ospfv3.deleteOspfv3();
    assert.deepEqual(sent, [[{ op: "delete_vrf_ospfv3", value: "RED" }]]);
  });

  it("sends nothing for an unchanged form", async () => {
    const { ospfv3, sent } = stub();
    const loaded = iface({ area: "0" });
    assert.deepEqual(await ospfv3.updateInterface(loaded, { ...loaded }), { success: true, data: null });
    assert.deepEqual(sent, []);
  });

  it("throws a rejected commit as the global service does, with the device error shown", async () => {
    const { ospfv3 } = stub({ success: false, error: "Commit failed" });
    const global = new Ospfv3Service(async () => ({ success: false, error: "Commit failed" }));
    const vrfError = await ospfv3.deleteOspfv3().then(() => null, (err: unknown) => err);
    const globalError = await global.deleteOspfv3().then(() => null, (err: unknown) => err);
    assert.notEqual(vrfError, null);
    assert.deepEqual(vrfError, globalError);
    assert.equal(caughtMessage(vrfError, "fallback"), "Commit failed");
  });
});

describe("OSPFv3 screen as the VRF tab", () => {
  const content = readFileSync(join(OSPFV3_DIR, "Ospfv3Content.tsx"), "utf8");
  const ifaceModal = readFileSync(join(OSPFV3_DIR, "Ospfv3InterfaceModal.tsx"), "utf8");
  const tab = readFileSync(join(FRONTEND, "src/components/vrf/VrfOspfv3Tab.tsx"), "utf8");

  it("sends every save through the scoped service and reloads through the host", () => {
    assert.match(content, /const service: Ospfv3WriteService = scope\?\.service \?\? ospfv3Service;/);
    // The global service is only read for its two reads.
    const calls = content.match(/ospfv3Service\.\w+/g) ?? [];
    assert.deepEqual([...new Set(calls)].sort(), ["ospfv3Service.getCapabilities", "ospfv3Service.getConfig"]);
    assert.match(content, /const reload = \(\) => \(scope \? scope\.reload\(\) : loadData\(true\)\);/);
    // Only the page's own Refresh re-reads directly; every save goes through reload().
    assert.equal(content.match(/loadData\(true\)/g)?.length, 2);
    assert.match(content, /if \(loading && !config\)/);
    assert.match(content, /\}, \[loadData, scopeConfig\]\);/);
  });

  it("uses the host's text for the overview and the whole-protocol delete", () => {
    assert.match(content, /scope \? scope\.text\.overviewDescription : t\("overview\.description"\)/);
    assert.match(content, /description: scope \? scope\.text\.deleteDescription : t\("delete\.allDescription"\),/);
    assert.match(tab, /t\("ospfv3\.overviewDescription", \{ vrf: vrf\.name \}\)/);
    assert.match(tab, /t\("ospfv3\.deleteDescription", \{ vrf: vrf\.name \}\)/);
  });

  it("offers only the VRF's member interfaces on Add", () => {
    assert.match(content, /memberInterfaces=\{scope\?\.interfaces\}/);
    assert.match(ifaceModal, /memberInterfaces === undefined \|\| memberInterfaces\.includes\(i\.name\)/);
    assert.match(tab, /interfaces: vrf\.interfaces,/);
    assert.match(tab, /capabilities: capabilities\.ospfv3,/);
  });

  it("shows a failed pick-list load and keeps a 403 silent", () => {
    for (const src of [content, ifaceModal]) assert.match(src, /if \(!isRefused\(err\)\) /);
  });

  it("scrolls the raw config dialog in a plain overflow div", () => {
    assert.match(tab, /<div className="max-h-\[60vh\] overflow-y-auto">/);
    assert.doesNotMatch(tab, /ScrollArea/);
  });

  it("names the area and interface search inputs", () => {
    assert.match(content, /placeholder=\{t\("areas\.filterPlaceholder"\)\}\s+aria-label=\{t\("areas\.filterPlaceholder"\)\}/);
    assert.match(content, /placeholder=\{t\("interfaces\.filterPlaceholder"\)\}\s+aria-label=\{t\("interfaces\.filterPlaceholder"\)\}/);
  });
});

describe("OSPFv3 dialogs", () => {
  const files = readdirSync(OSPFV3_DIR).filter((f) => f.endsWith(".tsx"));

  it("seed their fields from props and are remounted with a new key on every open", () => {
    for (const file of ["Ospfv3AreaModal.tsx", "Ospfv3RedistributeModal.tsx"]) {
      assert.doesNotMatch(readFileSync(join(OSPFV3_DIR, file), "utf8"), /useEffect/, file);
    }
    // The interface modal's effect only loads the interface list.
    const ifaceSrc = readFileSync(join(OSPFV3_DIR, "Ospfv3InterfaceModal.tsx"), "utf8");
    assert.match(ifaceSrc, /\}, \[open, t\]\);/);
    assert.doesNotMatch(ifaceSrc, /\}, \[open, existingInterface/);
    const page = readFileSync(join(OSPFV3_DIR, "Ospfv3Content.tsx"), "utf8");
    for (const [modal, key] of [["Ospfv3AreaModal", "area"], ["Ospfv3InterfaceModal", "iface"], ["Ospfv3RedistributeModal", "redist"]]) {
      assert.match(page, new RegExp(`<${modal}\\n\\s*key=\\{\`${key}-\\$\\{modalKey\\}\`\\}`), modal);
    }
    assert.equal(page.match(/setModalKey\(\(k\) => k \+ 1\);/g)?.length, 3);
  });

  it("ignore a close while the commit runs and keep the device error", () => {
    const dialogs = files.filter((f) => /<(Alert)?Dialog\b/.test(readFileSync(join(OSPFV3_DIR, f), "utf8")));
    assert.deepEqual(dialogs.sort(), [
      "Ospfv3AreaModal.tsx",
      "Ospfv3InterfaceModal.tsx",
      "Ospfv3RedistributeModal.tsx",
    ]);
    for (const file of dialogs) {
      const src = readFileSync(join(OSPFV3_DIR, file), "utf8");
      assert.match(src, /<(Alert)?Dialog open=\{open\} onOpenChange=\{handleOpenChange\}>/, file);
      assert.match(src, /if \(!next && !loading\) handleClose\(\);|if \(next \|\| loading\) return;/, file);
      assert.match(src, /caughtMessage\(err, /, file);
    }
    for (const file of files) {
      assert.doesNotMatch(readFileSync(join(OSPFV3_DIR, file), "utf8"), /\(err as ApiError\)\.message/, file);
    }
  });

  it("scroll the area and interface forms inside a capped dialog", () => {
    for (const file of ["Ospfv3AreaModal.tsx", "Ospfv3InterfaceModal.tsx"]) {
      const src = readFileSync(join(OSPFV3_DIR, file), "utf8");
      assert.match(src, /<DialogContent className="max-w-\w+ max-h-\[85vh\] flex flex-col overflow-hidden">/, file);
      assert.match(src, /<div className="flex-1 min-h-0 overflow-y-auto pr-4">/, file);
      assert.doesNotMatch(src, /<ScrollArea\b/, file);
    }
  });
});
