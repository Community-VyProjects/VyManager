import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { NumberRange } from "../validators/number-range";
import { fileURLToPath } from "node:url";
import {
  emptyIsisSrPrefix,
  isisCreateInterfaceOps,
  isisDefaultInfoForm,
  isisDefaultInfoFreeLevels,
  isisDefaultInfoOps,
  isisDefaultInfoProblem,
  isisDeleteDefaultInfoOps,
  isisDeleteInterfaceOps,
  isisDeleteInterfaceProblem,
  isisDeleteIsisOps,
  isisDeleteRedistributeOps,
  isisGeneralForm,
  isisGeneralOps,
  isisGeneralProblem,
  isisInterfaceForm,
  isisInterfaceOps,
  isisInterfaceProblem,
  isisLoadSharingOps,
  isisNetProblem,
  isisOfferedGeneralFlags,
  isisPasswordForMode,
  isisPasswordModes,
  isisPriorityLimitFreeLevels,
  isisPriorityLimitOps,
  isisPriorityLimitProblem,
  isisRedistributeForm,
  isisRedistributeFreeLevels,
  isisRedistributeFreeProtocols,
  isisRedistributeOps,
  isisRedistributeProblem,
  isisRemotePrefixListOps,
  isisRemotePrefixListFreeLevels,
  isisRemotePrefixListProblem,
  isisRemotePrefixListRemoveOps,
  isisPriorityLimitRemoveOps,
  isisTiebreakerRemoveOps,
  isisSetupProblem,
  isisSegmentRoutingForm,
  isisSegmentRoutingOps,
  isisSegmentRoutingProblem,
  isisSpfDelayForm,
  isisSpfDelayOps,
  isisSpfDelayProblem,
  isisTeForm,
  isisTeOps,
  isisTeProblem,
  isisTiebreakerIndex,
  isisTiebreakerOps,
  isisTiebreakerProblem,
  isisTimersForm,
  isisTimersOps,
  isisTimersProblem,
} from "./isis-save-ops";
import { apiClient } from "./client";
import {
  IsisService,
  isisService,
  type BatchOperation,
  type IsisGlobalConfig,
  type IsisInterface,
  type IsisRanges,
  type IsisSegmentRouting,
} from "./isis";
import type { IsisTimersForm } from "./isis-save-ops";
import { MASKED_SECRET } from "../save-ops";

const FRR = { fastReroute: true };
const NO_FRR = { fastReroute: false };
const SRV6 = { srv6: true, msdTypes: ["max-end-d", "max-end-pop", "max-h-encaps", "max-segs-left"] };
const NO_SRV6 = { srv6: false, msdTypes: [] };
const NET = "49.0001.0000.0000.0001.00";
const LSP_REFRESH = { min: 2, max: 65235 };
/** As the capabilities serve them on 1.4. */
const RANGES14: IsisRanges = {
  hello_interval: { min: 1, max: 600 },
  hello_multiplier: { min: 2, max: 100 },
  interface_metric: { min: 0, max: 16777215 },
  priority: { min: 0, max: 127 },
  psnp_interval: { min: 0, max: 127 },
  ldp_sync_holddown: { min: 0, max: 10000 },
  lsp_gen_interval: { min: 1, max: 120 },
  lsp_mtu: { min: 128, max: 4352 },
  lsp_refresh_interval: LSP_REFRESH,
  max_lsp_lifetime: { min: 350, max: 65535 },
  spf_interval: { min: 1, max: 120 },
  spf_delay: { min: 0, max: 60000 },
  sr_label: { min: 16, max: 1048575 },
  sr_max_label_depth: { min: 1, max: 16 },
  sr_prefix_index: { min: 0, max: 65535 },
  sr_prefix_absolute: { min: 16, max: 1048575 },
  route_metric: { min: 0, max: 16777215 },
  tiebreaker_index: { min: 1, max: 255 },
};
/** 1.5 adds two leaves. */
const RANGES15 = {
  ...RANGES14,
  remote_lfa_max_metric: { min: 1, max: 16777215 },
  srv6_node_msd: { min: 0, max: 255 },
};
const DEFAULTS = { lsp_gen_interval: 30, lsp_refresh_interval: 900, max_lsp_lifetime: 1200 };
const CAPS15 = { ranges: RANGES15, lsp_timer_defaults: DEFAULTS };
const CAPS14 = { ranges: RANGES14, lsp_timer_defaults: DEFAULTS };
const ONE_IFACE = { interfaceCount: 1 };

function iface(partial: Partial<IsisInterface> = {}): IsisInterface {
  return {
    name: "eth0",
    circuit_type: null,
    metric: null,
    hello_interval: null,
    hello_multiplier: null,
    hello_padding: false,
    passive: false,
    point_to_point: false,
    priority: null,
    psnp_interval: null,
    no_three_way_handshake: false,
    password_md5: null,
    password_plaintext: null,
    bfd: false,
    bfd_profile: null,
    ldp_sync_holddown: null,
    ldp_sync_disable: false,
    lfa: { level1_enabled: false, level1_exclude_interfaces: [], level2_enabled: false, level2_exclude_interfaces: [] },
    ti_lfa: {
      enabled: false,
      level1_enabled: false,
      level1_node_protection: false,
      level1_link_fallback: false,
      level2_enabled: false,
      level2_node_protection: false,
      level2_link_fallback: false,
    },
    remote_lfa: {
      level1_enabled: false,
      level1_max_metric: null,
      level1_tunnel_mpls_ldp: false,
      level2_enabled: false,
      level2_max_metric: null,
      level2_tunnel_mpls_ldp: false,
    },
    ...partial,
  };
}

function global(partial: Partial<IsisGlobalConfig> = {}): IsisGlobalConfig {
  return {
    net: null,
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
    ...partial,
  };
}

function sr(partial: Partial<IsisSegmentRouting> = {}): IsisSegmentRouting {
  return {
    global_block_low: null,
    global_block_high: null,
    local_block_low: null,
    local_block_high: null,
    maximum_label_depth: null,
    prefixes: [],
    srv6_locator: null,
    srv6_interface: null,
    srv6_node_msd: { max_end_d: null, max_end_pop: null, max_h_encaps: null, max_segs_left: null },
    ...partial,
  };
}

describe("interface passwords (md5 and plaintext-password are independent)", () => {
  const md5 = iface({ password_md5: MASKED_SECRET });
  const both = iface({ password_md5: MASKED_SECRET, password_plaintext: MASKED_SECRET });

  it("loads the mask; an unchanged mask sends nothing", () => {
    const form = isisInterfaceForm(md5);
    assert.equal(form.password_md5, MASKED_SECRET);
    assert.equal(form.password_plaintext, "");
    assert.deepEqual(isisInterfaceOps(md5, form, FRR), []);
    assert.equal(isisInterfaceProblem(md5, form, RANGES15, FRR), null);
  });

  it("an unchanged both-modes save emits no password op", () => {
    const form = isisInterfaceForm(both);
    assert.deepEqual([form.password_md5, form.password_plaintext], [MASKED_SECRET, MASKED_SECRET]);
    assert.deepEqual(isisInterfaceOps(both, form, FRR), []);
    assert.equal(isisInterfaceProblem(both, form, RANGES15, FRR), null);
  });

  it("clearing one stored mode deletes only that one; never because the other is set", () => {
    const form = isisInterfaceForm(both);
    assert.deepEqual(isisInterfaceOps(both, { ...form, password_plaintext: "  " }, FRR), [
      { op: "delete_interface_password_plaintext", value: "eth0" },
    ]);
    assert.deepEqual(isisInterfaceOps(both, { ...form, password_md5: "" }, FRR), [
      { op: "delete_interface_password_md5", value: "eth0" },
    ]);
    assert.deepEqual(isisInterfaceOps(both, { ...form, password_md5: "", password_plaintext: "" }, FRR), [
      { op: "delete_interface_password", value: "eth0" },
    ]);
  });

  it("clearing the only stored mode deletes the password node", () => {
    const form = isisInterfaceForm(md5);
    assert.deepEqual(isisInterfaceOps(md5, { ...form, password_md5: " " }, FRR), [
      { op: "delete_interface_password", value: "eth0" },
    ]);
  });

  it("setting the other mode keeps the stored one", () => {
    const form = isisInterfaceForm(md5);
    assert.deepEqual(isisInterfaceOps(md5, { ...form, password_plaintext: "pw" }, FRR), [
      { op: "set_interface_password_plaintext", value: "eth0,pw" },
    ]);
  });

  it("sends a secret exactly as typed, padding included", () => {
    const form = isisInterfaceForm(md5);
    assert.deepEqual(isisInterfaceOps(md5, { ...form, password_md5: " s3cret " }, FRR), [
      { op: "set_interface_password_md5", value: "eth0, s3cret " },
    ]);
  });

  it("rejects the mask typed where nothing is stored, and never sends it", () => {
    const form = { ...isisInterfaceForm(md5), password_plaintext: ` ${MASKED_SECRET} ` };
    assert.deepEqual(isisInterfaceProblem(md5, form, RANGES15, FRR), { problem: "secretIsMask", params: {}, label: "interfacePlaintextPassword" });
    assert.ok(isisInterfaceOps(md5, form, FRR).every((op) => !(op.value || "").includes(MASKED_SECRET)));
    const fresh = { ...isisInterfaceForm(null), name: "eth1", password_md5: MASKED_SECRET };
    assert.deepEqual(isisInterfaceProblem(null, fresh, RANGES15, FRR), { problem: "secretIsMask", params: {}, label: "interfaceMd5Password" });
    const around = { ...isisInterfaceForm(md5), password_md5: `${MASKED_SECRET}x` };
    assert.deepEqual(isisInterfaceProblem(md5, around, RANGES15, FRR), { problem: "secretContainsMask", params: {}, label: "interfaceMd5Password" });
  });
});

describe("area and domain password (single mode)", () => {
  it("offers a stored mode the device list lacks", () => {
    assert.deepEqual(isisPasswordModes(["plaintext-password"], MASKED_SECRET, null), ["plaintext-password", "md5"]);
    assert.deepEqual(isisPasswordModes(["md5", "plaintext-password"], null, null), ["md5", "plaintext-password"]);
  });

  it("mode switch deletes the old mode and sets the new one; secrets are not trimmed", () => {
    const g = global({ net: NET, area_password_md5: MASKED_SECRET, domain_password_plaintext: MASKED_SECRET });
    const form = isisGeneralForm(g);
    form.area_password = { mode: "plaintext-password", password: " pw " };
    form.domain_password = { mode: "md5", password: "dm" };
    assert.deepEqual(isisGeneralOps(g, form), [
      { op: "delete_area_password_md5" },
      { op: "set_area_password_plaintext", value: " pw " },
      { op: "delete_domain_password_plaintext" },
      { op: "set_domain_password_md5", value: "dm" },
    ]);
    form.area_password = { mode: "", password: "" };
    form.domain_password = { mode: "plaintext-password", password: "" };
    assert.deepEqual(isisGeneralOps(g, form), [
      { op: "delete_area_password" },
      { op: "delete_domain_password" },
    ]);
  });

  it("an unchanged mask sends nothing; the mask on a new mode and a blank new password are rejected", () => {
    const g = global({ net: NET, area_password_md5: MASKED_SECRET, domain_password_plaintext: MASKED_SECRET });
    const form = isisGeneralForm(g);
    assert.deepEqual(isisGeneralProblem(g, form, ONE_IFACE), null);
    assert.deepEqual(isisGeneralOps(g, form), []);
    const draft = isisPasswordForMode(g.area_password_md5, g.area_password_plaintext, "plaintext-password");
    assert.deepEqual(draft, { mode: "plaintext-password", password: "" });
    assert.deepEqual(isisGeneralProblem(g, { ...form, area_password: { ...draft, password: MASKED_SECRET } }, ONE_IFACE), { problem: "secretIsMask", params: {}, label: "areaPassword" });
    assert.deepEqual(isisGeneralProblem(g, { ...form, domain_password: { mode: "md5", password: " " } }, ONE_IFACE), { problem: "passwordRequired", params: {}, label: "domainPassword" });
  });
});

describe("interface diff", () => {
  it("create diffs against null and sets only filled leaves", () => {
    const form = {
      ...isisInterfaceForm(null),
      name: " eth1 ",
      circuit_type: "level-2-only",
      metric: " 10 ",
      passive: true,
      bfd: true,
      bfd_profile: "fast",
      password_md5: "k",
    };
    assert.deepEqual(isisInterfaceOps(null, form, NO_FRR), [
      { op: "set_interface", value: "eth1" },
      { op: "set_interface_circuit_type", value: "eth1,level-2-only" },
      { op: "set_interface_metric", value: "eth1,10" },
      { op: "set_interface_passive", value: "eth1" },
      { op: "set_interface_bfd", value: "eth1" },
      { op: "set_interface_bfd_profile", value: "eth1,fast" },
      { op: "set_interface_password_md5", value: "eth1,k" },
    ]);
  });

  it("the first interface carries the NET in the same batch", () => {
    const form = { ...isisInterfaceForm(null), name: "eth1" };
    assert.deepEqual(isisCreateInterfaceOps(form, NO_FRR, ` ${NET} `), [
      { op: "set_net", value: NET },
      { op: "set_interface", value: "eth1" },
    ]);
    assert.deepEqual(isisCreateInterfaceOps(form, NO_FRR, null), [{ op: "set_interface", value: "eth1" }]);
  });

  it("edit never deletes the interface; a cleared leaf deletes, a changed leaf sets", () => {
    const loaded = iface({ metric: 10, hello_interval: 3, passive: true, password_md5: MASKED_SECRET, bfd: true, bfd_profile: "p" });
    const form = { ...isisInterfaceForm(loaded), metric: "20", hello_interval: " ", passive: false, bfd_profile: "" };
    const ops = isisInterfaceOps(loaded, form, FRR);
    assert.deepEqual(ops, [
      { op: "set_interface_metric", value: "eth0,20" },
      { op: "delete_interface_hello_interval", value: "eth0" },
      { op: "delete_interface_passive", value: "eth0" },
      { op: "delete_interface_bfd_profile", value: "eth0" },
    ]);
    assert.ok(ops.every((op) => op.op !== "delete_interface"));
    assert.deepEqual(isisInterfaceOps(loaded, { ...form, bfd: false }, FRR).at(-1), {
      op: "delete_interface_bfd", value: "eth0",
    });
  });

  it("ldp-sync holddown deletes alone; clearing both deletes the node", () => {
    const loaded = iface({ ldp_sync_holddown: 50, ldp_sync_disable: true });
    const form = isisInterfaceForm(loaded);
    assert.deepEqual(isisInterfaceOps(loaded, { ...form, ldp_sync_holddown: "" }, FRR), [
      { op: "delete_interface_ldp_sync_holddown", value: "eth0" },
    ]);
    assert.deepEqual(isisInterfaceOps(loaded, { ...form, ldp_sync_disable: false }, FRR), [
      { op: "delete_interface_ldp_sync_disable", value: "eth0" },
    ]);
    assert.deepEqual(isisInterfaceOps(loaded, { ...form, ldp_sync_holddown: "", ldp_sync_disable: false }, FRR), [
      { op: "delete_interface_ldp_sync", value: "eth0" },
    ]);
  });

  it("diffs LFA exclude interfaces by value and sets a bare ti-lfa node", () => {
    const loaded = iface({
      lfa: { level1_enabled: true, level1_exclude_interfaces: ["eth1", "eth2"], level2_enabled: false, level2_exclude_interfaces: [] },
    });
    const form = isisInterfaceForm(loaded);
    form.level1 = { ...form.level1, exclude: ["eth2", " eth3 "] };
    form.tiLfa = true;
    assert.deepEqual(isisInterfaceOps(loaded, form, FRR), [
      { op: "delete_interface_lfa_level1_exclude", value: "eth0,eth1" },
      { op: "set_interface_lfa_level1_exclude", value: "eth0,eth3" },
      { op: "set_interface_ti_lfa", value: "eth0" },
    ]);
  });

  it("removing the last TI-LFA level keeps ti-lfa as a bare node", () => {
    const loaded = iface({
      ti_lfa: {
        enabled: true,
        level1_enabled: false,
        level1_node_protection: false,
        level1_link_fallback: false,
        level2_enabled: true,
        level2_node_protection: false,
        level2_link_fallback: false,
      },
    });
    const form = isisInterfaceForm(loaded);
    assert.equal(form.tiLfa, true);
    form.level2 = { ...form.level2, tiLfa: false };
    assert.deepEqual(isisInterfaceOps(loaded, form, FRR), [
      { op: "set_interface_ti_lfa", value: "eth0" },
      { op: "delete_interface_ti_lfa_level2", value: "eth0" },
    ]);
  });

  it("creating remote LFA sets the node, max-metric and the MPLS LDP tunnel", () => {
    const loaded = iface({
      lfa: { level1_enabled: true, level1_exclude_interfaces: [], level2_enabled: false, level2_exclude_interfaces: [] },
    });
    const form = isisInterfaceForm(loaded);
    form.level1 = { ...form.level1, remoteLfa: true, remoteMaxMetric: " 100 ", remoteTunnelMplsLdp: true };
    assert.deepEqual(isisInterfaceOps(loaded, form, FRR), [
      { op: "set_interface_remote_lfa_level1", value: "eth0" },
      { op: "set_interface_remote_lfa_level1_max_metric", value: "eth0,100" },
      { op: "set_interface_remote_lfa_level1_tunnel_mpls_ldp", value: "eth0" },
    ]);
    assert.equal(isisInterfaceProblem(loaded, form, RANGES15, FRR), null);
  });

  it("TI-LFA levels, protection and remote LFA leaves diff one by one", () => {
    const loaded = iface({
      lfa: { level1_enabled: false, level1_exclude_interfaces: [], level2_enabled: true, level2_exclude_interfaces: [] },
      ti_lfa: {
        enabled: true,
        level1_enabled: true,
        level1_node_protection: true,
        level1_link_fallback: true,
        level2_enabled: false,
        level2_node_protection: false,
        level2_link_fallback: false,
      },
      remote_lfa: {
        level1_enabled: false,
        level1_max_metric: null,
        level1_tunnel_mpls_ldp: false,
        level2_enabled: true,
        level2_max_metric: 100,
        level2_tunnel_mpls_ldp: true,
      },
    });
    const form = isisInterfaceForm(loaded);
    assert.deepEqual(isisInterfaceOps(loaded, form, FRR), []);
    form.level1 = { ...form.level1, linkFallback: false };
    form.level2 = { ...form.level2, remoteMaxMetric: "", remoteTunnelMplsLdp: false };
    assert.deepEqual(isisInterfaceOps(loaded, form, FRR), [
      { op: "delete_interface_ti_lfa_level1_link_fallback", value: "eth0" },
      { op: "delete_interface_remote_lfa_level2_max_metric", value: "eth0" },
      { op: "delete_interface_remote_lfa_level2_tunnel_mpls_ldp", value: "eth0" },
    ]);
    form.level1 = { ...form.level1, nodeProtection: false };
    form.level2 = { ...form.level2, remoteLfa: false };
    assert.deepEqual(isisInterfaceOps(loaded, form, FRR), [
      { op: "delete_interface_ti_lfa_level1_node_protection", value: "eth0" },
      { op: "delete_interface_remote_lfa_level2", value: "eth0" },
    ]);
    assert.deepEqual(isisInterfaceOps(loaded, { ...form, tiLfa: false }, FRR)[0], {
      op: "delete_interface_ti_lfa", value: "eth0",
    });
  });

  it("emits no fast-reroute op when the device has no interface fast-reroute", () => {
    const form = isisInterfaceForm(null);
    form.name = "eth0";
    form.level1 = { ...form.level1, lfa: true };
    form.tiLfa = true;
    assert.deepEqual(isisInterfaceOps(null, form, NO_FRR), [{ op: "set_interface", value: "eth0" }]);
  });

  it("interface checks: name, ranges, LFA vs TI-LFA, remote LFA needs LFA, exclude duplicates", () => {
    const base = { ...isisInterfaceForm(null), name: "eth0" };
    assert.deepEqual(isisInterfaceProblem(null, { ...base, name: " " }, RANGES15, FRR), { problem: "interfaceRequired", params: {} });
    assert.deepEqual(isisInterfaceProblem(null, { ...base, hello_interval: "601" }, RANGES15, FRR), { problem: "range", params: { ...RANGES15.hello_interval }, label: "helloInterval" });
    assert.deepEqual(isisInterfaceProblem(null, { ...base, metric: "16777216" }, RANGES15, FRR), { problem: "range", params: { ...RANGES15.interface_metric }, label: "metric" });
    assert.equal(isisInterfaceProblem(null, { ...base, metric: " 0 " }, RANGES15, FRR), null);
    assert.equal(isisInterfaceProblem(null, { ...base, priority: "128" }, RANGES15, FRR)?.label, "priority");
    assert.equal(isisInterfaceProblem(null, { ...base, psnp_interval: "128" }, RANGES15, FRR)?.label, "psnpInterval");
    assert.equal(isisInterfaceProblem(null, { ...base, hello_multiplier: "1" }, RANGES15, FRR)?.label, "helloMultiplier");
    assert.equal(isisInterfaceProblem(null, { ...base, ldp_sync_holddown: "10001" }, RANGES15, FRR)?.label, "ldpSyncHolddown");
    const conflict = { ...base, tiLfa: true, level1: { ...base.level1, lfa: true, tiLfa: true } };
    assert.deepEqual(isisInterfaceProblem(null, conflict, RANGES15, FRR), { problem: "lfaTiLfaConflict", params: { level: "level-1" } });
    assert.equal(isisInterfaceProblem(null, conflict, RANGES15, NO_FRR), null);
    const rlfa = { ...base, level2: { ...base.level2, remoteLfa: true } };
    assert.deepEqual(isisInterfaceProblem(null, rlfa, RANGES15, FRR), { problem: "remoteLfaNeedsLfa", params: { level: "level-2" } });
    const metric = { ...base, level2: { ...base.level2, lfa: true, remoteLfa: true, remoteMaxMetric: "0" } };
    assert.deepEqual(isisInterfaceProblem(null, metric, RANGES15, FRR), { problem: "rowRange", params: { name: "level-2", ...RANGES15.remote_lfa_max_metric }, label: "remoteLfaMaxMetric" });
    const dup = { ...base, level1: { ...base.level1, exclude: ["eth1", " eth1"] } };
    assert.deepEqual(isisInterfaceProblem(null, dup, RANGES15, FRR), { problem: "excludeDuplicate", params: { level: "level-1", name: "eth1" } });
  });

  it("the last interface cannot be deleted while IS-IS is configured", () => {
    assert.deepEqual(isisDeleteInterfaceProblem(1), { problem: "lastInterface", params: {} });
    assert.equal(isisDeleteInterfaceProblem(2), null);
  });
});

describe("global settings", () => {
  it("an unchanged form sends nothing", () => {
    const g = global({ net: NET, level: "level-2", topology: "ipv6-unicast", area_password_md5: MASKED_SECRET, ldp_sync: true });
    assert.deepEqual(isisGeneralOps(g, isisGeneralForm(g)), []);
    assert.deepEqual(isisTimersOps(g, isisTimersForm(g)), []);
    assert.deepEqual(isisSpfDelayOps(g.spf_delay_ietf, isisSpfDelayForm(g.spf_delay_ietf)), []);
  });

  it("topology is single-value: a change sets, a clear deletes with no value", () => {
    const g = global({ net: NET, topology: "ipv6-unicast" });
    assert.deepEqual(isisGeneralOps(g, { ...isisGeneralForm(g), topology: "ipv4-mgmt" }), [
      { op: "set_topology", value: "ipv4-mgmt" },
    ]);
    assert.deepEqual(isisGeneralOps(g, { ...isisGeneralForm(g), topology: "" }), [{ op: "delete_topology" }]);
  });

  it("the attached bit is offered only where the device commits it; the other flags always are", () => {
    const off = { supported: false };
    const features = { interface_fast_reroute: off, srv6: off, te_export: off, ldp_sync: off, attached_bit: off };
    const always = [
      "dynamic_hostname", "log_adjacency_changes", "purge_originator", "advertise_passive_only",
      "advertise_high_metrics", "set_overload_bit",
    ];
    const offered = (caps?: typeof features) => isisOfferedGeneralFlags(caps).map(([field]) => field as string);
    assert.deepEqual(offered(features), always);
    assert.deepEqual(offered(undefined), always);
    const on = offered({ ...features, attached_bit: { supported: true } });
    assert.deepEqual(on.filter((field) => field !== "set_attached_bit"), always);
    assert.ok(on.includes("set_attached_bit"));
  });

  it("NET is one leaf: a change sets (the set replaces it), a clear deletes with no value; flags set and delete", () => {
    const g = global({ net: NET, set_overload_bit: true });
    const form = { ...isisGeneralForm(g), net: " 49.0001.0000.0000.0002.00 ", set_overload_bit: false, set_attached_bit: true };
    assert.deepEqual(isisGeneralOps(g, form), [
      { op: "set_net", value: "49.0001.0000.0000.0002.00" },
      { op: "set_attached_bit" },
      { op: "delete_overload_bit" },
    ]);
    assert.deepEqual(isisGeneralOps(g, { ...isisGeneralForm(g), net: " " }), [{ op: "delete_net" }]);
  });

  it("NET checks: required while configured, selector byte 00", () => {
    const g = global({ net: NET });
    assert.deepEqual(isisGeneralProblem(g, { ...isisGeneralForm(g), net: "" }, ONE_IFACE), { problem: "netRequired", params: {} });
    assert.deepEqual(isisGeneralProblem(g, { ...isisGeneralForm(g), net: "49.0001.0000.0000.0001.01" }, ONE_IFACE), { problem: "netSelector", params: {} });
    assert.deepEqual(isisNetProblem("", true), { problem: "netRequired", params: {} });
    assert.equal(isisNetProblem("", false), null);
    assert.equal(isisNetProblem(` ${NET} `, true), null);
  });

  it("general settings need an interface first (verify needs one in every commit)", () => {
    const g = global();
    assert.deepEqual(isisGeneralProblem(g, { ...isisGeneralForm(g), net: NET }, { interfaceCount: 0 }), { problem: "generalNeedsInterface", params: {} });
  });

  it("a single global level is blocked while redistribute (ipv4 or ipv6) sits at the other level", () => {
    const g = global({ net: NET });
    const form = isisGeneralForm(g);
    const at = (level: string) => ({ protocol: "bgp", level, metric: null, route_map: null });
    const opts = (redistribute: ReturnType<typeof at>[]) => ({ interfaceCount: 1, redistribute });
    assert.deepEqual(isisGeneralProblem(g, { ...form, level: "level-1" }, opts([at("level-1"), at("level-2")])), { problem: "levelRedistributeConflict", params: { name: "level-1", level: "level-2" } });
    assert.deepEqual(isisGeneralProblem(g, { ...form, level: " level-2 " }, opts([at("level-1")])), { problem: "levelRedistributeConflict", params: { name: "level-2", level: "level-1" } });
    assert.equal(isisGeneralProblem(g, { ...form, level: "level-1" }, opts([at("level-1")])), null);
    assert.equal(isisGeneralProblem(g, { ...form, level: "level-1-2" }, opts([at("level-1"), at("level-2")])), null);
    assert.equal(isisGeneralProblem(g, { ...form, level: "" }, opts([at("level-1"), at("level-2")])), null);
  });

  it("timers: ranges use the capability for lsp refresh", () => {
    const g = global({ lsp_mtu: 1497 });
    const form = { ...isisTimersForm(g), lsp_mtu: " 1400 ", spf_interval: "5" };
    assert.deepEqual(isisTimersOps(g, form), [
      { op: "set_lsp_mtu", value: "1400" },
      { op: "set_spf_interval", value: "5" },
    ]);
    assert.deepEqual(isisTimersProblem({ ...form, lsp_refresh_interval: "1" }, CAPS15), { problem: "range", params: { ...LSP_REFRESH }, label: "lspRefreshInterval" });
    assert.equal(isisTimersProblem({ ...form, lsp_mtu: "127" }, CAPS15)?.label, "lspMtu");
    assert.equal(isisTimersProblem({ ...form, lsp_gen_interval: "121" }, CAPS15)?.label, "lspGenInterval");
    assert.equal(isisTimersProblem({ ...form, max_lsp_lifetime: "349" }, CAPS15)?.label, "maxLspLifetime");
    assert.equal(isisTimersProblem({ ...form, spf_interval: "121" }, CAPS15)?.label, "spfInterval");
    assert.equal(isisTimersProblem({ ...form, spf_interval: "1.5" }, CAPS15)?.label, "spfInterval");
  });

  it("LSP timer cross-checks fill unset timers with the defaults on both versions", () => {
    const form = isisTimersForm(global());
    for (const caps of [CAPS14, CAPS15]) {
      const check = (patch: Partial<IsisTimersForm>) => isisTimersProblem({ ...form, ...patch }, caps);
      assert.equal(check({}), null);
      // gen 30 (default) is not below refresh 20.
      assert.deepEqual(check({ lsp_refresh_interval: "20" }), { problem: "lspGenNotBelowRefresh", params: { max: 19 } });
      assert.deepEqual(check({ lsp_gen_interval: "60", lsp_refresh_interval: "60" }), { problem: "lspGenNotBelowRefresh", params: { max: 59 } });
      assert.equal(check({ lsp_gen_interval: "30", lsp_refresh_interval: "31" }), null);
      // lifetime 1200 (default) < refresh 1000 + 300.
      assert.deepEqual(check({ lsp_refresh_interval: "1000" }), { problem: "lspLifetimeTooShort", params: { min: 1300 } });
      assert.equal(check({ lsp_refresh_interval: "1000", max_lsp_lifetime: "1300" }), null);
      assert.equal(check({ max_lsp_lifetime: "1199" })?.problem, "lspLifetimeTooShort");
      // The lowest lifetime both labs commit.
      assert.equal(check({ lsp_refresh_interval: "50", max_lsp_lifetime: "350" }), null);
      assert.equal(check({ lsp_refresh_interval: "49", max_lsp_lifetime: "349" })?.label, "maxLspLifetime");
    }
  });

  it("ldp-sync: bare node, holddown alone, and the toggle", () => {
    const off = global();
    assert.deepEqual(isisTimersOps(off, { ...isisTimersForm(off), ldp_sync: true }), [{ op: "set_ldp_sync" }]);
    assert.deepEqual(isisTimersOps(off, { ...isisTimersForm(off), ldp_sync: true, ldp_sync_holddown: "10" }), [
      { op: "set_ldp_sync_holddown", value: "10" },
    ]);
    const withHold = global({ ldp_sync: true, ldp_sync_holddown: 10 });
    assert.equal(isisTimersForm(withHold).ldp_sync, true);
    assert.deepEqual(isisTimersOps(withHold, { ...isisTimersForm(withHold), ldp_sync_holddown: "" }), [
      { op: "delete_ldp_sync_holddown" },
    ]);
    assert.deepEqual(isisTimersOps(withHold, { ...isisTimersForm(withHold), ldp_sync_holddown: "20" }), [
      { op: "set_ldp_sync_holddown", value: "20" },
    ]);
    assert.deepEqual(isisTimersOps(withHold, { ...isisTimersForm(withHold), ldp_sync: false }), [{ op: "delete_ldp_sync" }]);
    const bare = global({ ldp_sync: true });
    assert.deepEqual(isisTimersOps(bare, { ...isisTimersForm(bare), ldp_sync: false }), [{ op: "delete_ldp_sync" }]);
    // The holddown is ignored (and not range-checked) while the toggle is off.
    const offForm = { ...isisTimersForm(off), ldp_sync_holddown: "99999" };
    assert.equal(isisTimersProblem(offForm, CAPS15), null);
    assert.deepEqual(isisTimersOps(off, offForm), []);
    assert.equal(isisTimersProblem({ ...offForm, ldp_sync: true }, CAPS15)?.label, "ldpSyncHolddown");
  });

  it("spf-delay-ietf: all five or none", () => {
    const empty = global().spf_delay_ietf;
    const all = { init_delay: "10", short_delay: "20", long_delay: "30", holddown: "40", time_to_learn: "50" };
    assert.deepEqual(isisSpfDelayOps(empty, all).map((op) => op.op), [
      "set_spf_delay_ietf_init_delay",
      "set_spf_delay_ietf_short_delay",
      "set_spf_delay_ietf_long_delay",
      "set_spf_delay_ietf_holddown",
      "set_spf_delay_ietf_time_to_learn",
    ]);
    assert.deepEqual(isisSpfDelayProblem({ ...all, holddown: " " }, RANGES15), { problem: "spfDelayAllOrNone", params: {} });
    assert.deepEqual(isisSpfDelayProblem({ ...all, holddown: "60001" }, RANGES15), { problem: "range", params: { ...RANGES15.spf_delay }, label: "holddown" });
    const stored = { init_delay: 10, short_delay: 20, long_delay: 30, holddown: 40, time_to_learn: 50 };
    const cleared = { init_delay: "", short_delay: "", long_delay: "", holddown: "", time_to_learn: "" };
    assert.equal(isisSpfDelayProblem(cleared, RANGES15), null);
    assert.deepEqual(isisSpfDelayOps(stored, cleared), [{ op: "delete_spf_delay_ietf" }]);
    assert.deepEqual(isisSpfDelayOps(stored, { ...all, init_delay: "11" }), [
      { op: "set_spf_delay_ietf_init_delay", value: "11" },
    ]);
  });
});

describe("segment routing", () => {
  const blocks = sr({ global_block_low: 16000, global_block_high: 23999, local_block_low: 15000, local_block_high: 15999 });

  it("creates blocks and a prefix SID from an empty tree", () => {
    const form = {
      ...isisSegmentRoutingForm(sr()),
      global_block_low: "16000",
      global_block_high: "23999",
      local_block_low: "15000",
      local_block_high: "15999",
      prefixes: [{ prefix: "10.0.0.1/32", kind: "index" as const, value: "1", explicit_null: true, no_php: false }],
    };
    assert.equal(isisSegmentRoutingProblem(form, RANGES15, NO_SRV6), null);
    assert.deepEqual(isisSegmentRoutingOps(sr(), form, NO_SRV6), [
      { op: "set_sr_global_block_low", value: "16000" },
      { op: "set_sr_global_block_high", value: "23999" },
      { op: "set_sr_local_block_low", value: "15000" },
      { op: "set_sr_local_block_high", value: "15999" },
      { op: "set_sr_prefix_index", value: "10.0.0.1/32,1" },
      { op: "set_sr_prefix_index_explicit_null", value: "10.0.0.1/32" },
    ]);
  });

  it("clearing both fields of a block deletes the block; label depth uses the max_label_depth op", () => {
    const form = { ...isisSegmentRoutingForm(blocks), local_block_low: "", local_block_high: " ", maximum_label_depth: "8" };
    assert.deepEqual(isisSegmentRoutingOps(blocks, form, NO_SRV6), [
      { op: "delete_sr_local_block" },
      { op: "set_sr_max_label_depth", value: "8" },
    ]);
    const loaded = sr({ maximum_label_depth: 8 });
    assert.deepEqual(isisSegmentRoutingOps(loaded, { ...isisSegmentRoutingForm(loaded), maximum_label_depth: "" }, NO_SRV6), [
      { op: "delete_sr_max_label_depth" },
    ]);
    assert.deepEqual(isisSegmentRoutingOps(blocks, { ...isisSegmentRoutingForm(blocks), global_block_high: "24999" }, NO_SRV6), [
      { op: "set_sr_global_block_high", value: "24999" },
    ]);
  });

  it("switching index to absolute deletes the old kind and sets the new one in one batch", () => {
    const loaded = sr({
      ...blocks,
      prefixes: [{
        prefix: "10.0.0.1/32", index_value: 5, index_explicit_null: true, index_no_php: false,
        absolute_value: null, absolute_explicit_null: false, absolute_no_php: false,
      }],
    });
    const form = isisSegmentRoutingForm(loaded);
    assert.deepEqual(isisSegmentRoutingOps(loaded, form, NO_SRV6), []);
    form.prefixes = [{ prefix: "10.0.0.1/32", kind: "absolute", value: "16005", explicit_null: false, no_php: true }];
    assert.deepEqual(isisSegmentRoutingOps(loaded, form, NO_SRV6), [
      { op: "delete_sr_prefix_index", value: "10.0.0.1/32" },
      { op: "set_sr_prefix_absolute", value: "10.0.0.1/32,16005" },
      { op: "set_sr_prefix_absolute_no_php", value: "10.0.0.1/32" },
    ]);
    form.prefixes = [{ prefix: "10.0.0.1/32", kind: "index", value: "6", explicit_null: false, no_php: true }];
    assert.deepEqual(isisSegmentRoutingOps(loaded, form, NO_SRV6), [
      { op: "set_sr_prefix_index", value: "10.0.0.1/32,6" },
      { op: "delete_sr_prefix_index_explicit_null", value: "10.0.0.1/32" },
      { op: "set_sr_prefix_index_no_php", value: "10.0.0.1/32" },
    ]);
    form.prefixes = [];
    assert.deepEqual(isisSegmentRoutingOps(loaded, form, NO_SRV6), [{ op: "delete_sr_prefix", value: "10.0.0.1/32" }]);
  });

  it("SRv6 locator, interface and node MSD diff; clearing all deletes srv6", () => {
    const loaded = sr({ srv6_locator: "LOC1", srv6_interface: "sr0", srv6_node_msd: { max_end_d: 4, max_end_pop: null, max_h_encaps: null, max_segs_left: null } });
    const form = isisSegmentRoutingForm(loaded);
    assert.deepEqual(isisSegmentRoutingOps(loaded, form, SRV6), []);
    form.srv6_locator = "LOC2";
    form.srv6_interface = "";
    form.srv6_node_msd = { ...form.srv6_node_msd, "max-end-d": "", "max-segs-left": "3" };
    assert.deepEqual(isisSegmentRoutingOps(loaded, form, SRV6), [
      { op: "set_sr_srv6_locator", value: "LOC2" },
      { op: "delete_sr_srv6_interface" },
      { op: "delete_sr_srv6_node_msd", value: "max-end-d" },
      { op: "set_sr_srv6_node_msd", value: "max-segs-left,3" },
    ]);
    const none = { ...form, srv6_locator: "", srv6_interface: "", srv6_node_msd: {} };
    assert.deepEqual(isisSegmentRoutingOps(loaded, none, SRV6), [{ op: "delete_sr_srv6" }]);
    assert.deepEqual(isisSegmentRoutingOps(loaded, none, NO_SRV6), []);
    assert.deepEqual(isisSegmentRoutingOps(sr(), { ...isisSegmentRoutingForm(sr()), srv6_locator: "L", srv6_interface: "sr0" }, SRV6), [
      { op: "set_sr_srv6_locator", value: "L" },
      { op: "set_sr_srv6_interface", value: "sr0" },
    ]);
  });

  it("SRv6 needs its interface whenever a locator or node-msd is set", () => {
    const empty = isisSegmentRoutingForm(sr());
    assert.deepEqual(isisSegmentRoutingProblem({ ...empty, srv6_locator: "L" }, RANGES15, SRV6), { problem: "srv6InterfaceRequired", params: {} });
    assert.deepEqual(
      isisSegmentRoutingProblem({ ...empty, srv6_node_msd: { ...empty.srv6_node_msd, "max-end-d": "4" } }, RANGES15, SRV6),
      { problem: "srv6InterfaceRequired", params: {} },
    );
    assert.equal(isisSegmentRoutingProblem({ ...empty, srv6_locator: "L", srv6_interface: "sr0" }, RANGES15, SRV6), null);
    assert.equal(isisSegmentRoutingProblem({ ...empty, srv6_locator: "L" }, RANGES15, NO_SRV6), null);
  });

  it("prefix SID prefix must be an IPv4 or IPv6 prefix with no host bits (lab ipv4-prefix / ipv6-prefix)", () => {
    const withPrefix = (prefix: string) => ({
      ...isisSegmentRoutingForm(sr()),
      prefixes: [{ ...emptyIsisSrPrefix(), prefix, value: "1" }],
    });
    for (const ok of ["10.0.0.1/32", "0.0.0.0/0", "2001:db8::1/128", "::/0", "fe80::/64"]) {
      assert.equal(isisSegmentRoutingProblem(withPrefix(ok), RANGES15, NO_SRV6), null, ok);
    }
    for (const bad of [
      "10.0.0.1/24", "fe80::1:2:3:4/64", "::ffff:10.0.0.1/128", "10.0.0.256/32", "10.0.0.1/33",
      "2001:db8::1/129", "2001:db8:::1/64", "1:2:3:4:5:6:7:8:9/64", "abc/8",
    ]) {
      assert.deepEqual(isisSegmentRoutingProblem(withPrefix(bad), RANGES15, NO_SRV6), { problem: "srPrefixInvalid", params: { name: bad } }, bad);
    }
    const twice = {
      ...isisSegmentRoutingForm(sr()),
      prefixes: [
        { ...emptyIsisSrPrefix(), prefix: "2001:db8::/32", value: "1" },
        { ...emptyIsisSrPrefix(), prefix: "2001:DB8:0::/32", value: "2" },
      ],
    };
    assert.deepEqual(isisSegmentRoutingProblem(twice, RANGES15, NO_SRV6), { problem: "srPrefixDuplicate", params: { name: "2001:DB8:0::/32" } });
    const form = { ...isisSegmentRoutingForm(sr()), prefixes: [{ ...emptyIsisSrPrefix(), prefix: "10.0.0.1", value: "1" }] };
    assert.deepEqual(isisSegmentRoutingProblem(form, RANGES15, NO_SRV6), { problem: "srPrefixInvalid", params: { name: "10.0.0.1" } });
  });

  it("checks blocks, prefix SIDs and node MSD the lab rejects", () => {
    const form = { ...isisSegmentRoutingForm(blocks), srv6_interface: "sr0" };
    assert.equal(isisSegmentRoutingProblem(form, RANGES15, SRV6), null);
    assert.deepEqual(isisSegmentRoutingProblem({ ...form, global_block_high: "" }, RANGES15, SRV6), { problem: "srBlockPair", params: {}, label: "globalBlock" });
    assert.deepEqual(isisSegmentRoutingProblem({ ...form, local_block_low: "16000", local_block_high: "16000" }, RANGES15, SRV6), { problem: "srBlockOrder", params: {}, label: "localBlock" });
    assert.deepEqual(isisSegmentRoutingProblem({ ...form, global_block_low: "", global_block_high: "" }, RANGES15, SRV6), { problem: "srLocalNeedsGlobal", params: {} });
    assert.deepEqual(isisSegmentRoutingProblem({ ...form, local_block_low: "23000", local_block_high: "25000" }, RANGES15, SRV6), { problem: "srBlockOverlap", params: {} });
    assert.equal(isisSegmentRoutingProblem({ ...form, global_block_low: "15" }, RANGES15, SRV6)?.problem, "range");
    assert.equal(isisSegmentRoutingProblem({ ...form, maximum_label_depth: "17" }, RANGES15, SRV6)?.label, "maximumLabelDepth");

    const row = { ...emptyIsisSrPrefix(), prefix: "10.0.0.1/32", value: "1" };
    assert.deepEqual(isisSegmentRoutingProblem({ ...form, prefixes: [{ ...row, prefix: " " }] }, RANGES15, SRV6), { problem: "srPrefixRequired", params: {} });
    assert.deepEqual(isisSegmentRoutingProblem({ ...form, prefixes: [row, { ...row, prefix: " 10.0.0.1/32 " }] }, RANGES15, SRV6), { problem: "srPrefixDuplicate", params: { name: "10.0.0.1/32" } });
    assert.deepEqual(isisSegmentRoutingProblem({ ...form, prefixes: [{ ...row, value: "" }] }, RANGES15, SRV6), { problem: "srPrefixValueRequired", params: { name: "10.0.0.1/32" } });
    assert.deepEqual(isisSegmentRoutingProblem({ ...form, prefixes: [{ ...row, value: "7999" }] }, RANGES15, SRV6), null);
    assert.deepEqual(isisSegmentRoutingProblem({ ...form, prefixes: [{ ...row, value: "8000" }] }, RANGES15, SRV6), { problem: "srPrefixIndexTooLarge", params: { name: "10.0.0.1/32", max: 7999 } });
    const noBlocks = isisSegmentRoutingForm(sr());
    assert.deepEqual(isisSegmentRoutingProblem({ ...noBlocks, prefixes: [{ ...row, value: "65536" }] }, RANGES15, SRV6), { problem: "rowRange", params: { name: "10.0.0.1/32", ...RANGES15.sr_prefix_index }, label: "prefixIndex" });
    assert.equal(isisSegmentRoutingProblem({ ...form, prefixes: [{ ...row, kind: "absolute", value: "15" }] }, RANGES15, SRV6)?.label, "prefixAbsolute");
    assert.deepEqual(isisSegmentRoutingProblem({ ...form, prefixes: [{ ...row, explicit_null: true, no_php: true }] }, RANGES15, SRV6), { problem: "srPrefixFlags", params: { name: "10.0.0.1/32" } });
    assert.deepEqual(
      isisSegmentRoutingProblem({ ...form, srv6_node_msd: { ...form.srv6_node_msd, "max-end-pop": "256" } }, RANGES15, SRV6),
      { problem: "rowRange", params: { name: "max-end-pop", min: 0, max: 255 }, label: "nodeMsd" },
    );
  });
});

describe("traffic engineering", () => {
  it("address commits without enable; clearing everything deletes traffic-engineering", () => {
    const off = { enabled: false, address: null, export: false };
    assert.deepEqual(isisTeOps(off, { enabled: false, address: " 10.0.0.1 ", export: false }, { teExport: true }), [
      { op: "set_te_address", value: "10.0.0.1" },
    ]);
    const on = { enabled: true, address: "10.0.0.1", export: true };
    assert.deepEqual(isisTeOps(on, { ...isisTeForm(on), enabled: false }, { teExport: true }), [{ op: "delete_te_enable" }]);
    assert.deepEqual(isisTeOps(on, { ...isisTeForm(on), export: false }, { teExport: true }), [{ op: "delete_te_export" }]);
    assert.deepEqual(isisTeOps(on, { enabled: false, address: "", export: false }, { teExport: true }), [{ op: "delete_te" }]);
    assert.deepEqual(isisTeOps(off, { enabled: true, address: "", export: true }, { teExport: true }), [
      { op: "set_te_enable" },
      { op: "set_te_export" },
    ]);
    assert.deepEqual(isisTeOps(off, { enabled: true, address: "", export: true }, { teExport: false }), [{ op: "set_te_enable" }]);
    assert.deepEqual(isisTeOps(on, { ...isisTeForm(on), address: "10.0.0.2" }, { teExport: true }), [
      { op: "set_te_address", value: "10.0.0.2" },
    ]);
    assert.deepEqual(isisTeProblem({ enabled: true, address: "10.0.0", export: false }), { problem: "teAddressInvalid", params: {} });
    assert.equal(isisTeProblem({ enabled: true, address: "", export: false }), null);
  });
});

describe("redistribute and default-information", () => {
  it("metric and route-map carry three values; deletes carry protocol,level", () => {
    assert.deepEqual(isisRedistributeOps("ipv4", null, { protocol: "bgp", level: "level-1", metric: " 10 ", route_map: "RM" }), [
      { op: "set_redistribute_ipv4", value: "bgp,level-1" },
      { op: "set_redistribute_ipv4_metric", value: "bgp,level-1,10" },
      { op: "set_redistribute_ipv4_route_map", value: "bgp,level-1,RM" },
    ]);
    const stored = { protocol: "ospf6", level: "level-2", metric: 10, route_map: "RM" };
    assert.deepEqual(isisRedistributeOps("ipv6", stored, isisRedistributeForm(stored)), []);
    assert.deepEqual(isisRedistributeOps("ipv6", stored, { ...isisRedistributeForm(stored), metric: "", route_map: "" }), [
      { op: "delete_redistribute_ipv6_metric", value: "ospf6,level-2" },
      { op: "delete_redistribute_ipv6_route_map", value: "ospf6,level-2" },
    ]);
    assert.deepEqual(isisDeleteRedistributeOps("ipv6", [stored, { ...stored, level: "level-1" }], stored), [
      { op: "delete_redistribute_ipv6", value: "ospf6,level-2" },
    ]);
    // The protocol's last level deletes the protocol node (verify rejects it empty).
    assert.deepEqual(isisDeleteRedistributeOps("ipv6", [stored, { ...stored, protocol: "static" }], stored), [
      { op: "delete_redistribute_ipv6_protocol", value: "ospf6" },
    ]);
  });

  it("redistribute checks, including the global level", () => {
    const form = { protocol: "bgp", level: "level-1", metric: "", route_map: "" };
    const existing = [{ protocol: "bgp", level: "level-1", metric: null, route_map: null }];
    assert.deepEqual(isisRedistributeProblem(null, { ...form, protocol: "" }, RANGES15, [], null), { problem: "protocolRequired", params: {} });
    assert.deepEqual(isisRedistributeProblem(null, { ...form, level: "" }, RANGES15, [], null), { problem: "levelRequired", params: {} });
    assert.deepEqual(isisRedistributeProblem(null, form, RANGES15, existing, null), { problem: "redistributeDuplicate", params: { name: "bgp", level: "level-1" } });
    assert.equal(isisRedistributeProblem(existing[0], form, RANGES15, existing, null), null);
    assert.equal(isisRedistributeProblem(null, { ...form, metric: "16777216" }, RANGES15, [], null)?.problem, "range");
    assert.deepEqual(isisRedistributeProblem(null, form, RANGES15, [], "level-2"), { problem: "redistributeLevelMismatch", params: { name: "level-2", level: "level-1" } });
    assert.deepEqual(isisRedistributeProblem(null, { ...form, level: "level-2" }, RANGES15, [], "level-1"), { problem: "redistributeLevelMismatch", params: { name: "level-1", level: "level-2" } });
    assert.equal(isisRedistributeProblem(null, form, RANGES15, [], "level-1"), null);
    assert.equal(isisRedistributeProblem(null, form, RANGES15, [], "level-1-2"), null);
  });

  it("Add offers only combinations that are not configured yet", () => {
    const existing = [
      { protocol: "bgp", level: "level-1", metric: null, route_map: null },
      { protocol: "bgp", level: "level-2", metric: null, route_map: null },
      { protocol: "ospf", level: "level-2", metric: null, route_map: null },
    ];
    assert.deepEqual(isisRedistributeFreeProtocols(existing, ["bgp", "ospf", "static"]), ["ospf", "static"]);
    assert.deepEqual(isisRedistributeFreeLevels(existing, "ospf"), ["level-1"]);
    assert.deepEqual(isisRedistributeFreeLevels(existing, "static"), ["level-1", "level-2"]);
    assert.deepEqual(isisDefaultInfoFreeLevels([{ level: "level-2", always: false, metric: null, route_map: null }]), ["level-1"]);
  });

  it("a single global level leaves only that level, and hides protocols with none left", () => {
    const existing = [{ protocol: "ospf", level: "level-2", metric: null, route_map: null }];
    assert.deepEqual(isisRedistributeFreeLevels([], "bgp", "level-1"), ["level-1"]);
    assert.deepEqual(isisRedistributeFreeLevels([], "bgp", "level-1-2"), ["level-1", "level-2"]);
    assert.deepEqual(isisRedistributeFreeLevels(existing, "ospf", "level-2"), []);
    assert.deepEqual(isisRedistributeFreeProtocols(existing, ["bgp", "ospf"], "level-2"), ["bgp"]);
    assert.deepEqual(isisRedistributeFreeProtocols(existing, ["bgp", "ospf"], "level-1"), ["bgp", "ospf"]);
    assert.deepEqual(isisRedistributeFreeProtocols(existing, ["bgp", "ospf"], null), ["bgp", "ospf"]);
  });

  it("default-information edits always, metric and route-map", () => {
    const stored = { level: "level-2", always: true, metric: 5, route_map: null };
    assert.deepEqual(isisDefaultInfoOps("ipv4", stored, isisDefaultInfoForm(stored)), []);
    assert.deepEqual(isisDefaultInfoOps("ipv4", stored, { ...isisDefaultInfoForm(stored), always: false, metric: "", route_map: "RM" }), [
      { op: "delete_default_info_ipv4_always", value: "level-2" },
      { op: "delete_default_info_ipv4_metric", value: "level-2" },
      { op: "set_default_info_ipv4_route_map", value: "level-2,RM" },
    ]);
    assert.deepEqual(isisDefaultInfoOps("ipv6", null, { level: "level-1", always: true, metric: "3", route_map: "" }), [
      { op: "set_default_info_ipv6", value: "level-1" },
      { op: "set_default_info_ipv6_always", value: "level-1" },
      { op: "set_default_info_ipv6_metric", value: "level-1,3" },
    ]);
    assert.deepEqual(isisDeleteDefaultInfoOps("ipv6", [stored, { ...stored, level: "level-1" }], stored), [
      { op: "delete_default_info_ipv6", value: "level-2" },
    ]);
    assert.deepEqual(isisDeleteDefaultInfoOps("ipv6", [stored], stored), [{ op: "delete_default_info_ipv6_family" }]);
    assert.deepEqual(isisDefaultInfoProblem("ipv4", null, isisDefaultInfoForm(stored), RANGES15, [stored]), { problem: "defaultInfoDuplicate", params: { name: "ipv4", level: "level-2" } });
    assert.deepEqual(isisDefaultInfoProblem("ipv4", null, isisDefaultInfoForm(null), RANGES15, []), { problem: "levelRequired", params: {} });
    assert.equal(isisDefaultInfoProblem("ipv4", stored, { ...isisDefaultInfoForm(stored), metric: "-1" }, RANGES15, [stored])?.problem, "range");
  });
});

describe("global fast-reroute and deletes", () => {
  it("load-sharing: per level and the bare all-levels node", () => {
    const none = { lfa_load_sharing_disable_level1: false, lfa_load_sharing_disable_level2: false };
    const both = { lfa_load_sharing_disable_level1: true, lfa_load_sharing_disable_level2: true };
    assert.deepEqual(isisLoadSharingOps(none, "level-1", true), [{ op: "set_frr_lfa_load_sharing_disable_level1" }]);
    // Another level stays set: delete only this level.
    assert.deepEqual(isisLoadSharingOps(both, "level-2", false), [{ op: "delete_frr_lfa_load_sharing_disable_level2" }]);
    // The last level: a bare `disable` would stay and disable every level, so delete the node.
    assert.deepEqual(isisLoadSharingOps({ ...none, lfa_load_sharing_disable_level2: true }, "level-2", false), [
      { op: "delete_frr_lfa_load_sharing_disable" },
    ]);
    assert.deepEqual(isisLoadSharingOps(none, null, true), [{ op: "set_frr_lfa_load_sharing_disable" }]);
    assert.deepEqual(isisLoadSharingOps(none, null, false), [{ op: "delete_frr_lfa_load_sharing_disable" }]);
  });

  it("priority-limit, tiebreaker and remote prefix-list set and delete", () => {
    assert.deepEqual(isisPriorityLimitOps("set", "high", "level-1"), [{ op: "set_frr_lfa_priority_limit", value: "high,level-1" }]);
    assert.deepEqual(isisPriorityLimitOps("delete", "high", "level-1"), [
      { op: "delete_frr_lfa_priority_limit", value: "high,level-1" },
    ]);
    assert.deepEqual(isisTiebreakerOps("delete", "downstream", " 2 ", "level-2"), [
      { op: "delete_frr_lfa_tiebreaker_index", value: "downstream,2,level-2" },
    ]);
    assert.deepEqual(isisRemotePrefixListOps("set", "PL", "level-1"), [{ op: "set_frr_lfa_remote_prefix_list", value: "PL,level-1" }]);
    assert.deepEqual(isisRemotePrefixListOps("delete", "PL", "level-2"), [
      { op: "delete_frr_lfa_remote_prefix_list", value: "PL,level-2" },
    ]);
    assert.deepEqual(isisRemotePrefixListOps("set", "PL", null), [{ op: "set_frr_lfa_remote_prefix_list_all_levels", value: "PL" }]);
    assert.deepEqual(isisRemotePrefixListOps("delete", "PL", null), [
      { op: "delete_frr_lfa_remote_prefix_list_all_levels", value: "PL" },
    ]);
    assert.deepEqual(isisDeleteIsisOps(), [{ op: "delete_isis" }]);
    assert.deepEqual(isisDeleteInterfaceOps(" eth0 "), [{ op: "delete_interface", value: "eth0" }]);
  });

  it("tiebreaker: one TYPE per index across levels; same type on another level is fine", () => {
    const existing = [{ tb_type: "downstream", index: "1", level: "level-1" }];
    assert.deepEqual(isisTiebreakerProblem(existing, "node-protecting", "1", "level-1", RANGES15), { problem: "tiebreakerIndexTaken", params: { name: "1" } });
    assert.deepEqual(isisTiebreakerProblem(existing, "node-protecting", "1", "level-2", RANGES15), { problem: "tiebreakerIndexTaken", params: { name: "1" } });
    assert.equal(isisTiebreakerProblem(existing, "downstream", "1", "level-2", RANGES15), null);
    assert.deepEqual(isisTiebreakerProblem(existing, "downstream", " 1 ", "level-1", RANGES15), { problem: "tiebreakerDuplicate", params: { name: "1" } });
    assert.equal(isisTiebreakerProblem(existing, "downstream", "2", "level-1", RANGES15), null);
    assert.equal(isisTiebreakerProblem(existing, "node-protecting", "2", "level-1", RANGES15), null);
    // A bare leftover index (null level) still holds its index in verify.
    const bare = [{ tb_type: "downstream", index: "3", level: null }];
    assert.deepEqual(isisTiebreakerProblem(bare, "node-protecting", "3", "level-1", RANGES15), { problem: "tiebreakerIndexTaken", params: { name: "3" } });
    assert.equal(isisTiebreakerProblem(bare, "downstream", "3", "level-1", RANGES15), null);
    assert.deepEqual(isisTiebreakerProblem(existing, "downstream", "256", "level-1", RANGES15), { problem: "range", params: { ...RANGES15.tiebreaker_index }, label: "tiebreakerIndex" });
    assert.equal(isisTiebreakerProblem(existing, "downstream", "", "level-1", RANGES15)?.problem, "range");
  });

  it("priority-limit: one per level; a bare leftover holds no level", () => {
    const existing = [{ priority: "high", level: "level-1" }];
    assert.deepEqual(isisPriorityLimitFreeLevels(existing), ["level-2"]);
    assert.deepEqual(isisPriorityLimitFreeLevels([]), ["level-1", "level-2"]);
    assert.deepEqual(isisPriorityLimitFreeLevels([{ priority: "high", level: null }]), ["level-1", "level-2"]);
    assert.deepEqual(isisPriorityLimitProblem(existing, "level-1"), { problem: "priorityLimitLevelTaken", params: { level: "level-1" } });
    assert.equal(isisPriorityLimitProblem(existing, "level-2"), null);
  });

  it("remote prefix-list: one name; its levels, or all levels, never both", () => {
    const perLevel = [{ prefix_list: "PL", level: "level-1" }];
    const bare = [{ prefix_list: "PL", level: null }];
    assert.deepEqual(isisRemotePrefixListProblem(bare, "OTHER", "level-1"), { problem: "remotePrefixListExists", params: { name: "PL" } });
    assert.deepEqual(isisRemotePrefixListProblem(perLevel, "OTHER", "level-2"), { problem: "remotePrefixListExists", params: { name: "PL" } });
    assert.equal(isisRemotePrefixListProblem(perLevel, "PL", "level-2"), null);
    assert.deepEqual(isisRemotePrefixListProblem(perLevel, "PL", "level-1"), { problem: "remotePrefixListLevelTaken", params: { name: "PL" } });
    assert.deepEqual(isisRemotePrefixListProblem(perLevel, "PL", null), { problem: "remotePrefixListLevelTaken", params: { name: "PL" } });
    assert.deepEqual(isisRemotePrefixListProblem(bare, "PL", "level-1"), { problem: "remotePrefixListLevelTaken", params: { name: "PL" } });
    assert.deepEqual(isisRemotePrefixListProblem([], " ", null), { problem: "prefixListRequired", params: {} });
    assert.equal(isisRemotePrefixListProblem([], "PL", null), null);
    assert.equal(isisRemotePrefixListProblem([], "PL", "level-2"), null);
    assert.deepEqual(isisRemotePrefixListFreeLevels([]), [null, "level-1", "level-2"]);
    assert.deepEqual(isisRemotePrefixListFreeLevels(perLevel), ["level-2"]);
    assert.deepEqual(isisRemotePrefixListFreeLevels(bare), []);
  });

  it("removing the last level (or a bare chip) deletes the parent node", () => {
    const pl = [{ priority: "high", level: "level-1" }, { priority: "high", level: "level-2" }];
    assert.deepEqual(isisPriorityLimitRemoveOps(pl, pl[0]), [{ op: "delete_frr_lfa_priority_limit", value: "high,level-1" }]);
    assert.deepEqual(isisPriorityLimitRemoveOps([pl[1]], pl[1]), [
      { op: "delete_frr_lfa_priority_limit_all_levels", value: "high" },
    ]);
    // A different priority on the other level does not keep this parent alive.
    const mixed = [{ priority: "high", level: "level-1" }, { priority: "medium", level: "level-2" }];
    assert.deepEqual(isisPriorityLimitRemoveOps(mixed, mixed[0]), [
      { op: "delete_frr_lfa_priority_limit_all_levels", value: "high" },
    ]);
    const plBare = { priority: "high", level: null };
    assert.deepEqual(isisPriorityLimitRemoveOps([plBare], plBare), [
      { op: "delete_frr_lfa_priority_limit_all_levels", value: "high" },
    ]);

    const tb = [
      { tb_type: "downstream", index: "1", level: "level-1" },
      { tb_type: "downstream", index: "1", level: "level-2" },
      { tb_type: "downstream", index: "2", level: "level-1" },
    ];
    assert.deepEqual(isisTiebreakerRemoveOps(tb, tb[0]), [
      { op: "delete_frr_lfa_tiebreaker_index", value: "downstream,1,level-1" },
    ]);
    assert.deepEqual(isisTiebreakerRemoveOps(tb, tb[2]), [
      { op: "delete_frr_lfa_tiebreaker_index_all_levels", value: "downstream,2" },
    ]);
    const tbBare = { tb_type: "downstream", index: "3", level: null };
    assert.deepEqual(isisTiebreakerRemoveOps([...tb, tbBare], tbBare), [
      { op: "delete_frr_lfa_tiebreaker_index_all_levels", value: "downstream,3" },
    ]);

    const rpl = [{ prefix_list: "PL", level: "level-1" }, { prefix_list: "PL", level: "level-2" }];
    assert.deepEqual(isisRemotePrefixListRemoveOps(rpl, rpl[1]), [
      { op: "delete_frr_lfa_remote_prefix_list", value: "PL,level-2" },
    ]);
    assert.deepEqual(isisRemotePrefixListRemoveOps([rpl[0]], rpl[0]), [
      { op: "delete_frr_lfa_remote_prefix_list_all_levels", value: "PL" },
    ]);
    const rplBare = { prefix_list: "PL", level: null };
    assert.deepEqual(isisRemotePrefixListRemoveOps([rplBare], rplBare), [
      { op: "delete_frr_lfa_remote_prefix_list_all_levels", value: "PL" },
    ]);
  });

  it("every save but Add Interface is blocked until IS-IS has an interface", () => {
    assert.deepEqual(isisSetupProblem(0), { problem: "generalNeedsInterface", params: {} });
    assert.equal(isisSetupProblem(1), null);
  });
});

describe("service", () => {
  function stub() {
    const sent: BatchOperation[][] = [];
    const service = Object.create(isisService) as typeof isisService;
    service.batchConfigure = async (ops: BatchOperation[]) => {
      sent.push(ops);
      return { success: true };
    };
    return { service, sent };
  }

  it("updateInterface sends the masked diff only", async () => {
    const { service, sent } = stub();
    const loaded = iface({ password_md5: MASKED_SECRET, password_plaintext: MASKED_SECRET, metric: 10 });
    await service.updateInterface(loaded, { ...isisInterfaceForm(loaded), metric: "5" }, FRR);
    assert.deepEqual(sent, [[{ op: "set_interface_metric", value: "eth0,5" }]]);
  });

  it("createInterface sends the NET with the first interface in one batch", async () => {
    const { service, sent } = stub();
    await service.createInterface({ ...isisInterfaceForm(null), name: "eth0" }, NO_FRR, NET);
    assert.deepEqual(sent, [[{ op: "set_net", value: NET }, { op: "set_interface", value: "eth0" }]]);
  });

  it("saveRedistribute sends the three-value ops", async () => {
    const { service, sent } = stub();
    const stored = { protocol: "bgp", level: "level-1", metric: 10, route_map: null };
    await service.saveRedistribute("ipv4", stored, { ...isisRedistributeForm(stored), metric: "20" });
    assert.deepEqual(sent, [[{ op: "set_redistribute_ipv4_metric", value: "bgp,level-1,20" }]]);
  });

  it("FRR page controls send the bare all-levels and parent ops", async () => {
    const { service, sent } = stub();
    await service.setFrrLoadSharingDisable(
      { lfa_load_sharing_disable: false, lfa_load_sharing_disable_level1: false, lfa_load_sharing_disable_level2: false,
        lfa_priority_limit: [], lfa_tiebreaker: [], lfa_remote_prefix_list: [] },
      null,
      true,
    );
    const rpl = { prefix_list: "PL", level: null };
    await service.removeFrrRemotePrefixList([rpl], rpl);
    const tb = { tb_type: "downstream", index: "1", level: "level-1" };
    await service.removeFrrTiebreaker([tb], tb);
    const pl = { priority: "high", level: "level-2" };
    await service.removeFrrPriorityLimit([pl], pl);
    assert.deepEqual(sent, [
      [{ op: "set_frr_lfa_load_sharing_disable" }],
      [{ op: "delete_frr_lfa_remote_prefix_list_all_levels", value: "PL" }],
      [{ op: "delete_frr_lfa_tiebreaker_index_all_levels", value: "downstream,1" }],
      [{ op: "delete_frr_lfa_priority_limit_all_levels", value: "high" }],
    ]);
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
      const g = global({ net: NET, area_password_md5: MASKED_SECRET });
      assert.deepEqual(await isisService.updateGeneral(g, isisGeneralForm(g)), { success: true, data: null });
      assert.equal(posts.length, 0);
      // The device error rides under details.detail, where caughtMessage reads it.
      await assert.rejects(isisService.deleteIsis(), {
        message: "Commit failed",
        details: { detail: "Commit failed" },
      });
      assert.deepEqual(posts, [["/vyos/isis/batch", { operations: [{ op: "delete_isis" }] }]]);
      apiClient.post = (async () => ({ success: false })) as typeof apiClient.post;
      await assert.rejects(isisService.deleteIsis(), (err: unknown) => (err as { message: string }).message === "");
    } finally {
      apiClient.post = original;
    }
  });
});

describe("shared range check", () => {
  const NOT_WHOLE = ["64e", "1e3", "2.5", "-1", "50abc", "+5", "-5", "1e2", "1.5", "5 5", "0x10", "12345678901"];
  const base = { ...isisInterfaceForm(null), name: "eth0" };
  const hello = (value: string) => isisInterfaceProblem(null, { ...base, hello_interval: value }, RANGES15, NO_FRR);
  const metric = (value: string) => isisInterfaceProblem(null, { ...base, metric: value }, RANGES15, NO_FRR);

  it("takes a blank and both edges of the range", () => {
    for (const ok of ["", "   ", "1", "600", " 5 ", "007"]) assert.equal(hello(ok), null, ok);
    for (const ok of ["", "0", "16777215", "0016777215"]) assert.equal(metric(ok), null, ok);
  });

  it("refuses a value outside the range or not a plain whole number, with the same problem", () => {
    for (const bad of ["0", "601", ...NOT_WHOLE]) {
      assert.deepEqual(hello(bad), { problem: "range", params: { min: 1, max: 600 }, label: "helloInterval" }, bad);
    }
    for (const bad of ["16777216", ...NOT_WHOLE]) {
      assert.deepEqual(metric(bad), { problem: "range", params: { min: 0, max: 16777215 }, label: "metric" }, bad);
    }
  });

  it("refuses text that is not a whole number in every interface and timer field", () => {
    const timerFields = {
      lsp_mtu: "lspMtu", lsp_gen_interval: "lspGenInterval", lsp_refresh_interval: "lspRefreshInterval",
      max_lsp_lifetime: "maxLspLifetime", spf_interval: "spfInterval", ldp_sync_holddown: "ldpSyncHolddown",
    };
    const blankTimers = {
      lsp_mtu: "", lsp_gen_interval: "", lsp_refresh_interval: "", max_lsp_lifetime: "", spf_interval: "",
      ldp_sync: true, ldp_sync_holddown: "",
    };
    for (const bad of NOT_WHOLE) {
      for (const [field, label] of Object.entries({
        priority: "priority", hello_multiplier: "helloMultiplier", psnp_interval: "psnpInterval", ldp_sync_holddown: "ldpSyncHolddown",
      })) {
        const issue = isisInterfaceProblem(null, { ...base, [field]: bad }, RANGES15, NO_FRR);
        assert.deepEqual([issue?.problem, issue?.label], ["range", label], `${field} ${bad}`);
      }
      const level1 = { ...base.level1, lfa: true, remoteLfa: true, remoteMaxMetric: bad };
      const remote = isisInterfaceProblem(null, { ...base, level1 }, RANGES15, { fastReroute: true });
      assert.deepEqual([remote?.problem, remote?.label], ["rowRange", "remoteLfaMaxMetric"], bad);
      for (const [field, label] of Object.entries(timerFields)) {
        const issue = isisTimersProblem({ ...blankTimers, [field]: bad }, CAPS14);
        assert.deepEqual([issue?.problem, issue?.label], ["range", label], `${field} ${bad}`);
      }
    }
  });

  it("names the row of a keyed leaf", () => {
    const remote = (value: string) => isisInterfaceProblem(null, {
      ...base, level2: { ...base.level2, lfa: true, remoteLfa: true, remoteMaxMetric: value },
    }, RANGES15, FRR);
    for (const ok of ["", "1", "16777215", " 9 "]) assert.equal(remote(ok), null, ok);
    for (const bad of ["0", "16777216", ...NOT_WHOLE]) {
      assert.deepEqual(remote(bad), { problem: "rowRange", params: { name: "level-2", ...RANGES15.remote_lfa_max_metric }, label: "remoteLfaMaxMetric" }, bad);
    }
  });

  it("checks the lsp refresh interval against the served range", () => {
    const form = { ...isisTimersForm(global()), lsp_gen_interval: "1", max_lsp_lifetime: "65535" };
    const refresh = (value: string, range: NumberRange) =>
      isisTimersProblem({ ...form, lsp_refresh_interval: value }, { ...CAPS15, ranges: { ...RANGES15, lsp_refresh_interval: range } });
    for (const ok of ["", "2", "65235", " 900 "]) assert.equal(refresh(ok, LSP_REFRESH), null, ok);
    assert.deepEqual(refresh("9", { min: 10, max: 65235 }), { problem: "range", params: { min: 10, max: 65235 }, label: "lspRefreshInterval" });
    for (const bad of ["1", "0", "65236", ...NOT_WHOLE]) {
      assert.deepEqual(refresh(bad, LSP_REFRESH), { problem: "range", params: { ...LSP_REFRESH }, label: "lspRefreshInterval" }, bad);
    }
  });

  it("checks every spf-delay-ietf timer", () => {
    const all = { init_delay: "0", short_delay: "60000", long_delay: " 30 ", holddown: "40", time_to_learn: "50" };
    assert.equal(isisSpfDelayProblem(all, RANGES15), null);
    for (const bad of ["60001", ...NOT_WHOLE]) {
      assert.deepEqual(isisSpfDelayProblem({ ...all, time_to_learn: bad }, RANGES15), { problem: "range", params: { ...RANGES15.spf_delay }, label: "timeToLearn" }, bad);
    }
  });

  it("checks both ends of a label block", () => {
    const form = isisSegmentRoutingForm(sr());
    const block = (low: string, high: string) =>
      isisSegmentRoutingProblem({ ...form, global_block_low: low, global_block_high: high }, RANGES15, NO_SRV6);
    assert.deepEqual(RANGES15.sr_label, { min: 16, max: 1048575 });
    assert.equal(block("16", "1048575"), null);
    assert.equal(block(" 016 ", "17"), null);
    for (const bad of ["15", "1048576", ...NOT_WHOLE]) {
      assert.deepEqual(block(bad, "1048575"), { problem: "range", params: { ...RANGES15.sr_label }, label: "globalBlockLow" }, `low ${bad}`);
      assert.deepEqual(block("16", bad), { problem: "range", params: { ...RANGES15.sr_label }, label: "globalBlockHigh" }, `high ${bad}`);
    }
    assert.deepEqual(
      isisSegmentRoutingProblem({
        ...form, global_block_low: "16", global_block_high: "99", local_block_low: "100", local_block_high: "1048576",
      }, RANGES15, NO_SRV6),
      { problem: "range", params: { ...RANGES15.sr_label }, label: "localBlockHigh" },
    );
  });

  it("checks the label depth, a prefix SID and the node MSD", () => {
    const form = isisSegmentRoutingForm(sr());
    const depth = (value: string) => isisSegmentRoutingProblem({ ...form, maximum_label_depth: value }, RANGES15, NO_SRV6);
    for (const ok of ["", "1", "16"]) assert.equal(depth(ok), null, ok);
    for (const bad of ["0", "17", ...NOT_WHOLE]) {
      assert.deepEqual(depth(bad), { problem: "range", params: { min: 1, max: 16 }, label: "maximumLabelDepth" }, bad);
    }

    const sid = (kind: "index" | "absolute", value: string) => isisSegmentRoutingProblem({
      ...form, prefixes: [{ prefix: "10.0.0.1/32", kind, value, explicit_null: false, no_php: false }],
    }, RANGES15, NO_SRV6);
    for (const ok of ["0", "65535", " 7 "]) assert.equal(sid("index", ok), null, ok);
    for (const bad of ["65536", ...NOT_WHOLE]) {
      assert.deepEqual(sid("index", bad), { problem: "rowRange", params: { name: "10.0.0.1/32", ...RANGES15.sr_prefix_index }, label: "prefixIndex" }, bad);
    }
    for (const ok of ["16", "1048575"]) assert.equal(sid("absolute", ok), null, ok);
    for (const bad of ["15", "1048576", ...NOT_WHOLE]) {
      assert.deepEqual(sid("absolute", bad), { problem: "rowRange", params: { name: "10.0.0.1/32", ...RANGES15.sr_prefix_absolute }, label: "prefixAbsolute" }, bad);
    }
    // A blank SID is its own problem, checked before the range.
    assert.deepEqual(sid("index", " "), { problem: "srPrefixValueRequired", params: { name: "10.0.0.1/32" } });

    const msd = (value: string) => isisSegmentRoutingProblem({
      ...form, srv6_interface: "sr0", srv6_node_msd: { ...form.srv6_node_msd, "max-end-d": value },
    }, RANGES15, SRV6);
    for (const ok of ["", "0", "255"]) assert.equal(msd(ok), null, ok);
    for (const bad of ["256", ...NOT_WHOLE]) {
      assert.deepEqual(msd(bad), { problem: "rowRange", params: { name: "max-end-d", min: 0, max: 255 }, label: "nodeMsd" }, bad);
    }
  });

  it("checks a redistribute and a default-information metric", () => {
    const redistribute = (value: string) =>
      isisRedistributeProblem(null, { protocol: "bgp", level: "level-1", metric: value, route_map: "" }, RANGES15, [], null);
    const defaultInfo = (value: string) =>
      isisDefaultInfoProblem("ipv4", null, { level: "level-1", always: false, metric: value, route_map: "" }, RANGES15, []);
    for (const check of [redistribute, defaultInfo]) {
      for (const ok of ["", "0", "16777215", " 10 "]) assert.equal(check(ok), null, ok);
      for (const bad of ["16777216", ...NOT_WHOLE]) {
        assert.deepEqual(check(bad), { problem: "range", params: { min: 0, max: 16777215 }, label: "metric" }, bad);
      }
    }
  });

  it("needs a tiebreaker index, inside 1-255", () => {
    const index = (value: string) => isisTiebreakerProblem([], "downstream", value, "level-1", RANGES15);
    const problem = { problem: "range", params: { ...RANGES15.tiebreaker_index }, label: "tiebreakerIndex" };
    for (const ok of ["1", "255", " 7 ", "007"]) assert.equal(index(ok), null, ok);
    for (const bad of ["", "  ", "0", "256", ...NOT_WHOLE]) assert.deepEqual(index(bad), problem, bad);
  });

  it("is the shared helper, with no private digit check or range type", () => {
    const SRC = fileURLToPath(new URL("../..", import.meta.url));
    const ops = readFileSync(join(SRC, "lib/api/isis-save-ops.ts"), "utf8");
    assert.match(ops, /import \{ wholeOrNull, wholeText, type NumberRange \} from "\.\.\/validators\/number-range";/);
    assert.match(ops, /import \{[^}]*\brangeIssue\b[^}]*\} from "\.\.\/save-issue";/);
    assert.doesNotMatch(ops, /\\d\+\$|\\d\{1,10\}|n < range\.min|n > range\.max|\{ min: number; max: number \}|IsisRange\b/);
    const client = readFileSync(join(SRC, "lib/api/isis.ts"), "utf8");
    assert.doesNotMatch(client, /\{ min: number; max: number \}/);
    assert.match(client, /import type \{ NumberRange \} from "\.\.\/validators\/number-range";/);
    const timers = readFileSync(join(SRC, "components/isis/IsisTimersCards.tsx"), "utf8");
    assert.match(timers, /import type \{ NumberRange \} from "@\/lib\/validators\/number-range";/);
    for (const screen of [
      "IsisAdvancedCards.tsx", "IsisDefaultInfoModal.tsx", "IsisFrrCard.tsx", "IsisInterfaceModal.tsx",
      "IsisRedistributeModal.tsx", "IsisTimersCards.tsx",
    ]) {
      const source = readFileSync(join(SRC, "components/isis", screen), "utf8");
      assert.doesNotMatch(source, /IsisRange\b|type="number"|const numberField\b/, screen);
      assert.match(source, /<NumberField\b/, screen);
    }
  });
});

describe("zero-padded whole numbers", () => {
  const base = { ...isisInterfaceForm(null), name: "eth0" };

  it("a padded interface value equal to the stored one emits nothing", () => {
    const stored = iface({ metric: 7, hello_interval: 10, ldp_sync_holddown: 5 });
    const form = { ...isisInterfaceForm(stored), metric: "007", hello_interval: " 0010 ", ldp_sync_holddown: "05" };
    assert.equal(isisInterfaceProblem(stored, form, RANGES15, NO_FRR), null);
    assert.deepEqual(isisInterfaceOps(stored, form, NO_FRR), []);
  });

  it("a padded new interface value is sent without its zeros; the keyword and text leaves as typed", () => {
    const form = {
      ...base, circuit_type: "level-1", metric: "0020", hello_interval: "003", hello_multiplier: "04",
      priority: "000", psnp_interval: "09", bfd: true, bfd_profile: "007", ldp_sync_holddown: "00100",
      password_plaintext: "007",
    };
    assert.equal(isisInterfaceProblem(null, form, RANGES15, NO_FRR), null);
    assert.deepEqual(isisInterfaceOps(null, form, NO_FRR), [
      { op: "set_interface", value: "eth0" },
      { op: "set_interface_circuit_type", value: "eth0,level-1" },
      { op: "set_interface_metric", value: "eth0,20" },
      { op: "set_interface_hello_interval", value: "eth0,3" },
      { op: "set_interface_hello_multiplier", value: "eth0,4" },
      { op: "set_interface_priority", value: "eth0,0" },
      { op: "set_interface_psnp_interval", value: "eth0,9" },
      { op: "set_interface_bfd", value: "eth0" },
      { op: "set_interface_bfd_profile", value: "eth0,007" },
      { op: "set_interface_ldp_sync_holddown", value: "eth0,100" },
      { op: "set_interface_password_plaintext", value: "eth0,007" },
    ]);
  });

  it("the range check reads the number: zero plus the maximum passes, zero plus one more is refused", () => {
    const hello = (value: string) => isisInterfaceProblem(null, { ...base, hello_interval: value }, RANGES15, NO_FRR);
    assert.deepEqual(RANGES15.hello_interval, { min: 1, max: 600 });
    for (const ok of ["0600", "00000000005", "000000000000600"]) assert.equal(hello(ok), null, ok);
    for (const bad of ["0601", "000", "00000000000601"]) {
      assert.deepEqual(hello(bad), { problem: "range", params: { min: 1, max: 600 }, label: "helloInterval" }, bad);
    }
  });

  it("remote LFA max-metric: padding is no change, a new value loses its zeros, the range reads the number", () => {
    const stored = iface({
      lfa: { level1_enabled: false, level1_exclude_interfaces: [], level2_enabled: true, level2_exclude_interfaces: [] },
      remote_lfa: {
        level1_enabled: false, level1_max_metric: null, level1_tunnel_mpls_ldp: false,
        level2_enabled: true, level2_max_metric: 30, level2_tunnel_mpls_ldp: false,
      },
    });
    const form = isisInterfaceForm(stored);
    const typed = (value: string) => ({ ...form, level2: { ...form.level2, remoteMaxMetric: value } });
    assert.deepEqual(isisInterfaceOps(stored, typed("030"), FRR), []);
    assert.deepEqual(isisInterfaceOps(stored, typed("040"), FRR), [
      { op: "set_interface_remote_lfa_level2_max_metric", value: "eth0,40" },
    ]);
    assert.equal(isisInterfaceProblem(stored, typed("016777215"), RANGES15, FRR), null);
    assert.equal(isisInterfaceProblem(stored, typed("016777216"), RANGES15, FRR)?.problem, "rowRange");
  });

  it("timers and the router ldp-sync holddown: padding is no change, new values lose their zeros, the range reads the number", () => {
    const g = global({ lsp_mtu: 1497, spf_interval: 5, ldp_sync: true, ldp_sync_holddown: 10 });
    const form = isisTimersForm(g);
    assert.deepEqual(isisTimersOps(g, { ...form, lsp_mtu: "01497", spf_interval: "005", ldp_sync_holddown: "0010" }), []);
    assert.deepEqual(isisTimersOps(g, { ...form, lsp_mtu: "0500", max_lsp_lifetime: "00400", ldp_sync_holddown: "020" }), [
      { op: "set_lsp_mtu", value: "500" },
      { op: "set_max_lsp_lifetime", value: "400" },
      { op: "set_ldp_sync_holddown", value: "20" },
    ]);
    assert.equal(isisTimersProblem({ ...form, lsp_mtu: "04352" }, CAPS15), null);
    assert.equal(isisTimersProblem({ ...form, lsp_mtu: "04353" }, CAPS15)?.label, "lspMtu");
  });

  it("spf-delay-ietf: padding is no change, a new value loses its zeros, the range reads the number", () => {
    const stored = { init_delay: 0, short_delay: 10, long_delay: 20, holddown: 30, time_to_learn: 40 };
    const form = isisSpfDelayForm(stored);
    assert.deepEqual(isisSpfDelayOps(stored, { ...form, init_delay: "00", short_delay: "010" }), []);
    assert.deepEqual(isisSpfDelayOps(stored, { ...form, holddown: "0031" }), [
      { op: "set_spf_delay_ietf_holddown", value: "31" },
    ]);
    assert.equal(isisSpfDelayProblem({ ...form, holddown: "060000" }, RANGES15), null);
    assert.equal(isisSpfDelayProblem({ ...form, holddown: "060001" }, RANGES15)?.label, "holddown");
  });

  it("segment routing blocks, depth, prefix SID and node MSD: padding is no change, new values lose their zeros", () => {
    const stored = sr({
      global_block_low: 16000, global_block_high: 23999, maximum_label_depth: 8,
      prefixes: [{
        prefix: "10.0.0.1/32", index_value: 7, index_explicit_null: false, index_no_php: false,
        absolute_value: null, absolute_explicit_null: false, absolute_no_php: false,
      }],
      srv6_interface: "sr0",
      srv6_node_msd: { max_end_d: 5, max_end_pop: null, max_h_encaps: null, max_segs_left: null },
    });
    const form = isisSegmentRoutingForm(stored);
    const same = {
      ...form, global_block_low: "016000", global_block_high: "0023999", maximum_label_depth: "08",
      prefixes: [{ ...form.prefixes[0], value: "007" }],
      srv6_node_msd: { ...form.srv6_node_msd, "max-end-d": "005" },
    };
    assert.equal(isisSegmentRoutingProblem(same, RANGES15, SRV6), null);
    assert.deepEqual(isisSegmentRoutingOps(stored, same, SRV6), []);
    const changed = {
      ...form, global_block_low: "017000", maximum_label_depth: "09",
      prefixes: [{ ...form.prefixes[0], value: "0010" }],
      srv6_node_msd: { ...form.srv6_node_msd, "max-end-d": "006" },
    };
    assert.deepEqual(isisSegmentRoutingOps(stored, changed, SRV6), [
      { op: "set_sr_global_block_low", value: "17000" },
      { op: "set_sr_max_label_depth", value: "9" },
      { op: "set_sr_prefix_index", value: "10.0.0.1/32,10" },
      { op: "set_sr_srv6_node_msd", value: "max-end-d,6" },
    ]);
    // The SRv6 locator and interface are names: digits with a leading zero stay as typed.
    assert.deepEqual(isisSegmentRoutingOps(stored, { ...form, srv6_locator: "007" }, SRV6), [
      { op: "set_sr_srv6_locator", value: "007" },
    ]);
  });

  it("redistribute and default-information metric; a route-map name stays as typed", () => {
    const entry = { protocol: "bgp", level: "level-1", metric: 7, route_map: null };
    const form = isisRedistributeForm(entry);
    assert.deepEqual(isisRedistributeOps("ipv4", entry, { ...form, metric: "007" }), []);
    assert.deepEqual(isisRedistributeOps("ipv4", entry, { ...form, metric: "0020", route_map: "007" }), [
      { op: "set_redistribute_ipv4_metric", value: "bgp,level-1,20" },
      { op: "set_redistribute_ipv4_route_map", value: "bgp,level-1,007" },
    ]);
    assert.equal(isisRedistributeProblem(entry, { ...form, metric: "016777215" }, RANGES15, [entry], null), null);
    assert.equal(isisRedistributeProblem(entry, { ...form, metric: "016777216" }, RANGES15, [entry], null)?.problem, "range");

    const info = { level: "level-2", always: false, metric: 9, route_map: null };
    const infoForm = isisDefaultInfoForm(info);
    assert.deepEqual(isisDefaultInfoOps("ipv6", info, { ...infoForm, metric: "09" }), []);
    assert.deepEqual(isisDefaultInfoOps("ipv6", info, { ...infoForm, metric: "010" }), [
      { op: "set_default_info_ipv6_metric", value: "level-2,10" },
    ]);
  });

  it("a fast-reroute tiebreaker index is one index with its padded form", () => {
    assert.deepEqual(isisTiebreakerOps("set", "downstream", "007", "level-1"), [
      { op: "set_frr_lfa_tiebreaker_index", value: "downstream,7,level-1" },
    ]);
    // A delete names the stored index as stored.
    assert.deepEqual(isisTiebreakerOps("delete", "downstream", " 007 ", null), [
      { op: "delete_frr_lfa_tiebreaker_index_all_levels", value: "downstream,007" },
    ]);
    assert.deepEqual(isisTiebreakerOps("delete", "downstream", "007", "level-1"), [
      { op: "delete_frr_lfa_tiebreaker_index", value: "downstream,007,level-1" },
    ]);
    const existing = [{ tb_type: "downstream", index: "7", level: "level-1" }];
    assert.deepEqual(isisTiebreakerProblem(existing, "downstream", "007", "level-1", RANGES15), { problem: "tiebreakerDuplicate", params: { name: "7" } });
    assert.deepEqual(isisTiebreakerProblem(existing, "node-protecting", "07", "level-2", RANGES15), { problem: "tiebreakerIndexTaken", params: { name: "7" } });
    assert.equal(isisTiebreakerProblem(existing, "downstream", "007", "level-2", RANGES15), null);
    // The stored side padded.
    const padded = [{ tb_type: "downstream", index: "007", level: "level-1" }];
    assert.deepEqual(isisTiebreakerProblem(padded, "downstream", "7", "level-1", RANGES15), { problem: "tiebreakerDuplicate", params: { name: "7" } });
    assert.deepEqual(isisTiebreakerProblem(padded, "node-protecting", "7", "level-2", RANGES15), { problem: "tiebreakerIndexTaken", params: { name: "7" } });
    assert.equal(isisTiebreakerProblem([], "downstream", "0255", "level-1", RANGES15), null);
    assert.equal(isisTiebreakerProblem([], "downstream", "00000000001", "level-1", RANGES15), null);
    for (const bad of ["0256", "000"]) assert.equal(isisTiebreakerProblem([], "downstream", bad, "level-1", RANGES15)?.problem, "range", bad);
  });

  it("a level added under a stored padded index is set on that index as stored", () => {
    const stored = [
      { tb_type: "downstream", index: "007", level: "level-1" },
      { tb_type: "node-protecting", index: "08", level: "level-1" },
    ];
    assert.equal(isisTiebreakerProblem(stored, "downstream", "7", "level-2", RANGES15), null);
    assert.equal(isisTiebreakerIndex(stored, "downstream", " 7 "), "007");
    assert.deepEqual(isisTiebreakerOps("set", "downstream", "7", "level-2", stored), [
      { op: "set_frr_lfa_tiebreaker_index", value: "downstream,007,level-2" },
    ]);
    // Another type's index with that number is not this node; a new index is sent as its number.
    assert.equal(isisTiebreakerIndex(stored, "downstream", "008"), "8");
    assert.deepEqual(isisTiebreakerOps("set", "downstream", "0009", "level-1", stored), [
      { op: "set_frr_lfa_tiebreaker_index", value: "downstream,9,level-1" },
    ]);
  });

  it("the service passes the loaded tiebreakers to the set", async () => {
    const sent: unknown[] = [];
    const service = new IsisService(async (operations) => {
      sent.push(operations);
      return { success: true, data: null, error: null };
    });
    await service.addFrrTiebreaker([{ tb_type: "downstream", index: "007", level: "level-1" }], "downstream", "7", "level-2");
    assert.deepEqual(sent, [[{ op: "set_frr_lfa_tiebreaker_index", value: "downstream,007,level-2" }]]);
  });

  it("removing a stored tiebreaker addresses the node as stored", () => {
    const tb = [
      { tb_type: "downstream", index: "007", level: "level-1" },
      { tb_type: "downstream", index: "007", level: "level-2" },
      { tb_type: "downstream", index: "7", level: "level-2" },
    ];
    assert.deepEqual(isisTiebreakerRemoveOps(tb, tb[0]), [
      { op: "delete_frr_lfa_tiebreaker_index", value: "downstream,007,level-1" },
    ]);
    // `7` and `007` are two stored nodes: the last level of `7` removes that node only.
    assert.deepEqual(isisTiebreakerRemoveOps(tb, tb[2]), [
      { op: "delete_frr_lfa_tiebreaker_index_all_levels", value: "downstream,7" },
    ]);
  });
});

describe("a range the device did not serve", () => {
  it("refuses a typed value and leaves a blank one alone", () => {
    const row = { ...isisInterfaceForm(null), name: "eth0" };
    const remote = (remoteMaxMetric: string) =>
      isisInterfaceProblem(
        null,
        { ...row, level1: { ...row.level1, lfa: true, remoteLfa: true, remoteMaxMetric } },
        RANGES14,
        FRR,
      );
    assert.equal(remote(""), null);
    assert.deepEqual(remote("5"), { problem: "capabilitiesMissing", params: {} });
  });
});
