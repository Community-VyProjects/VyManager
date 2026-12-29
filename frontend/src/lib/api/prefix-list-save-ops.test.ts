import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  emptyRuleForm,
  listCreateOps,
  listDeleteOps,
  listUpdateOps,
  normalizeRuleForm,
  prefixListProblem,
  prefixLengthOf,
  prefixListRuleProblem,
  ruleDeleteOps,
  ruleFormFrom,
  ruleSaveOps,
  type PrefixListRuleForm,
} from "./prefix-list-save-ops";
import { isFamilyPrefix } from "../validators/ip-address";
import {
  prefixListService,
  type PrefixList,
  type PrefixListBatchRequest,
  type PrefixListCapabilitiesResponse,
  type PrefixListRule,
} from "./prefix-list";
import { apiClient } from "./client";
import { isDescriptionProblem } from "../validators/description";

const CAPS: PrefixListCapabilitiesResponse = {
  version: "1.5",
  features: { ipv4_prefix_lists: { supported: true }, ipv6_prefix_lists: { supported: true } },
  values: { rule_actions: ["permit", "deny"] },
  ranges: {
    rule: { min: 1, max: 65535 },
    prefix_length_ipv4: { min: 0, max: 32 },
    prefix_length_ipv6: { min: 0, max: 128 },
  },
  description_max_length: 255,
};

const RULE: PrefixListRule = {
  rule_number: 10,
  action: "permit",
  description: "corp",
  prefix: "10.0.0.0/8",
  ge: 16,
  le: 24,
};

const LIST: PrefixList = { name: "PL", list_type: "ipv4", description: "corp lists", rules: [RULE] };

function form(over: Partial<PrefixListRuleForm> = {}): PrefixListRuleForm {
  return { ...emptyRuleForm("20", "permit"), prefix: "192.0.2.0/24", ...over };
}

// ----------------------------------------------------------------------------
// Emits
// ----------------------------------------------------------------------------

describe("list ops", () => {
  it("create sends the list and a set description", () => {
    assert.deepEqual(listCreateOps({ name: " PL ", description: " d " }), [
      { op: "create_prefix_list" },
      { op: "set_prefix_list_description", value: "d" },
    ]);
    assert.deepEqual(listCreateOps({ name: "PL", description: "" }), [{ op: "create_prefix_list" }]);
  });

  it("an unchanged edit sends nothing", () => {
    assert.deepEqual(listUpdateOps(LIST, { name: "PL", description: "corp lists " }), []);
  });

  it("a changed description is one set; a cleared one is its leaf delete", () => {
    assert.deepEqual(listUpdateOps(LIST, { name: "PL", description: "new" }), [
      { op: "set_prefix_list_description", value: "new" },
    ]);
    assert.deepEqual(listUpdateOps(LIST, { name: "PL", description: "  " }), [{ op: "delete_prefix_list_description" }]);
  });

  it("delete is the list delete", () => {
    assert.deepEqual(listDeleteOps(), [{ op: "delete_prefix_list" }]);
  });
});

describe("rule ops", () => {
  it("create sends every filled leaf after the rule node", () => {
    assert.deepEqual(ruleSaveOps(null, form({ description: " web ", ge: "25", le: "32" })), [
      { op: "create_rule" },
      { op: "set_rule_action", value: "permit" },
      { op: "set_rule_description", value: "web" },
      { op: "set_rule_prefix", value: "192.0.2.0/24" },
      { op: "set_rule_ge", value: "25" },
      { op: "set_rule_le", value: "32" },
    ]);
  });

  it("create skips the empty optional leaves", () => {
    assert.deepEqual(ruleSaveOps(null, form()), [
      { op: "create_rule" },
      { op: "set_rule_action", value: "permit" },
      { op: "set_rule_prefix", value: "192.0.2.0/24" },
    ]);
  });

  it("an unchanged edit sends nothing, even padded", () => {
    const f = ruleFormFrom(RULE);
    assert.deepEqual(ruleSaveOps(RULE, f), []);
    assert.deepEqual(ruleSaveOps(RULE, { ...f, prefix: ` ${f.prefix} `, ge: "16 " }), []);
  });

  it("an edit never deletes and recreates the rule", () => {
    const ops = ruleSaveOps(RULE, { ...ruleFormFrom(RULE), action: "deny", prefix: "10.1.0.0/16" });
    assert.deepEqual(ops, [
      { op: "set_rule_action", value: "deny" },
      { op: "set_rule_prefix", value: "10.1.0.0/16" },
    ]);
  });

  it("cleared leaves send their leaf deletes", () => {
    const ops = ruleSaveOps(RULE, { ...ruleFormFrom(RULE), description: "", ge: "", le: "" });
    assert.deepEqual(ops, [{ op: "delete_rule_description" }, { op: "delete_rule_ge" }, { op: "delete_rule_le" }]);
  });

  it("a changed ge is one set", () => {
    assert.deepEqual(ruleSaveOps(RULE, { ...ruleFormFrom(RULE), ge: "20" }), [{ op: "set_rule_ge", value: "20" }]);
  });

  it("delete is the rule delete", () => {
    assert.deepEqual(ruleDeleteOps(), [{ op: "delete_rule" }]);
  });
});

// ----------------------------------------------------------------------------
// Save checks
// ----------------------------------------------------------------------------

describe("rule save checks", () => {
  const check = (f: PrefixListRuleForm, listType: "ipv4" | "ipv6" = "ipv4", original: PrefixListRule | null = null) =>
    prefixListRuleProblem(listType, original, f, CAPS, [RULE]);

  it("accepts a valid rule", () => {
    assert.equal(check(form()), null);
    assert.equal(check(form({ prefix: "2001:db8::/32", ge: "48", le: "128" }), "ipv6"), null);
  });

  it("rule number: required, strict digits, served range, free", () => {
    assert.deepEqual(check(form({ rule_number: "" })), { problem: "ruleNumberRequired", params: {} });
    for (const n of ["0", "65536", "1.5", "+5", "1e2", "\u0663"]) {
      assert.deepEqual(check(form({ rule_number: n })), { problem: "ruleNumberRange", params: { value: n, min: 1, max: 65535 } }, n);
    }
    assert.deepEqual(check(form({ rule_number: "10" })), { problem: "ruleNumberTaken", params: { rule: 10 } });
    assert.equal(check(form({ rule_number: "65535" })), null);
  });

  it("edit does not recheck the locked rule number", () => {
    assert.equal(check({ ...ruleFormFrom(RULE) }, "ipv4", RULE), null);
  });

  it("action is required and from the served list", () => {
    assert.deepEqual(check(form({ action: "" })), { problem: "actionRequired", params: {} });
    assert.deepEqual(check(form({ action: "accept" })), { problem: "actionInvalid", params: { value: "accept" } });
  });

  it("description is one line within the served bytes, without a quote", () => {
    assert.deepEqual(check(form({ description: "x".repeat(256) })), { problem: "descriptionTooLong", params: { max: 255 } });
    assert.equal(check(form({ description: "x".repeat(255) })), null);
    assert.deepEqual(check(form({ description: "中".repeat(86) })), { problem: "descriptionTooLong", params: { max: 255 } });
    assert.equal(check(form({ description: "中".repeat(85) })), null);
    assert.deepEqual(check(form({ description: "a\nb" })), { problem: "descriptionMultiline", params: {} });
    assert.deepEqual(check(form({ description: "it's" })), { problem: "descriptionQuote", params: { character: "'" } });
    assert.deepEqual(check(form({ description: 'a "b"' })), { problem: "descriptionQuote", params: { character: '"' } });
    // An edit checks it too.
    assert.deepEqual(check({ ...ruleFormFrom(RULE), description: "it's" }, "ipv4", RULE), { problem: "descriptionQuote", params: { character: "'" } });
  });

  it("prefix: required, family, host bits, zone index", () => {
    assert.deepEqual(check(form({ prefix: " " })), { problem: "prefixRequired", params: {} });
    for (const p of ["10.0.0.1/8", "10.0.0.0", "10.0.0.0/33", "010.0.0.0/8", "10.0.0.0/08", "2001:db8::/32"]) {
      assert.deepEqual(check(form({ prefix: p })), { problem: "prefixInvalidIpv4", params: { value: p } }, p);
    }
    for (const p of [
      "2001:db8::1/32",
      "fe80::%eth0/64",
      "2001:db8::/129",
      "10.0.0.0/8",
      "::ffff:10.0.0.0/104",
      "64:ff9b::10.0.0.0/120",
    ]) {
      assert.deepEqual(check(form({ prefix: p }), "ipv6"), { problem: "prefixInvalidIpv6", params: { value: p } }, p);
    }
  });

  it("ge / le use the served range of the family with strict digits", () => {
    assert.deepEqual(check(form({ ge: "33" })), { problem: "geRange", params: { value: "33", min: 0, max: 32 } });
    assert.deepEqual(check(form({ le: "-1" })), { problem: "leRange", params: { value: "-1", min: 0, max: 32 } });
    assert.deepEqual(check(form({ ge: "2.5" })), { problem: "geRange", params: { value: "2.5", min: 0, max: 32 } });
    assert.deepEqual(check(form({ prefix: "2001:db8::/32", le: "129" }), "ipv6"), { problem: "leRange", params: { value: "129", min: 0, max: 128 } });
    // Text that is no number is a problem on Save, never a silent delete of the stored leaf (#2077).
    assert.deepEqual(check({ ...ruleFormFrom(RULE), ge: "64e" }, "ipv4", RULE), { problem: "geRange", params: { value: "64e", min: 0, max: 32 } });
    assert.deepEqual(check({ ...ruleFormFrom(RULE), le: "64e" }, "ipv4", RULE), { problem: "leRange", params: { value: "64e", min: 0, max: 32 } });
    assert.deepEqual(ruleSaveOps(RULE, { ...ruleFormFrom(RULE), ge: "64e" }), [{ op: "set_rule_ge", value: "64e" }]);
    assert.equal(check(form({ prefix: "2001:db8::/32", le: "64" }), "ipv6"), null);
  });

  it("ge >= length, le >= length, ge <= le; equal is allowed", () => {
    assert.deepEqual(check(form({ prefix: "10.0.0.0/16", ge: "8" })), { problem: "geBelowLength", params: { length: 16 } });
    assert.deepEqual(check(form({ prefix: "10.0.0.0/16", le: "15" })), { problem: "leBelowLength", params: { length: 16 } });
    assert.deepEqual(check(form({ prefix: "10.0.0.0/16", ge: "25", le: "24" })), { problem: "geAboveLe", params: {} });
    assert.equal(check(form({ prefix: "10.0.0.0/16", ge: "16" })), null);
    assert.equal(check(form({ prefix: "10.0.0.0/16", le: "16" })), null);
    assert.equal(check(form({ prefix: "10.0.0.0/16", ge: "24", le: "24" })), null);
  });
});

describe("whole-number rule number, ge and le (#2208)", () => {
  const check = (over: Partial<PrefixListRuleForm>, original: PrefixListRule | null = null) =>
    prefixListRuleProblem("ipv4", original, original ? { ...ruleFormFrom(original), ...over } : form(over), CAPS, [RULE]);

  it("the normalizer reads all three as whole numbers and leaves other text as typed", () => {
    const n = normalizeRuleForm(form({ rule_number: " 020 ", ge: "024", le: " 00032 ", description: "007", prefix: " 10.0.0.0/8 " }));
    assert.deepEqual(n, { rule_number: "20", action: "permit", description: "007", prefix: "10.0.0.0/8", ge: "24", le: "32" });
    assert.deepEqual(normalizeRuleForm(form({ ge: "64e", le: "-1" })).ge, "64e");
    assert.deepEqual(normalizeRuleForm(form({ ge: "000", le: "" })), { ...form(), ge: "0", le: "" });
  });

  it("a padded ge / le equal to the stored one is no change", () => {
    assert.deepEqual(ruleSaveOps(RULE, { ...ruleFormFrom(RULE), ge: "016", le: " 0024 " }), []);
    assert.deepEqual(ruleSaveOps(RULE, { ...ruleFormFrom(RULE), ge: "00000000016" }), []);
    assert.equal(check({ ge: "016", le: "024" }, RULE), null);
  });

  it("a new or changed padded ge / le is sent without its zeros", () => {
    assert.deepEqual(ruleSaveOps(null, form({ ge: "025", le: "0032" })), [
      { op: "create_rule" },
      { op: "set_rule_action", value: "permit" },
      { op: "set_rule_prefix", value: "192.0.2.0/24" },
      { op: "set_rule_ge", value: "25" },
      { op: "set_rule_le", value: "32" },
    ]);
    assert.deepEqual(ruleSaveOps(RULE, { ...ruleFormFrom(RULE), ge: "020", le: "000" }), [
      { op: "set_rule_ge", value: "20" },
      { op: "set_rule_le", value: "0" },
    ]);
    // A description of digits is text.
    assert.deepEqual(ruleSaveOps(RULE, { ...ruleFormFrom(RULE), description: "007" }), [
      { op: "set_rule_description", value: "007" },
    ]);
  });

  it("the check and the emit read one text: padded in range passes, padded out of range is refused", () => {
    assert.equal(check({ ge: "00000000025", le: "00000000032" }), null);
    assert.deepEqual(ruleSaveOps(null, form({ ge: "00000000025" })).at(-1), { op: "set_rule_ge", value: "25" });
    assert.equal(check({ le: "032" }), null);
    assert.deepEqual(check({ ge: "033" }), { problem: "geRange", params: { value: "33", min: 0, max: 32 } });
    assert.deepEqual(check({ le: "00000000033" }), { problem: "leRange", params: { value: "33", min: 0, max: 32 } });
    assert.deepEqual(check({ ge: "030", le: "029" }), { problem: "geAboveLe", params: {} });
  });

  it("a padded rule number is the number it is: in range, out of range, taken", () => {
    assert.equal(check({ rule_number: "00000000020" }), null);
    assert.equal(check({ rule_number: "065535" }), null);
    assert.deepEqual(check({ rule_number: "065536" }), { problem: "ruleNumberRange", params: { value: "65536", min: 1, max: 65535 } });
    assert.deepEqual(check({ rule_number: "000" }), { problem: "ruleNumberRange", params: { value: "0", min: 1, max: 65535 } });
    assert.deepEqual(check({ rule_number: "010" }), { problem: "ruleNumberTaken", params: { rule: 10 } });
    assert.deepEqual(check({ rule_number: "00000000010" }), { problem: "ruleNumberTaken", params: { rule: 10 } });
  });
});

describe("duplicate rule save check", () => {
  const V6: PrefixListRule = { rule_number: 5, action: "permit", description: null, prefix: "2001:db8::/32", ge: 48, le: null };
  const same = { rule_number: "20", action: "permit", description: "corp", prefix: "10.0.0.0/8", ge: "16", le: "24" };

  it("a rule equal to another rule of the list is keyed with that rule", () => {
    assert.deepEqual(prefixListRuleProblem("ipv4", null, same, CAPS, [RULE]), { problem: "ruleDuplicate", params: { rule: 10 } });
  });

  it("compares after normalization: trim, numeric ge/le", () => {
    const padded = { ...same, description: " corp ", prefix: " 10.0.0.0/8 ", ge: "016", le: "24 " };
    assert.deepEqual(prefixListRuleProblem("ipv4", null, padded, CAPS, [RULE]), { problem: "ruleDuplicate", params: { rule: 10 } });
  });

  it("IPv6 prefix text compares lowercased and expanded", () => {
    for (const prefix of ["2001:DB8::/32", "2001:db8:0:0::/32", "2001:0db8:0000:0000:0000:0000:0000:0000/32"]) {
      const f = { rule_number: "6", action: "permit", description: "", prefix, ge: "48", le: "" };
      assert.deepEqual(prefixListRuleProblem("ipv6", null, f, CAPS, [V6]), { problem: "ruleDuplicate", params: { rule: 5 } }, prefix);
    }
  });

  it("any differing leaf is not a duplicate", () => {
    for (const over of [{ action: "deny" }, { description: "" }, { prefix: "10.0.0.0/9" }, { ge: "17" }, { le: "" }]) {
      assert.equal(prefixListRuleProblem("ipv4", null, { ...same, ...over }, CAPS, [RULE]), null, JSON.stringify(over));
    }
  });

  it("an edit is not compared with itself, but is with the others", () => {
    assert.equal(prefixListRuleProblem("ipv4", RULE, ruleFormFrom(RULE), CAPS, [RULE]), null);
    const other: PrefixListRule = { ...RULE, rule_number: 30, action: "deny" };
    const edited = { ...ruleFormFrom(other), action: "permit" };
    assert.deepEqual(prefixListRuleProblem("ipv4", other, edited, CAPS, [RULE, other]), { problem: "ruleDuplicate", params: { rule: 10 } });
  });
});

describe("prefix helpers", () => {
  it("an IPv6 prefix with a dotted IPv4 tail is rejected; the hex form is valid", () => {
    assert.equal(isFamilyPrefix("::ffff:10.0.0.0/104", "ipv6"), false);
    assert.equal(isFamilyPrefix("64:ff9b::10.0.0.0/120", "ipv6"), false);
    assert.equal(isFamilyPrefix("::ffff:a00:0/104", "ipv6"), true);
    assert.equal(isFamilyPrefix("10.0.0.0/8", "ipv4"), true);
  });

  it("prefixLengthOf reads the length or null", () => {
    assert.equal(prefixLengthOf(" 10.0.0.0/16 "), 16);
    assert.equal(prefixLengthOf("2001:db8::/128"), 128);
    assert.equal(prefixLengthOf("10.0.0.0"), null);
  });
});

describe("list save checks", () => {
  it("create checks the name against the family's lists", () => {
    assert.deepEqual(prefixListProblem({ name: " ", description: "" }, [], CAPS), { problem: "nameRequired", params: {} });
    for (const name of ["PL.1", "PL 1", "PL/1"]) {
      assert.deepEqual(prefixListProblem({ name, description: "" }, [], CAPS), { problem: "nameInvalid", params: { name } }, name);
    }
    // The name pattern leaves no room for a quote.
    assert.deepEqual(prefixListProblem({ name: "it's", description: "" }, [], CAPS), { problem: "nameInvalid", params: { name: "it's" } });
    assert.deepEqual(prefixListProblem({ name: "PL", description: "" }, ["PL"], CAPS), { problem: "nameTaken", params: { name: "PL" } });
    assert.equal(prefixListProblem({ name: "a-B_9", description: "" }, ["PL"], CAPS), null);
  });

  it("edit skips the name and checks the description", () => {
    assert.equal(prefixListProblem({ name: "PL", description: "d" }, null, CAPS), null);
    assert.deepEqual(prefixListProblem({ name: "PL", description: "x".repeat(256) }, null, CAPS), {
      problem: "descriptionTooLong",
      params: { max: 255 },
    });
    assert.equal(prefixListProblem({ name: "PL", description: "x".repeat(255) }, null, CAPS), null);
    assert.deepEqual(prefixListProblem({ name: "PL", description: "中".repeat(86) }, [], CAPS), { problem: "descriptionTooLong", params: { max: 255 } });
    assert.equal(prefixListProblem({ name: "PL", description: "中".repeat(85) }, [], CAPS), null);
    for (const quote of ["'", '"']) {
      assert.deepEqual(prefixListProblem({ name: "PL", description: `a${quote}b` }, null, CAPS), {
        problem: "descriptionQuote",
        params: { character: quote },
      });
    }
  });
});

// ----------------------------------------------------------------------------
// Client
// ----------------------------------------------------------------------------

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
  it("only posts the batch: no config refresh after a commit", async () => {
    const stub = stubPost({ success: true });
    try {
      await prefixListService.saveRule("ipv6", "PL6", 5, null, form({ prefix: "2001:db8::/32" }));
      assert.equal(stub.calls.length, 1);
      const [path, body] = stub.calls[0];
      assert.equal(path, "/vyos/prefix-list/batch");
      assert.deepEqual((body as PrefixListBatchRequest).rule_number, 5);
      assert.deepEqual((body as PrefixListBatchRequest).list_type, "ipv6");
    } finally {
      stub.restore();
    }
  });

  it("an unchanged edit makes no request", async () => {
    const stub = stubPost({ success: true });
    try {
      const result = await prefixListService.saveRule("ipv4", "PL", 10, RULE, ruleFormFrom(RULE));
      assert.deepEqual(result, { success: true });
      assert.equal(stub.calls.length, 0);
    } finally {
      stub.restore();
    }
  });

  it("a failed commit throws the device error", async () => {
    const stub = stubPost({ success: false, error: "prefix-list PL still in use" });
    try {
      await assert.rejects(prefixListService.deletePrefixList(LIST.list_type, LIST.name), { message: "prefix-list PL still in use" });
    } finally {
      stub.restore();
    }
  });

  it("a failed commit with no error throws an empty message", async () => {
    const stub = stubPost({ success: false });
    try {
      await assert.rejects(prefixListService.deleteRule("ipv4", "PL", 10), { message: "" });
    } finally {
      stub.restore();
    }
  });

  it("a failed reorder throws the device error", async () => {
    const stub = stubPost({ success: false, error: "Commit failed" });
    try {
      await assert.rejects(prefixListService.reorderRules("ipv4", "PL", [20, 10]), { message: "Commit failed" });
      assert.deepEqual(stub.calls[0], [
        "/vyos/prefix-list/reorder",
        { list_type: "ipv4", name: "PL", rule_numbers: [20, 10] },
      ]);
    } finally {
      stub.restore();
    }
  });

  it("list create and update post the trimmed name and the diff", async () => {
    const stub = stubPost({ success: true });
    try {
      await prefixListService.createPrefixList("ipv4", { name: " NEW ", description: "" });
      await prefixListService.updatePrefixList(LIST, { name: "PL", description: "" });
      assert.deepEqual(stub.calls.map(([, body]) => body), [
        { list_type: "ipv4", name: "NEW", operations: [{ op: "create_prefix_list" }] },
        { list_type: "ipv4", name: "PL", operations: [{ op: "delete_prefix_list_description" }] },
      ]);
    } finally {
      stub.restore();
    }
  });
});

// ----------------------------------------------------------------------------
// Op coverage: the client can emit every builder op
// ----------------------------------------------------------------------------

describe("op coverage", () => {
  const bare: PrefixListRule = { ...RULE, description: null, ge: null, le: null };
  const emitted = () => [
    ...listCreateOps({ name: "L", description: "d" }),
    ...listUpdateOps(LIST, { name: "PL", description: "" }),
    ...listDeleteOps(),
    ...ruleSaveOps(null, form({ description: "d", ge: "16", le: "24" })),
    ...ruleSaveOps(RULE, { ...ruleFormFrom(bare), rule_number: "10" }),
    ...ruleDeleteOps(),
  ];

  const BUILDER = fileURLToPath(new URL("../../../../backend/vyos_builders/prefix_list/prefix_list_batch_builder.py", import.meta.url));
  const builder = [...readFileSync(BUILDER, "utf8").matchAll(/^\s+def ((?:set|delete|create)_\w+)\(/gm)].map((m) => m[1]);

  it("reads the builder file", () => {
    assert.ok(builder.length >= 10, String(builder.length));
  });

  it("every builder op is emitted, and nothing else", () => {
    const client = new Set(emitted().map((op) => op.op));
    assert.deepEqual(builder.filter((op) => !client.has(op)), []);
    assert.deepEqual([...client].filter((op) => !builder.includes(op)), []);
  });
});

/** The values a catalog text reads (`{name}`, `{count, plural, ...}`); the `{# rule}` inside a plural is not one. */
const textValues = (text: unknown) => [...new Set([...String(text).matchAll(/\{(\w+)(?=[,}])/g)].map((m) => m[1]))].sort();
/** The values an issue carries. */
const carried = ({ params }: { params: object }) => Object.keys(params).sort();
const catalog = (locale: string, name: string) => JSON.parse(readFileSync(`messages/${locale}/${name}.json`, "utf8"));

describe("save check texts", () => {
  const rule = (over: Partial<PrefixListRuleForm>, listType: "ipv4" | "ipv6" = "ipv4") =>
    prefixListRuleProblem(listType, null, form(over), CAPS, [RULE]);
  const list = (name: string, description = "") => prefixListProblem({ name, description }, ["PL"], CAPS);
  // One problem of every key the two checks return.
  const PROBLEMS = {
    nameRequired: list(""),
    nameInvalid: list("P L"),
    nameTaken: list("PL"),
    descriptionQuote: list("L", "it's"),
    descriptionTooLong: list("L", "x".repeat(256)),
    descriptionMultiline: list("L", "a\nb"),
    ruleNumberRequired: rule({ rule_number: "" }),
    ruleNumberRange: rule({ rule_number: "0" }),
    ruleNumberTaken: rule({ rule_number: "10" }),
    actionRequired: rule({ action: "" }),
    actionInvalid: rule({ action: "accept" }),
    prefixRequired: rule({ prefix: "" }),
    prefixInvalidIpv4: rule({ prefix: "10.0.0.1/8" }),
    prefixInvalidIpv6: rule({ prefix: "2001:db8::1/32" }, "ipv6"),
    geRange: rule({ ge: "33" }),
    leRange: rule({ le: "33" }),
    geBelowLength: rule({ ge: "8" }),
    leBelowLength: rule({ le: "8" }),
    geAboveLe: rule({ ge: "30", le: "28" }),
    ruleDuplicate: rule({ ...ruleFormFrom(RULE), rule_number: "20" }),
  };

  it("has one problem of every key, and the catalog no other error", () => {
    for (const [key, problem] of Object.entries(PROBLEMS)) assert.equal(problem?.problem, key, key);
    for (const locale of ["en", "zh-CN"]) {
      const own = Object.keys(PROBLEMS).filter((key) => !isDescriptionProblem(key));
      assert.deepEqual(Object.keys(catalog(locale, "prefixList").errors).sort(), own.sort(), locale);
    }
  });

  it("each text of both locales reads exactly the values its problem carries", () => {
    for (const locale of ["en", "zh-CN"]) {
      const errors = { ...catalog(locale, "common"), ...catalog(locale, "prefixList").errors };
      for (const [key, problem] of Object.entries(PROBLEMS)) {
        assert.ok(problem, key);
        assert.deepEqual(textValues(errors[key]), carried(problem), `${locale} ${key}`);
      }
    }
  });
});
