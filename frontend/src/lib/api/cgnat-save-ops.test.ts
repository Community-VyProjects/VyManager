import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  cgnatRanges,
  externalPoolOps,
  externalPoolProblem,
  internalPoolOps,
  internalPoolProblem,
  internalPoolWithDraft,
  isCGNATRange,
  logAllocationOps,
  nextCGNATRuleNumber,
  poolDeleteOps,
  poolDeleteProblem,
  poolsUsedByOtherRules,
  removeCGNATOps,
  ruleDeleteProblem,
  ruleOps,
  ruleProblem,
  type CGNATExternalPoolFields,
  type CGNATInternalPoolFields,
} from "./cgnat-save-ops";
import {
  natService,
  type CGNATConfig,
  type CGNATExternalPool,
  type CGNATInternalPool,
  type CGNATRule,
  type NATBatchOperation,
  type NATBatchRequest,
} from "./nat";

/** As the 1.5 capabilities serve them. */
const RANGES = {
  cgnat_rule_number: { min: 1, max: 999999 },
  cgnat_range_seq: { min: 1, max: 999999 },
  cgnat_per_user_limit_port: { min: 1, max: 65535 },
};

const EXTERNAL: CGNATExternalPool = {
  name: "T-EXT",
  external_port_range: "1024-65535",
  per_user_limit_port: "2000",
  ranges: [
    { range: "192.0.2.0/24", seq: "10" },
    { range: "198.51.100.1/32", seq: null },
  ],
};

const INTERNAL: CGNATInternalPool = { name: "T-INT", ranges: ["100.64.0.0/24", "100.64.1.1-100.64.1.20"] };

const RULE: CGNATRule = { rule_number: "100", source_pool: "T-INT", translation_pool: "T-EXT" };

const CONFIG: CGNATConfig = {
  log_allocation: false,
  external_pools: [EXTERNAL, { name: "T-EXT2", ranges: [{ range: "203.0.113.1/32" }] }],
  internal_pools: [INTERNAL, { name: "T-INT2", ranges: ["100.65.0.0/24"] }],
  rules: [RULE, { rule_number: "101", source_pool: "T-INT2", translation_pool: "T-EXT2" }],
};

function externalFields(pool: CGNATExternalPool): CGNATExternalPoolFields {
  return {
    name: pool.name,
    portRange: pool.external_port_range ?? "",
    perUserLimitPort: pool.per_user_limit_port ?? "",
    ranges: pool.ranges.map((row) => ({ range: row.range, seq: row.seq ?? "" })),
  };
}

function internalFields(pool: CGNATInternalPool): CGNATInternalPoolFields {
  return { name: pool.name, ranges: [...pool.ranges] };
}

function stubbed(): { service: typeof natService; sent: NATBatchRequest[] } {
  const sent: NATBatchRequest[] = [];
  const service = Object.create(natService) as typeof natService;
  service.batchConfigure = async (request) => {
    sent.push(request);
    return { success: true };
  };
  return { service, sent };
}

describe("ranges", () => {
  it("accepts prefixes with any host bits and ordered address ranges", () => {
    for (const value of ["192.0.2.1/32", "192.0.2.0/24", "192.0.2.1/24", "0.0.0.0/0", "10.0.0.1-10.0.0.9", " 10.0.0.1/32 "]) {
      assert.equal(isCGNATRange(value), true, value);
    }
    for (const value of ["", "192.0.2.1", " 100.64.0.1 ", "10.0.0.1 - 10.0.0.9", "192.0.2.0 /24", "192.0.2.0/ 24", "192.0.2", "192.0.2.01/32", "192.0.2.0/33", "192.0.2.0/08", "10.0.0.9-10.0.0.1", "10.0.0.1-", "a.b.c.d", "1.1.1.1/24/1", "1.1.1.1-1.1.1.2-1.1.1.3", "2001:db8::/64"]) {
      assert.equal(isCGNATRange(value), false, value);
    }
  });
});

describe("external pool problems", () => {
  it("checks the name on create only against external pools", () => {
    const fields = externalFields(EXTERNAL);
    assert.deepEqual(externalPoolProblem({ ...fields, name: "  " }, RANGES, []), { problem: "nameRequired", params: {} });
    assert.deepEqual(externalPoolProblem({ ...fields, name: "a b" }, RANGES, []), { problem: "nameInvalid", params: {} });
    assert.deepEqual(externalPoolProblem({ ...fields, name: ".x" }, RANGES, []), { problem: "nameInvalid", params: {} });
    assert.deepEqual(externalPoolProblem({ ...fields, name: " T-EXT " }, RANGES, ["T-EXT"]), { problem: "nameExists", params: { name: "T-EXT" } });
    assert.equal(externalPoolProblem({ ...fields, name: "T-INT" }, RANGES, ["T-EXT"]), null);
    assert.equal(externalPoolProblem({ ...fields, name: "_a.b+c-1" }, RANGES, []), null);
    assert.equal(externalPoolProblem(fields, RANGES, null), null);
  });

  it("checks the port range and the per-user port with their bounds", () => {
    const fields = externalFields(EXTERNAL);
    const portRange = { problem: "portRangeInvalid", params: { min: 1, max: 65535 } };
    for (const value of ["1024", "0-100", "100-65536", "2000-1000", "a-b", "1-2-3"]) {
      assert.deepEqual(externalPoolProblem({ ...fields, portRange: value }, RANGES, null), portRange, value);
    }
    assert.equal(externalPoolProblem({ ...fields, portRange: " 1-65535 " }, RANGES, null), null);
    assert.equal(externalPoolProblem({ ...fields, portRange: "" }, RANGES, null), null);
    const perUser = { problem: "perUserLimitInvalid", params: { min: 1, max: 65535 } };
    for (const value of ["0", "65536", "64e", "1.5", "-1"]) {
      assert.deepEqual(externalPoolProblem({ ...fields, perUserLimitPort: value }, RANGES, null), perUser, value);
    }
    assert.equal(externalPoolProblem({ ...fields, perUserLimitPort: " " }, RANGES, null), null);
  });

  it("checks the range rows", () => {
    const fields = externalFields(EXTERNAL);
    assert.deepEqual(externalPoolProblem({ ...fields, ranges: [] }, RANGES, null), { problem: "rangesRequired", params: {} });
    assert.deepEqual(externalPoolProblem({ ...fields, ranges: [{ range: " ", seq: "" }] }, RANGES, null), { problem: "rangesRequired", params: {} });
    assert.deepEqual(
      externalPoolProblem({ ...fields, ranges: [...fields.ranges, { range: "", seq: " 5 " }] }, RANGES, null),
      { problem: "seqWithoutRange", params: { seq: "5" } },
    );
    assert.deepEqual(
      externalPoolProblem({ ...fields, ranges: [{ range: "192.0.2.300", seq: "" }] }, RANGES, null),
      { problem: "rangeInvalid", params: { range: "192.0.2.300" } },
    );
    assert.deepEqual(
      externalPoolProblem({ ...fields, ranges: [...fields.ranges, { range: " 192.0.2.0/24 ", seq: "" }] }, RANGES, null),
      { problem: "rangeDuplicate", params: { range: "192.0.2.0/24" } },
    );
    for (const seq of ["0", "1000000", "x"]) {
      assert.deepEqual(
        externalPoolProblem({ ...fields, ranges: [{ range: "192.0.2.1/32", seq }] }, RANGES, null),
        { problem: "seqInvalid", params: { range: "192.0.2.1/32", min: 1, max: 999999 } },
        seq,
      );
    }
    assert.equal(externalPoolProblem({ ...fields, ranges: [...fields.ranges, { range: "", seq: "" }] }, RANGES, null), null);
  });
});

describe("internal pool problems", () => {
  it("checks the name, at least one range, the format and duplicates", () => {
    const fields = internalFields(INTERNAL);
    assert.equal(internalPoolProblem(fields, null), null);
    assert.deepEqual(internalPoolProblem({ ...fields, name: "" }, []), { problem: "nameRequired", params: {} });
    assert.deepEqual(internalPoolProblem({ ...fields, name: "T-INT" }, ["T-INT"]), { problem: "nameExists", params: { name: "T-INT" } });
    assert.equal(internalPoolProblem({ ...fields, name: "T-EXT" }, ["T-INT"]), null);
    assert.deepEqual(internalPoolProblem({ ...fields, ranges: [" "] }, null), { problem: "rangesRequired", params: {} });
    assert.deepEqual(internalPoolProblem({ ...fields, ranges: ["100.64.0.0/40"] }, null), { problem: "rangeInvalid", params: { range: "100.64.0.0/40" } });
    assert.deepEqual(
      internalPoolProblem({ ...fields, ranges: ["100.64.0.1/32", " 100.64.0.1/32"] }, null),
      { problem: "rangeDuplicate", params: { range: "100.64.0.1/32" } },
    );
  });
});

describe("internal pool add box", () => {
  it("merges the typed range once, trimmed, and ignores a blank or listed one", () => {
    const fields = internalFields(INTERNAL);
    assert.deepEqual(internalPoolWithDraft({ ...fields, ranges: ["100.64.0.0/24"] }, " 100.64.1.0/24 ").ranges, ["100.64.0.0/24", "100.64.1.0/24"]);
    assert.deepEqual(internalPoolWithDraft(fields, "  "), fields);
    assert.deepEqual(internalPoolWithDraft({ ...fields, ranges: ["100.64.0.0/24"] }, "100.64.0.0/24 ").ranges, ["100.64.0.0/24"]);
    assert.deepEqual(internalPoolProblem(internalPoolWithDraft({ ...fields, ranges: [] }, "100.64.0.0/40"), null), { problem: "rangeInvalid", params: { range: "100.64.0.0/40" } });
  });
});

describe("rule problems and helpers", () => {
  it("requires both pools and a free rule number", () => {
    assert.deepEqual(ruleProblem({ sourcePool: " ", translationPool: "T-EXT" }, RANGES, "100"), { problem: "sourcePoolRequired", params: {} });
    assert.deepEqual(ruleProblem({ sourcePool: "T-INT", translationPool: "" }, RANGES, "100"), { problem: "translationPoolRequired", params: {} });
    assert.equal(ruleProblem({ sourcePool: "T-INT", translationPool: "T-EXT" }, RANGES, "100"), null);
    assert.deepEqual(ruleProblem({ sourcePool: "T-INT", translationPool: "T-EXT" }, RANGES, null), { problem: "ruleNumbersExhausted", params: { min: 100, max: 999999 } });
  });

  it("numbers a new rule from the first free number from 100, null when none is free", () => {
    assert.equal(nextCGNATRuleNumber([], RANGES), "100");
    assert.equal(nextCGNATRuleNumber([{ rule_number: "100" }, { rule_number: "102" }, { rule_number: "5" }], RANGES), "101");
    assert.equal(nextCGNATRuleNumber([{ rule_number: "999998" }], RANGES), "100");
    const all = Array.from({ length: 999999 - 99 }, (_, i) => ({ rule_number: String(100 + i) }));
    assert.equal(nextCGNATRuleNumber(all, RANGES), null);
  });

  it("lists the pools other rules use, keeping the edited rule's own", () => {
    assert.deepEqual(poolsUsedByOtherRules(CONFIG.rules, "100"), { internal: new Set(["T-INT2"]), external: new Set(["T-EXT2"]) });
    assert.deepEqual(poolsUsedByOtherRules(CONFIG.rules, null), {
      internal: new Set(["T-INT", "T-INT2"]),
      external: new Set(["T-EXT", "T-EXT2"]),
    });
  });

  it("blocks deleting a pool a rule uses and the last rule while pools exist", () => {
    assert.deepEqual(poolDeleteProblem(CONFIG, "external", "T-EXT2"), { problem: "poolInUse", params: { name: "T-EXT2", rule: "101" } });
    assert.deepEqual(poolDeleteProblem(CONFIG, "internal", "T-INT"), { problem: "poolInUse", params: { name: "T-INT", rule: "100" } });
    const spare = { ...CONFIG, internal_pools: [...CONFIG.internal_pools, { name: "T-SPARE", ranges: ["10.0.0.0/24"] }] };
    assert.equal(poolDeleteProblem(spare, "internal", "T-SPARE"), null);
    assert.equal(ruleDeleteProblem(CONFIG, "101"), null);
    const one = { ...CONFIG, rules: [RULE] };
    assert.deepEqual(ruleDeleteProblem(one, "100"), { problem: "lastRule", params: {} });
    assert.equal(ruleDeleteProblem({ ...one, external_pools: [], internal_pools: [] }, "100"), null);
  });
});

describe("external pool ops", () => {
  it("creates the pool first, then the filled leaves and ranges with their seq", () => {
    const fields: CGNATExternalPoolFields = {
      name: " T-NEW ",
      portRange: " 2000-3000 ",
      perUserLimitPort: " 500 ",
      ranges: [{ range: " 192.0.2.0/24 ", seq: " 3 " }, { range: "198.51.100.1/32", seq: "" }, { range: "", seq: "" }],
    };
    assert.deepEqual(externalPoolOps(null, fields), [
      { op: "set_cgnat_pool_external" },
      { op: "set_cgnat_pool_external_port_range", value: "2000-3000" },
      { op: "set_cgnat_pool_external_per_user_limit_port", value: "500" },
      { op: "set_cgnat_pool_external_range", value: "192.0.2.0/24" },
      { op: "set_cgnat_pool_external_range_seq", value: "192.0.2.0/24|3" },
      { op: "set_cgnat_pool_external_range", value: "198.51.100.1/32" },
    ]);
    assert.deepEqual(
      externalPoolOps(null, { name: "T", portRange: "", perUserLimitPort: "", ranges: [{ range: "192.0.2.1/32", seq: "" }] }),
      [{ op: "set_cgnat_pool_external" }, { op: "set_cgnat_pool_external_range", value: "192.0.2.1/32" }],
    );
  });

  it("sends nothing for an untouched or padded edit", () => {
    assert.deepEqual(externalPoolOps(EXTERNAL, externalFields(EXTERNAL)), []);
    const padded = externalFields(EXTERNAL);
    padded.portRange = " 1024-65535 ";
    padded.perUserLimitPort = "2000 ";
    padded.ranges = [{ range: " 192.0.2.0/24", seq: "10 " }, { range: "198.51.100.1/32 ", seq: " " }, { range: "", seq: "" }];
    assert.deepEqual(externalPoolOps(EXTERNAL, padded), []);
  });

  it("replaces changed leaves and clears the per-user limit through its parent", () => {
    const fields = { ...externalFields(EXTERNAL), portRange: "2000-4000", perUserLimitPort: "100" };
    assert.deepEqual(externalPoolOps(EXTERNAL, fields), [
      { op: "set_cgnat_pool_external_port_range", value: "2000-4000" },
      { op: "set_cgnat_pool_external_per_user_limit_port", value: "100" },
    ]);
    const cleared = { ...externalFields(EXTERNAL), portRange: " ", perUserLimitPort: "" };
    assert.deepEqual(externalPoolOps(EXTERNAL, cleared), [
      { op: "delete_cgnat_pool_external_port_range" },
      { op: "delete_cgnat_pool_external_per_user_limit" },
    ]);
  });

  it("diffs ranges by value: removed, added, seq changed, set and cleared", () => {
    const fields = externalFields(EXTERNAL);
    fields.ranges = [
      { range: "192.0.2.0/24", seq: "" },
      { range: "198.51.100.1/32", seq: "7" },
      { range: "203.0.113.1-203.0.113.9", seq: "" },
    ];
    assert.deepEqual(externalPoolOps(EXTERNAL, fields), [
      { op: "delete_cgnat_pool_external_range_seq", value: "192.0.2.0/24" },
      { op: "set_cgnat_pool_external_range_seq", value: "198.51.100.1/32|7" },
      { op: "set_cgnat_pool_external_range", value: "203.0.113.1-203.0.113.9" },
    ]);
    const changedSeq = externalFields(EXTERNAL);
    changedSeq.ranges = [{ range: "192.0.2.0/24", seq: "11" }];
    assert.deepEqual(externalPoolOps(EXTERNAL, changedSeq), [
      { op: "delete_cgnat_pool_external_range", value: "198.51.100.1/32" },
      { op: "set_cgnat_pool_external_range_seq", value: "192.0.2.0/24|11" },
    ]);
  });
});

describe("internal pool ops", () => {
  it("creates the pool with its values and diffs an edit per value", () => {
    assert.deepEqual(internalPoolOps(null, { name: "T", ranges: [" 100.64.0.0/24 ", ""] }), [
      { op: "set_cgnat_pool_internal" },
      { op: "set_cgnat_pool_internal_range", value: "100.64.0.0/24" },
    ]);
    assert.deepEqual(internalPoolOps(INTERNAL, { name: "T-INT", ranges: [" 100.64.0.0/24", "100.64.1.1-100.64.1.20 "] }), []);
    assert.deepEqual(internalPoolOps(INTERNAL, { name: "T-INT", ranges: ["100.64.0.0/24", "100.64.2.0/24"] }), [
      { op: "delete_cgnat_pool_internal_range", value: "100.64.1.1-100.64.1.20" },
      { op: "set_cgnat_pool_internal_range", value: "100.64.2.0/24" },
    ]);
  });
});

describe("rule, log allocation and remove ops", () => {
  it("creates a rule with both pools and re-points only changed pools", () => {
    assert.deepEqual(ruleOps(null, { sourcePool: " T-INT ", translationPool: "T-EXT" }), [
      { op: "set_cgnat_rule" },
      { op: "set_cgnat_rule_source_pool", value: "T-INT" },
      { op: "set_cgnat_rule_translation_pool", value: "T-EXT" },
    ]);
    assert.deepEqual(ruleOps(RULE, { sourcePool: "T-INT", translationPool: "T-EXT" }), []);
    assert.deepEqual(ruleOps(RULE, { sourcePool: "T-INT", translationPool: "T-EXT2" }), [
      { op: "set_cgnat_rule_translation_pool", value: "T-EXT2" },
    ]);
    assert.deepEqual(ruleOps(RULE, { sourcePool: "T-INT2", translationPool: "T-EXT" }), [
      { op: "set_cgnat_rule_source_pool", value: "T-INT2" },
    ]);
  });

  it("sets or deletes the log flag only on a change, and removes the whole tree", () => {
    assert.deepEqual(logAllocationOps(false, true), [{ op: "set_cgnat_log_allocation" }]);
    assert.deepEqual(logAllocationOps(true, false), [{ op: "delete_cgnat_log_allocation" }]);
    assert.deepEqual(logAllocationOps(true, true), []);
    assert.deepEqual(removeCGNATOps(), [{ op: "delete_cgnat" }]);
    assert.deepEqual(poolDeleteOps("external"), [{ op: "delete_cgnat_pool_external" }]);
    assert.deepEqual(poolDeleteOps("internal"), [{ op: "delete_cgnat_pool_internal" }]);
  });
});

describe("op coverage", () => {
  // Backend `set_|delete_` CGNAT ops on NATBatchBuilder, minus the three left unemitted by design:
  // delete_cgnat_rule_source_pool / delete_cgnat_rule_translation_pool (both pools are required on a
  // rule) and delete_cgnat_pool_external_per_user_limit_port (leaves an empty `per-user-limit {}`).
  const EXPECTED = [
    "delete_cgnat",
    "delete_cgnat_log_allocation",
    "delete_cgnat_pool_external",
    "delete_cgnat_pool_external_per_user_limit",
    "delete_cgnat_pool_external_port_range",
    "delete_cgnat_pool_external_range",
    "delete_cgnat_pool_external_range_seq",
    "delete_cgnat_pool_internal",
    "delete_cgnat_pool_internal_range",
    "delete_cgnat_rule",
    "set_cgnat_log_allocation",
    "set_cgnat_pool_external",
    "set_cgnat_pool_external_per_user_limit_port",
    "set_cgnat_pool_external_port_range",
    "set_cgnat_pool_external_range",
    "set_cgnat_pool_external_range_seq",
    "set_cgnat_pool_internal",
    "set_cgnat_pool_internal_range",
    "set_cgnat_rule",
    "set_cgnat_rule_source_pool",
    "set_cgnat_rule_translation_pool",
  ];

  it("emits every reachable CGNAT op", async () => {
    const ops: NATBatchOperation[] = [];
    const full = externalFields(EXTERNAL);
    const emptied: CGNATExternalPoolFields = { name: "T-EXT", portRange: "", perUserLimitPort: "", ranges: [{ range: "192.0.2.0/24", seq: "" }] };
    const added: CGNATExternalPoolFields = { ...full, ranges: [...full.ranges, { range: "203.0.113.5/32", seq: "4" }] };
    ops.push(...externalPoolOps(null, full), ...externalPoolOps(EXTERNAL, emptied), ...externalPoolOps(EXTERNAL, added));
    ops.push(...internalPoolOps(null, internalFields(INTERNAL)), ...internalPoolOps(INTERNAL, { name: "T-INT", ranges: ["10.0.0.0/24"] }));
    ops.push(...ruleOps(null, { sourcePool: "T-INT", translationPool: "T-EXT" }));
    ops.push(...logAllocationOps(false, true), ...logAllocationOps(true, false), ...removeCGNATOps());
    ops.push(...poolDeleteOps("external"), ...poolDeleteOps("internal"));
    // Rule delete goes through the reorder route (one commit with the compaction).
    const { apiClient } = await import("./client");
    const original = { post: apiClient.post, getConfig: natService.getConfig };
    natService.getConfig = async () => ({
      source_rules: [], destination_rules: [], static_rules: [], total: 1, by_type: {}, cgnat: CONFIG,
    });
    const reorderOps: string[] = [];
    apiClient.post = (async (endpoint: string, body: unknown) => {
      const items = (body as { nat_type?: string; rules?: { new_number: number | null }[] }).rules ?? [];
      if (
        endpoint === "/vyos/nat/reorder" &&
        (body as { nat_type?: string }).nat_type === "cgnat" &&
        items.some((item) => item.new_number === null)
      ) {
        reorderOps.push("delete_cgnat_rule");
      }
      return { success: true };
    }) as typeof apiClient.post;
    try {
      await natService.deleteAndCompactCGNATRules("100");
    } finally {
      apiClient.post = original.post;
      natService.getConfig = original.getConfig;
    }
    const emitted = new Set([...ops.map((op) => op.op), ...reorderOps]);
    assert.deepEqual([...emitted].sort(), [...EXPECTED].sort());
  });
});

describe("service", () => {
  it("posts each save with its pool name or rule number and skips an empty diff", async () => {
    const { service, sent } = stubbed();
    await service.saveCGNATExternalPool(null, { name: " T-NEW ", portRange: "", perUserLimitPort: "", ranges: [{ range: " 192.0.2.1/32 ", seq: "" }] });
    await service.saveCGNATExternalPool(EXTERNAL, externalFields(EXTERNAL));
    await service.saveCGNATExternalPool(EXTERNAL, { ...externalFields(EXTERNAL), perUserLimitPort: " " });
    await service.saveCGNATInternalPool(INTERNAL, { name: "T-INT", ranges: ["100.64.0.0/24"] });
    await service.saveCGNATRule(null, "102", { sourcePool: "T-INT", translationPool: "T-EXT" });
    await service.saveCGNATRule(RULE, "999", { sourcePool: "T-INT", translationPool: "T-EXT2" });
    await service.saveCGNATRule(RULE, "999", { sourcePool: "T-INT", translationPool: "T-EXT" });
    await service.deleteCGNATPool("internal", "T-INT2");
    await service.setCGNATLogAllocation(false, true);
    await service.setCGNATLogAllocation(true, true);
    await service.removeCGNAT();
    assert.deepEqual(sent, [
      {
        item_name: "T-NEW",
        nat_type: "cgnat",
        operations: [{ op: "set_cgnat_pool_external" }, { op: "set_cgnat_pool_external_range", value: "192.0.2.1/32" }],
      },
      { item_name: "T-EXT", nat_type: "cgnat", operations: [{ op: "delete_cgnat_pool_external_per_user_limit" }] },
      {
        item_name: "T-INT",
        nat_type: "cgnat",
        operations: [{ op: "delete_cgnat_pool_internal_range", value: "100.64.1.1-100.64.1.20" }],
      },
      {
        rule_number: "102",
        nat_type: "cgnat",
        operations: [
          { op: "set_cgnat_rule" },
          { op: "set_cgnat_rule_source_pool", value: "T-INT" },
          { op: "set_cgnat_rule_translation_pool", value: "T-EXT" },
        ],
      },
      { rule_number: "100", nat_type: "cgnat", operations: [{ op: "set_cgnat_rule_translation_pool", value: "T-EXT2" }] },
      { item_name: "T-INT2", nat_type: "cgnat", operations: [{ op: "delete_cgnat_pool_internal" }] },
      { nat_type: "cgnat", operations: [{ op: "set_cgnat_log_allocation" }] },
      { nat_type: "cgnat", operations: [{ op: "delete_cgnat" }] },
    ]);
  });

  it("re-sends the remaining rules compacted from 100 when deleting a rule", async () => {
    const { apiClient } = await import("./client");
    const original = { post: apiClient.post, getConfig: natService.getConfig };
    let posted: unknown = null;
    natService.getConfig = async () => ({
      source_rules: [], destination_rules: [], static_rules: [], total: 2, by_type: {}, cgnat: CONFIG,
    });
    apiClient.post = (async (endpoint: string, body: unknown) => {
      posted = { endpoint, body };
      return { success: true };
    }) as typeof apiClient.post;
    try {
      await natService.deleteAndCompactCGNATRules("100");
    } finally {
      apiClient.post = original.post;
      natService.getConfig = original.getConfig;
    }
    assert.deepEqual(posted, {
      endpoint: "/vyos/nat/reorder",
      body: {
        nat_type: "cgnat",
        rules: [
          { old_number: "100", new_number: null, rule_data: null },
          { old_number: "101", new_number: "100", rule_data: { source_pool: "T-INT2", translation_pool: "T-EXT2" } },
        ],
      },
    });
  });

  it("throws the device error of a rejected batch or rule delete as an ApiError", async () => {
    const { apiClient } = await import("./client");
    const original = { post: apiClient.post, getConfig: natService.getConfig };
    natService.getConfig = async () => ({
      source_rules: [], destination_rules: [], static_rules: [], total: 2, by_type: {}, cgnat: CONFIG,
    });
    apiClient.post = (async () => ({ success: false, error: "Rule must be defined!" })) as typeof apiClient.post;
    try {
      await assert.rejects(
        natService.removeCGNAT(),
        (err: unknown) => !(err instanceof Error) && (err as { message: string }).message === "Rule must be defined!",
      );
      await assert.rejects(
        natService.deleteAndCompactCGNATRules("101"),
        (err: unknown) => !(err instanceof Error) && (err as { message: string }).message === "Rule must be defined!",
      );
      apiClient.post = (async () => ({ success: false })) as typeof apiClient.post;
      await assert.rejects(natService.setCGNATLogAllocation(false, true), (err: unknown) => (err as { message: string }).message === "");
    } finally {
      apiClient.post = original.post;
      natService.getConfig = original.getConfig;
    }
  });

  it("does not post an unchanged edit", async () => {
    const { apiClient } = await import("./client");
    const original = apiClient.post;
    let posts = 0;
    apiClient.post = (async () => {
      posts += 1;
      return { success: true };
    }) as typeof apiClient.post;
    try {
      await natService.saveCGNATExternalPool(EXTERNAL, externalFields(EXTERNAL));
      await natService.saveCGNATInternalPool(INTERNAL, internalFields(INTERNAL));
      await natService.saveCGNATRule(RULE, "100", { sourcePool: "T-INT", translationPool: "T-EXT" });
      await natService.setCGNATLogAllocation(false, false);
      assert.equal(posts, 0);
    } finally {
      apiClient.post = original;
    }
  });
});

describe("served bounds", () => {
  it("are null until loaded and on a version without nat cgnat", () => {
    const shared = { rule_number: { min: 1, max: 999999 }, backend_weight: { min: 1, max: 100 } };
    assert.equal(cgnatRanges(null), null);
    assert.equal(cgnatRanges({ ranges: shared }), null);
    assert.deepEqual(cgnatRanges({ ranges: { ...shared, ...RANGES } }), RANGES);
  });
});
