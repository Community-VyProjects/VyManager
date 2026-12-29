import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  QOS_RED_DEFAULT_MAXIMUM_THRESHOLD,
  normalizePolicyDraft,
  qosBindingDraft,
  qosBindingHasChanges,
  qosBindingProblem,
  qosBindingSaveOps,
  qosClassDraft,
  qosDeleteBindingOps,
  qosDeleteOps,
  qosDeletePolicyOps,
  qosDeleteSubjectPresent,
  qosDeleteTmgOps,
  qosMatchDraft,
  qosPolicyBindings,
  qosPolicyDraft,
  qosPolicyHasChanges,
  qosPolicyProblem,
  qosPolicySaveOps,
  qosTmgDraft,
  qosTmgHasChanges,
  qosTmgProblem,
  qosTmgSaveOps,
  type QoSClassDraft,
  type QoSMatchDraft,
  type QoSPolicyDraft,
  type QoSProblem,
  type QoSTmgDraft,
} from "./qos-save-ops";
import {
  qosService,
  type BatchOperation,
  type QoSCapabilities,
  type QoSClass,
  type QoSInterface,
  type QoSLeafTable,
  type QoSMatchAddr,
  type QoSMatchRule,
  type QoSPolicy,
  type QoSTrafficMatchGroup,
} from "./qos";
import { apiClient } from "./client";
import type { NumberRange } from "../validators/number-range";

// ---------------------------------------------------------------------------
// Capabilities as QoSBatchBuilder.get_capabilities() serves them (1.4 / 1.5)
// ---------------------------------------------------------------------------

const U32 = 4294967295;
const r = (min: number, max: number): NumberRange => ({ min, max });
const CODEL: QoSLeafTable = { "codel-quantum": r(0, 1048576), flows: r(1, 65536), interval: r(0, U32), target: r(0, U32) };

function curves(): QoSLeafTable {
  const out: QoSLeafTable = {};
  for (const c of ["linkshare", "realtime", "upperlimit"]) {
    out[`${c}/d`] = r(0, 65535);
    out[`${c}/m1`] = null;
    out[`${c}/m2`] = null;
  }
  return out;
}

function addr(p: string): QoSLeafTable {
  return {
    [`${p}/destination/address`]: null,
    [`${p}/destination/port`]: r(1, 65535),
    [`${p}/dscp`]: r(0, 63),
    [`${p}/max-length`]: r(1, 65535),
    [`${p}/protocol`]: r(0, 255),
    [`${p}/source/address`]: null,
    [`${p}/source/port`]: r(1, 65535),
  };
}

const MATCH: QoSLeafTable = {
  description: null,
  "ether/destination": null,
  "ether/protocol": r(1, 65535),
  "ether/source": null,
  interface: null,
  ...addr("ip"),
  ...addr("ipv6"),
  mark: r(0, U32),
  vif: r(0, 4095),
};
const MATCH_FLAGS = ["ip/tcp/ack", "ip/tcp/syn", "ipv6/tcp/ack", "ipv6/tcp/syn"];

const CLASS: Record<string, QoSLeafTable> = {
  limiter: { bandwidth: null, burst: null, description: null, exceed: null, mtu: r(256, 65535), "not-exceed": null, priority: r(0, 20) },
  "priority-queue": { ...CODEL, description: null, "queue-limit": r(1, U32), "queue-type": null },
  "round-robin": { ...CODEL, description: null, quantum: r(1, U32), "queue-limit": r(1, U32), "queue-type": null },
  shaper: {
    ...CODEL,
    "average-packet": r(16, 10240),
    bandwidth: null,
    burst: null,
    ceiling: null,
    description: null,
    "mark-probability": r(1, U32),
    "maximum-threshold": r(0, 4096),
    "minimum-threshold": r(0, 4096),
    priority: r(0, 20),
    "queue-limit": r(1, U32),
    "queue-type": null,
    "set-dscp": r(0, 63),
  },
  "shaper-hfsc": { description: null, ...curves() },
};

function without(table: QoSLeafTable, ...keys: string[]): QoSLeafTable {
  return Object.fromEntries(Object.entries(table).filter(([k]) => !keys.includes(k)));
}

const DEFAULT: Record<string, QoSLeafTable> = {
  limiter: without(CLASS.limiter, "description", "priority"),
  "priority-queue": without(CLASS["priority-queue"], "description"),
  "round-robin": without(CLASS["round-robin"], "description", "quantum"),
  shaper: { ...without(CLASS.shaper, "description"), priority: r(0, 7) },
  "shaper-hfsc": curves(),
};

function policyLeaves(v15: boolean): Record<string, QoSLeafTable> {
  return {
    cake: { bandwidth: null, description: null, rtt: v15 ? r(1, 1000000000) : r(1, 3600000) },
    "drop-tail": { description: null, "queue-limit": r(1, U32) },
    "fair-queue": { description: null, "hash-interval": v15 ? r(0, 2147483647) : r(0, 127), "queue-limit": r(1, 127) },
    "fq-codel": { ...CODEL, description: null, "queue-limit": r(2, 10999) },
    limiter: { description: null },
    "network-emulator": {
      bandwidth: null,
      corruption: r(0, 100),
      delay: r(0, 65535),
      description: null,
      duplicate: r(0, 100),
      loss: r(0, 100),
      "queue-limit": r(1, U32),
      reordering: r(0, 100),
    },
    "priority-queue": { description: null },
    "random-detect": { bandwidth: null, description: null },
    "rate-control": { bandwidth: null, burst: null, description: null, latency: r(0, 4096) },
    "round-robin": { description: null },
    shaper: { bandwidth: null, description: null },
    "shaper-hfsc": { bandwidth: null, description: null },
  };
}

const POLICY_TYPES = Object.keys(policyLeaves(true));

function caps(v15: boolean): QoSCapabilities {
  return {
    version: v15 ? "1.5" : "1.4",
    features: { traffic_match_group: v15, class_match_group: v15, cake_flow_isolation_single: v15 },
    values: {
      policy_types: POLICY_TYPES,
      ingress_policy_types: ["limiter"],
      egress_policy_types: POLICY_TYPES.filter((t) => t !== "limiter"),
      flow_isolation_modes: ["blind", "dst-host", "dual-dst-host", "dual-src-host", "flow", "host", "src-host", "triple-isolate"],
      queue_types: ["drop-tail", "fair-queue", "fq-codel", "priority", "random-detect"],
      exceed_actions: ["continue", "drop", "ok", "reclassify", "pipe"],
      dscp_names: ["default", "EF", "AF11", "CS1"],
      ether_protocols: ["all", "802.1Q", "arp", "ip", "ipv6"],
      ip_protocols: ["ip", "icmp", "tcp", "udp"],
    },
    leaves: {
      policy: policyLeaves(v15),
      policy_flags: v15 ? { cake: ["ack-filter", "ack-filter/aggressive", "no-split-gso"] } : {},
      class: CLASS,
      default: DEFAULT,
      class_id: { limiter: r(1, 4090), "priority-queue": r(1, 7), "round-robin": r(1, 4095), shaper: r(2, 4095), "shaper-hfsc": r(1, 4095) },
      precedence_id: r(0, 7),
      precedence: {
        "average-packet": r(16, 10240),
        "mark-probability": r(1, U32),
        "maximum-threshold": r(0, 4096),
        "minimum-threshold": r(0, 4096),
        "queue-limit": r(1, U32),
      },
      match: MATCH,
      match_flags: MATCH_FLAGS,
      tmg_match: v15 ? without(MATCH, "interface", "ether/destination", "ether/protocol", "ether/source") : {},
      tmg_match_flags: v15 ? MATCH_FLAGS : [],
    },
  };
}

const CAPS15 = caps(true);
const CAPS14 = caps(false);

// ---------------------------------------------------------------------------
// Fixtures: a valid sample for every leaf, and draft -> config (the parse)
// ---------------------------------------------------------------------------

function sample(leaf: string, range: NumberRange | null): string {
  if (range) return String(range.min === 0 ? 1 : range.min);
  if (leaf === "description" || leaf.endsWith("/description")) return "a, b";
  if (leaf === "exceed" || leaf === "not-exceed") return "drop";
  if (leaf === "queue-type") return "fq-codel";
  if (leaf === "interface") return "eth1";
  return `${leaf.split("/").pop()}-v`;
}

function filled(table: QoSLeafTable, keep: (leaf: string) => boolean = () => true): Record<string, string> {
  return Object.fromEntries(Object.entries(table).filter(([leaf]) => keep(leaf)).map(([leaf, range]) => [leaf, sample(leaf, range)]));
}

/** Every match leaf of one family (ip and ipv6 never share a match). */
function fullMatch(name: string, table: QoSLeafTable, flags: string[], family: "ip" | "ipv6"): QoSMatchDraft {
  const other = family === "ip" ? "ipv6/" : "ip/";
  return {
    name,
    values: filled(table, (leaf) => !leaf.startsWith(other)),
    flags: flags.filter((f) => f.startsWith(`${family}/`)),
  };
}

function fullClass(type: string, id: string, c: QoSCapabilities): QoSClassDraft {
  return {
    id,
    values: filled(c.leaves.class[type]),
    matchGroups: c.features.class_match_group ? ["g1"] : [],
    matches: [fullMatch("m4", c.leaves.match, c.leaves.match_flags, "ip"), fullMatch("m6", c.leaves.match, c.leaves.match_flags, "ipv6")],
  };
}

function fullPolicy(type: string, c: QoSCapabilities, name = `p-${type}`): QoSPolicyDraft {
  const draft = qosPolicyDraft(null, type);
  draft.name = name;
  draft.values = filled(c.leaves.policy[type]);
  // The deepest of each flag tree (a child implies its parent), as the parse loads it.
  const flags = c.leaves.policy_flags[type] ?? [];
  draft.flags = flags.filter((f) => !flags.some((other) => other.startsWith(`${f}/`)));
  if (type === "cake") {
    draft.flowIsolationModes = ["dst-host"];
    draft.flowIsolationNat = true;
  }
  if (type === "random-detect") {
    draft.precedences = [
      { id: "1", values: { "average-packet": "1024", "mark-probability": "10", "maximum-threshold": "20", "minimum-threshold": "5", "queue-limit": "30" } },
    ];
  }
  if (c.leaves.class[type]) {
    const id = String(c.leaves.class_id[type].min);
    draft.classes = [fullClass(type, id, c)];
  }
  if (c.leaves.default[type]) draft.default = { id: "default", values: filled(c.leaves.default[type]), matchGroups: [], matches: [] };
  return draft;
}

function addrOf(values: Record<string, string>, flags: string[], p: string): QoSMatchAddr | null {
  if (!Object.keys(values).some((k) => k.startsWith(`${p}/`)) && !flags.some((f) => f.startsWith(`${p}/`))) return null;
  return {
    destination_address: values[`${p}/destination/address`] ?? null,
    destination_port: values[`${p}/destination/port`] ?? null,
    source_address: values[`${p}/source/address`] ?? null,
    source_port: values[`${p}/source/port`] ?? null,
    dscp: values[`${p}/dscp`] ?? null,
    max_length: values[`${p}/max-length`] ?? null,
    protocol: values[`${p}/protocol`] ?? null,
    tcp_ack: flags.includes(`${p}/tcp/ack`),
    tcp_syn: flags.includes(`${p}/tcp/syn`),
  };
}

function ruleOf(m: QoSMatchDraft): QoSMatchRule {
  const v = m.values;
  const hasEther = Object.keys(v).some((k) => k.startsWith("ether/"));
  return {
    name: m.name,
    description: v.description ?? null,
    interface: v.interface ?? null,
    mark: v.mark ?? null,
    vif: v.vif ?? null,
    ether: hasEther ? { destination: v["ether/destination"] ?? null, source: v["ether/source"] ?? null, protocol: v["ether/protocol"] ?? null } : null,
    ip: addrOf(v, m.flags, "ip"),
    ipv6: addrOf(v, m.flags, "ipv6"),
  };
}

function curveOf(v: Record<string, string>, c: string) {
  if (![`${c}/d`, `${c}/m1`, `${c}/m2`].some((k) => v[k] !== undefined)) return null;
  return { d: v[`${c}/d`] ?? null, m1: v[`${c}/m1`] ?? null, m2: v[`${c}/m2`] ?? null };
}

function classOf(d: QoSClassDraft): QoSClass {
  const v = d.values;
  const g = (k: string) => v[k] ?? null;
  return {
    class_id: d.id,
    description: g("description"),
    average_packet: g("average-packet"),
    bandwidth: g("bandwidth"),
    burst: g("burst"),
    ceiling: g("ceiling"),
    codel_quantum: g("codel-quantum"),
    exceed: g("exceed"),
    flows: g("flows"),
    interval: g("interval"),
    mark_probability: g("mark-probability"),
    maximum_threshold: g("maximum-threshold"),
    minimum_threshold: g("minimum-threshold"),
    mtu: g("mtu"),
    not_exceed: g("not-exceed"),
    priority: g("priority"),
    quantum: g("quantum"),
    queue_limit: g("queue-limit"),
    queue_type: g("queue-type"),
    set_dscp: g("set-dscp"),
    target: g("target"),
    linkshare: curveOf(v, "linkshare"),
    realtime: curveOf(v, "realtime"),
    upperlimit: curveOf(v, "upperlimit"),
    match_groups: [...d.matchGroups],
    matches: d.matches.map(ruleOf),
  };
}

/** What GET /config returns once the draft is committed. */
function policyOf(d: QoSPolicyDraft): QoSPolicy {
  const v = d.values;
  const g = (k: string) => v[k] ?? null;
  return {
    type: d.type,
    name: d.name,
    description: g("description"),
    bandwidth: g("bandwidth"),
    rtt: g("rtt"),
    queue_limit: g("queue-limit"),
    hash_interval: g("hash-interval"),
    codel_quantum: g("codel-quantum"),
    flows: g("flows"),
    interval: g("interval"),
    target: g("target"),
    corruption: g("corruption"),
    delay: g("delay"),
    duplicate: g("duplicate"),
    loss: g("loss"),
    reordering: g("reordering"),
    burst: g("burst"),
    latency: g("latency"),
    flow_isolation_modes: [...d.flowIsolationModes],
    flow_isolation_nat: d.flowIsolationNat,
    ack_filter: d.flags.includes("ack-filter/aggressive") ? "aggressive" : d.flags.includes("ack-filter") ? "filter" : null,
    no_split_gso: d.flags.includes("no-split-gso"),
    classes: d.classes.map(classOf),
    default: d.default ? classOf(d.default) : null,
    precedences: d.precedences.map((p) => ({
      precedence: p.id,
      average_packet: p.values["average-packet"] ?? null,
      mark_probability: p.values["mark-probability"] ?? null,
      maximum_threshold: p.values["maximum-threshold"] ?? null,
      minimum_threshold: p.values["minimum-threshold"] ?? null,
      queue_limit: p.values["queue-limit"] ?? null,
    })),
  };
}

function tmgOf(d: QoSTmgDraft): QoSTrafficMatchGroup {
  return { name: d.name, description: d.description || null, match_groups: [...d.matchGroups], matches: d.matches.map(ruleOf) };
}

const clone = <T,>(value: T): T => structuredClone(value);

// Every op name any save or delete helper emitted, checked at the end.
const emitted = new Set<string>();
function record(ops: BatchOperation[]): BatchOperation[] {
  for (const op of ops) emitted.add(op.op);
  return ops;
}

function savePolicy(original: QoSPolicy | null, draft: QoSPolicyDraft, c: QoSCapabilities = CAPS15): BatchOperation[] {
  return record(qosPolicySaveOps(original, draft, c));
}

function saveTmg(original: QoSTrafficMatchGroup | null, draft: QoSTmgDraft, c: QoSCapabilities = CAPS15): BatchOperation[] {
  return record(qosTmgSaveOps(original, draft, c));
}

const op = (name: string, value?: string): BatchOperation => (value === undefined ? { op: name } : { op: name, value });

/** Every builder op (`inspect.getmembers(QoSBatchBuilder)` set_/delete_ names). */
const ALL_OPS = [
  "delete_cake_flow_isolation", "delete_cake_flow_isolation_mode", "delete_cake_flow_isolation_nat", "delete_class",
  "delete_class_field", "delete_class_match", "delete_class_match_field", "delete_class_match_flag",
  "delete_class_match_group", "delete_interface", "delete_interface_egress", "delete_interface_ingress", "delete_policy",
  "delete_policy_field", "delete_policy_flag", "delete_precedence", "delete_precedence_field", "delete_qos", "delete_tmg",
  "delete_tmg_description", "delete_tmg_match", "delete_tmg_match_field", "delete_tmg_match_flag", "delete_tmg_match_group",
  "set_cake_flow_isolation", "set_cake_flow_isolation_nat", "set_class", "set_class_field", "set_class_match",
  "set_class_match_field", "set_class_match_flag", "set_class_match_group", "set_interface_egress",
  "set_interface_ingress", "set_policy", "set_policy_field", "set_policy_flag", "set_precedence", "set_precedence_field",
  "set_tmg", "set_tmg_description", "set_tmg_match", "set_tmg_match_field", "set_tmg_match_flag", "set_tmg_match_group",
];

function fields(ops: BatchOperation[], name: string): string[] {
  return ops.filter((o) => o.op === name).map((o) => o.value ?? "");
}

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------

describe("create", () => {
  for (const c of [CAPS15, CAPS14]) {
    for (const type of POLICY_TYPES) {
      it(`${type} (${c.version}) sets the bare policy first, then every leaf`, () => {
        const draft = fullPolicy(type, c);
        assert.equal(qosPolicyProblem(null, draft, c, []), null);
        const ops = savePolicy(null, draft, c);
        const name = draft.name;
        assert.deepEqual(ops[0], op("set_policy", `${type},${name}`));
        assert.ok(ops.every((o) => !o.op.startsWith("delete_")));
        const setLeaves = fields(ops, "set_policy_field").map((v) => v.split(",")[2]);
        assert.deepEqual(setLeaves.sort(), Object.keys(c.leaves.policy[type]).sort());
        assert.deepEqual(
          fields(ops, "set_policy_flag").map((v) => v.split(",")[2]),
          type === "cake" && c.version === "1.5" ? ["ack-filter/aggressive", "no-split-gso"] : [],
        );
        if (c.leaves.class[type]) {
          const id = String(c.leaves.class_id[type].min);
          assert.ok(ops.some((o) => o.op === "set_class" && o.value === `${type},${name},${id}`));
          assert.ok(ops.some((o) => o.op === "set_class" && o.value === `${type},${name},default`));
          const classLeaves = fields(ops, "set_class_field").filter((v) => v.split(",")[2] === id).map((v) => v.split(",")[3]);
          assert.deepEqual(classLeaves.sort(), Object.keys(c.leaves.class[type]).sort());
          const defaultLeaves = fields(ops, "set_class_field").filter((v) => v.split(",")[2] === "default").map((v) => v.split(",")[3]);
          assert.deepEqual(defaultLeaves.sort(), Object.keys(c.leaves.default[type]).sort());
          const matchLeaves = fields(ops, "set_class_match_field").map((v) => v.split(",")[4]);
          assert.deepEqual([...new Set(matchLeaves)].sort(), Object.keys(c.leaves.match).sort());
          assert.deepEqual(fields(ops, "set_class_match_flag").map((v) => v.split(",")[4]).sort(), [...MATCH_FLAGS].sort());
          assert.deepEqual(fields(ops, "set_class_match_group"), c.version === "1.5" ? [`${type},${name},${id},g1`] : []);
        }
      });
    }
  }

  it("shaper-hfsc: exact ops in order", () => {
    const draft = qosPolicyDraft(null, "shaper-hfsc");
    draft.name = "wan";
    draft.values = { bandwidth: "100mbit", description: "up, link" };
    draft.classes = [{ id: "10", values: { "linkshare/m2": "50%", "realtime/d": "5" }, matchGroups: [], matches: [{ name: "voip", values: { "ip/dscp": "EF" }, flags: ["ip/tcp/syn"] }] }];
    draft.default = { id: "default", values: { "linkshare/m2": "10%" }, matchGroups: [], matches: [] };
    assert.deepEqual(savePolicy(null, draft), [
      op("set_policy", "shaper-hfsc,wan"),
      op("set_policy_field", "shaper-hfsc,wan,bandwidth,100mbit"),
      op("set_policy_field", "shaper-hfsc,wan,description,up, link"),
      op("set_class", "shaper-hfsc,wan,10"),
      op("set_class_field", "shaper-hfsc,wan,10,linkshare/m2,50%"),
      op("set_class_field", "shaper-hfsc,wan,10,realtime/d,5"),
      op("set_class_match", "shaper-hfsc,wan,10,voip"),
      op("set_class_match_field", "shaper-hfsc,wan,10,voip,ip/dscp,EF"),
      op("set_class_match_flag", "shaper-hfsc,wan,10,voip,ip/tcp/syn"),
      op("set_class", "shaper-hfsc,wan,default"),
      op("set_class_field", "shaper-hfsc,wan,default,linkshare/m2,10%"),
    ]);
  });

  it("a policy with no leaves is the bare node; padded values are trimmed", () => {
    const draft = qosPolicyDraft(null, "cake");
    draft.name = " q1 ";
    draft.values = { bandwidth: "  ", rtt: " 50 " };
    assert.deepEqual(savePolicy(null, draft), [op("set_policy", "cake,q1"), op("set_policy_field", "cake,q1,rtt,50")]);
    const bare = qosPolicyDraft(null, "drop-tail");
    bare.name = "dt";
    assert.deepEqual(savePolicy(null, bare), [op("set_policy", "drop-tail,dt")]);
  });

  it("blank rows the user added and never filled are dropped", () => {
    const draft = qosPolicyDraft(null, "shaper");
    draft.name = "s";
    draft.classes = [{ id: "", values: {}, matchGroups: [], matches: [] }];
    draft.precedences = [{ id: "", values: {} }];
    assert.deepEqual(savePolicy(null, draft), [op("set_policy", "shaper,s")]);
  });
});

// ---------------------------------------------------------------------------
// Edit
// ---------------------------------------------------------------------------

describe("edit", () => {
  for (const c of [CAPS15, CAPS14]) {
    for (const type of POLICY_TYPES) {
      it(`${type} (${c.version}) with no change emits nothing`, () => {
        const original = policyOf(fullPolicy(type, c));
        assert.deepEqual(savePolicy(original, qosPolicyDraft(original), c), []);
        assert.equal(qosPolicyHasChanges(original, qosPolicyDraft(original), c), false);
        assert.equal(qosPolicyProblem(original, qosPolicyDraft(original), c, [original]), null);
      });

      it(`${type} (${c.version}) emptied: one delete per leaf or container, never the policy`, () => {
        const draft = fullPolicy(type, c);
        const original = policyOf(draft);
        const emptied = qosPolicyDraft(original);
        emptied.values = {};
        emptied.flags = [];
        emptied.flowIsolationModes = [];
        emptied.flowIsolationNat = false;
        emptied.precedences = emptied.precedences.map((p) => ({ ...p, values: {} }));
        emptied.classes = emptied.classes.map((cls) => ({
          ...cls,
          values: {},
          matchGroups: [],
          matches: cls.matches.map((m) => ({ ...m, values: {}, flags: [] })),
        }));
        if (emptied.default) emptied.default = { ...emptied.default, values: {} };
        const ops = savePolicy(original, emptied, c);
        assert.ok(ops.every((o) => o.op.startsWith("delete_")), JSON.stringify(ops));
        assert.ok(!ops.some((o) => ["delete_policy", "delete_class", "delete_class_match", "delete_precedence"].includes(o.op)));
        const name = draft.name;
        assert.deepEqual(
          fields(ops, "delete_policy_field").map((v) => v.split(",")[2]).sort(),
          Object.keys(c.leaves.policy[type]).sort(),
        );
        if (type === "cake") {
          assert.deepEqual(
            ops.filter((o) => o.op.includes("flow_isolation")),
            c.version === "1.5"
              ? [op("delete_cake_flow_isolation", name), op("delete_cake_flow_isolation_nat", name)]
              : [op("delete_cake_flow_isolation", name)],
          );
          assert.deepEqual(fields(ops, "delete_policy_flag"), c.version === "1.5" ? [`cake,${name},ack-filter`, `cake,${name},no-split-gso`] : []);
        }
        if (c.leaves.class[type]) {
          const id = String(c.leaves.class_id[type].min);
          const containers = fields(ops, "delete_class_match_field").map((v) => v.split(",").slice(3).join(","));
          assert.deepEqual(containers.sort(), [
            "m4,description", "m4,ether", "m4,interface", "m4,ip", "m4,mark", "m4,vif",
            "m6,description", "m6,ether", "m6,interface", "m6,ipv6", "m6,mark", "m6,vif",
          ]);
          assert.equal(fields(ops, "delete_class_match_flag").length, 0);
          const classFields = fields(ops, "delete_class_field").filter((v) => v.split(",")[2] === id).map((v) => v.split(",")[3]);
          const expected = type === "shaper-hfsc" ? ["description", "linkshare", "realtime", "upperlimit"] : Object.keys(c.leaves.class[type]);
          assert.deepEqual(classFields.sort(), [...expected].sort());
          assert.deepEqual(fields(ops, "delete_class_match_group"), c.version === "1.5" ? [`${type},${name},${id},g1`] : []);
        }
      });
    }
  }

  it("each cleared policy leaf emits only its delete; a changed one only the set", () => {
    const original = policyOf(fullPolicy("network-emulator", CAPS15, "ne"));
    for (const leaf of Object.keys(CAPS15.leaves.policy["network-emulator"])) {
      const draft = qosPolicyDraft(original);
      draft.values[leaf] = " ";
      assert.deepEqual(savePolicy(original, draft), [op("delete_policy_field", `network-emulator,ne,${leaf}`)], leaf);
    }
    const changed = qosPolicyDraft(original);
    changed.values.delay = "20";
    assert.deepEqual(savePolicy(original, changed), [op("set_policy_field", "network-emulator,ne,delay,20")]);
  });

  it("each cleared class, default, precedence and match leaf emits only its delete", () => {
    for (const type of ["limiter", "priority-queue", "round-robin", "shaper"]) {
      const original = policyOf(fullPolicy(type, CAPS15, "p"));
      const id = original.classes[0].class_id;
      for (const leaf of Object.keys(CAPS15.leaves.class[type])) {
        const draft = qosPolicyDraft(original);
        delete draft.classes[0].values[leaf];
        assert.deepEqual(savePolicy(original, draft), [op("delete_class_field", `${type},p,${id},${leaf}`)], `${type} ${leaf}`);
      }
      for (const leaf of Object.keys(CAPS15.leaves.default[type])) {
        const draft = qosPolicyDraft(original);
        delete draft.default!.values[leaf];
        assert.deepEqual(savePolicy(original, draft), [op("delete_class_field", `${type},p,default,${leaf}`)]);
      }
    }
    const rd = policyOf(fullPolicy("random-detect", CAPS15, "rd"));
    for (const leaf of ["average-packet", "mark-probability"]) {
      const draft = qosPolicyDraft(rd);
      delete draft.precedences[0].values[leaf];
      assert.deepEqual(savePolicy(rd, draft), [op("delete_precedence_field", `rd,1,${leaf}`)]);
    }
    const sh = policyOf(fullPolicy("shaper", CAPS15, "s"));
    for (const leaf of ["description", "mark", "ip/dscp", "ip/destination/port", "ether/source"]) {
      const draft = qosPolicyDraft(sh);
      delete draft.classes[0].matches[0].values[leaf];
      assert.deepEqual(savePolicy(sh, draft), [op("delete_class_match_field", `shaper,s,2,m4,${leaf}`)], leaf);
    }
    const flag = qosPolicyDraft(sh);
    flag.classes[0].matches[0].flags = ["ip/tcp/syn"];
    assert.deepEqual(savePolicy(sh, flag), [op("delete_class_match_flag", "shaper,s,2,m4,ip/tcp/ack")]);
  });

  it("a container the edit empties is deleted whole, its leaves are not", () => {
    const draft = qosPolicyDraft(null, "shaper-hfsc");
    draft.name = "h";
    draft.classes = [{
      id: "5",
      values: { "linkshare/m1": "1mbit", "linkshare/d": "10", "linkshare/m2": "5mbit", "realtime/m2": "1mbit" },
      matchGroups: [],
      matches: [{
        name: "r",
        values: { "ip/source/address": "10.0.0.0/8", "ip/source/port": "80", "ip/destination/port": "443", "ip/dscp": "EF" },
        flags: ["ip/tcp/ack"],
      }],
    }];
    const original = policyOf(draft);

    const curve = qosPolicyDraft(original);
    curve.classes[0].values = { "realtime/m2": "1mbit" };
    assert.deepEqual(savePolicy(original, curve), [op("delete_class_field", "shaper-hfsc,h,5,linkshare")]);

    const oneLeaf = qosPolicyDraft(original);
    delete oneLeaf.classes[0].values["linkshare/d"];
    assert.deepEqual(savePolicy(original, oneLeaf), [op("delete_class_field", "shaper-hfsc,h,5,linkshare/d")]);

    const source = qosPolicyDraft(original);
    delete source.classes[0].matches[0].values["ip/source/address"];
    delete source.classes[0].matches[0].values["ip/source/port"];
    assert.deepEqual(savePolicy(original, source), [op("delete_class_match_field", "shaper-hfsc,h,5,r,ip/source")]);

    const tcp = qosPolicyDraft(original);
    tcp.classes[0].matches[0].flags = [];
    assert.deepEqual(savePolicy(original, tcp), [op("delete_class_match_field", "shaper-hfsc,h,5,r,ip/tcp")]);

    const ip = qosPolicyDraft(original);
    ip.classes[0].matches[0].values = {};
    ip.classes[0].matches[0].flags = [];
    assert.deepEqual(savePolicy(original, ip), [op("delete_class_match_field", "shaper-hfsc,h,5,r,ip")]);

    const swap = qosPolicyDraft(original);
    swap.classes[0].matches[0].values = { "ipv6/dscp": "EF" };
    swap.classes[0].matches[0].flags = [];
    assert.deepEqual(savePolicy(original, swap), [
      op("delete_class_match_field", "shaper-hfsc,h,5,r,ip"),
      op("set_class_match_field", "shaper-hfsc,h,5,r,ipv6/dscp,EF"),
    ]);
  });

  it("classes, matches and precedences: added, removed, and renamed by remove and add", () => {
    const base = fullPolicy("shaper", CAPS15, "s");
    base.classes[0].matches = [{ name: "a", values: { mark: "1" }, flags: [] }];
    const original = policyOf(base);

    const added = qosPolicyDraft(original);
    added.classes.push({ id: "3", values: { bandwidth: "10%" }, matchGroups: ["g2"], matches: [{ name: "b", values: {}, flags: [] }] });
    assert.deepEqual(savePolicy(original, added), [
      op("set_class", "shaper,s,3"),
      op("set_class_field", "shaper,s,3,bandwidth,10%"),
      op("set_class_match_group", "shaper,s,3,g2"),
      op("set_class_match", "shaper,s,3,b"),
    ]);

    const removed = qosPolicyDraft(original);
    removed.classes = [];
    assert.deepEqual(savePolicy(original, removed), [op("delete_class", "shaper,s,2")]);

    const renamedClass = qosPolicyDraft(original);
    renamedClass.classes[0].id = "4";
    const ops = savePolicy(original, renamedClass);
    assert.deepEqual(ops[0], op("delete_class", "shaper,s,2"));
    assert.deepEqual(ops[1], op("set_class", "shaper,s,4"));

    const renamedMatch = qosPolicyDraft(original);
    renamedMatch.classes[0].matches[0].name = "z";
    assert.deepEqual(savePolicy(original, renamedMatch), [
      op("delete_class_match", "shaper,s,2,a"),
      op("set_class_match", "shaper,s,2,z"),
      op("set_class_match_field", "shaper,s,2,z,mark,1"),
    ]);

    const matchRemoved = qosPolicyDraft(original);
    matchRemoved.classes[0].matches = [];
    assert.deepEqual(savePolicy(original, matchRemoved), [op("delete_class_match", "shaper,s,2,a")]);

    const noDefault = qosPolicyDraft(original);
    noDefault.default = null;
    assert.deepEqual(savePolicy(original, noDefault), [op("delete_class", "shaper,s,default")]);

    const groups = qosPolicyDraft(original);
    groups.classes[0].matchGroups = ["g3"];
    assert.deepEqual(savePolicy(original, groups), [
      op("delete_class_match_group", "shaper,s,2,g1"),
      op("set_class_match_group", "shaper,s,2,g3"),
    ]);

    const rd = policyOf(fullPolicy("random-detect", CAPS15, "rd"));
    const precAdded = qosPolicyDraft(rd);
    precAdded.precedences.push({ id: "3", values: {} });
    assert.deepEqual(savePolicy(rd, precAdded), [op("set_precedence", "rd,3")]);
    const precRenamed = qosPolicyDraft(rd);
    precRenamed.precedences[0].id = "2";
    const precOps = savePolicy(rd, precRenamed);
    assert.deepEqual(precOps.slice(0, 2), [op("delete_precedence", "rd,1"), op("set_precedence", "rd,2")]);
    assert.equal(fields(precOps, "set_precedence_field").length, 5);
    const precChanged = qosPolicyDraft(rd);
    precChanged.precedences[0].values["queue-limit"] = "40";
    assert.deepEqual(savePolicy(rd, precChanged), [op("set_precedence_field", "rd,1,queue-limit,40")]);
  });

  it("default class added to a stored policy", () => {
    const original = policyOf(qosPolicyDraft({ ...policyOf(fullPolicy("limiter", CAPS15, "l")), default: null }));
    const draft = qosPolicyDraft(original);
    draft.default = { id: "default", values: { bandwidth: "1mbit" }, matchGroups: [], matches: [] };
    assert.deepEqual(savePolicy(original, draft), [
      op("set_class", "limiter,l,default"),
      op("set_class_field", "limiter,l,default,bandwidth,1mbit"),
    ]);
  });

  it("cake ack-filter and no-split-gso (1.5 flag tree)", () => {
    const base = qosPolicyDraft(null, "cake");
    base.name = "c";
    const none = policyOf(base);
    const set = (flags: string[], from: QoSPolicy) => {
      const d = qosPolicyDraft(from);
      d.flags = flags;
      return savePolicy(from, d);
    };
    assert.deepEqual(set(["ack-filter"], none), [op("set_policy_flag", "cake,c,ack-filter")]);
    assert.deepEqual(set(["ack-filter/aggressive"], none), [op("set_policy_flag", "cake,c,ack-filter/aggressive")]);
    const filter = policyOf({ ...base, flags: ["ack-filter"] });
    const aggressive = policyOf({ ...base, flags: ["ack-filter/aggressive"] });
    assert.deepEqual(set(["ack-filter/aggressive"], filter), [op("set_policy_flag", "cake,c,ack-filter/aggressive")]);
    assert.deepEqual(set(["ack-filter"], aggressive), [op("delete_policy_flag", "cake,c,ack-filter/aggressive")]);
    assert.deepEqual(set([], aggressive), [op("delete_policy_flag", "cake,c,ack-filter")]);
    assert.deepEqual(set(["no-split-gso"], none), [op("set_policy_flag", "cake,c,no-split-gso")]);
    assert.deepEqual(set(["ack-filter/aggressive"], aggressive), []);
  });
});

// ---------------------------------------------------------------------------
// Flow isolation
// ---------------------------------------------------------------------------

describe("cake flow isolation", () => {
  const cake = (modes: string[], nat: boolean): QoSPolicy => {
    const d = qosPolicyDraft(null, "cake");
    d.name = "c";
    d.flowIsolationModes = modes;
    d.flowIsolationNat = nat;
    return policyOf(d);
  };
  const edit = (original: QoSPolicy, modes: string[], nat: boolean, c: QoSCapabilities) => {
    const d = qosPolicyDraft(original);
    d.flowIsolationModes = modes;
    d.flowIsolationNat = nat;
    return savePolicy(original, d, c);
  };

  it("1.5: a mode change is only the set; a clear is the delete; NAT is its own flag", () => {
    assert.deepEqual(edit(cake(["host"], false), ["flow"], false, CAPS15), [op("set_cake_flow_isolation", "c,flow")]);
    assert.deepEqual(edit(cake([], false), ["flow"], false, CAPS15), [op("set_cake_flow_isolation", "c,flow")]);
    assert.deepEqual(edit(cake(["host"], true), [], true, CAPS15), [op("delete_cake_flow_isolation", "c")]);
    assert.deepEqual(edit(cake(["host"], false), ["host"], true, CAPS15), [op("set_cake_flow_isolation_nat", "c")]);
    assert.deepEqual(edit(cake(["host"], true), [], false, CAPS15), [
      op("delete_cake_flow_isolation", "c"),
      op("delete_cake_flow_isolation_nat", "c"),
    ]);
    assert.deepEqual(edit(cake(["host"], true), ["host"], true, CAPS15), []);
  });

  it("1.4: other modes are deleted one by one, then the target is set", () => {
    assert.deepEqual(edit(cake(["host"], false), ["flow"], false, CAPS14), [
      op("delete_cake_flow_isolation_mode", "c,host"),
      op("set_cake_flow_isolation", "c,flow"),
    ]);
    assert.deepEqual(edit(cake([], false), ["flow"], true, CAPS14), [
      op("set_cake_flow_isolation", "c,flow"),
      op("set_cake_flow_isolation_nat", "c"),
    ]);
    assert.deepEqual(edit(cake(["host"], true), ["host"], false, CAPS14), [op("delete_cake_flow_isolation_nat", "c")]);
    assert.deepEqual(edit(cake(["host"], true), [], true, CAPS14), [op("delete_cake_flow_isolation_mode", "c,host")]);
  });

  it("1.4: an original holding two modes", () => {
    const two = cake(["dst-host", "src-host"], true);
    assert.deepEqual(edit(two, ["dst-host", "src-host"], true, CAPS14), []);
    assert.deepEqual(savePolicy(two, qosPolicyDraft(two), CAPS14), []);
    assert.deepEqual(edit(two, ["src-host"], true, CAPS14), [op("delete_cake_flow_isolation_mode", "c,dst-host")]);
    assert.deepEqual(edit(two, ["flow"], true, CAPS14), [
      op("delete_cake_flow_isolation_mode", "c,dst-host"),
      op("delete_cake_flow_isolation_mode", "c,src-host"),
      op("set_cake_flow_isolation", "c,flow"),
    ]);
    assert.deepEqual(edit(two, [], false, CAPS14), [op("delete_cake_flow_isolation", "c")]);
    assert.deepEqual(edit(cake([], true), [], false, CAPS14), [op("delete_cake_flow_isolation", "c")]);
  });
});

// ---------------------------------------------------------------------------
// Version gates
// ---------------------------------------------------------------------------

describe("1.4 capabilities", () => {
  it("emit nothing for 1.5-only leaves the draft carries", () => {
    const draft = fullPolicy("cake", CAPS15, "c");
    const ops14 = savePolicy(null, draft, CAPS14);
    assert.ok(!ops14.some((o) => o.op === "set_policy_flag"));
    const sh = fullPolicy("shaper", CAPS15, "s");
    const ops = savePolicy(null, sh, CAPS14);
    assert.ok(!ops.some((o) => o.op.includes("match_group")));
    const original = policyOf(fullPolicy("shaper", CAPS14, "s"));
    const edit = qosPolicyDraft(original);
    edit.classes[0].matchGroups = ["g9"];
    assert.deepEqual(savePolicy(original, edit, CAPS14), []);
  });

  it("read ranges from capabilities (1.4 cake rtt is narrower)", () => {
    const draft = qosPolicyDraft(null, "cake");
    draft.name = "c";
    draft.values = { rtt: "5000000" };
    assert.equal(qosPolicyProblem(null, draft, CAPS15, []), null);
    assert.deepEqual(qosPolicyProblem(null, draft, CAPS14, []), {
      key: "leafRange",
      where: [{ kind: "policy", name: "c" }],
      field: "rtt",
      values: { min: 1, max: 3600000 },
    });
  });
});

// ---------------------------------------------------------------------------
// Save checks
// ---------------------------------------------------------------------------

describe("policy save checks", () => {
  const named = (type: string, name: string) => {
    const d = qosPolicyDraft(null, type);
    d.name = name;
    return d;
  };
  const key = (p: QoSProblem | null) => p?.key ?? null;

  it("names", () => {
    assert.equal(qosPolicyProblem(null, qosPolicyDraft(null, "shaper"), CAPS15, []), null);
    assert.equal(qosPolicyHasChanges(null, qosPolicyDraft(null, "shaper"), CAPS15), false);
    const noName = qosPolicyDraft(null, "shaper");
    noName.values = { bandwidth: "1mbit" };
    assert.equal(key(qosPolicyProblem(null, noName, CAPS15, [])), "nameRequired");
    for (const bad of ["-a", "_a", "a b", "a,b", "a.b"]) {
      assert.equal(key(qosPolicyProblem(null, named("shaper", bad), CAPS15, [])), "policyNameInvalid", bad);
    }
    assert.equal(qosPolicyProblem(null, named("shaper", "Wan_1-x"), CAPS15, []), null);
    const other = policyOf(named("cake", "wan"));
    assert.deepEqual(qosPolicyProblem(null, named("shaper", " wan "), CAPS15, [other]), {
      key: "policyExists",
      where: [],
      values: { name: "wan" },
    });
  });

  it("a changed description is one line without quotes, up to 255 UTF-8 bytes, and names its row", () => {
    const d = named("shaper", "s");
    const policy = [{ kind: "policy", name: "s" }];
    d.values = { description: "中".repeat(85) };
    assert.equal(qosPolicyProblem(null, d, CAPS15, []), null);
    d.values = { description: "中".repeat(86) };
    assert.deepEqual(qosPolicyProblem(null, d, CAPS15, []), {
      key: "descriptionTooLong", where: policy, field: "description", values: { max: 255 },
    });
    d.values = { description: "it's" };
    assert.deepEqual(qosPolicyProblem(null, d, CAPS15, []), {
      key: "descriptionQuote", where: policy, field: "description", values: { character: "'" },
    });
    d.values = { description: "a\nb" };
    assert.deepEqual(qosPolicyProblem(null, d, CAPS15, []), {
      key: "descriptionMultiline", where: policy, field: "description", values: {},
    });
    d.values = {};
    d.classes = [{
      id: "2",
      values: { description: 'a"b' },
      matchGroups: [],
      matches: [{ name: "m", values: { description: "x".repeat(256) }, flags: [] }],
    }];
    assert.deepEqual(qosPolicyProblem(null, d, CAPS15, []), {
      key: "descriptionQuote", where: [{ kind: "class", id: "2" }], field: "description", values: { character: '"' },
    });
    d.classes[0].values = {};
    assert.deepEqual(qosPolicyProblem(null, d, CAPS15, []), {
      key: "descriptionTooLong",
      where: [{ kind: "class", id: "2" }, { kind: "match", name: "m" }],
      field: "description",
      values: { max: 255 },
    });
  });

  it("ranges and name-or-number leaves", () => {
    const d = named("shaper", "s");
    d.classes = [{ id: "2", values: { "set-dscp": "EF" }, matchGroups: [], matches: [] }];
    assert.equal(qosPolicyProblem(null, d, CAPS15, []), null);
    d.classes[0].values["set-dscp"] = "63";
    assert.equal(qosPolicyProblem(null, d, CAPS15, []), null);
    d.classes[0].values["set-dscp"] = "64";
    assert.deepEqual(qosPolicyProblem(null, d, CAPS15, []), {
      key: "leafNameOrNumber",
      where: [{ kind: "class", id: "2" }],
      field: "set-dscp",
      values: { min: 0, max: 63 },
    });
    d.classes[0].values["set-dscp"] = "ef";
    assert.equal(key(qosPolicyProblem(null, d, CAPS15, [])), "leafNameOrNumber");
    d.classes[0].values = { "average-packet": "8" };
    assert.equal(key(qosPolicyProblem(null, d, CAPS15, [])), "leafRange");
    d.classes[0].values = { flows: "1.5" };
    assert.equal(key(qosPolicyProblem(null, d, CAPS15, [])), "leafRange");
    d.classes[0].values = { flows: "1e3" };
    assert.equal(key(qosPolicyProblem(null, d, CAPS15, [])), "leafRange");
    d.classes[0].values = {};
    d.default = { id: "default", values: { priority: "8" }, matchGroups: [], matches: [] };
    assert.deepEqual(qosPolicyProblem(null, d, CAPS15, []), {
      key: "leafRange",
      where: [{ kind: "defaultClass" }],
      field: "priority",
      values: { min: 0, max: 7 },
    });
    d.default.values = {};
    d.classes[0].matches = [{ name: "m", values: { "ip/protocol": "tcp", "ether/protocol": "70000" }, flags: [] }];
    assert.deepEqual(qosPolicyProblem(null, d, CAPS15, []), {
      key: "leafNameOrNumber",
      where: [{ kind: "class", id: "2" }, { kind: "match", name: "m" }],
      field: "ether/protocol",
      values: { min: 1, max: 65535 },
    });
  });

  it("leaf range edges", () => {
    const leaf = (name: string, value: string) => {
      const d = named("shaper", "s");
      d.classes = [{ id: "2", values: { [name]: value }, matchGroups: [], matches: [] }];
      return key(qosPolicyProblem(null, d, CAPS15, []));
    };
    assert.deepEqual(CAPS15.leaves.class.shaper.flows, { min: 1, max: 65536 });
    // A blank leaf is unset: the normalizer drops it before the check.
    for (const ok of ["", "  ", "1", "65536", " 5 ", "0000000005"]) assert.equal(leaf("flows", ok), null, ok);
    for (const bad of ["0", "65537", "+1", "-1", "1e3", "1.5", "1 0", "12345678901"]) {
      assert.equal(leaf("flows", bad), "leafRange", bad);
    }
    // Padding is not part of the number: eleven digits that read as 5 are 5.
    assert.equal(leaf("flows", "00000000005"), null);
    assert.equal(leaf("flows", "065536"), null);
    for (const bad of ["065537", "000"]) assert.equal(leaf("flows", bad), "leafRange", bad);

    assert.deepEqual(CAPS15.leaves.class.shaper["set-dscp"], { min: 0, max: 63 });
    for (const ok of ["", "0", "63", " 46 ", "EF"]) assert.equal(leaf("set-dscp", ok), null, ok);
    for (const bad of ["64", "+1", "-1", "1e1", "1.5", "12345678901"]) {
      assert.equal(leaf("set-dscp", bad), "leafNameOrNumber", bad);
    }
  });

  it("class id and precedence id range edges", () => {
    const cls = (id: string) => {
      const d = named("shaper", "s");
      d.classes = [{ id, values: { bandwidth: "1mbit" }, matchGroups: [], matches: [] }];
      return key(qosPolicyProblem(null, d, CAPS15, []));
    };
    assert.deepEqual(CAPS15.leaves.class_id.shaper, { min: 2, max: 4095 });
    for (const ok of ["2", "4095", " 10 ", "04095", "00000000002"]) assert.equal(cls(ok), null, ok);
    for (const bad of ["1", "4096", "+2", "-2", "1e3", "2.5", "2 0", "12345678901", "04096", "001"]) {
      assert.equal(cls(bad), "classIdInvalid", bad);
    }
    // Required: a blank id keeps its own answer ahead of the range check.
    for (const blank of ["", "  "]) assert.equal(cls(blank), "classIdRequired", blank);

    const prec = (id: string) => {
      const d = named("random-detect", "rd");
      d.precedences = [{ id, values: { "queue-limit": "40" } }];
      return key(qosPolicyProblem(null, d, CAPS15, []));
    };
    assert.deepEqual(CAPS15.leaves.precedence_id, { min: 0, max: 7 });
    for (const ok of ["0", "7", " 3 ", "07", "000"]) assert.equal(prec(ok), null, ok);
    for (const bad of ["8", "+1", "-1", "1e0", "1.5", "12345678901", "08"]) assert.equal(prec(bad), "precedenceInvalid", bad);
    for (const blank of ["", "  "]) assert.equal(prec(blank), "precedenceRequired", blank);
  });

  it("a loaded value outside the client checks does not block an unrelated edit", () => {
    const d = named("shaper", "s");
    d.classes = [{ id: "2", values: { "set-dscp": "odd" }, matchGroups: [], matches: [] }];
    const original = policyOf(d);
    const edit = qosPolicyDraft(original);
    edit.values.bandwidth = "1gbit";
    assert.equal(qosPolicyProblem(original, edit, CAPS15, [original]), null);
  });

  it("class ids", () => {
    const d = named("shaper", "s");
    d.classes = [{ id: "1", values: {}, matchGroups: [], matches: [] }];
    assert.deepEqual(qosPolicyProblem(null, d, CAPS15, []), {
      key: "classIdInvalid",
      where: [],
      values: { id: "1", min: 2, max: 4095 },
    });
    d.classes = [{ id: "2", values: {}, matchGroups: [], matches: [] }, { id: " 2 ", values: {}, matchGroups: [], matches: [] }];
    assert.equal(key(qosPolicyProblem(null, d, CAPS15, [])), "classIdDuplicate");
    d.classes = [{ id: " ", values: { bandwidth: "1mbit" }, matchGroups: [], matches: [] }];
    assert.equal(key(qosPolicyProblem(null, d, CAPS15, [])), "classIdRequired");
    d.classes = [{ id: "", values: {}, matchGroups: [], matches: [{ name: "x", values: {}, flags: [] }] }];
    assert.equal(key(qosPolicyProblem(null, d, CAPS15, [])), "classIdRequired");
  });

  it("match names and ip + ipv6", () => {
    const d = named("shaper", "s");
    const cls = (matches: QoSMatchDraft[]) => [{ id: "2", values: {}, matchGroups: [], matches }];
    d.classes = cls([{ name: "", values: { mark: "1" }, flags: [] }]);
    assert.equal(key(qosPolicyProblem(null, d, CAPS15, [])), "matchNameRequired");
    d.classes = cls([{ name: "-x", values: {}, flags: [] }]);
    assert.equal(key(qosPolicyProblem(null, d, CAPS15, [])), "matchNameInvalid");
    d.classes = cls([{ name: "a,b", values: {}, flags: [] }]);
    assert.equal(key(qosPolicyProblem(null, d, CAPS15, [])), "matchNameInvalid");
    d.classes = cls([{ name: "a", values: {}, flags: [] }, { name: "a ", values: {}, flags: [] }]);
    assert.equal(key(qosPolicyProblem(null, d, CAPS15, [])), "matchNameDuplicate");
    d.classes = cls([{ name: "a", values: { "ip/dscp": "EF" }, flags: ["ipv6/tcp/ack"] }]);
    assert.deepEqual(qosPolicyProblem(null, d, CAPS15, []), {
      key: "matchIpAndIpv6",
      where: [{ kind: "class", id: "2" }, { kind: "match", name: "a" }],
      values: {},
    });
  });

  it("a CLI-made comma match name blocks only a save that touches that match", () => {
    const d = named("shaper", "s");
    d.classes = [{
      id: "2",
      values: {},
      matchGroups: [],
      matches: [{ name: "a,b", values: { mark: "1" }, flags: [] }, { name: "ok", values: { mark: "2" }, flags: [] }],
    }];
    const original = policyOf(d);

    const unrelated = qosPolicyDraft(original);
    unrelated.values.bandwidth = "1gbit";
    unrelated.classes[0].matches[1].values.mark = "3";
    assert.equal(qosPolicyProblem(original, unrelated, CAPS15, [original]), null);
    assert.deepEqual(savePolicy(original, unrelated), [
      op("set_policy_field", "shaper,s,bandwidth,1gbit"),
      op("set_class_match_field", "shaper,s,2,ok,mark,3"),
    ]);

    // Removing it works: delete_class_match takes the rule last, which keeps its comma.
    const removed = qosPolicyDraft(original);
    removed.classes[0].matches = removed.classes[0].matches.slice(1);
    assert.equal(qosPolicyProblem(original, removed, CAPS15, [original]), null);
    assert.deepEqual(savePolicy(original, removed), [op("delete_class_match", "shaper,s,2,a,b")]);

    const changed = qosPolicyDraft(original);
    changed.classes[0].matches[0].values.mark = "9";
    assert.deepEqual(qosPolicyProblem(original, changed, CAPS15, [original]), {
      key: "matchNameInvalid",
      where: [{ kind: "class", id: "2" }],
      values: { name: "a,b" },
    });
  });

  it("random-detect precedences and thresholds", () => {
    assert.equal(QOS_RED_DEFAULT_MAXIMUM_THRESHOLD, 18);
    const d = named("random-detect", "rd");
    const prec = (id: string, values: Record<string, string>) => ({ id, values });
    d.precedences = [prec("8", {})];
    assert.deepEqual(qosPolicyProblem(null, d, CAPS15, []), { key: "precedenceInvalid", where: [], values: { id: "8", min: 0, max: 7 } });
    d.precedences = [prec("1", {}), prec("1", {})];
    assert.equal(key(qosPolicyProblem(null, d, CAPS15, [])), "precedenceDuplicate");
    d.precedences = [prec("", { "queue-limit": "40" })];
    assert.equal(key(qosPolicyProblem(null, d, CAPS15, [])), "precedenceRequired");
    d.precedences = [prec("3", { "queue-limit": "5" })];
    assert.deepEqual(qosPolicyProblem(null, d, CAPS15, []), {
      key: "queueLimitBelowMax",
      where: [{ kind: "precedence", id: "3" }],
      values: { max: 18 },
    });
    d.precedences = [prec("3", { "queue-limit": "18" })];
    assert.equal(qosPolicyProblem(null, d, CAPS15, []), null);
    d.precedences = [prec("3", { "minimum-threshold": "18" })];
    assert.equal(key(qosPolicyProblem(null, d, CAPS15, [])), "thresholdOrder");
    d.precedences = [prec("3", { "minimum-threshold": "10", "maximum-threshold": "10" })];
    assert.equal(key(qosPolicyProblem(null, d, CAPS15, [])), "thresholdOrder");
    d.precedences = [prec("3", { "minimum-threshold": "9", "maximum-threshold": "10", "queue-limit": "10" })];
    assert.equal(qosPolicyProblem(null, d, CAPS15, []), null);
    d.precedences = [prec("3", { "maximum-threshold": "30", "queue-limit": "20" })];
    assert.equal(key(qosPolicyProblem(null, d, CAPS15, [])), "queueLimitBelowMax");
  });
});

// ---------------------------------------------------------------------------
// Traffic match groups
// ---------------------------------------------------------------------------

describe("traffic match groups", () => {
  const full = (): QoSTmgDraft => ({
    name: "voip",
    description: "calls, video",
    matchGroups: ["other"],
    matches: [fullMatch("a", CAPS15.leaves.tmg_match, MATCH_FLAGS, "ip"), fullMatch("b", CAPS15.leaves.tmg_match, MATCH_FLAGS, "ipv6")],
  });

  it("create emits the bare group first, then every leaf", () => {
    assert.equal(qosTmgProblem(null, full(), CAPS15, []), null);
    const ops = saveTmg(null, full());
    assert.deepEqual(ops.slice(0, 4), [
      op("set_tmg", "voip"),
      op("set_tmg_description", "voip,calls, video"),
      op("set_tmg_match_group", "voip,other"),
      op("set_tmg_match", "voip,a"),
    ]);
    const leaves = new Set(fields(ops, "set_tmg_match_field").map((v) => v.split(",")[2]));
    assert.deepEqual([...leaves].sort(), Object.keys(CAPS15.leaves.tmg_match).sort());
    assert.equal(fields(ops, "set_tmg_match_flag").length, 4);
    assert.deepEqual(saveTmg(null, { name: "g", description: "", matchGroups: [], matches: [] }), [op("set_tmg", "g")]);
  });

  it("edits diff; no change emits nothing", () => {
    const original = tmgOf(full());
    assert.deepEqual(saveTmg(original, qosTmgDraft(original)), []);
    assert.equal(qosTmgHasChanges(original, qosTmgDraft(original), CAPS15), false);
    const d = qosTmgDraft(original);
    d.description = " ";
    d.matchGroups = ["third"];
    d.matches = [d.matches[0], { name: "c", values: { mark: "1" }, flags: [] }];
    d.matches[0] = { ...d.matches[0], values: { ...d.matches[0].values, "ip/dscp": "CS1" } };
    delete d.matches[0].values.vif;
    assert.deepEqual(saveTmg(original, d), [
      op("delete_tmg_description", "voip"),
      op("delete_tmg_match_group", "voip,other"),
      op("delete_tmg_match", "voip,b"),
      op("delete_tmg_match_field", "voip,a,vif"),
      op("set_tmg_match_group", "voip,third"),
      op("set_tmg_match_field", "voip,a,ip/dscp,CS1"),
      op("set_tmg_match", "voip,c"),
      op("set_tmg_match_field", "voip,c,mark,1"),
    ]);
    const emptied = qosTmgDraft(original);
    emptied.matches[0] = { ...emptied.matches[0], values: { description: "a, b" }, flags: [] };
    emptied.matches[1] = { ...emptied.matches[1], flags: ["ipv6/tcp/ack"] };
    assert.deepEqual(saveTmg(original, emptied), [
      op("delete_tmg_match_field", "voip,a,ip"),
      op("delete_tmg_match_field", "voip,a,mark"),
      op("delete_tmg_match_field", "voip,a,vif"),
      op("delete_tmg_match_flag", "voip,b,ipv6/tcp/syn"),
    ]);
    const flagOn = qosTmgDraft(tmgOf({ name: "g", description: "", matchGroups: [], matches: [{ name: "m", values: { "ip/dscp": "EF" }, flags: [] }] }));
    flagOn.matches[0].flags = ["ip/tcp/syn"];
    assert.deepEqual(saveTmg(tmgOf({ name: "g", description: "", matchGroups: [], matches: [{ name: "m", values: { "ip/dscp": "EF" }, flags: [] }] }), flagOn), [
      op("set_tmg_match_flag", "g,m,ip/tcp/syn"),
    ]);
  });

  it("save checks", () => {
    const groups = [tmgOf(full())];
    assert.equal(qosTmgProblem(null, qosTmgDraft(null), CAPS15, groups), null);
    assert.equal(qosTmgHasChanges(null, qosTmgDraft(null), CAPS15), false);
    const p = (d: QoSTmgDraft, original: QoSTrafficMatchGroup | null = null) => qosTmgProblem(original, d, CAPS15, groups)?.key ?? null;
    assert.equal(p({ name: "", description: "x", matchGroups: [], matches: [] }), "nameRequired");
    assert.equal(p({ name: "-g", description: "", matchGroups: [], matches: [] }), "groupNameInvalid");
    assert.equal(p({ name: "g,1", description: "", matchGroups: [], matches: [] }), "groupNameInvalid");
    assert.equal(p({ name: "voip", description: "", matchGroups: [], matches: [] }), "groupExists");
    assert.equal(p({ name: "g", description: "", matchGroups: ["g"], matches: [] }), "groupSelfReference");
    const described = (description: string) => qosTmgProblem(null, { name: "g", description, matchGroups: [], matches: [] }, CAPS15, groups);
    const group = [{ kind: "group", name: "g" }];
    assert.equal(described("中".repeat(85)), null);
    assert.deepEqual(described("中".repeat(86)), { key: "descriptionTooLong", where: group, field: "description", values: { max: 255 } });
    assert.deepEqual(described("it's"), { key: "descriptionQuote", where: group, field: "description", values: { character: "'" } });
    assert.deepEqual(described("a\nb"), { key: "descriptionMultiline", where: group, field: "description", values: {} });
    const edit = qosTmgDraft(groups[0]);
    edit.matchGroups.push("voip");
    assert.equal(p(edit, groups[0]), "groupSelfReference");
    assert.equal(p({ name: "g", description: "", matchGroups: [], matches: [{ name: "m", values: { "ip/dscp": "EF", "ipv6/dscp": "EF" }, flags: [] }] }), "matchIpAndIpv6");
    assert.equal(p({ name: "g", description: "", matchGroups: [], matches: [{ name: "m", values: { vif: "4096" }, flags: [] }] }), "leafRange");
  });

  it("a stored comma group name blocks every edit but the description clear, not its delete", () => {
    const stored = tmgOf({ name: "a,b", description: "x", matchGroups: [], matches: [{ name: "m", values: { mark: "1" }, flags: [] }] });
    const groups = [stored];
    assert.equal(qosTmgProblem(stored, qosTmgDraft(stored), CAPS15, groups), null);
    const cleared = qosTmgDraft(stored);
    cleared.description = "";
    assert.deepEqual(record(saveTmg(stored, cleared)), [op("delete_tmg_description", "a,b")]);
    assert.equal(qosTmgProblem(stored, cleared, CAPS15, groups), null);
    const edits: ((d: QoSTmgDraft) => void)[] = [
      (d) => (d.description = "y"),
      (d) => {
        d.description = "";
        d.matchGroups = ["other"];
      },
      (d) => (d.matchGroups = ["other"]),
      (d) => (d.matches = []),
      (d) => (d.matches = [...d.matches, { name: "n", values: {}, flags: [] }]),
      (d) => (d.matches[0].values.mark = "2"),
      (d) => (d.matches[0].flags = ["ip/tcp/ack"]),
    ];
    for (const edit of edits) {
      const d = qosTmgDraft(stored);
      edit(d);
      assert.ok(saveTmg(stored, d).length > 0);
      assert.deepEqual(qosTmgProblem(stored, d, CAPS15, groups), { key: "groupNameInvalid", where: [], values: { name: "a,b" } });
      assert.equal(qosTmgHasChanges(stored, d, CAPS15), true);
    }
    assert.deepEqual(record(qosDeleteTmgOps("a,b")), [op("delete_tmg", "a,b")]);
  });

  it("a CLI-made comma match name blocks only an edit of that match", () => {
    const stored = tmgOf({
      name: "g",
      description: "",
      matchGroups: [],
      matches: [{ name: "a,b", values: { mark: "1" }, flags: [] }, { name: "ok", values: { mark: "2" }, flags: [] }],
    });
    const groups = [stored];
    const unrelated = qosTmgDraft(stored);
    unrelated.description = "new";
    unrelated.matches[1].values.mark = "3";
    assert.equal(qosTmgProblem(stored, unrelated, CAPS15, groups), null);
    assert.deepEqual(saveTmg(stored, unrelated), [op("set_tmg_description", "g,new"), op("set_tmg_match_field", "g,ok,mark,3")]);

    // delete_tmg_match takes the rule last, which keeps its comma.
    const removed = qosTmgDraft(stored);
    removed.matches = removed.matches.slice(1);
    assert.equal(qosTmgProblem(stored, removed, CAPS15, groups), null);
    assert.deepEqual(saveTmg(stored, removed), [op("delete_tmg_match", "g,a,b")]);

    const changed = qosTmgDraft(stored);
    changed.matches[0].values.mark = "9";
    assert.deepEqual(qosTmgProblem(stored, changed, CAPS15, groups), {
      key: "matchNameInvalid",
      where: [{ kind: "group", name: "g" }],
      values: { name: "a,b" },
    });
  });

  it("1.4 has no traffic-match-group leaves", () => {
    const ops = saveTmg(null, full(), CAPS14);
    assert.ok(!ops.some((o) => o.op.includes("match_field") || o.op.includes("match_flag")));
  });
});

// ---------------------------------------------------------------------------
// Bindings and deletes
// ---------------------------------------------------------------------------

describe("bindings and deletes", () => {
  const binding = (name: string, ingress: string | null, egress: string | null): QoSInterface => ({ name, ingress, egress });

  it("binding create, edit and clear", () => {
    assert.deepEqual(record(qosBindingSaveOps(null, { name: "eth0", ingress: "lim", egress: " shp " })), [
      op("set_interface_ingress", "eth0,lim"),
      op("set_interface_egress", "eth0,shp"),
    ]);
    const stored = binding("eth0", "lim", "shp");
    assert.deepEqual(record(qosBindingSaveOps(stored, qosBindingDraft(stored))), []);
    assert.equal(qosBindingHasChanges(stored, qosBindingDraft(stored)), false);
    assert.deepEqual(record(qosBindingSaveOps(stored, { name: "eth0", ingress: "", egress: "other" })), [
      op("delete_interface_ingress", "eth0"),
      op("set_interface_egress", "eth0,other"),
    ]);
    assert.deepEqual(record(qosBindingSaveOps(stored, { name: "eth0", ingress: "lim", egress: "" })), [op("delete_interface_egress", "eth0")]);
    assert.deepEqual(record(qosBindingSaveOps(stored, { name: "eth0", ingress: "", egress: "" })), [op("delete_interface", "eth0")]);
  });

  it("binding checks", () => {
    assert.equal(qosBindingProblem(null, qosBindingDraft(null)), null);
    assert.equal(qosBindingHasChanges(null, qosBindingDraft(null)), false);
    assert.equal(qosBindingProblem(null, { name: "", ingress: "lim", egress: "" })?.key, "interfaceRequired");
    assert.equal(qosBindingProblem(null, { name: "eth0", ingress: "", egress: "" })?.key, "bindingPolicyRequired");
    assert.equal(qosBindingProblem(binding("eth0", "lim", null), { name: "eth0", ingress: "", egress: "" }), null);
  });

  it("deleting a bound policy removes its bindings in the same batch", () => {
    const policy = policyOf({ ...qosPolicyDraft(null, "shaper"), name: "shp" });
    const ifaces = [binding("eth0", "lim", "shp"), binding("eth1", null, "shp"), binding("eth2", "lim", "other"), binding("eth3", "shp", "shp")];
    assert.deepEqual(qosPolicyBindings("shp", ifaces).map((i) => i.name), ["eth0", "eth1", "eth3"]);
    assert.deepEqual(record(qosDeletePolicyOps(policy, ifaces)), [
      op("delete_interface_egress", "eth0"),
      op("delete_interface", "eth1"),
      op("delete_interface", "eth3"),
      op("delete_policy", "shaper,shp"),
    ]);
    const lim = policyOf({ ...qosPolicyDraft(null, "limiter"), name: "lim" });
    assert.deepEqual(record(qosDeletePolicyOps(lim, ifaces)), [
      op("delete_interface_ingress", "eth0"),
      op("delete_interface_ingress", "eth2"),
      op("delete_policy", "limiter,lim"),
    ]);
    assert.deepEqual(record(qosDeletePolicyOps(lim, [])), [op("delete_policy", "limiter,lim")]);
  });

  it("a policy delete needs only the policy type and name", () => {
    assert.deepEqual(record(qosDeletePolicyOps({ type: "limiter", name: "lim" }, [binding("eth2", "lim", "other")])), [
      op("delete_interface_ingress", "eth2"),
      op("delete_policy", "limiter,lim"),
    ]);
  });

  it("a delete subject is present only while the loaded config still holds it", () => {
    const policy = policyOf({ ...qosPolicyDraft(null, "shaper"), name: "shp" });
    const group: QoSTrafficMatchGroup = { name: "voice", description: null, match_groups: [], matches: [] };
    const config = { configured: true, policies: [policy], interfaces: [binding("eth0", "shp", null)], traffic_match_groups: [group] };
    assert.equal(qosDeleteSubjectPresent(config, { kind: "policy", type: "shaper", name: "shp" }), true);
    // The same name under another type is another policy.
    assert.equal(qosDeleteSubjectPresent(config, { kind: "policy", type: "limiter", name: "shp" }), false);
    assert.equal(qosDeleteSubjectPresent(config, { kind: "policy", type: "shaper", name: "gone" }), false);
    assert.equal(qosDeleteSubjectPresent(config, { kind: "binding", name: "eth0" }), true);
    assert.equal(qosDeleteSubjectPresent(config, { kind: "binding", name: "eth1" }), false);
    assert.equal(qosDeleteSubjectPresent(config, { kind: "tmg", name: "voice" }), true);
    assert.equal(qosDeleteSubjectPresent(config, { kind: "tmg", name: "shp" }), false);
    assert.equal(qosDeleteSubjectPresent(config, { kind: "qos" }), true);
    // A bare `qos` node is still there to delete; an absent one is not.
    const bare = { configured: true, policies: [], interfaces: [], traffic_match_groups: [] };
    assert.equal(qosDeleteSubjectPresent(bare, { kind: "qos" }), true);
    assert.equal(qosDeleteSubjectPresent({ ...bare, configured: false }, { kind: "qos" }), false);
  });

  it("whole-object deletes", () => {
    assert.deepEqual(record(qosDeleteBindingOps("eth0")), [op("delete_interface", "eth0")]);
    assert.deepEqual(record(qosDeleteTmgOps("g")), [op("delete_tmg", "g")]);
    assert.deepEqual(record(qosDeleteOps()), [op("delete_qos")]);
  });
});

// ---------------------------------------------------------------------------
// Client: the service only posts the save-ops
// ---------------------------------------------------------------------------

type Post = (path: string, body?: unknown) => Promise<unknown>;

function stubPost(result: unknown): { calls: [string, unknown][]; restore: () => void } {
  const calls: [string, unknown][] = [];
  const client = apiClient as unknown as { post: Post };
  const original = client.post;
  client.post = async (path: string, body?: unknown) => {
    calls.push([path, body]);
    return result;
  };
  return { calls, restore: () => (client.post = original) };
}

describe("client", () => {
  it("each save hands its exact ops to batchConfigure", async () => {
    const sent: BatchOperation[][] = [];
    const service = Object.create(qosService) as typeof qosService;
    service.batchConfigure = async (operations: BatchOperation[]) => {
      sent.push(operations);
      return { success: true };
    };
    const original = policyOf(fullPolicy("cake", CAPS15, "c"));
    const edit = qosPolicyDraft(original);
    edit.values.description = " new, text ";
    edit.flowIsolationModes = [];
    await service.savePolicy(original, edit, CAPS15);
    await service.savePolicy(original, qosPolicyDraft(original), CAPS15);
    await service.saveBinding(null, { name: " eth0 ", ingress: "", egress: "c" });
    await service.saveTmg(null, { name: "g ", description: "", matchGroups: [], matches: [] }, CAPS15);
    await service.deletePolicy(original, [{ name: "eth0", ingress: null, egress: "c" }]);
    await service.deleteBinding("eth0");
    await service.deleteTmg("g");
    await service.deleteQos();
    assert.deepEqual(sent, [
      [op("delete_cake_flow_isolation", "c"), op("set_policy_field", "cake,c,description,new, text")],
      [],
      [op("set_interface_egress", "eth0,c")],
      [op("set_tmg", "g")],
      [op("delete_interface", "eth0"), op("delete_policy", "cake,c")],
      [op("delete_interface", "eth0")],
      [op("delete_tmg", "g")],
      [op("delete_qos")],
    ]);
  });

  it("posts the batch, skips an empty one, and throws an ApiError on a refused commit", async () => {
    const stub = stubPost({ success: true });
    try {
      const original = policyOf(fullPolicy("shaper", CAPS15, "s"));
      assert.deepEqual(await qosService.savePolicy(original, qosPolicyDraft(original), CAPS15), { success: true });
      assert.equal(stub.calls.length, 0);
      await qosService.deleteQos();
      assert.deepEqual(stub.calls, [["/vyos/qos/batch", { operations: [{ op: "delete_qos" }] }]]);
    } finally {
      stub.restore();
    }
    const refused = stubPost({ success: false, error: "Selected QoS policy x does not exist!" });
    try {
      await assert.rejects(qosService.deleteTmg("g"), (err: unknown) => {
        assert.ok(!(err instanceof Error));
        assert.deepEqual(err, { message: "Selected QoS policy x does not exist!", status: 200, details: { detail: "Selected QoS policy x does not exist!" } });
        return true;
      });
    } finally {
      refused.restore();
    }
    const empty = stubPost({ success: false, error: null });
    try {
      await assert.rejects(qosService.deleteQos(), (err: unknown) => {
        assert.deepEqual(err, { message: "", status: 200, details: { detail: "" } });
        return true;
      });
    } finally {
      empty.restore();
    }
  });
});

describe("drafts", () => {
  it("round-trip the parse shape", () => {
    for (const type of POLICY_TYPES) {
      const draft = fullPolicy(type, CAPS15);
      assert.deepEqual(normalizePolicyDraft(qosPolicyDraft(policyOf(draft))), normalizePolicyDraft(clone(draft)), type);
    }
    assert.deepEqual(qosMatchDraft(null), { name: "", values: {}, flags: [] });
    assert.deepEqual(qosClassDraft(null, "7"), { id: "7", values: {}, matchGroups: [], matches: [] });
  });
});

// Runs last: top-level suites run in file order.
describe("op coverage", () => {
  it("emits every builder op from some save or delete above, and nothing unknown", () => {
    const unknown = [...emitted].filter((name) => !ALL_OPS.includes(name));
    const missing = ALL_OPS.filter((name) => !emitted.has(name));
    assert.deepEqual({ missing, unknown }, { missing: [], unknown: [] });
  });
});

describe("zero-padded whole numbers", () => {
  const key = (p: QoSProblem | null) => p?.key ?? null;
  const cls = (id: string, values: Record<string, string> = {}, matches: QoSMatchDraft[] = []): QoSClassDraft =>
    ({ id, values, matchGroups: [], matches });
  const shaper = (classes: QoSClassDraft[]): QoSPolicyDraft => {
    const d = qosPolicyDraft(null, "shaper");
    d.name = "s";
    d.classes = classes;
    return d;
  };

  it("a new policy sends padded leaves, class ids and match leaves without their zeros; text as typed", () => {
    const d = shaper([
      cls("0010", { bandwidth: "010mbit", description: "007", priority: "007", "set-dscp": "046", "queue-type": "fq-codel" }, [
        { name: "007", values: { mark: "0100", "ip/dscp": "EF", "ip/destination/port": "0443", "ip/destination/address": "010.0.0.0/8" }, flags: [] },
      ]),
    ]);
    d.values = { bandwidth: "0100mbit", description: "0042" };
    d.default = cls("default", { priority: "07", bandwidth: "050%" });
    assert.equal(qosPolicyProblem(null, d, CAPS15, []), null);
    assert.deepEqual(savePolicy(null, d), [
      op("set_policy", "shaper,s"),
      op("set_policy_field", "shaper,s,bandwidth,0100mbit"),
      op("set_policy_field", "shaper,s,description,0042"),
      op("set_class", "shaper,s,10"),
      op("set_class_field", "shaper,s,10,bandwidth,010mbit"),
      op("set_class_field", "shaper,s,10,description,007"),
      op("set_class_field", "shaper,s,10,priority,7"),
      op("set_class_field", "shaper,s,10,queue-type,fq-codel"),
      op("set_class_field", "shaper,s,10,set-dscp,46"),
      op("set_class_match", "shaper,s,10,007"),
      op("set_class_match_field", "shaper,s,10,007,ip/destination/address,010.0.0.0/8"),
      op("set_class_match_field", "shaper,s,10,007,ip/destination/port,443"),
      op("set_class_match_field", "shaper,s,10,007,ip/dscp,EF"),
      op("set_class_match_field", "shaper,s,10,007,mark,100"),
      op("set_class", "shaper,s,default"),
      op("set_class_field", "shaper,s,default,bandwidth,050%"),
      op("set_class_field", "shaper,s,default,priority,7"),
    ]);
  });

  it("a padded policy leaf is read through its policy type table and sent without its zeros", () => {
    const d = qosPolicyDraft(null, "fq-codel");
    d.name = "fq";
    d.values = { flows: "01024", "queue-limit": "010999" };
    assert.equal(qosPolicyProblem(null, d, CAPS15, []), null);
    assert.deepEqual(savePolicy(null, d), [
      op("set_policy", "fq-codel,fq"),
      op("set_policy_field", "fq-codel,fq,flows,1024"),
      op("set_policy_field", "fq-codel,fq,queue-limit,10999"),
    ]);
    d.values = { "queue-limit": "011000" };
    assert.deepEqual(qosPolicyProblem(null, d, CAPS15, []), {
      key: "leafRange", where: [{ kind: "policy", name: "fq" }], field: "queue-limit", values: { min: 2, max: 10999 },
    });
  });

  it("a padded value equal to the stored one emits nothing, whichever side holds the padding", () => {
    const d = shaper([cls("10", { priority: "7", "set-dscp": "46" }, [{ name: "m", values: { mark: "100" }, flags: [] }])]);
    d.default = cls("default", { priority: "5" });
    const original = policyOf(d);

    const typed = qosPolicyDraft(original);
    typed.classes[0].id = "010";
    typed.classes[0].values.priority = "007";
    typed.classes[0].values["set-dscp"] = " 046 ";
    typed.classes[0].matches[0].values.mark = "0100";
    if (typed.default) typed.default.values.priority = "05";
    assert.deepEqual(savePolicy(original, typed), []);
    assert.equal(qosPolicyHasChanges(original, typed, CAPS15), false);
    assert.equal(qosPolicyProblem(original, typed, CAPS15, [original]), null);

    // The stored side padded, the typed side plain; and the loaded draft untouched.
    const padded = policyOf(typed);
    assert.equal(padded.classes[0].class_id, "010");
    assert.deepEqual(savePolicy(padded, qosPolicyDraft(original)), []);
    assert.deepEqual(savePolicy(padded, qosPolicyDraft(padded)), []);
    assert.equal(qosPolicyHasChanges(padded, qosPolicyDraft(padded), CAPS15), false);
  });

  it("an edit sends only the changed leaf, without its zeros, under the unpadded class id", () => {
    const d = shaper([cls("10", { priority: "7" })]);
    const original = policyOf(d);
    const edit = qosPolicyDraft(original);
    edit.classes[0].id = "0010";
    edit.classes[0].values.priority = "003";
    assert.deepEqual(savePolicy(original, edit), [op("set_class_field", "shaper,s,10,priority,3")]);
    edit.classes[0].values.priority = "021";
    assert.deepEqual(qosPolicyProblem(original, edit, CAPS15, [original]), {
      key: "leafRange", where: [{ kind: "class", id: "10" }], field: "priority", values: { min: 0, max: 20 },
    });
    edit.classes[0].values.priority = "020";
    assert.equal(qosPolicyProblem(original, edit, CAPS15, [original]), null);
  });

  it("class ids that differ only by padding are one id", () => {
    const d = shaper([cls("2", { priority: "1" }), cls("02", { priority: "2" })]);
    assert.deepEqual(qosPolicyProblem(null, d, CAPS15, []), { key: "classIdDuplicate", where: [], values: { id: "2" } });
    // A new row that pads a stored class id is that class, so the second row is a duplicate.
    const original = policyOf(shaper([cls("2", { priority: "1" })]));
    const edit = qosPolicyDraft(original);
    edit.classes.push(cls("002", { priority: "3" }));
    assert.equal(key(qosPolicyProblem(original, edit, CAPS15, [original])), "classIdDuplicate");
    // Replacing the stored row with its padded form edits the class instead of removing and adding it.
    const swap = qosPolicyDraft(original);
    swap.classes = [cls("002", { priority: "3" })];
    assert.deepEqual(savePolicy(original, swap), [op("set_class_field", "shaper,s,2,priority,3")]);
  });

  it("a stored padded class or precedence id is named as stored in every op", () => {
    const stored = policyOf(shaper([cls("010", { priority: "7" }), cls("020", { priority: "1" })]));
    assert.equal(stored.classes[0].class_id, "010");
    const edit = qosPolicyDraft(stored);
    edit.classes = [cls("10", { priority: "3" }), cls("30", {})];
    assert.equal(qosPolicyProblem(stored, edit, CAPS15, [stored]), null);
    assert.deepEqual(savePolicy(stored, edit), [
      op("delete_class", "shaper,s,020"),
      op("set_class_field", "shaper,s,010,priority,3"),
      op("set_class", "shaper,s,30"),
    ]);

    const rd = qosPolicyDraft(null, "random-detect");
    rd.name = "rd";
    rd.precedences = [{ id: "03", values: { "queue-limit": "40" } }, { id: "04", values: {} }];
    const storedRd = policyOf(rd);
    assert.equal(storedRd.precedences[0].precedence, "03");
    const next = qosPolicyDraft(storedRd);
    next.precedences = [{ id: "3", values: { "queue-limit": "50" } }];
    assert.deepEqual(savePolicy(storedRd, next), [
      op("delete_precedence", "rd,04"),
      op("set_precedence_field", "rd,03,queue-limit,50"),
    ]);
  });

  it("precedence ids and leaves", () => {
    const d = qosPolicyDraft(null, "random-detect");
    d.name = "rd";
    d.precedences = [{ id: "03", values: { "queue-limit": "040", "maximum-threshold": "020", "minimum-threshold": "05" } }];
    assert.equal(qosPolicyProblem(null, d, CAPS15, []), null);
    assert.deepEqual(savePolicy(null, d), [
      op("set_policy", "random-detect,rd"),
      op("set_precedence", "rd,3"),
      op("set_precedence_field", "rd,3,maximum-threshold,20"),
      op("set_precedence_field", "rd,3,minimum-threshold,5"),
      op("set_precedence_field", "rd,3,queue-limit,40"),
    ]);
    const original = policyOf(normalizePolicyDraft(d, CAPS15));
    assert.equal(original.precedences[0].precedence, "3");
    assert.deepEqual(savePolicy(original, d), []);
    assert.deepEqual(savePolicy(policyOf(d), qosPolicyDraft(original)), []);

    d.precedences = [{ id: "3", values: {} }, { id: "003", values: {} }];
    assert.deepEqual(qosPolicyProblem(null, d, CAPS15, []), { key: "precedenceDuplicate", where: [], values: { id: "3" } });
    d.precedences = [{ id: "3", values: { "queue-limit": "04294967296" } }];
    assert.equal(key(qosPolicyProblem(null, d, CAPS15, [])), "leafRange");
    d.precedences = [{ id: "3", values: { "queue-limit": "04294967295" } }];
    assert.equal(qosPolicyProblem(null, d, CAPS15, []), null);
  });

  it("traffic-match-group match leaves", () => {
    const d = qosTmgDraft(null);
    d.name = "g";
    d.description = "007";
    d.matches = [{ name: "01", values: { mark: "007", vif: "0100", "ip/protocol": "tcp", "ip/max-length": "01500" }, flags: [] }];
    assert.equal(qosTmgProblem(null, d, CAPS15, []), null);
    assert.deepEqual(saveTmg(null, d), [
      op("set_tmg", "g"),
      op("set_tmg_description", "g,007"),
      op("set_tmg_match", "g,01"),
      op("set_tmg_match_field", "g,01,ip/max-length,1500"),
      op("set_tmg_match_field", "g,01,ip/protocol,tcp"),
      op("set_tmg_match_field", "g,01,mark,7"),
      op("set_tmg_match_field", "g,01,vif,100"),
    ]);
    const original = tmgOf(d);
    assert.deepEqual(saveTmg(original, qosTmgDraft(original)), []);
    const plain = qosTmgDraft(original);
    plain.matches[0].values.mark = "7";
    plain.matches[0].values.vif = " 100 ";
    assert.deepEqual(saveTmg(original, plain), []);
    assert.equal(qosTmgHasChanges(original, plain, CAPS15), false);
    plain.matches[0].values.vif = "04096";
    assert.equal(key(qosTmgProblem(original, plain, CAPS15, [original])), "leafRange");
    plain.matches[0].values.vif = "04095";
    assert.equal(qosTmgProblem(original, plain, CAPS15, [original]), null);
    assert.deepEqual(saveTmg(original, plain), [op("set_tmg_match_field", "g,01,vif,4095")]);
  });

  it("names stay text: match names that differ only by padding are two matches", () => {
    const d = shaper([cls("2", {}, [{ name: "1", values: { mark: "1" }, flags: [] }, { name: "01", values: { mark: "2" }, flags: [] }])]);
    assert.equal(qosPolicyProblem(null, d, CAPS15, []), null);
    assert.deepEqual(fields(savePolicy(null, d), "set_class_match"), ["shaper,s,2,1", "shaper,s,2,01"]);
  });

  it("the caps-free normalizer reads ids as whole numbers and leaves the leaves as typed", () => {
    const d = shaper([cls("02", { priority: "07" })]);
    assert.deepEqual(normalizePolicyDraft(d).classes, [cls("2", { priority: "07" })]);
    assert.deepEqual(normalizePolicyDraft(d, CAPS15).classes, [cls("2", { priority: "7" })]);
  });
});

describe("QoS description problem text", () => {
  it("is the common text behind the row the description belongs to", () => {
    const form = readFileSync(new URL("../../components/qos/QoSFieldForm.tsx", import.meta.url), "utf8");
    assert.ok(
      form.includes('if (isDescriptionProblem(problem.key)) return tc("rowError", { name: where, error: tc(problem.key, problem.values) });'),
    );
  });
});
