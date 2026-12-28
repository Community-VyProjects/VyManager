import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { apiClient } from "./client";
import type { IsisGlobalConfig } from "./isis";
import { isisGeneralForm, isisInterfaceForm, isisRedistributeForm } from "./isis-save-ops";
import { vrfIsisOperation, vrfService, type VrfBatchOperation } from "./vrf";

const NET = "49.0001.1921.6800.1001.00";

function stub(result: { success: boolean; error?: string } = { success: true }) {
  const sent: VrfBatchOperation[][] = [];
  const service = Object.create(vrfService) as typeof vrfService;
  service.batchConfigure = async (ops: VrfBatchOperation[]) => {
    sent.push(ops);
    return result;
  };
  return { isis: service.isis("RED"), sent };
}

function global(patch: Partial<IsisGlobalConfig> = {}): IsisGlobalConfig {
  return {
    net: NET,
    level: null,
    metric_style: null,
    dynamic_hostname: false,
    purge_originator: false,
    advertise_passive_only: false,
    advertise_high_metrics: false,
    set_attached_bit: false,
    set_overload_bit: false,
    log_adjacency_changes: false,
    topology: null,
    lsp_mtu: null,
    lsp_gen_interval: null,
    lsp_refresh_interval: null,
    max_lsp_lifetime: null,
    spf_interval: null,
    area_password_md5: null,
    area_password_plaintext: null,
    domain_password_md5: null,
    domain_password_plaintext: null,
    ldp_sync: false,
    ldp_sync_holddown: null,
    spf_delay_ietf: { init_delay: null, short_delay: null, long_delay: null, holddown: null, time_to_learn: null },
    ...patch,
  };
}

describe("vrfIsisOperation", () => {
  it("puts vrf_isis in the op name and the VRF in front of the value", () => {
    assert.deepEqual(vrfIsisOperation("RED", { op: "set_net", value: NET }), { op: "set_vrf_isis_net", value: `RED,${NET}` });
    assert.deepEqual(
      vrfIsisOperation("RED", { op: "set_redistribute_ipv4_metric", value: "bgp,level-1,20" }),
      { op: "set_vrf_isis_redistribute_ipv4_metric", value: "RED,bgp,level-1,20" },
    );
    assert.deepEqual(
      vrfIsisOperation("RED", { op: "delete_interface_metric", value: "eth0" }),
      { op: "delete_vrf_isis_interface_metric", value: "RED,eth0" },
    );
  });

  it("sends only the VRF for an op without a value", () => {
    assert.deepEqual(vrfIsisOperation("RED", { op: "delete_net" }), { op: "delete_vrf_isis_net", value: "RED" });
    assert.deepEqual(vrfIsisOperation("RED", { op: "set_te_export", value: null }), { op: "set_vrf_isis_te_export", value: "RED" });
  });

  it("maps the protocol delete onto the VRF protocol node", () => {
    assert.deepEqual(vrfIsisOperation("RED", { op: "delete_isis" }), { op: "delete_vrf_isis", value: "RED" });
  });

  it("refuses an op that is neither a set nor a delete", () => {
    assert.throws(() => vrfIsisOperation("RED", { op: "update_net", value: NET }), /Not a set or delete op: update_net/);
    assert.throws(() => vrfIsisOperation("RED", { op: "set" }), /Not a set or delete op: set/);
  });

  it("keeps a comma inside the last value", () => {
    assert.deepEqual(
      vrfIsisOperation("RED", { op: "set_interface_password_md5", value: "eth0,a,b" }),
      { op: "set_vrf_isis_interface_password_md5", value: "RED,eth0,a,b" },
    );
  });
});

describe("vrfService.isis", () => {
  it("sends the global save ops through the VRF batch", async () => {
    const { isis, sent } = stub();
    await isis.createInterface({ ...isisInterfaceForm(null), name: "eth0" }, { fastReroute: false }, NET);
    const stored = { protocol: "bgp", level: "level-1", metric: 10, route_map: null };
    await isis.saveRedistribute("ipv4", stored, { ...isisRedistributeForm(stored), metric: "20" });
    await isis.deleteRedistribute("ipv4", [stored], stored);
    await isis.deleteIsis();
    assert.deepEqual(sent, [
      [{ op: "set_vrf_isis_net", value: `RED,${NET}` }, { op: "set_vrf_isis_interface", value: "RED,eth0" }],
      [{ op: "set_vrf_isis_redistribute_ipv4_metric", value: "RED,bgp,level-1,20" }],
      [{ op: "delete_vrf_isis_redistribute_ipv4_protocol", value: "RED,bgp" }],
      [{ op: "delete_vrf_isis", value: "RED" }],
    ]);
  });

  it("sends nothing for an unchanged form", async () => {
    const { isis, sent } = stub();
    const g = global({ area_password_md5: "***" });
    assert.deepEqual(await isis.updateGeneral(g, isisGeneralForm(g)), { success: true, data: null });
    assert.deepEqual(sent, []);
  });

  it("throws the device error of a rejected commit", async () => {
    const { isis } = stub({ success: false, error: "Commit failed" });
    await assert.rejects(isis.deleteIsis(), { message: "Commit failed" });
  });
});

describe("vrfService.batchConfigure", () => {
  it("returns the commit result when the cache refresh fails", async () => {
    const posts: string[] = [];
    const original = apiClient.post;
    apiClient.post = (async (endpoint: string) => {
      posts.push(endpoint);
      if (endpoint === "/vyos/config/refresh") throw { message: "refresh failed" };
      return { success: true, data: { message: "VRF configuration updated" } };
    }) as typeof apiClient.post;
    try {
      const result = await vrfService.batchConfigure([{ op: "delete_vrf_isis", value: "RED" }]);
      assert.deepEqual(result, { success: true, data: { message: "VRF configuration updated" } });
      assert.deepEqual(posts, ["/vyos/vrf/batch", "/vyos/config/refresh"]);
    } finally {
      apiClient.post = original;
    }
  });
});

describe("IS-IS screen as the VRF tab", () => {
  const dir = fileURLToPath(new URL("../../components", import.meta.url));
  const content = readFileSync(join(dir, "isis", "IsisContent.tsx"), "utf8");
  const ifaceModal = readFileSync(join(dir, "isis", "IsisInterfaceModal.tsx"), "utf8");

  it("offers only the VRF's member interfaces on Add", () => {
    // The daemon refuses an interface that is not a member of the VRF.
    assert.match(content, /memberInterfaces=\{scope\?\.interfaces\}/);
    assert.match(ifaceModal, /memberInterfaces === undefined \|\| memberInterfaces\.includes\(i\.name\)/);
    const tab = readFileSync(join(dir, "vrf", "VrfIsisTab.tsx"), "utf8");
    assert.match(tab, /interfaces: vrf\.interfaces,/);
  });

  it("shows a failed pick-list load and keeps a 403 silent", () => {
    assert.match(content, /if \(!isRefused\(err\)\) failed\.push\(message\)/);
    assert.doesNotMatch(content, /\.catch\(\(\) => (\[\]|\[\] as InterfaceName\[\])\)/);
    for (const key of ["loadRouteMapsFailed", "loadBfdProfilesFailed", "loadPrefixListsFailed", "loadInterfacesFailed"]) {
      assert.match(content, new RegExp(`t\\("page\\.${key}"\\)`), key);
    }
  });
});
