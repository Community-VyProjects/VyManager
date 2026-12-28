import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  EMPTY_AUTH,
  OSPF_MD5_KEY_ID,
  OSPF_RETRANSMIT_WINDOW,
  ospfAccessListOps,
  ospfAdvancedProblem,
  ospfAreaModeProblem,
  ospfAreaOps,
  ospfAreaProblem,
  ospfAuthDraft,
  ospfAuthFromDraft,
  ospfAuthOps,
  ospfAuthProblem,
  ospfDefaultInformationOps,
  ospfDeleteSubjectPresent,
  ospfDistanceOps,
  ospfGracefulRestartOps,
  ospfInterfaceOps,
  ospfInterfaceProblem,
  ospfMaxMetricOps,
  ospfMiscOps,
  ospfMplsTeOps,
  ospfNeighborOps,
  ospfNetworksWithDraft,
  ospfParametersOps,
  ospfRedistributeOps,
  ospfRouterIdsWithDraft,
  ospfSegmentRoutingOps,
  ospfSummaryAddressOps,
  ospfTimersOps,
} from "./ospf-save-ops";
import { apiClient } from "./client";
import { caughtMessage } from "../api-error";
import {
  ospfService,
  type OspfArea,
  type OspfBatchOperation,
  type OspfConfig,
  type OspfInterface,
  type OspfSegmentRouting,
} from "./ospf";
import { MASKED_SECRET } from "../save-ops";

const RW = { retransmitWindow: true };
const NO_RW = { retransmitWindow: false };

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

function area(partial: Partial<OspfArea> = {}): OspfArea {
  return {
    area_id: "1",
    area_type_no_summary: false,
    networks: [],
    ranges: [],
    virtual_links: [],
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

const authProblem = (...args: Parameters<typeof ospfAuthProblem>) => ospfAuthProblem(...args)?.problem ?? null;

describe("authentication", () => {
  const md5 = { md5_key_ids: { "1": MASKED_SECRET, "2": MASKED_SECRET }, plaintext_password: null, null: false };

  it("keeps a masked key, deletes a removed key, sets a new key, with padded ids trimmed", () => {
    const draft = ospfAuthDraft(md5);
    draft.keys = [{ id: " 1 ", value: MASKED_SECRET, loadedId: "1" }, { id: "3 ", value: "k3", loadedId: null }];
    assert.equal(authProblem(md5, draft), null);
    assert.deepEqual(ospfAuthOps("interface", "eth0", md5, ospfAuthFromDraft(draft)), [
      { op: "delete_interface_authentication_md5_key_id", value: "eth0,2" },
      { op: "set_interface_authentication_md5_key_id", value: "eth0,3" },
      { op: "set_interface_authentication_md5_key_id_md5_key", value: "eth0,3,k3" },
    ]);
  });

  it("rejects a mask typed on a new key id, and a blank or duplicate key", () => {
    const draft = ospfAuthDraft(md5);
    draft.keys = [{ id: "9", value: MASKED_SECRET, loadedId: null }];
    assert.equal(authProblem(md5, draft), "secretIsMask");
    draft.keys = [{ id: "1", value: "", loadedId: null }];
    assert.equal(authProblem(md5, draft), "md5KeyValueRequired");
    // An outer space is refused like an inner one, not dropped.
    for (const value of [" k", "k ", "k k"]) {
      draft.keys = [{ id: "1", value, loadedId: null }];
      assert.equal(authProblem(md5, draft), "md5KeyInvalid", value);
    }
    draft.keys = [{ id: "1", value: "a", loadedId: null }, { id: " 1", value: "b", loadedId: null }];
    assert.equal(authProblem(md5, draft), "md5KeyIdDuplicate");
    draft.keys = [{ id: "", value: "a", loadedId: null }];
    assert.equal(authProblem(md5, draft), "md5KeyIdRequired");
    draft.keys = [{ id: "256", value: "a", loadedId: null }];
    assert.equal(authProblem(md5, draft), "md5KeyIdRange");
    draft.keys = [{ id: "", value: "", loadedId: null }];
    assert.equal(authProblem(md5, draft), "md5KeyRequired");
  });

  it("refuses text around the loaded mask, also after the key id or the link it was stored under changed", () => {
    const refused = (stored: Parameters<typeof ospfAuthProblem>[0], change: (d: ReturnType<typeof ospfAuthDraft>) => void) => {
      const draft = ospfAuthDraft(md5);
      change(draft);
      return ospfAuthProblem(stored, draft);
    };
    assert.deepEqual(refused(md5, (d) => { d.keys[0].value = "***new"; }), { problem: "secretContainsMask", params: { id: "1" } });
    assert.deepEqual(refused(md5, (d) => { d.keys[0] = { ...d.keys[0], id: "9", value: "***new" }; }),
      { problem: "secretContainsMask", params: { id: "9" } });
    assert.deepEqual(refused(null, (d) => { d.keys = [{ ...d.keys[1], value: "new***" }]; }), { problem: "secretContainsMask", params: { id: "2" } });
    // A new row never showed the mask.
    assert.equal(refused(md5, (d) => { d.keys = [{ id: "1", value: "a***b", loadedId: null }]; }), null);
    // Row 1 moved onto the id of the removed row 2 would keep the secret of key 2.
    assert.deepEqual(refused(md5, (d) => { d.keys = [{ ...d.keys[0], id: "2" }]; }), { problem: "secretIsMask", params: { id: "2" } });
    // The same number in another spelling is the same key.
    assert.equal(refused(md5, (d) => { d.keys[0].id = " 01"; }), null);
    // A stored id without a key loads blank, so it never showed the mask.
    const bare = { ...md5, md5_key_ids: { "1": "" } };
    const typedKey = ospfAuthDraft(bare);
    typedKey.keys[0].value = "a***b";
    assert.equal(ospfAuthProblem(bare, typedKey), null);

    const plain = { md5_key_ids: {}, plaintext_password: MASKED_SECRET, null: false };
    const typed = (password: string) => ({ ...ospfAuthDraft(plain), password });
    assert.equal(authProblem(plain, typed("***x")), "secretContainsMask");
    assert.equal(authProblem(null, typed("***x")), "secretContainsMask");
    assert.equal(authProblem(null, { ...typed("***x"), passwordLoaded: false }), null);
    for (const password of [" pw", "pw "]) assert.equal(authProblem(plain, typed(password)), "plaintextPasswordInvalid", password);
  });

  it("deletes the old mode node when the mode changes, even when the loaded value is the mask", () => {
    const draft = ospfAuthDraft(md5);
    draft.mode = "plaintext-password";
    draft.password = "pw";
    assert.deepEqual(ospfAuthOps("area_virtual_link", "0,192.0.2.1", md5, ospfAuthFromDraft(draft)), [
      { op: "delete_area_virtual_link_authentication_md5", value: "0,192.0.2.1" },
      { op: "set_area_virtual_link_authentication_plaintext_password", value: "0,192.0.2.1,pw" },
    ]);
    draft.password = MASKED_SECRET;
    assert.equal(authProblem(md5, draft), "secretIsMask");
  });

  it("drops a second stored mode (1.4 allows md5 and a password together) on save", () => {
    const both = { md5_key_ids: { "1": MASKED_SECRET }, plaintext_password: MASKED_SECRET, null: false };
    assert.deepEqual(ospfAuthOps("interface", "eth0", both, ospfAuthFromDraft(ospfAuthDraft(both))), [
      { op: "delete_interface_authentication_plaintext_password", value: "eth0" },
    ]);
  });

  it("skips an unchanged masked password, sets null, and clears with the parent delete", () => {
    const plain = { md5_key_ids: {}, plaintext_password: MASKED_SECRET, null: false };
    assert.deepEqual(ospfAuthOps("interface", "eth0", plain, ospfAuthFromDraft(ospfAuthDraft(plain))), []);
    assert.deepEqual(
      ospfAuthOps("interface", "eth0", plain, { md5_key_ids: {}, plaintext_password: null, null: true }),
      [
        { op: "delete_interface_authentication_plaintext_password", value: "eth0" },
        { op: "set_interface_authentication_null", value: "eth0" },
      ],
    );
    assert.deepEqual(ospfAuthOps("interface", "eth0", plain, { ...EMPTY_AUTH }), [
      { op: "delete_interface_authentication", value: "eth0" },
    ]);
  });
});

describe("interfaces", () => {
  it("sets only changed leaves and deletes cleared ones", () => {
    const before = iface({ cost: 10, dead_interval: 40, bfd: true, bfd_profile: "P1", passive: true });
    const after = iface({ cost: 20, hello_multiplier: 5, bfd: true, bfd_profile: null, passive_disable: true });
    assert.deepEqual(ospfInterfaceOps(before, after, NO_RW), [
      { op: "set_interface_cost", value: "eth0,20" },
      { op: "delete_interface_dead_interval", value: "eth0" },
      { op: "set_interface_hello_multiplier", value: "eth0,5" },
      { op: "set_interface_passive_disable", value: "eth0" },
      { op: "delete_interface_bfd_profile", value: "eth0" },
    ]);
    assert.deepEqual(ospfInterfaceOps(after, { ...after, hello_multiplier: null, bfd: false }, NO_RW), [
      { op: "delete_interface_hello_multiplier", value: "eth0" },
      { op: "delete_interface_bfd", value: "eth0" },
    ]);
  });

  it("does not emit retransmit-window when the device lacks it", () => {
    const after = iface({ retransmit_window: 50 });
    assert.deepEqual(ospfInterfaceOps(iface(), after, NO_RW), []);
    assert.deepEqual(ospfInterfaceOps(iface(), after, RW), [
      { op: "set_interface_retransmit_window", value: "eth0,50" },
    ]);
  });

  it("rejects hello-multiplier with dead-interval", () => {
    assert.equal(ospfInterfaceProblem(iface({ hello_multiplier: 5, dead_interval: 40 })), "helloMultiplierDeadInterval");
  });

  it("rejects a retransmit-window outside the lab range 20-1000", () => {
    assert.equal(ospfInterfaceProblem(iface({ retransmit_window: 19 })), "retransmitWindowRange");
    assert.equal(ospfInterfaceProblem(iface({ retransmit_window: 1001 })), "retransmitWindowRange");
    assert.equal(ospfInterfaceProblem(iface({ retransmit_window: 20 })), null);
    const vl = { address: "192.0.2.1", retransmit_window: 5, authentication: { ...EMPTY_AUTH } };
    assert.equal(ospfAreaProblem(area({ virtual_links: [vl] })), "retransmitWindowRange");
  });
});

describe("areas", () => {
  it("edits ranges and virtual links by key without re-creating them", () => {
    const before = area({
      area_type: "nssa",
      area_type_translate: "always",
      ranges: [{ prefix: "10.0.0.0/16", cost: 5, not_advertise: false, substitute: "10.1.0.0/16" }],
      virtual_links: [{ address: "192.0.2.1", hello_interval: 10, authentication: { ...EMPTY_AUTH } }],
    });
    const after = area({
      area_type: "nssa",
      area_type_translate: null,
      ranges: [{ prefix: " 10.0.0.0/16 ", cost: null, not_advertise: true, substitute: "10.1.0.0/16" }],
      virtual_links: [{ address: "192.0.2.1", hello_interval: null, authentication: { md5_key_ids: {}, plaintext_password: null, null: true } }],
    });
    assert.deepEqual(ospfAreaOps(before, after, NO_RW), [
      { op: "delete_area_type_nssa_translate", value: "1" },
      { op: "delete_area_range_cost", value: "1,10.0.0.0/16" },
      { op: "set_area_range_not_advertise", value: "1,10.0.0.0/16" },
      { op: "delete_area_virtual_link_hello_interval", value: "1,192.0.2.1" },
      { op: "set_area_virtual_link_authentication_null", value: "1,192.0.2.1" },
    ]);
  });

  it("changes area type with its sub-leaves in one batch", () => {
    assert.deepEqual(
      ospfAreaOps(area({ area_type: "stub" }), area({ area_type: "nssa", area_type_default_cost: 20 }), NO_RW),
      [
        { op: "delete_area_type", value: "1" },
        { op: "set_area_type_nssa", value: "1" },
        { op: "set_area_type_nssa_default_cost", value: "1,20" },
      ],
    );
  });

  it("rejects a duplicate range prefix after trim", () => {
    const ranges = [
      { prefix: "10.0.0.0/16", not_advertise: false },
      { prefix: "10.0.0.0/16 ", not_advertise: false },
    ];
    assert.equal(ospfAreaProblem(area({ ranges })), "rangeDuplicate");
  });
});

describe("global sections", () => {
  it("emits deletes for cleared leaves and the section delete when all are cleared", () => {
    assert.deepEqual(ospfTimersOps({ delay: 1, initial_holdtime: 2, max_holdtime: 3 }, {}), [
      { op: "delete_timers_throttle_spf" },
    ]);
    assert.deepEqual(ospfTimersOps({ delay: 1, initial_holdtime: 2 }, { initial_holdtime: 2 }), [
      { op: "delete_timers_throttle_spf_delay" },
    ]);
    assert.deepEqual(ospfDistanceOps({ ospf: { external: 120 } }, { ospf: {} }), [{ op: "delete_distance_ospf" }]);
    assert.deepEqual(
      ospfMaxMetricOps({ administrative: true, on_startup: 60 }, { administrative: false, on_startup: 60 }),
      [{ op: "delete_max_metric_router_lsa_administrative" }],
    );
    assert.deepEqual(ospfMplsTeOps({ enable: true, router_address: "10.0.0.1" }, { enable: true }), [
      { op: "delete_mpls_te_router_address" },
    ]);
  });

  it("default information keeps leaves and deletes cleared ones", () => {
    assert.deepEqual(
      ospfDefaultInformationOps(
        { enabled: true, always: true, metric: 10, route_map: "RM" },
        { enabled: true, always: false, metric: 10, route_map: null },
      ),
      [
        { op: "delete_default_information_originate_always" },
        { op: "delete_default_information_originate_route_map" },
      ],
    );
  });

  it("graceful restart helper delete drops the empty helper node", () => {
    const before = {
      enabled: true,
      helper: { enable: true, router_ids: ["192.0.2.1"], no_strict_lsa_checking: false, planned_only: false },
    };
    const after = {
      enabled: true,
      helper: { enable: false, router_ids: [], no_strict_lsa_checking: false, planned_only: false },
    };
    assert.deepEqual(ospfGracefulRestartOps(before, after), [{ op: "delete_graceful_restart_helper" }]);
  });

  it("log adjacency detail is deleted alone when only detail is cleared", () => {
    const original = config({ log_adjacency_changes: true, log_adjacency_changes_detail: true, default_metric: 5 });
    assert.deepEqual(
      ospfParametersOps(original, {
        opaque_lsa: false,
        rfc1583_compatibility: false,
        passive_interface_default: false,
        log_adjacency_changes: true,
        log_adjacency_changes_detail: false,
        default_metric: null,
      }),
      [{ op: "delete_log_adjacency_changes_detail" }, { op: "delete_default_metric" }],
    );
  });

  it("redistribute edit sets changed leaves and deletes cleared ones", () => {
    assert.deepEqual(
      ospfRedistributeOps(
        { protocol: "table", table: "100", metric: "10", route_map: "RM" },
        { protocol: "table", table: "100", metric: "20", route_map: null },
      ),
      [
        { op: "set_redistribute_table_metric", value: "100,20" },
        { op: "delete_redistribute_table_route_map", value: "100" },
      ],
    );
  });
});

describe("advanced lists", () => {
  it("diffs access-list exports, neighbors, and summary addresses by key", () => {
    assert.deepEqual(
      ospfAccessListOps([{ acl: "10", export: ["bgp", "rip"] }, { acl: "20", export: [] }], [{ acl: "10", export: ["rip", "static"] }]),
      [
        { op: "delete_access_list", value: "20" },
        { op: "delete_access_list_export", value: "10,bgp" },
        { op: "set_access_list_export", value: "10,static" },
      ],
    );
    assert.deepEqual(ospfNeighborOps([{ address: "192.0.2.9", priority: 1 }], [{ address: " 192.0.2.9", priority: null }]), [
      { op: "delete_neighbor_priority", value: "192.0.2.9" },
    ]);
    assert.deepEqual(
      ospfSummaryAddressOps([{ prefix: "10.0.0.0/16", tag: 7, no_advertise: false }], [{ prefix: "10.0.0.0/16", tag: null, no_advertise: true }]),
      [
        { op: "delete_summary_address_tag", value: "10.0.0.0/16" },
        { op: "set_summary_address_no_advertise", value: "10.0.0.0/16" },
      ],
    );
  });

  it("removes a flagged prefix SID in two commits", () => {
    const before: OspfSegmentRouting = {
      global_block_low: 16000,
      global_block_high: 23999,
      prefixes: [{ prefix: "10.0.0.1/32", index_value: 5, explicit_null: false, no_php_flag: true }],
    };
    const after: OspfSegmentRouting = { global_block_low: 16000, global_block_high: 23999, prefixes: [] };
    assert.deepEqual(ospfSegmentRoutingOps(before, after), {
      first: [{ op: "delete_segment_routing_prefix_no_php_flag", value: "10.0.0.1/32" }],
      second: [{ op: "delete_segment_routing_prefix", value: "10.0.0.1/32" }],
    });
    assert.deepEqual(ospfSegmentRoutingOps(before, { prefixes: [] }).second, [{ op: "delete_segment_routing" }]);
  });

  it("rejects combinations the lab rejects", () => {
    const base = { accessLists: [], neighbors: [], summaryAddresses: [], segmentRouting: { prefixes: [] } };
    assert.equal(
      ospfAdvancedProblem({ ...base, summaryAddresses: [{ prefix: "10.0.0.0/8", tag: 1, no_advertise: true }] }),
      "summaryTagNoAdvertise",
    );
    assert.equal(ospfAdvancedProblem({ ...base, segmentRouting: { prefixes: [], local_block_low: 1, local_block_high: 2 } }), "srLocalNeedsGlobal");
    assert.equal(ospfAdvancedProblem({ ...base, segmentRouting: { prefixes: [], global_block_low: 1 } }), "srBlockPair");
    assert.equal(ospfAdvancedProblem({ ...base, neighbors: [{ address: "", priority: 1 }] }), "neighborAddressRequired");
  });
});

describe("service", () => {
  function stub() {
    const sent: OspfBatchOperation[][] = [];
    const service = Object.create(ospfService) as typeof ospfService;
    service.batchConfigure = async (ops: OspfBatchOperation[]) => {
      if (ops.length) sent.push(ops);
      return { success: true };
    };
    return { service, sent };
  }

  it("updateInterface sends the masked diff only", async () => {
    const { service, sent } = stub();
    const loaded = iface({ authentication: { md5_key_ids: { "1": MASKED_SECRET }, plaintext_password: null, null: false } });
    await service.updateInterface(loaded, { ...loaded, cost: 5 }, false);
    assert.deepEqual(sent, [[{ op: "set_interface_cost", value: "eth0,5" }]]);
  });

  it("updateAdvanced sends the flag drop before the prefix delete", async () => {
    const { service, sent } = stub();
    const original = config({
      segment_routing: { prefixes: [{ prefix: "10.0.0.1/32", index_value: 5, explicit_null: true, no_php_flag: false }] },
    });
    await service.updateAdvanced(original, {
      timers: {},
      distance: { ospf: {} },
      maxMetric: { administrative: false },
      gracefulRestart: original.graceful_restart,
      mplsTe: { enable: false },
      misc: { ldp_sync: false, capability_opaque: false },
      accessLists: [],
      neighbors: [],
      summaryAddresses: [],
      segmentRouting: { prefixes: [] },
    });
    assert.deepEqual(sent, [
      [{ op: "delete_segment_routing_prefix_explicit_null", value: "10.0.0.1/32" }],
      [{ op: "delete_segment_routing" }],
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
      assert.deepEqual(await ospfService.batchConfigure([]), { success: true, data: null });
      assert.equal(posts.length, 0);
      await assert.rejects(ospfService.batchConfigure([{ op: "delete_ospf" }]), { message: "Commit failed" });
      assert.deepEqual(posts, [["/vyos/ospf/batch", { operations: [{ op: "delete_ospf" }] }]]);
      // The dialogs show it through caughtMessage; an empty device error falls back.
      const caught = await ospfService.batchConfigure([{ op: "delete_ospf" }]).catch((err: unknown) => err);
      assert.equal(caughtMessage(caught, "fallback"), "Commit failed");
      apiClient.post = (async () => ({ success: false, error: "" })) as typeof apiClient.post;
      const blank = await ospfService.batchConfigure([{ op: "delete_ospf" }]).catch((err: unknown) => err);
      assert.equal(caughtMessage(blank, "fallback"), "fallback");
    } finally {
      apiClient.post = original;
    }
  });
});

describe("independent leaves and the mask", () => {
  it("mpls-te router-address stays when only enable is cleared", () => {
    assert.deepEqual(ospfMplsTeOps({ enable: true, router_address: "10.0.0.1" }, { enable: false, router_address: "10.0.0.1" }), [
      { op: "delete_mpls_te_enable" },
    ]);
    assert.deepEqual(ospfMplsTeOps({ enable: false, router_address: "10.0.0.1" }, { enable: false }), [
      { op: "delete_mpls_te" },
    ]);
  });

  it("never emits the mask as a secret, even on a mode change", () => {
    const masked = { md5_key_ids: { "1": MASKED_SECRET }, plaintext_password: null, null: false };
    const ops = ospfAuthOps("interface", "eth0", null, masked);
    assert.ok(ops.every((op) => !(op.value || "").includes(MASKED_SECRET)));
    const plain = ospfAuthOps("interface", "eth0", masked, { md5_key_ids: {}, plaintext_password: MASKED_SECRET, null: false });
    assert.deepEqual(plain, [{ op: "delete_interface_authentication_md5", value: "eth0" }]);
  });
});

describe("router-level ldp-sync", () => {
  const misc = { ldp_sync: false, capability_opaque: false };

  it("turns ldp-sync on with the bare node", () => {
    assert.deepEqual(ospfMiscOps(config(), { ...misc, ldp_sync: true }), [{ op: "set_ldp_sync" }]);
  });

  it("turns ldp-sync off with the node delete alone, holddown included", () => {
    const original = config({ ldp_sync: true, ldp_sync_holddown: 30 });
    assert.deepEqual(ospfMiscOps(original, { ...misc, ldp_sync: false, ldp_sync_holddown: 30 }), [{ op: "delete_ldp_sync" }]);
    assert.deepEqual(ospfMiscOps(original, { ...misc, ldp_sync: false, ldp_sync_holddown: null }), [{ op: "delete_ldp_sync" }]);
  });

  it("sets the node before the holddown in one save", () => {
    assert.deepEqual(ospfMiscOps(config(), { ...misc, ldp_sync: true, ldp_sync_holddown: 40 }), [
      { op: "set_ldp_sync" },
      { op: "set_ldp_sync_holddown", value: "40" },
    ]);
  });

  it("edits and clears the holddown while ldp-sync stays on", () => {
    const original = config({ ldp_sync: true, ldp_sync_holddown: 30 });
    assert.deepEqual(ospfMiscOps(original, { ...misc, ldp_sync: true, ldp_sync_holddown: 50 }), [
      { op: "set_ldp_sync_holddown", value: "50" },
    ]);
    assert.deepEqual(ospfMiscOps(original, { ...misc, ldp_sync: true, ldp_sync_holddown: null }), [
      { op: "delete_ldp_sync_holddown" },
    ]);
    assert.deepEqual(ospfMiscOps(original, { ...misc, ldp_sync: true, ldp_sync_holddown: 30 }), []);
  });

  it("keeps the other misc emits", () => {
    assert.deepEqual(
      ospfMiscOps(config({ refresh_timers: 10 }), { ...misc, refresh_timers: null, aggregation_timer: 5, capability_opaque: true }),
      [
        { op: "delete_refresh_timers" },
        { op: "set_aggregation_timer", value: "5" },
        { op: "set_capability_opaque" },
      ],
    );
  });
});

describe("area network and interface area", () => {
  it("refuses area networks together with an interface area", () => {
    const areas = [area({ networks: ["10.0.0.0/24"] })];
    assert.equal(ospfAreaModeProblem(areas, [iface({ area: "1" })]), "areaNetworkWithInterfaceArea");
    assert.equal(ospfAreaModeProblem(areas, [iface({ area: " " }), iface({ name: "eth1" })]), null);
    assert.equal(ospfAreaModeProblem([area()], [iface({ area: "0" })]), null);
    assert.equal(ospfAreaModeProblem([area({ networks: [" "] })], [iface({ area: "0" })]), null);
  });
});

describe("typed values not yet added", () => {
  it("merges a typed helper router ID on save", () => {
    assert.deepEqual(ospfRouterIdsWithDraft(["192.0.2.1"], " 192.0.2.2 "), { ids: ["192.0.2.1", "192.0.2.2"], problem: null });
    assert.deepEqual(ospfRouterIdsWithDraft(["192.0.2.1"], "  "), { ids: ["192.0.2.1"], problem: null });
    assert.equal(ospfRouterIdsWithDraft(["192.0.2.1"], "192.0.2.1").problem, "routerIdDuplicate");
    assert.equal(ospfRouterIdsWithDraft([], "192.0.2.300").problem, "routerIdInvalid");
    assert.equal(ospfRouterIdsWithDraft([], "010.0.0.1").problem, "routerIdInvalid");
  });

  it("merges a typed area network on save", () => {
    assert.deepEqual(ospfNetworksWithDraft(["10.0.0.0/24"], " 10.1.0.0/24 "), {
      networks: ["10.0.0.0/24", "10.1.0.0/24"],
      problem: null,
    });
    assert.deepEqual(ospfNetworksWithDraft(["10.0.0.0/24"], ""), { networks: ["10.0.0.0/24"], problem: null });
    assert.equal(ospfNetworksWithDraft(["10.0.0.0/24"], "10.0.0.0/24 ").problem, "networkExists");
  });
});

describe("page deletes", () => {
  const loaded = config({
    areas: [area({ area_id: "0" }), area({ area_id: "2", configured: false })],
    interfaces: [iface({ name: "eth1" })],
    redistribute: [{ protocol: "connected" }, { protocol: "table", table: "10" }],
  });

  it("keeps a confirm open only while the loaded config still holds its subject", () => {
    assert.equal(ospfDeleteSubjectPresent(loaded, { kind: "ospf" }), true);
    assert.equal(ospfDeleteSubjectPresent(config({ configured: false }), { kind: "ospf" }), false);
    assert.equal(ospfDeleteSubjectPresent(loaded, { kind: "area", name: "0" }), true);
    assert.equal(ospfDeleteSubjectPresent(loaded, { kind: "area", name: "1" }), false);
    assert.equal(ospfDeleteSubjectPresent(loaded, { kind: "interface", name: "eth1" }), true);
    assert.equal(ospfDeleteSubjectPresent(loaded, { kind: "interface", name: "eth2" }), false);
    assert.equal(ospfDeleteSubjectPresent(loaded, { kind: "redistribute", entry: { protocol: "connected" } }), true);
    assert.equal(ospfDeleteSubjectPresent(loaded, { kind: "redistribute", entry: { protocol: "static" } }), false);
  });

  it("offers no delete for an area only an interface names", () => {
    assert.equal(ospfDeleteSubjectPresent(loaded, { kind: "area", name: "2" }), false);
  });

  it("matches a redistributed table by its table id", () => {
    assert.equal(ospfDeleteSubjectPresent(loaded, { kind: "redistribute", entry: { protocol: "table", table: "10" } }), true);
    assert.equal(ospfDeleteSubjectPresent(loaded, { kind: "redistribute", entry: { protocol: "table", table: "20" } }), false);
  });
});

describe("shared range check", () => {
  const keyId = (id: string) => {
    const draft = ospfAuthDraft(null);
    draft.mode = "md5";
    draft.keys = [{ id, value: "secret", loadedId: null }];
    return authProblem(null, draft);
  };

  it("takes an md5 key id at both edges of 1-255, with spaces or a leading zero as before", () => {
    assert.deepEqual(OSPF_MD5_KEY_ID, { min: 1, max: 255 });
    for (const ok of ["1", "255", " 7 ", "007", "0000000255"]) assert.equal(keyId(ok), null, ok);
  });

  it("refuses an md5 key id outside the range or not a plain whole number", () => {
    for (const bad of ["0", "256", "+5", "-5", "1e2", "1.5", "5 5", "0x10", "12345678901", "0256", "000"]) {
      assert.equal(keyId(bad), "md5KeyIdRange", bad);
    }
    // Padding is not part of the number: eleven digits that read as 5 are key 5.
    for (const ok of ["0255", "00000000005"]) assert.equal(keyId(ok), null, ok);
  });

  it("keeps the blank key id check of its own before the range", () => {
    const draft = ospfAuthDraft(null);
    draft.mode = "md5";
    draft.keys = [{ id: "  ", value: "secret", loadedId: null }];
    assert.equal(authProblem(null, draft), "md5KeyIdRequired");
  });

  it("reads a padded key id as the same key as its unpadded form", () => {
    const draft = ospfAuthDraft(null);
    draft.mode = "md5";
    draft.keys = [{ id: "1", value: "a", loadedId: null }, { id: "01", value: "b", loadedId: null }];
    assert.equal(authProblem(null, draft), "md5KeyIdDuplicate");
    draft.keys = [{ id: "007", value: "a", loadedId: null }];
    assert.equal(authProblem(null, draft), null);
    assert.deepEqual(ospfAuthFromDraft(draft).md5_key_ids, { "7": "a" });
  });

  it("takes an unset retransmit-window and both edges of 20-1000", () => {
    assert.deepEqual(OSPF_RETRANSMIT_WINDOW, { min: 20, max: 1000 });
    for (const ok of [null, undefined, 20, 21, 999, 1000]) {
      assert.equal(ospfInterfaceProblem(iface({ retransmit_window: ok })), null, String(ok));
    }
  });

  it("refuses a retransmit-window outside the range or not a whole number", () => {
    for (const bad of [0, 19, 1001, -50, 20.5, 1e21, 12345678901, NaN, Infinity]) {
      assert.equal(ospfInterfaceProblem(iface({ retransmit_window: bad })), "retransmitWindowRange", String(bad));
      const link = { address: "192.0.2.1", retransmit_window: bad, authentication: { ...EMPTY_AUTH } };
      assert.equal(ospfAreaProblem(area({ virtual_links: [link] })), "retransmitWindowRange", String(bad));
    }
    const edge = { address: "192.0.2.1", retransmit_window: 1000, authentication: { ...EMPTY_AUTH } };
    assert.equal(ospfAreaProblem(area({ virtual_links: [edge] })), null);
  });

  it("is the shared helper, with no private digit check", () => {
    const ops = readFileSync(fileURLToPath(new URL("./ospf-save-ops.ts", import.meta.url)), "utf8");
    assert.match(ops, /import \{ inRange, wholeText, type NumberRange \} from "\.\.\/validators\/number-range";/);
    assert.match(ops, /export const OSPF_RETRANSMIT_WINDOW: NumberRange = /);
    assert.doesNotMatch(ops, /\\d\+\$|\\d\{1,10\}|Number\.isInteger|id < 1|id > 255|\{ min: number; max: number \}/);
  });
});

describe("zero-padded whole numbers", () => {
  const stored = (ids: Record<string, string>) => ({ md5_key_ids: ids, plaintext_password: null, null: false });
  const md5Draft = (auth: ReturnType<typeof stored> | null, keys: { id: string; value: string }[]) => {
    const draft = ospfAuthDraft(auth);
    draft.mode = "md5";
    // A row over a stored key, in any padding, is that key's row.
    const loaded = new Map(draft.keys.map((key) => [Number(key.id), key.loadedId]));
    draft.keys = keys.map((key) => ({ ...key, loadedId: loaded.get(Number(key.id)) ?? null }));
    return draft;
  };

  it("sends a padded new md5 key id without its zeros, and the key itself as typed", () => {
    const draft = md5Draft(null, [{ id: "007", value: "007" }]);
    assert.equal(authProblem(null, draft), null);
    assert.deepEqual(ospfAuthOps("interface", "eth0", null, ospfAuthFromDraft(draft)), [
      { op: "set_interface_authentication_md5_key_id", value: "eth0,7" },
      { op: "set_interface_authentication_md5_key_id_md5_key", value: "eth0,7,007" },
    ]);
    assert.deepEqual(ospfAuthOps("area_virtual_link", "0,192.0.2.1", null, ospfAuthFromDraft(draft)), [
      { op: "set_area_virtual_link_authentication_md5_key_id_md5_key", value: "0,192.0.2.1,7,007" },
    ]);
  });

  it("keeps a stored key whose id is typed padded: the mask is its stored key and nothing is sent", () => {
    const original = stored({ "7": MASKED_SECRET });
    const draft = md5Draft(original, [{ id: "007", value: MASKED_SECRET }]);
    assert.equal(authProblem(original, draft), null);
    assert.deepEqual(ospfAuthOps("interface", "eth0", original, ospfAuthFromDraft(draft)), []);
  });

  it("keeps a key stored with a padded id when its id is typed unpadded", () => {
    const original = stored({ "007": MASKED_SECRET });
    const draft = md5Draft(original, [{ id: "7", value: MASKED_SECRET }]);
    assert.equal(authProblem(original, draft), null);
    assert.deepEqual(ospfAuthOps("interface", "eth0", original, ospfAuthFromDraft(draft)), []);
    // Untouched: the loaded draft itself.
    const same = ospfAuthDraft(original);
    assert.equal(authProblem(original, same), null);
    assert.deepEqual(ospfAuthOps("interface", "eth0", original, ospfAuthFromDraft(same)), []);
  });

  it("a mask on a padded id that pads no stored key is still refused", () => {
    const original = stored({ "7": MASKED_SECRET });
    assert.equal(authProblem(original, md5Draft(original, [{ id: "008", value: MASKED_SECRET }])), "secretIsMask");
  });

  it("reports two rows that differ only by padding as one key id, also against a kept stored key", () => {
    const original = stored({ "1": MASKED_SECRET });
    const draft = md5Draft(original, [{ id: "1", value: MASKED_SECRET }, { id: "001", value: "new" }]);
    assert.equal(authProblem(original, draft), "md5KeyIdDuplicate");
  });

  it("a text-typed redistribute metric: padding alone is no change, a new value loses its zeros", () => {
    const before = { protocol: "static", metric: "7", metric_type: null, route_map: null };
    assert.deepEqual(ospfRedistributeOps(before, { ...before, metric: "007" }), []);
    assert.deepEqual(ospfRedistributeOps({ ...before, metric: "007" }, before), []);
    assert.deepEqual(ospfRedistributeOps(before, { ...before, metric: " 0020 " }), [
      { op: "set_redistribute_metric", value: "static,20" },
    ]);
    assert.deepEqual(ospfRedistributeOps(before, { ...before, metric: "" }), [
      { op: "delete_redistribute_metric", value: "static" },
    ]);
    // A route-map name is text: digits with a leading zero stay as typed.
    assert.deepEqual(ospfRedistributeOps(before, { ...before, route_map: "007" }), [
      { op: "set_redistribute_route_map", value: "static,007" },
    ]);
    // The table is a pick of a configured table: it is named as stored, only its metric is a typed number.
    assert.deepEqual(ospfRedistributeOps(null, { protocol: "table", table: "010", metric: "05" }), [
      { op: "set_redistribute_table", value: "010" },
      { op: "set_redistribute_table_metric", value: "010,5" },
    ]);
  });

  it("names a stored md5 key by its stored id in the delete and the set", () => {
    const original = { ...EMPTY_AUTH, md5_key_ids: { "007": MASKED_SECRET, "010": MASKED_SECRET } };
    const draft = ospfAuthDraft(original);
    draft.keys = [{ id: "7", value: "new-key", loadedId: null }];
    assert.equal(authProblem(original, draft), null);
    assert.deepEqual(ospfAuthOps("interface", "eth0", original, ospfAuthFromDraft(draft)), [
      { op: "delete_interface_authentication_md5_key_id", value: "eth0,010" },
      { op: "set_interface_authentication_md5_key_id", value: "eth0,007" },
      { op: "set_interface_authentication_md5_key_id_md5_key", value: "eth0,007,new-key" },
    ]);
  });

  it("names the area of an interface as stored: the field picks a loaded area", () => {
    assert.deepEqual(ospfInterfaceOps(iface({ area: "1" }), iface({ area: "01" }), NO_RW), [
      { op: "set_interface_area", value: "eth0,01" },
    ]);
    assert.deepEqual(ospfInterfaceOps(iface({ area: "01" }), iface({ area: "01" }), NO_RW), []);
  });

  it("text leaves with digits and a leading zero are sent as typed", () => {
    const draft = ospfAuthDraft(null);
    draft.mode = "plaintext-password";
    draft.password = "007";
    assert.equal(authProblem(null, draft), null);
    assert.deepEqual(ospfAuthOps("interface", "eth0", null, ospfAuthFromDraft(draft)), [
      { op: "set_interface_authentication_plaintext_password", value: "eth0,007" },
    ]);
    assert.deepEqual(ospfInterfaceOps(iface({ bfd: true }), iface({ bfd: true, bfd_profile: "007" }), NO_RW), [
      { op: "set_interface_bfd_profile", value: "eth0,007" },
    ]);
  });
});
