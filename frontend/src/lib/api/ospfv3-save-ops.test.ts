import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  ospfv3AreaOps,
  ospfv3AreaProblem,
  ospfv3DefaultInformationOps,
  ospfv3DefaultInformationProblem,
  ospfv3DeleteOps,
  ospfv3DeleteSubjectPresent,
  ospfv3DistanceOps,
  ospfv3DistanceProblem,
  ospfv3GracefulRestartOps,
  ospfv3GracefulRestartProblem,
  ospfv3InterfaceOps,
  ospfv3InterfaceProblem,
  ospfv3ParametersOps,
  ospfv3ParametersProblem,
  ospfv3Range,
  ospfv3RangeMode,
  ospfv3RangesWithDraft,
  ospfv3RedistributeOps,
  ospfv3RedistributeProblem,
  ospfv3RouterIdsWithDraft,
} from "./ospfv3-save-ops";
import { parseWhole } from "../validators/number-range";
import { apiClient } from "./client";
import {
  ospfv3Service,
  type Ospfv3Area,
  type Ospfv3BatchOperation,
  type Ospfv3Capabilities,
  type Ospfv3Config,
  type Ospfv3GracefulRestart,
  type Ospfv3Interface,
} from "./ospfv3";

// The builder RANGES table as GET /capabilities serves it.
const CAPS: Pick<Ospfv3Capabilities, "ranges"> = {
  ranges: {
    area_id: { min: 0, max: 4294967295 },
    reference_bandwidth: { min: 1, max: 4294967 },
    metric: { min: 0, max: 16777214 },
    distance: { min: 1, max: 255 },
    grace_period: { min: 5, max: 1800 },
    supported_grace_time: { min: 10, max: 1800 },
    cost: { min: 1, max: 65535 },
    dead_interval: { min: 1, max: 65535 },
    hello_interval: { min: 1, max: 65535 },
    ifmtu: { min: 1, max: 65535 },
    retransmit_interval: { min: 1, max: 65535 },
    transmit_delay: { min: 1, max: 65535 },
    instance_id: { min: 0, max: 255 },
    priority: { min: 0, max: 255 },
  },
};

function iface(partial: Partial<Ospfv3Interface> = {}): Ospfv3Interface {
  return { name: "eth0", passive: false, bfd: false, mtu_ignore: false, ...partial };
}

function area(partial: Partial<Ospfv3Area> = {}): Ospfv3Area {
  return {
    area_id: "1",
    area_type: null,
    area_type_no_summary: false,
    nssa_default_information_originate: false,
    ranges: [],
    ...partial,
  };
}

function gr(partial: Partial<Ospfv3GracefulRestart> = {}, helper: Partial<Ospfv3GracefulRestart["helper"]> = {}) {
  return {
    enabled: true,
    ...partial,
    helper: { enable: false, router_ids: [], lsa_check_disable: false, planned_only: false, ...helper },
  } as Ospfv3GracefulRestart;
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
    graceful_restart: gr({ enabled: false }),
    log_adjacency_changes_detail: false,
    ...partial,
  };
}

describe("global parameters", () => {
  const loaded = config({
    parameters: { router_id: "192.0.2.1" },
    log_adjacency_changes: true,
    log_adjacency_changes_detail: true,
    auto_cost_reference_bandwidth: 1000,
  });
  const draft = {
    router_id: "192.0.2.1",
    log_adjacency_changes: true,
    log_adjacency_changes_detail: true,
    auto_cost_reference_bandwidth: 1000,
  };

  it("sends nothing for an unchanged form", () => {
    assert.deepEqual(ospfv3ParametersOps(loaded, draft), []);
  });

  it("sends the leaf delete for each cleared leaf", () => {
    assert.deepEqual(ospfv3ParametersOps(loaded, {
      router_id: "", log_adjacency_changes: true, log_adjacency_changes_detail: false,
      auto_cost_reference_bandwidth: null,
    }), [
      { op: "delete_router_id" },
      { op: "delete_log_adjacency_changes_detail" },
      { op: "delete_auto_cost_reference_bandwidth" },
    ]);
    assert.deepEqual(ospfv3ParametersOps(loaded, { ...draft, log_adjacency_changes: false }), [
      { op: "delete_log_adjacency_changes" },
    ]);
  });

  it("sets new leaves from an empty config", () => {
    assert.deepEqual(ospfv3ParametersOps(config(), draft), [
      { op: "set_router_id", value: "192.0.2.1" },
      { op: "set_log_adjacency_changes" },
      { op: "set_log_adjacency_changes_detail" },
      { op: "set_auto_cost_reference_bandwidth", value: "1000" },
    ]);
  });

  it("checks the router ID and the served reference-bandwidth range", () => {
    assert.equal(ospfv3ParametersProblem(draft, CAPS), null);
    assert.deepEqual(ospfv3ParametersProblem({ ...draft, router_id: "2001:db8::1" }, CAPS), { problem: "routerIdInvalid", params: {} });
    assert.deepEqual(ospfv3ParametersProblem({ ...draft, auto_cost_reference_bandwidth: 4294968 }, CAPS), { problem: "referenceBandwidthRange", params: { min: 1, max: 4294967 } });
    assert.deepEqual(ospfv3ParametersProblem({ ...draft, auto_cost_reference_bandwidth: parseWhole("1e3") }, CAPS)?.problem,
      "referenceBandwidthRange");
  });
});

describe("default information", () => {
  const loaded = { enabled: true, always: true, metric: 10, metric_type: 2, route_map: "RM" };

  it("sends nothing for an unchanged form and a leaf delete per cleared leaf", () => {
    assert.deepEqual(ospfv3DefaultInformationOps(loaded, { ...loaded }), []);
    assert.deepEqual(ospfv3DefaultInformationOps(loaded, {
      enabled: true, always: false, metric: null, metric_type: null, route_map: "",
    }), [
      { op: "delete_default_information_originate_always" },
      { op: "delete_default_information_originate_metric" },
      { op: "delete_default_information_originate_metric_type" },
      { op: "delete_default_information_originate_route_map" },
    ]);
  });

  it("deletes originate when disabled and sets it when enabled", () => {
    assert.deepEqual(ospfv3DefaultInformationOps(loaded, { ...loaded, enabled: false }), [
      { op: "delete_default_information_originate" },
    ]);
    assert.deepEqual(ospfv3DefaultInformationOps({ enabled: false, always: false }, loaded), [
      { op: "set_default_information_originate" },
      { op: "set_default_information_originate_always" },
      { op: "set_default_information_originate_metric", value: "10" },
      { op: "set_default_information_originate_metric_type", value: "2" },
      { op: "set_default_information_originate_route_map", value: "RM" },
    ]);
  });

  it("checks metric and metric-type against the served ranges", () => {
    assert.equal(ospfv3DefaultInformationProblem(loaded, CAPS), null);
    assert.deepEqual(ospfv3DefaultInformationProblem({ ...loaded, metric: 16777215 }, CAPS), { problem: "metricRange", params: { min: 0, max: 16777214 } });
    assert.equal(ospfv3DefaultInformationProblem({ ...loaded, enabled: false, metric: 99999999 }, CAPS), null);
  });
});

describe("distance", () => {
  const loaded = { global_value: 110, ospfv3: { external: 120, inter_area: 115, intra_area: 105 } };

  it("sends nothing unchanged, a leaf delete per cleared leaf, and the node delete when all are cleared", () => {
    assert.deepEqual(ospfv3DistanceOps(loaded, structuredClone(loaded)), []);
    assert.deepEqual(ospfv3DistanceOps(loaded, { global_value: null, ospfv3: { external: 120, inter_area: null, intra_area: 105 } }), [
      { op: "delete_distance_global" },
      { op: "delete_distance_ospfv3_inter_area" },
    ]);
    assert.deepEqual(ospfv3DistanceOps(loaded, { global_value: 110, ospfv3: {} }), [{ op: "delete_distance_ospfv3" }]);
    assert.deepEqual(ospfv3DistanceOps({ ospfv3: {} }, loaded), [
      { op: "set_distance_global", value: "110" },
      { op: "set_distance_ospfv3_external", value: "120" },
      { op: "set_distance_ospfv3_inter_area", value: "115" },
      { op: "set_distance_ospfv3_intra_area", value: "105" },
    ]);
  });

  it("clearing every ospfv3 child sends only the node delete (the lab rejects deleting the last child)", () => {
    const ops = ospfv3DistanceOps(loaded, { global_value: 110, ospfv3: { external: null, inter_area: null, intra_area: null } });
    assert.deepEqual(ops, [{ op: "delete_distance_ospfv3" }]);
  });

  it("checks 1-255", () => {
    assert.equal(ospfv3DistanceProblem(loaded, CAPS), null);
    assert.deepEqual(ospfv3DistanceProblem({ ospfv3: { intra_area: 0 } }, CAPS), { problem: "intra_area", params: { min: 1, max: 255 } });
  });
});

describe("graceful restart", () => {
  const loaded = gr({ grace_period: 120 }, {
    enable: true, router_ids: ["192.0.2.1", "192.0.2.2"], lsa_check_disable: true, planned_only: true,
    supported_grace_time: 300,
  });

  it("sends nothing unchanged", () => {
    assert.deepEqual(ospfv3GracefulRestartOps(loaded, structuredClone(loaded)), []);
  });

  it("diffs the multi router-id without touching helper enable", () => {
    const updated = structuredClone(loaded);
    updated.helper.router_ids = ["192.0.2.2", "192.0.2.3"];
    assert.deepEqual(ospfv3GracefulRestartOps(loaded, updated), [
      { op: "delete_graceful_restart_helper_enable_router_id", value: "192.0.2.1" },
      { op: "set_graceful_restart_helper_enable_router_id", value: "192.0.2.3" },
    ]);
  });

  it("sends a leaf delete per cleared leaf", () => {
    assert.deepEqual(ospfv3GracefulRestartOps(loaded, gr({}, { enable: false, planned_only: true })), [
      { op: "delete_graceful_restart_grace_period" },
      { op: "delete_graceful_restart_helper_enable" },
      { op: "delete_graceful_restart_helper_lsa_check_disable" },
      { op: "delete_graceful_restart_helper_supported_grace_time" },
    ]);
  });

  it("deletes the helper when it is emptied and graceful-restart when disabled", () => {
    assert.deepEqual(ospfv3GracefulRestartOps(loaded, gr({ grace_period: 120 })), [
      { op: "delete_graceful_restart_helper" },
    ]);
    assert.deepEqual(ospfv3GracefulRestartOps(loaded, gr({ enabled: false })), [{ op: "delete_graceful_restart" }]);
  });

  it("sets every leaf on a new graceful-restart", () => {
    assert.deepEqual(ospfv3GracefulRestartOps(gr({ enabled: false }), loaded), [
      { op: "set_graceful_restart" },
      { op: "set_graceful_restart_grace_period", value: "120" },
      { op: "set_graceful_restart_helper_enable" },
      { op: "set_graceful_restart_helper_enable_router_id", value: "192.0.2.1" },
      { op: "set_graceful_restart_helper_enable_router_id", value: "192.0.2.2" },
      { op: "set_graceful_restart_helper_lsa_check_disable" },
      { op: "set_graceful_restart_helper_planned_only" },
      { op: "set_graceful_restart_helper_supported_grace_time", value: "300" },
    ]);
  });

  it("folds a typed helper router ID in, or returns its keyed problem", () => {
    assert.deepEqual(ospfv3RouterIdsWithDraft(["192.0.2.1"], ""), { ids: ["192.0.2.1"], problem: null });
    assert.deepEqual(ospfv3RouterIdsWithDraft(["192.0.2.1"], " 192.0.2.2 "), {
      ids: ["192.0.2.1", "192.0.2.2"], problem: null,
    });
    assert.deepEqual(ospfv3RouterIdsWithDraft(["192.0.2.1"], "192.0.2"), {
      ids: ["192.0.2.1"], problem: { problem: "helperRouterIdInvalid", params: {} },
    });
    assert.deepEqual(ospfv3RouterIdsWithDraft(["192.0.2.1"], "192.0.2.1"), {
      ids: ["192.0.2.1"], problem: { problem: "helperRouterIdDuplicate", params: {} },
    });
  });

  it("checks grace times and router IDs", () => {
    assert.equal(ospfv3GracefulRestartProblem(loaded, CAPS), null);
    assert.deepEqual(ospfv3GracefulRestartProblem(gr({ grace_period: 4 }), CAPS), { problem: "gracePeriodRange", params: { min: 5, max: 1800 } });
    assert.equal(ospfv3GracefulRestartProblem(gr({}, { supported_grace_time: 9 }), CAPS)?.problem, "supportedGraceTimeRange");
    assert.equal(ospfv3GracefulRestartProblem(gr({}, { enable: true, router_ids: ["1.2.3"] }), CAPS)?.problem,
      "helperRouterIdInvalid");
    assert.equal(ospfv3GracefulRestartProblem(gr({}, { enable: true, router_ids: ["1.2.3.4", "1.2.3.4"] }), CAPS)?.problem,
      "helperRouterIdDuplicate");
  });
});

describe("areas", () => {
  const nssa = area({
    area_type: "nssa",
    area_type_no_summary: true,
    nssa_default_information_originate: true,
    ranges: [{ prefix: "2001:db8::/32", advertise: true, not_advertise: false }],
    export_list: "OUT",
    import_list: "IN",
  });

  it("sends nothing for an unchanged form", () => {
    assert.deepEqual(ospfv3AreaOps(nssa, structuredClone(nssa)), []);
  });

  it("creates an area with every leaf", () => {
    assert.deepEqual(ospfv3AreaOps(null, nssa), [
      { op: "set_area", value: "1" },
      { op: "set_area_type_nssa", value: "1" },
      { op: "set_area_type_nssa_no_summary", value: "1" },
      { op: "set_area_type_nssa_default_information_originate", value: "1" },
      { op: "set_area_range", value: "1,2001:db8::/32" },
      { op: "set_area_range_advertise", value: "1,2001:db8::/32" },
      { op: "set_area_export_list", value: "1,OUT" },
      { op: "set_area_import_list", value: "1,IN" },
    ]);
  });

  it("sends a leaf delete per cleared leaf and never deletes the area or range", () => {
    const ops = ospfv3AreaOps(nssa, area({
      area_type: "nssa",
      ranges: [{ prefix: "2001:db8::/32", advertise: false, not_advertise: false }],
    }));
    assert.deepEqual(ops, [
      { op: "delete_area_type_nssa_no_summary", value: "1" },
      { op: "delete_area_type_nssa_default_information_originate", value: "1" },
      { op: "delete_area_range_advertise", value: "1,2001:db8::/32" },
      { op: "delete_area_export_list", value: "1" },
      { op: "delete_area_import_list", value: "1" },
    ]);
  });

  it("switches range mode with the old leaf delete first", () => {
    const ops = ospfv3AreaOps(nssa, {
      ...nssa,
      ranges: [{ prefix: "2001:db8::/32", advertise: false, not_advertise: true }],
    });
    assert.deepEqual(ops, [
      { op: "delete_area_range_advertise", value: "1,2001:db8::/32" },
      { op: "set_area_range_not_advertise", value: "1,2001:db8::/32" },
    ]);
  });

  it("changes area-type by deleting only the old type's node, then the new type ops", () => {
    assert.deepEqual(ospfv3AreaOps(nssa, { ...nssa, area_type: "stub", nssa_default_information_originate: false }), [
      { op: "delete_area_type_nssa", value: "1" },
      { op: "set_area_type_stub", value: "1" },
      { op: "set_area_type_stub_no_summary", value: "1" },
    ]);
    const stub = { ...nssa, area_type: "stub", nssa_default_information_originate: false };
    assert.deepEqual(ospfv3AreaOps(stub, { ...stub, area_type: "nssa", area_type_no_summary: false }), [
      { op: "delete_area_type_stub", value: "1" },
      { op: "set_area_type_nssa", value: "1" },
    ]);
  });

  it("switching to normal only deletes the area-type", () => {
    assert.deepEqual(ospfv3AreaOps(nssa, { ...nssa, area_type: null, area_type_no_summary: false,
      nssa_default_information_originate: false }), [{ op: "delete_area_type", value: "1" }]);
    const ops = ospfv3AreaOps(null, area());
    assert.deepEqual(ops, [{ op: "set_area", value: "1" }]);
    assert.ok(!ops.some((o) => o.op.includes("normal") || o.op.includes("default_cost")));
  });

  it("an area named only by an interface is created on its first save and never deleted", () => {
    const synthesized = area({ area_id: "0.0.0.2", configured: false });
    assert.deepEqual(ospfv3AreaOps(synthesized, { ...synthesized, configured: undefined }), [
      { op: "set_area", value: "0.0.0.2" },
    ]);
    const ops = ospfv3AreaOps(synthesized, { ...synthesized, area_type: "stub" });
    assert.deepEqual(ops, [
      { op: "set_area", value: "0.0.0.2" },
      { op: "set_area_type_stub", value: "0.0.0.2" },
    ]);
    assert.ok(!ops.some((o) => o.op === "delete_area"));
    // A configured area does not get set_area again.
    assert.deepEqual(ospfv3AreaOps(area({ configured: true }), area()), []);
  });

  it("folds a typed range prefix in, or returns its keyed problem", () => {
    const rows = [{ prefix: "2001:db8::/32", advertise: true, not_advertise: false }];
    assert.deepEqual(ospfv3RangesWithDraft(rows, "  ", "advertise"), { ranges: rows, problem: null });
    assert.deepEqual(ospfv3RangesWithDraft(rows, " 2001:db8:1::/48 ", "not-advertise"), {
      ranges: [...rows, { prefix: "2001:db8:1::/48", advertise: false, not_advertise: true }],
      problem: null,
    });
    assert.deepEqual(ospfv3RangesWithDraft([], "2001:db8:1::/48", "").ranges, [
      { prefix: "2001:db8:1::/48", advertise: false, not_advertise: false },
    ]);
    assert.deepEqual(ospfv3RangesWithDraft(rows, "2001:db8::1/48", "advertise"), {
      ranges: rows, problem: { problem: "rangePrefixInvalid", params: {} },
    });
    assert.deepEqual(ospfv3RangesWithDraft(rows, "2001:db8::/32", "advertise"), {
      ranges: rows, problem: { problem: "rangeDuplicate", params: {} },
    });
    assert.deepEqual(ospfv3RangesWithDraft(rows, "2001:DB8:0::/32", "advertise"), {
      ranges: rows, problem: { problem: "rangeDuplicate", params: {} },
    });
  });

  it("deletes a removed range only", () => {
    assert.deepEqual(ospfv3AreaOps(nssa, { ...nssa, ranges: [] }), [
      { op: "delete_area_range", value: "1,2001:db8::/32" },
    ]);
  });

  it("checks area ID, prefixes and duplicates", () => {
    assert.equal(ospfv3AreaProblem(nssa, CAPS), null);
    assert.equal(ospfv3AreaProblem(area({ area_id: "0.0.0.1" }), CAPS), null);
    assert.equal(ospfv3AreaProblem(area({ area_id: "" }), CAPS)?.problem, "areaIdRequired");
    assert.deepEqual(ospfv3AreaProblem(area({ area_id: "4294967296" }), CAPS), { problem: "areaIdInvalid", params: { min: 0, max: 4294967295 } });
    assert.equal(ospfv3AreaProblem(area({ area_id: "backbone" }), CAPS)?.problem, "areaIdInvalid");
    assert.equal(ospfv3AreaProblem(area(), CAPS, { existingIds: ["1"] })?.problem, "areaIdExists");
    assert.equal(ospfv3AreaProblem(area({ ranges: [{ prefix: "10.0.0.0/8", advertise: false, not_advertise: false }] }), CAPS)?.problem,
      "rangePrefixInvalid");
    assert.equal(ospfv3AreaProblem(area({ ranges: [
      { prefix: "2001:db8::/32", advertise: false, not_advertise: false },
      { prefix: "2001:db8::/32", advertise: true, not_advertise: false },
    ] }), CAPS)?.problem, "rangeDuplicate");
    assert.equal(ospfv3AreaProblem(area({ ranges: [
      { prefix: "2001:db8::/32", advertise: false, not_advertise: false },
      { prefix: "2001:DB8:0::/32", advertise: true, not_advertise: false },
    ] }), CAPS)?.problem, "rangeDuplicate");
  });

  it("reads the range mode", () => {
    assert.equal(ospfv3RangeMode({ advertise: true, not_advertise: false }), "advertise");
    assert.equal(ospfv3RangeMode({ advertise: false, not_advertise: true }), "not-advertise");
    assert.equal(ospfv3RangeMode({ advertise: false, not_advertise: false }), "");
  });

  it("rejects a range prefix with host bits set, as the lab does", () => {
    assert.equal(ospfv3AreaProblem(area({ ranges: [{ prefix: "2001:db8::1/48", advertise: false, not_advertise: false }] }), CAPS)?.problem,
      "rangePrefixInvalid");
  });
});

describe("interfaces", () => {
  const full = iface({
    area: "0", cost: 10, priority: 1, hello_interval: 10, dead_interval: 40, retransmit_interval: 5,
    transmit_delay: 1, network: "point-to-point", passive: true, bfd: true, bfd_profile: "fast",
    mtu_ignore: true, ifmtu: 1400, instance_id: 0,
  });

  it("sends nothing for an unchanged form", () => {
    assert.deepEqual(ospfv3InterfaceOps(full, { ...full }), []);
  });

  it("creates an interface with every leaf", () => {
    assert.deepEqual(ospfv3InterfaceOps(null, full), [
      { op: "set_interface", value: "eth0" },
      { op: "set_interface_area", value: "eth0,0" },
      { op: "set_interface_cost", value: "eth0,10" },
      { op: "set_interface_priority", value: "eth0,1" },
      { op: "set_interface_hello_interval", value: "eth0,10" },
      { op: "set_interface_dead_interval", value: "eth0,40" },
      { op: "set_interface_retransmit_interval", value: "eth0,5" },
      { op: "set_interface_transmit_delay", value: "eth0,1" },
      { op: "set_interface_network", value: "eth0,point-to-point" },
      { op: "set_interface_ifmtu", value: "eth0,1400" },
      { op: "set_interface_instance_id", value: "eth0,0" },
      { op: "set_interface_passive", value: "eth0" },
      { op: "set_interface_bfd", value: "eth0" },
      { op: "set_interface_bfd_profile", value: "eth0,fast" },
      { op: "set_interface_mtu_ignore", value: "eth0" },
    ]);
  });

  it("sends a leaf delete per cleared leaf and never deletes the interface", () => {
    assert.deepEqual(ospfv3InterfaceOps(full, iface({ bfd: true })), [
      { op: "delete_interface_area", value: "eth0" },
      { op: "delete_interface_cost", value: "eth0" },
      { op: "delete_interface_priority", value: "eth0" },
      { op: "delete_interface_hello_interval", value: "eth0" },
      { op: "delete_interface_dead_interval", value: "eth0" },
      { op: "delete_interface_retransmit_interval", value: "eth0" },
      { op: "delete_interface_transmit_delay", value: "eth0" },
      { op: "delete_interface_network", value: "eth0" },
      { op: "delete_interface_ifmtu", value: "eth0" },
      { op: "delete_interface_instance_id", value: "eth0" },
      { op: "delete_interface_passive", value: "eth0" },
      { op: "delete_interface_bfd_profile", value: "eth0" },
      { op: "delete_interface_mtu_ignore", value: "eth0" },
    ]);
    assert.deepEqual(ospfv3InterfaceOps(full, { ...full, bfd: false, bfd_profile: null }), [
      { op: "delete_interface_bfd", value: "eth0" },
    ]);
  });

  it("checks served ranges and the area format", () => {
    assert.equal(ospfv3InterfaceProblem(full, CAPS), null);
    assert.equal(ospfv3InterfaceProblem(iface({ name: "" }), CAPS)?.problem, "interfaceRequired");
    assert.deepEqual(ospfv3InterfaceProblem(iface({ area: "x" }), CAPS), { problem: "interfaceAreaInvalid", params: { min: 0, max: 4294967295 } });
    assert.deepEqual(ospfv3InterfaceProblem(iface({ cost: 0 }), CAPS), { problem: "costRange", params: { min: 1, max: 65535 } });
    assert.deepEqual(ospfv3InterfaceProblem(iface({ priority: 256 }), CAPS), { problem: "priorityRange", params: { min: 0, max: 255 } });
    assert.equal(ospfv3InterfaceProblem(iface({ hello_interval: 0 }), CAPS)?.problem, "helloIntervalRange");
    assert.equal(ospfv3InterfaceProblem(iface({ dead_interval: 70000 }), CAPS)?.problem, "deadIntervalRange");
    assert.equal(ospfv3InterfaceProblem(iface({ retransmit_interval: 0 }), CAPS)?.problem, "retransmitIntervalRange");
    assert.equal(ospfv3InterfaceProblem(iface({ transmit_delay: 0 }), CAPS)?.problem, "transmitDelayRange");
    assert.equal(ospfv3InterfaceProblem(iface({ ifmtu: 0 }), CAPS)?.problem, "ifmtuRange");
    assert.equal(ospfv3InterfaceProblem(iface({ instance_id: NaN }), CAPS)?.problem, "instanceIdRange");
  });
});

describe("redistribute", () => {
  const loaded = { protocol: "connected", metric: "10", metric_type: "2", route_map: "RM" };

  it("sends nothing unchanged, a leaf delete per cleared leaf, never the protocol delete", () => {
    assert.deepEqual(ospfv3RedistributeOps(loaded, { ...loaded }), []);
    assert.deepEqual(ospfv3RedistributeOps(loaded, { protocol: "connected" }), [
      { op: "delete_redistribute_metric", value: "connected" },
      { op: "delete_redistribute_metric_type", value: "connected" },
      { op: "delete_redistribute_route_map", value: "connected" },
    ]);
    assert.deepEqual(ospfv3RedistributeOps(null, loaded), [
      { op: "set_redistribute", value: "connected" },
      { op: "set_redistribute_metric", value: "connected,10" },
      { op: "set_redistribute_metric_type", value: "connected,2" },
      { op: "set_redistribute_route_map", value: "connected,RM" },
    ]);
  });

  it("checks protocol and metric", () => {
    assert.equal(ospfv3RedistributeProblem(loaded, CAPS), null);
    assert.equal(ospfv3RedistributeProblem({ protocol: "" }, CAPS)?.problem, "protocolRequired");
    assert.equal(ospfv3RedistributeProblem({ ...loaded, metric: "16777215" }, CAPS)?.problem, "metricRange");
  });
});

describe("deletes", () => {
  it("names each tag object", () => {
    assert.deepEqual(ospfv3DeleteOps.area("1"), [{ op: "delete_area", value: "1" }]);
    assert.deepEqual(ospfv3DeleteOps.interface("eth0"), [{ op: "delete_interface", value: "eth0" }]);
    assert.deepEqual(ospfv3DeleteOps.redistribute("bgp"), [{ op: "delete_redistribute", value: "bgp" }]);
    assert.deepEqual(ospfv3DeleteOps.all(), [{ op: "delete_ospfv3" }]);
  });
});

describe("service", () => {
  function stub() {
    const sent: Ospfv3BatchOperation[][] = [];
    const service = Object.create(ospfv3Service) as typeof ospfv3Service;
    service.batchConfigure = async (ops: Ospfv3BatchOperation[]) => {
      if (ops.length) sent.push(ops);
      return { success: true };
    };
    return { service, sent };
  }

  it("updateAdvanced sends distance and graceful restart in one batch", async () => {
    const { service, sent } = stub();
    const original = config({ distance: { global_value: 110, ospfv3: {} } });
    await service.updateAdvanced(original, {
      distance: { global_value: null, ospfv3: {} },
      gracefulRestart: gr({ grace_period: 60 }),
    });
    assert.deepEqual(sent, [[
      { op: "delete_distance_global" },
      { op: "set_graceful_restart" },
      { op: "set_graceful_restart_grace_period", value: "60" },
    ]]);
  });

  it("an unchanged area sends nothing", async () => {
    const { service, sent } = stub();
    await service.updateArea(area(), area());
    assert.deepEqual(sent, []);
  });
});

describe("batchConfigure", () => {
  it("throws the device error on success:false and skips an empty batch", async () => {
    const posts: unknown[] = [];
    const original = apiClient.post;
    apiClient.post = (async (endpoint: string, body?: unknown) => {
      posts.push([endpoint, body]);
      return { success: false, error: "Commit failed" };
    }) as typeof apiClient.post;
    try {
      assert.deepEqual(await ospfv3Service.batchConfigure([]), { success: true, data: null });
      assert.equal(posts.length, 0);
      await assert.rejects(ospfv3Service.batchConfigure([{ op: "delete_ospfv3" }]), { message: "Commit failed" });
      assert.deepEqual(posts, [["/vyos/ospfv3/batch", { operations: [{ op: "delete_ospfv3" }] }]]);
    } finally {
      apiClient.post = original;
    }
  });
});

describe("screens", () => {
  const FRONTEND = fileURLToPath(new URL("../../..", import.meta.url));
  const read = (file: string) => readFileSync(join(FRONTEND, "src/components/ospfv3", file), "utf8");

  it("the interface modal offers only unconfigured interfaces on Add and picks area and BFD profile", () => {
    const modal = read("Ospfv3InterfaceModal.tsx");
    assert.match(modal, /isEditMode \|\|\s+\(!configuredInterfaces\.includes\(iface\.name\) &&\s+\(memberInterfaces === undefined \|\| memberInterfaces\.includes\(iface\.name\)\)\)/);
    assert.match(modal, /<NamedListSelect id="ospfv3-iface-area" value=\{area\} names=\{areaIds\}/);
    assert.match(modal, /id="ospfv3-iface-bfd-profile"\s+value=\{bfdProfile\}\s+names=\{bfdProfileNames\}/);
    assert.doesNotMatch(modal, /id="ospfv3-iface-(area|bfd-profile)"[^>]*onChange=/);
    const page = read("Ospfv3Content.tsx");
    assert.match(page, /configuredInterfaces=\{\(config\?\.interfaces \?\? \[\]\)\.map\(\(i\) => i\.name\)\}/);
    assert.match(page, /bfdProfileNames=\{lists\.bfdProfiles\}/);
  });

  it("dialogs cannot close mid-save and scroll inside an 85vh frame", () => {
    for (const file of ["Ospfv3InterfaceModal.tsx", "Ospfv3AreaModal.tsx", "Ospfv3RedistributeModal.tsx"]) {
      const src = read(file);
      assert.match(src, /onOpenChange=\{handleOpenChange\}/, file);
      assert.match(src, /loading\)/, file);
    }
    for (const file of ["Ospfv3InterfaceModal.tsx", "Ospfv3AreaModal.tsx"]) {
      const src = read(file);
      assert.match(src, /DialogContent className="[^"]*max-h-\[85vh\] flex flex-col overflow-hidden"/, file);
      // A Radix ScrollArea viewport has no height to fill here, so it neither scrolls nor clips.
      assert.match(src, /<div className="flex-1 min-h-0 overflow-y-auto pr-4">/, file);
      assert.doesNotMatch(src, /<ScrollArea\b/, file);
    }
  });

  it("reports a failed picker list load unless it is a 403", () => {
    const page = read("Ospfv3Content.tsx");
    assert.match(page, /const PICKS = \["routeMaps", "accessLists", "bfdProfiles"\] as const;/);
    assert.match(page, /readPickLists\(PICKS, pickListText\)/);
    assert.doesNotMatch(page, /\.catch\(\(\) => \[\]\)/);
  });

  it("disables the child controls while Enabled is unchecked", () => {
    const page = read("Ospfv3Content.tsx");
    assert.equal(page.match(/disabled=\{diLocked \|\| !diEnabled\}/g)?.length, 4);
    assert.equal(page.match(/disabled=\{advancedLocked \|\| !grEnabled\}/g)?.length, 5);
    assert.match(page, /area\.configured !== false && \(/);
  });
});

describe("numeric fields read as text", () => {
  it("refuses bad text in every field instead of clearing the leaf or sending another number", () => {
    const off = gr({ enabled: false });
    for (const bad of ["64e", "1e3", "2.5", "-1", "50abc"]) {
      const value = parseWhole(bad);
      for (const field of ["cost", "priority", "hello_interval", "dead_interval", "retransmit_interval", "transmit_delay", "ifmtu", "instance_id"]) {
        assert.match(ospfv3InterfaceProblem(iface({ [field]: value }), CAPS)?.problem ?? "", /Range$/, `${field} ${bad}`);
      }
      for (const [key, distance] of [
        ["global_value", { global_value: value, ospfv3: {} }], ["external", { ospfv3: { external: value } }],
        ["inter_area", { ospfv3: { inter_area: value } }], ["intra_area", { ospfv3: { intra_area: value } }],
      ] as const) {
        assert.deepEqual(ospfv3DistanceProblem(distance, CAPS), { problem: key, params: { min: 1, max: 255 } }, `${key} ${bad}`);
      }
      assert.equal(ospfv3GracefulRestartProblem({ ...off, enabled: true, grace_period: value }, CAPS)?.problem, "gracePeriodRange", bad);
      assert.equal(ospfv3GracefulRestartProblem({ ...off, enabled: true, helper: { ...off.helper, supported_grace_time: value } }, CAPS)?.problem,
        "supportedGraceTimeRange", bad);
      assert.equal(ospfv3DefaultInformationProblem({ enabled: true, always: false, metric: value }, CAPS)?.problem, "metricRange", bad);
      assert.equal(ospfv3ParametersProblem({
        log_adjacency_changes: false, log_adjacency_changes_detail: false, auto_cost_reference_bandwidth: value,
      }, CAPS)?.problem, "referenceBandwidthRange", bad);
      assert.equal(ospfv3RedistributeProblem({ protocol: "bgp", metric: bad }, CAPS)?.problem, "metricRange", bad);
    }
  });

  it("uses the shared NumberField for every numeric field of the screens", () => {
    const FRONTEND = fileURLToPath(new URL("../../..", import.meta.url));
    for (const [screen, fields] of [["Ospfv3Content", 8], ["Ospfv3InterfaceModal", 8], ["Ospfv3RedistributeModal", 1]] as const) {
      const source = readFileSync(join(FRONTEND, `src/components/ospfv3/${screen}.tsx`), "utf8");
      assert.doesNotMatch(source, /type="number"|parseInt|const numberField\b/, screen);
      assert.equal(source.match(/<NumberField\b/g)?.length, fields, screen);
    }
  });
});

describe("page deletes", () => {
  const loaded = config({
    areas: [area({ area_id: "0" }), area({ area_id: "2", configured: false })],
    interfaces: [iface({ name: "eth1" })],
    redistribute: [{ protocol: "connected" }],
  });

  it("keeps a confirm open only while the loaded config still holds its subject", () => {
    assert.equal(ospfv3DeleteSubjectPresent(loaded, { kind: "ospfv3" }), true);
    assert.equal(ospfv3DeleteSubjectPresent(config({ configured: false }), { kind: "ospfv3" }), false);
    assert.equal(ospfv3DeleteSubjectPresent(loaded, { kind: "area", name: "0" }), true);
    assert.equal(ospfv3DeleteSubjectPresent(loaded, { kind: "area", name: "1" }), false);
    assert.equal(ospfv3DeleteSubjectPresent(loaded, { kind: "interface", name: "eth1" }), true);
    assert.equal(ospfv3DeleteSubjectPresent(loaded, { kind: "interface", name: "eth2" }), false);
    assert.equal(ospfv3DeleteSubjectPresent(loaded, { kind: "redistribute", name: "connected" }), true);
    assert.equal(ospfv3DeleteSubjectPresent(loaded, { kind: "redistribute", name: "static" }), false);
  });

  it("offers no delete for an area only an interface names", () => {
    assert.equal(ospfv3DeleteSubjectPresent(loaded, { kind: "area", name: "2" }), false);
  });
});

describe("shared range check", () => {
  // The redistribute metric is held as text, so every typed form reaches the check.
  const metric = (value: string) => ospfv3RedistributeProblem({ protocol: "connected", metric: value }, CAPS);
  const metricProblem = { problem: "metricRange", params: { min: 0, max: 16777214 } };
  const areaId = (value: string, caps: Parameters<typeof ospfv3AreaProblem>[1] = CAPS) =>
    ospfv3AreaProblem(area({ area_id: value }), caps);
  const ifaceArea = (value: string) => ospfv3InterfaceProblem(iface({ area: value }), CAPS);

  it("takes a blank and both edges of the served range", () => {
    for (const ok of ["", "   ", "0", "16777214", " 5 ", "007"]) assert.equal(metric(ok), null, ok);
  });

  it("refuses a value outside the range or not a plain whole number", () => {
    for (const bad of ["16777215", "+5", "-5", "1e3", "1.5", "5 5", "12345678901"]) {
      assert.deepEqual(metric(bad), metricProblem, bad);
    }
  });

  it("refuses the value under a minimum above zero", () => {
    const cost = (value: number | null) => ospfv3InterfaceProblem(iface({ cost: value }), CAPS);
    for (const ok of [null, 1, 65535]) assert.equal(cost(ok), null, String(ok));
    for (const bad of [0, 65536, 1.5, -1, NaN, 12345678901]) {
      assert.deepEqual(cost(bad), { problem: "costRange", params: { min: 1, max: 65535 } }, String(bad));
    }
    assert.equal(ospfv3GracefulRestartProblem(gr({ enabled: true, grace_period: 5 }), CAPS), null);
    assert.equal(ospfv3GracefulRestartProblem(gr({ enabled: true, grace_period: 1800 }), CAPS), null);
    for (const bad of [4, 1801]) {
      assert.deepEqual(ospfv3GracefulRestartProblem(gr({ enabled: true, grace_period: bad }), CAPS), { problem: "gracePeriodRange", params: { min: 5, max: 1800 } }, String(bad));
    }
  });

  it("still needs a whole number of at most 10 digits where no range is served", () => {
    for (const caps of [null, undefined, { ranges: {} }]) {
      const unserved = (value: string) => ospfv3RedistributeProblem({ protocol: "connected", metric: value }, caps);
      assert.equal(ospfv3Range(caps, "metric"), null);
      for (const ok of ["", " ", "0", "16777215", " 7 ", "4294967296", "9999999999"]) assert.equal(unserved(ok), null, ok);
      for (const bad of ["+5", "-1", "1e3", "1.5", "abc", "12345678901"]) {
        assert.deepEqual(unserved(bad), { problem: "metricRange", params: { min: "", max: "" } }, bad);
      }
    }
    assert.deepEqual(ospfv3Range(CAPS, "metric"), { min: 0, max: 16777214 });
  });

  it("takes an area ID as a whole number in range or an IPv4 address", () => {
    for (const ok of ["0", "4294967295", " 7 ", "007", "0.0.0.0", "255.255.255.255"]) {
      assert.equal(areaId(ok), null, ok);
      assert.equal(ifaceArea(ok), null, ok);
    }
    // A new area ID is read as its number; an interface names a stored area as stored, however padded.
    assert.equal(areaId("00000000005"), null);
    assert.equal(ifaceArea("00000000005"), null);
    for (const bad of ["4294967296", "+5", "-5", "1e3", "1.5", "5 5", "04294967296", "12345678901", "1.2.3", "256.0.0.1"]) {
      assert.deepEqual(areaId(bad), { problem: "areaIdInvalid", params: { min: 0, max: 4294967295 } }, bad);
      assert.deepEqual(ifaceArea(bad), { problem: "interfaceAreaInvalid", params: { min: 0, max: 4294967295 } }, bad);
    }
  });

  it("keeps the blank area ID answers: required for an area, unset for an interface", () => {
    assert.deepEqual(areaId("  "), { problem: "areaIdRequired", params: {} });
    assert.equal(ifaceArea("  "), null);
  });

  it("takes any whole area ID of at most 10 digits where no range is served", () => {
    for (const ok of ["0", "4294967296", "9999999999", "10.0.0.1"]) assert.equal(areaId(ok, null), null, ok);
    for (const bad of ["12345678901", "1e3", "-1", "backbone"]) {
      assert.deepEqual(areaId(bad, null), { problem: "areaIdInvalid", params: { min: "", max: "" } }, bad);
    }
  });

  it("is the shared helper, with no private digit check, range type or whole-number parser", () => {
    const SRC = fileURLToPath(new URL("../..", import.meta.url));
    const ops = readFileSync(join(SRC, "lib/api/ospfv3-save-ops.ts"), "utf8");
    assert.match(ops, /import \{ wholeText, type NumberRange \} from "\.\.\/validators\/number-range";/);
    assert.doesNotMatch(ops, /\\d\+\$|\\d\{1,10\}|< range\.min|> range\.max|\{ min: number; max: number \}|ospfv3Int\b/);
    const client = readFileSync(join(SRC, "lib/api/ospfv3.ts"), "utf8");
    assert.doesNotMatch(client, /\{ min: number; max: number \}/);
    assert.match(client, /import type \{ NumberRange \} from "\.\.\/validators\/number-range";/);
    for (const screen of ["Ospfv3Content.tsx", "Ospfv3InterfaceModal.tsx"]) {
      const source = readFileSync(join(SRC, "components/ospfv3", screen), "utf8");
      assert.doesNotMatch(source, /ospfv3Int\b/, screen);
      assert.match(source, /import \{ parseWhole \} from "@\/lib\/validators\/number-range";/, screen);
    }
  });
});

describe("padded whole numbers", () => {
  const redist = (metric: string | null) => ({ protocol: "connected", metric });
  const metric = (value: string) => ospfv3RedistributeProblem(redist(value), CAPS);

  it("sends nothing for a padded number equal to the stored one", () => {
    assert.deepEqual(ospfv3RedistributeOps(redist("7"), redist(" 007 ")), []);
  });

  it("sends nothing for a plain number against a stored padded one", () => {
    assert.deepEqual(ospfv3RedistributeOps(redist("007"), redist("7")), []);
  });

  it("sends a new padded number without its zeros", () => {
    assert.deepEqual(ospfv3RedistributeOps(redist("7"), redist("0020")), [
      { op: "set_redistribute_metric", value: "connected,20" },
    ]);
  });

  it("names the area of an interface as stored: the field picks a loaded area", () => {
    assert.deepEqual(ospfv3InterfaceOps(iface({ area: "1" }), iface({ area: "01" })), [
      { op: "set_interface_area", value: "eth0,01" },
    ]);
    assert.deepEqual(ospfv3InterfaceOps(iface({ area: "01" }), iface({ area: "01" })), []);
  });

  it("checks the range on the number, whatever its padding", () => {
    assert.equal(metric("016777214"), null);
    assert.deepEqual(metric("016777215"), { problem: "metricRange", params: { min: 0, max: 16777214 } });
    // Padding is not counted as digits: this is 5, the text the save sends.
    assert.equal(metric("00000000005"), null);
    assert.equal(ospfv3AreaProblem(area({ area_id: "04294967295" }), CAPS), null);
    assert.deepEqual(ospfv3AreaProblem(area({ area_id: "04294967296" }), CAPS), { problem: "areaIdInvalid", params: { min: 0, max: 4294967295 } });
  });

  it("counts an all-digit area ID that pads a loaded one as existing", () => {
    const exists = (id: string, existingIds: string[]) =>
      ospfv3AreaProblem(area({ area_id: id }), CAPS, { existingIds })?.problem ?? null;
    assert.equal(exists("01", ["1"]), "areaIdExists");
    assert.equal(exists(" 001 ", ["0", "1"]), "areaIdExists");
    assert.equal(exists("1", ["01"]), "areaIdExists");
    assert.equal(exists("00", ["0"]), "areaIdExists");
    assert.equal(exists("01", ["10", "2"]), null);
  });

  it("compares a dotted area ID as typed", () => {
    const exists = (id: string, existingIds: string[]) =>
      ospfv3AreaProblem(area({ area_id: id }), CAPS, { existingIds })?.problem ?? null;
    assert.equal(exists("0.0.0.1", ["0.0.0.1"]), "areaIdExists");
    assert.equal(exists("0.0.0.1", ["1"]), null);
    assert.equal(exists("1", ["0.0.0.1"]), null);
    assert.deepEqual(ospfv3InterfaceOps(iface({ area: "0.0.0.1" }), iface({ area: "1" })), [
      { op: "set_interface_area", value: "eth0,1" },
    ]);
    assert.deepEqual(ospfv3InterfaceOps(iface({ area: "1" }), iface({ area: " 0.0.0.1 " })), [
      { op: "set_interface_area", value: "eth0,0.0.0.1" },
    ]);
  });

  it("creates a padded area ID as its number and addresses a loaded area by its stored ID", () => {
    assert.deepEqual(ospfv3AreaOps(null, area({ area_id: " 007 ", export_list: "EXP" })), [
      { op: "set_area", value: "7" },
      { op: "set_area_export_list", value: "7,EXP" },
    ]);
    assert.deepEqual(ospfv3AreaOps(null, area({ area_id: "0.0.0.7" })), [{ op: "set_area", value: "0.0.0.7" }]);
    const stored = area({ area_id: "007" });
    assert.deepEqual(ospfv3AreaOps(stored, { ...stored, import_list: "IMP" }), [
      { op: "set_area_import_list", value: "007,IMP" },
    ]);
  });

  it("keeps a blank unset and text that is not digits as typed", () => {
    assert.deepEqual(ospfv3RedistributeOps(redist("7"), redist("  ")), [
      { op: "delete_redistribute_metric", value: "connected" },
    ]);
    assert.deepEqual(ospfv3RedistributeOps(redist("7"), redist("+07")), [
      { op: "set_redistribute_metric", value: "connected,+07" },
    ]);
    assert.deepEqual(metric("+07"), { problem: "metricRange", params: { min: 0, max: 16777214 } });
  });

  it("sends a route-map, list or BFD profile name of digits with a leading zero as typed", () => {
    assert.deepEqual(ospfv3RedistributeOps(redist("7"), { ...redist("7"), route_map: "007" }), [
      { op: "set_redistribute_route_map", value: "connected,007" },
    ]);
    assert.deepEqual(
      ospfv3RedistributeOps({ ...redist("7"), route_map: "007" }, { ...redist("7"), route_map: "7" }),
      [{ op: "set_redistribute_route_map", value: "connected,7" }],
    );
    assert.deepEqual(ospfv3AreaOps(area(), area({ export_list: "007" })), [
      { op: "set_area_export_list", value: "1,007" },
    ]);
    assert.deepEqual(ospfv3InterfaceOps(iface({ bfd: true }), iface({ bfd: true, bfd_profile: "007" })), [
      { op: "set_interface_bfd_profile", value: "eth0,007" },
    ]);
  });
});
