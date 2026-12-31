import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  LIST_PROBLEM_FIELD,
  RULE_PROBLEM_FIELD,
  emptyRuleForm,
  listCreateOps,
  listDeleteOps,
  listFormFrom,
  listUpdateOps,
  normalizeListForm,
  normalizeRuleForm,
  policyListIdent,
  policyListProblem,
  policyListRuleProblem,
  ruleDeleteOps,
  ruleFormFrom,
  ruleSaveOps,
  type PolicyListRuleForm,
} from "./policy-list-save-ops";
import {
  POLICY_LIST_SERVICES,
  asPathListService,
  communityListService,
  largeCommunityListService,
  type PolicyList,
  type PolicyListCapabilities,
  type PolicyListKind,
  type PolicyListRegexFormat,
  type PolicyListRule,
} from "./policy-list";
import { apiClient } from "./client";
import { caughtMessage } from "../api-error";
import { issueValues, messageCatalog, textValues } from "@/lib/test-messages";

const KINDS: PolicyListKind[] = ["as-path-list", "community-list", "extcommunity-list", "large-community-list"];
const TAG_NAME = "[-_a-zA-Z0-9]+";
/** The lab formats of a large-community-list regex (1.4, then 1.5). */
const LARGE_1_4: PolicyListRegexFormat = { characters: "0123456789.+*?^$()[]{}|\\:-", min_parts: 3, max_parts: 3, compiles: false };
const LARGE_1_5: PolicyListRegexFormat = { characters: "0123456789.+*?^$()[]{}|\\:-_ ", min_parts: 3, max_parts: null, compiles: true };

function caps(over: Partial<PolicyListCapabilities> = {}): PolicyListCapabilities {
  return {
    version: "1.5",
    values: { rule_actions: ["permit", "deny"] },
    ranges: { rule: { min: 1, max: 65535 } },
    description_max_length: 255,
    name_pattern: null,
    regex_format: null,
    ...over,
  };
}

const RULE: PolicyListRule = { rule_number: "10", action: "permit", description: "corp", regex: "^65000_" };
const LIST: PolicyList = { name: "ASP", description: "corp lists", rules: [RULE] };

function form(over: Partial<PolicyListRuleForm> = {}): PolicyListRuleForm {
  return { ...emptyRuleForm("20", "permit"), regex: "64501 64502", ...over };
}

// ----------------------------------------------------------------------------
// Forms and normalizers
// ----------------------------------------------------------------------------

describe("forms", () => {
  it("an empty rule form takes the suggested number and action", () => {
    assert.deepEqual(emptyRuleForm(), { rule_number: "", action: "", description: "", regex: "" });
    assert.deepEqual(emptyRuleForm("100", "permit"), { rule_number: "100", action: "permit", description: "", regex: "" });
  });

  it("a loaded rule or list becomes text, null as empty", () => {
    assert.deepEqual(ruleFormFrom(RULE), { rule_number: "10", action: "permit", description: "corp", regex: "^65000_" });
    assert.deepEqual(ruleFormFrom({ rule_number: "5", action: "deny", description: null, regex: null }), {
      rule_number: "5",
      action: "deny",
      description: "",
      regex: "",
    });
    assert.deepEqual(listFormFrom(LIST), { name: "ASP", description: "corp lists" });
    assert.deepEqual(listFormFrom({ name: "X", description: null, rules: [] }), { name: "X", description: "" });
  });

  it("the normalizers trim every field and keep inner spaces", () => {
    assert.deepEqual(normalizeRuleForm({ rule_number: " 7 ", action: " deny ", description: " a b ", regex: " 64501 64502 " }), {
      rule_number: "7",
      action: "deny",
      description: "a b",
      regex: "64501 64502",
    });
    assert.deepEqual(normalizeListForm({ name: " T x ", description: "  " }), { name: "T x", description: "" });
  });

  it("a new rule number is the number it spells; a text leaf with zeros stays as typed", () => {
    const n = normalizeRuleForm({ rule_number: " 0020 ", action: "deny", description: "007", regex: "010" });
    assert.deepEqual(n, { rule_number: "20", action: "deny", description: "007", regex: "010" });
    assert.equal(normalizeRuleForm({ rule_number: "000", action: "", description: "", regex: "" }).rule_number, "0");
  });
});

// ----------------------------------------------------------------------------
// Emits
// ----------------------------------------------------------------------------

describe("list ops", () => {
  it("create sends the list, its filled description and the first rule, named after the family", () => {
    assert.deepEqual(listCreateOps("as-path-list", { name: " ASP ", description: " d " }, form({ description: " first " })), [
      { op: "set_as_path_list" },
      { op: "set_as_path_list_description", value: "d" },
      { op: "set_rule" },
      { op: "set_rule_action", value: "permit" },
      { op: "set_rule_regex", value: "64501 64502" },
      { op: "set_rule_description", value: "first" },
    ]);
    assert.deepEqual(listCreateOps("large-community-list", { name: "L", description: "" }, form({ regex: "65000:1:1" })), [
      { op: "set_large_community_list" },
      { op: "set_rule" },
      { op: "set_rule_action", value: "permit" },
      { op: "set_rule_regex", value: "65000:1:1" },
    ]);
  });

  it("an unchanged edit sends nothing", () => {
    assert.deepEqual(listUpdateOps("as-path-list", LIST, { name: "ASP", description: "corp lists " }), []);
    assert.deepEqual(listUpdateOps("community-list", { ...LIST, description: null }, { name: "ASP", description: " " }), []);
  });

  it("a changed description is one set; a cleared one is its leaf delete", () => {
    assert.deepEqual(listUpdateOps("community-list", LIST, { name: "ASP", description: "new" }), [
      { op: "set_community_list_description", value: "new" },
    ]);
    assert.deepEqual(listUpdateOps("extcommunity-list", LIST, { name: "ASP", description: "  " }), [
      { op: "delete_extcommunity_list_description" },
    ]);
  });

  it("an edit never writes the name", () => {
    assert.deepEqual(listUpdateOps("as-path-list", LIST, { name: "OTHER", description: "corp lists" }), []);
  });

  it("the ident of a kind is its name with underscores", () => {
    assert.deepEqual(KINDS.map(policyListIdent), ["as_path_list", "community_list", "extcommunity_list", "large_community_list"]);
  });

  it("delete is the list delete of the family", () => {
    assert.deepEqual(
      KINDS.map((kind) => listDeleteOps(kind)),
      [
        [{ op: "delete_as_path_list" }],
        [{ op: "delete_community_list" }],
        [{ op: "delete_extcommunity_list" }],
        [{ op: "delete_large_community_list" }],
      ],
    );
  });
});

describe("rule ops", () => {
  it("create sends every filled leaf after the rule node", () => {
    assert.deepEqual(ruleSaveOps(null, form({ description: " web " })), [
      { op: "set_rule" },
      { op: "set_rule_action", value: "permit" },
      { op: "set_rule_regex", value: "64501 64502" },
      { op: "set_rule_description", value: "web" },
    ]);
  });

  it("create skips the empty description", () => {
    assert.deepEqual(ruleSaveOps(null, form()), [
      { op: "set_rule" },
      { op: "set_rule_action", value: "permit" },
      { op: "set_rule_regex", value: "64501 64502" },
    ]);
  });

  it("an unchanged edit sends nothing, even padded", () => {
    const f = ruleFormFrom(RULE);
    assert.deepEqual(ruleSaveOps(RULE, f), []);
    assert.deepEqual(ruleSaveOps(RULE, { ...f, regex: ` ${f.regex} `, description: "corp " }), []);
  });

  it("an edit replaces action and regex with a set and never recreates the rule", () => {
    assert.deepEqual(ruleSaveOps(RULE, { ...ruleFormFrom(RULE), action: "deny", regex: "_65001$" }), [
      { op: "set_rule_action", value: "deny" },
      { op: "set_rule_regex", value: "_65001$" },
    ]);
  });

  it("a cleared description sends its delete; one already empty sends nothing", () => {
    assert.deepEqual(ruleSaveOps(RULE, { ...ruleFormFrom(RULE), description: "" }), [{ op: "delete_rule_description" }]);
    const bare = { ...RULE, description: null };
    assert.deepEqual(ruleSaveOps(bare, ruleFormFrom(bare)), []);
  });

  it("never deletes the regex or the action: the lab needs both on a rule", () => {
    assert.deepEqual(ruleSaveOps(RULE, { ...ruleFormFrom(RULE), regex: " ", action: "" }), []);
  });

  it("delete is the rule delete", () => {
    assert.deepEqual(ruleDeleteOps(), [{ op: "delete_rule" }]);
  });
});

// ----------------------------------------------------------------------------
// Save checks
// ----------------------------------------------------------------------------

describe("list save checks", () => {
  const create = (name: string, description = "", pattern: string | null = null, existing: string[] = []) =>
    policyListProblem({ name, description }, existing, caps({ name_pattern: pattern }));

  it("create needs a name that no list of the family has", () => {
    assert.deepEqual(create(" "), { problem: "nameRequired", params: {} });
    assert.deepEqual(create(" ASP ", "", null, ["ASP"]), { problem: "nameTaken", params: { name: "ASP" } });
    assert.equal(create("asp", "", null, ["ASP"]), null);
  });

  it("the name follows the served tag regex; without one it is any text without whitespace or a control character", () => {
    for (const name of ["T.x/y", "\u00e9", "名称", "a-B_9"]) assert.equal(create(name), null, name);
    // Both labs take such a name at set and fail the commit.
    for (const name of ["T x", "T\tx", "T\u00a0x", "T\u0001x"]) {
      assert.deepEqual(create(name), { problem: "nameWhitespace", params: { name } }, JSON.stringify(name));
      // Before the taken check, and never on edit, where the name is locked.
      assert.deepEqual(create(name, "", null, [name]), { problem: "nameWhitespace", params: { name } }, JSON.stringify(name));
      assert.equal(policyListProblem({ name, description: "" }, null, caps()), null, JSON.stringify(name));
    }
    for (const name of ["T.x/y", "T x", "名称", "a b"]) {
      assert.deepEqual(create(name, "", TAG_NAME), { problem: "nameInvalid", params: { name } }, name);
    }
    assert.equal(create("a-B_9", "", TAG_NAME), null);
    // The whole name must match, not a part of it.
    assert.deepEqual(create("ok!", "", TAG_NAME), { problem: "nameInvalid", params: { name: "ok!" } });
  });

  it("the description is counted in UTF-8 bytes on one line", () => {
    assert.equal(create("L", "x".repeat(255)), null);
    assert.deepEqual(create("L", "x".repeat(256)), { problem: "descriptionTooLong", params: { max: 255 } });
    assert.equal(create("L", "中".repeat(85)), null);
    assert.deepEqual(create("L", "中".repeat(86)), { problem: "descriptionTooLong", params: { max: 255 } });
    assert.deepEqual(create("L", "a\nb"), { problem: "descriptionMultiline", params: {} });
    assert.deepEqual(policyListProblem({ name: "L", description: "x".repeat(11) }, [], caps({ description_max_length: 10 })), {
      problem: "descriptionTooLong",
      params: { max: 10 },
    });
  });

  it("no value takes a quote: the name and the description name the character", () => {
    for (const character of ["'", '"']) {
      const name = `L${character}1`;
      assert.deepEqual(create(name), { problem: "nameQuote", params: { name, character } }, character);
      // One message where the family also serves a tag regex, and before the taken check.
      assert.deepEqual(create(name, "", TAG_NAME, [name]), { problem: "nameQuote", params: { name, character } }, character);
      const description = `it${character}s`;
      assert.deepEqual(create("L", description), { problem: "descriptionQuote", params: { character } }, character);
      assert.deepEqual(
        policyListProblem({ name: "L", description }, null, caps()),
        { problem: "descriptionQuote", params: { character } },
        character,
      );
    }
    // A backslash and a backtick are config values the labs take.
    assert.equal(create("L\\1`", "back\\slash `tick`"), null);
  });

  it("edit skips the locked name and checks the description", () => {
    assert.equal(policyListProblem({ name: "", description: "d" }, null, caps({ name_pattern: TAG_NAME })), null);
    assert.deepEqual(policyListProblem({ name: "L", description: "中".repeat(86) }, null, caps()), {
      problem: "descriptionTooLong",
      params: { max: 255 },
    });
  });

  it("every problem names its field", () => {
    assert.deepEqual(LIST_PROBLEM_FIELD, {
      nameRequired: "name",
      nameQuote: "name",
      nameInvalid: "name",
      nameWhitespace: "name",
      nameTaken: "name",
      descriptionQuote: "description",
      descriptionTooLong: "description",
      descriptionMultiline: "description",
    });
  });
});

describe("rule save checks", () => {
  const check = (f: PolicyListRuleForm, c: PolicyListCapabilities = caps(), original: PolicyListRule | null = null) =>
    policyListRuleProblem(original, f, c, [RULE]);

  it("accepts a valid rule", () => {
    assert.equal(check(form()), null);
    assert.equal(check(form({ rule_number: " 1 ", description: "中".repeat(85) })), null);
  });

  it("rule number: required, digits only, the served range, not used in the list", () => {
    assert.deepEqual(check(form({ rule_number: " " })), { problem: "ruleNumberRequired", params: {} });
    for (const value of ["0", "65536", "1.5", "+5", "-1", "1e2", "64e", "\u0663"]) {
      assert.deepEqual(check(form({ rule_number: value })), { problem: "ruleNumberRange", params: { min: 1, max: 65535, value } }, value);
    }
    assert.deepEqual(check(form({ rule_number: "10" })), { problem: "ruleNumberTaken", params: { number: "10" } });
    assert.deepEqual(check(form({ rule_number: "010" })), { problem: "ruleNumberTaken", params: { number: "10" } });
    const padded = [{ ...RULE, rule_number: "010" }];
    assert.equal(policyListRuleProblem(null, form({ rule_number: "10" }), caps(), padded)?.problem, "ruleNumberTaken");
    assert.equal(check(form({ rule_number: "65535" })), null);
    // The check reads the number the request sends: padding past ten digits is still that number.
    assert.equal(check(form({ rule_number: "00000000020" })), null);
    assert.deepEqual(check(form({ rule_number: "065536" })), { problem: "ruleNumberRange", params: { min: 1, max: 65535, value: "65536" } });
    assert.deepEqual(check(form({ rule_number: "00000000010" })), { problem: "ruleNumberTaken", params: { number: "10" } });
    assert.deepEqual(check(form({ rule_number: "50" }), caps({ ranges: { rule: { min: 100, max: 200 } } })), {
      problem: "ruleNumberRange",
      params: { min: 100, max: 200, value: "50" },
    });
  });

  it("edit does not recheck the locked rule number", () => {
    assert.equal(check({ ...ruleFormFrom(RULE), rule_number: "999999" }, caps(), RULE), null);
  });

  it("action is required and from the served list", () => {
    assert.deepEqual(check(form({ action: "" })), { problem: "actionRequired", params: {} });
    assert.deepEqual(check(form({ action: "accept" })), { problem: "actionInvalid", params: { value: "accept" } });
    assert.equal(check(form({ action: "deny" })), null);
    assert.deepEqual(check(form({ action: "deny" }), caps({ values: { rule_actions: ["permit"] } })), {
      problem: "actionInvalid",
      params: { value: "deny" },
    });
  });

  it("regex is required, on create and on edit", () => {
    assert.deepEqual(check(form({ regex: "  " })), { problem: "regexRequired", params: {} });
    assert.deepEqual(check({ ...ruleFormFrom(RULE), regex: "" }, caps(), RULE), { problem: "regexRequired", params: {} });
  });

  it("without a served format any text is a regex", () => {
    for (const regex of ["64501 64502", "65000:100", "rt 65000:1", "rt 65000:1:1", "soo 65000:2", "65000:1", "[", "any text"]) {
      assert.equal(check(form({ regex })), null, regex);
    }
  });

  it("a large community regex follows the 1.4 format: its characters and exactly three parts", () => {
    const c = caps({ regex_format: LARGE_1_4 });
    for (const regex of ["65000:1:1", "1.2.3.4:1:1", "65000:.*:1", "65000:100:200", "4242420696:10[0-1]:.*"]) {
      assert.equal(check(form({ regex }), c), null, regex);
    }
    assert.deepEqual(check(form({ regex: "65000:1" }), c), {
      problem: "regexExactParts",
      params: { value: "65000:1", parts: 2, min: 3 },
    });
    assert.deepEqual(check(form({ regex: ".*" }), c), { problem: "regexExactParts", params: { value: ".*", parts: 1, min: 3 } });
    assert.deepEqual(check(form({ regex: "1:2:3:4" }), c), {
      problem: "regexExactParts",
      params: { value: "1:2:3:4", parts: 4, min: 3 },
    });
    assert.deepEqual(check(form({ regex: "_65000:1:1_" }), c), {
      problem: "regexCharacter",
      params: { value: "_65000:1:1_", character: "_" },
    });
    assert.deepEqual(check(form({ regex: "65000:1:1 65000:2:2" }), c), {
      problem: "regexCharacter",
      params: { value: "65000:1:1 65000:2:2", character: " " },
    });
  });

  it("the 1.5 format also takes underscore, space and more than three parts", () => {
    const c = caps({ regex_format: LARGE_1_5 });
    for (const regex of ["65000:1:1", "1.2.3.4:1:1", "65000:.*:1", "1:2:3:4", "_65000:1:1_", "65000:1:1 65000:2:2"]) {
      assert.equal(check(form({ regex }), c), null, regex);
    }
    assert.deepEqual(check(form({ regex: "65000:1" }), c), {
      problem: "regexMinParts",
      params: { value: "65000:1", parts: 2, min: 3 },
    });
    assert.deepEqual(check(form({ regex: ".*" }), c), { problem: "regexMinParts", params: { value: ".*", parts: 1, min: 3 } });
    assert.deepEqual(check(form({ regex: "rt:1:1" }), c), { problem: "regexCharacter", params: { value: "rt:1:1", character: "r" } });
    // Whether the pattern compiles is the backend's check (Python and JS regex syntax differ).
    assert.equal(check(form({ regex: "65000:(:1" }), c), null);
  });

  it("no value takes a quote: the regex and the description name the character", () => {
    for (const character of ["'", '"']) {
      const regex = `65000${character}`;
      assert.deepEqual(check(form({ regex })), { problem: "regexQuote", params: { value: regex, character } }, character);
      const description = `a ${character}b${character}`;
      assert.deepEqual(
        check(form({ description })),
        { problem: "descriptionQuote", params: { character } },
        character,
      );
    }
    // The first quote is the one named.
    assert.deepEqual(check(form({ regex: `a"b'c` })), { problem: "regexQuote", params: { value: `a"b'c`, character: '"' } });
    // A backslash and a backtick are config values the labs take.
    assert.equal(check(form({ regex: "65000\\.1`", description: "back\\slash `tick`" })), null);
  });

  it("a quote in a large community regex is one message, the quote one", () => {
    for (const format of [LARGE_1_4, LARGE_1_5]) {
      for (const character of ["'", '"']) {
        assert.equal(format.characters.includes(character), false);
        // Also short of three parts: still only the quote is reported.
        for (const regex of [`65000:1:${character}1`, `${character}65000:1`]) {
          assert.deepEqual(
            check(form({ regex }), caps({ regex_format: format })),
            { problem: "regexQuote", params: { value: regex, character } },
            regex,
          );
        }
      }
    }
    // A backtick is outside the served characters, so the character message names it.
    assert.deepEqual(check(form({ regex: "65000:1:`" }), caps({ regex_format: LARGE_1_4 })), {
      problem: "regexCharacter",
      params: { value: "65000:1:`", character: "`" },
    });
  });

  it("an edit checks a quote only in the leaves it changes", () => {
    const stored: PolicyListRule = { rule_number: "30", action: "permit", description: "it's", regex: 'a"b' };
    assert.equal(check({ ...ruleFormFrom(stored), action: "deny" }, caps(), stored), null);
    assert.deepEqual(check({ ...ruleFormFrom(stored), regex: "a'b" }, caps(), stored), {
      problem: "regexQuote",
      params: { value: "a'b", character: "'" },
    });
    assert.deepEqual(check({ ...ruleFormFrom(stored), description: 'say "x"' }, caps(), stored), {
      problem: "descriptionQuote",
      params: { character: '"' },
    });
  });

  it("the description is counted in UTF-8 bytes on one line", () => {
    assert.deepEqual(check(form({ description: "x".repeat(256) })), { problem: "descriptionTooLong", params: { max: 255 } });
    assert.equal(check(form({ description: "中".repeat(85) })), null);
    assert.deepEqual(check(form({ description: "中".repeat(86) })), { problem: "descriptionTooLong", params: { max: 255 } });
    assert.deepEqual(check(form({ description: "a\rb" })), { problem: "descriptionMultiline", params: {} });
  });

  it("an edit checks the leaves it changes, not the stored ones it keeps", () => {
    const c = caps({ regex_format: LARGE_1_4, values: { rule_actions: ["permit"] } });
    const stored: PolicyListRule = { rule_number: "30", action: "deny", description: "d", regex: "65000:1" };
    assert.equal(check({ ...ruleFormFrom(stored), description: "new" }, c, stored), null);
    assert.deepEqual(check({ ...ruleFormFrom(stored), regex: "65000:2" }, c, stored), {
      problem: "regexExactParts",
      params: { value: "65000:2", parts: 2, min: 3 },
    });
    assert.deepEqual(check({ ...ruleFormFrom(stored), action: "accept" }, c, stored), {
      problem: "actionInvalid",
      params: { value: "accept" },
    });
  });

  it("every problem names its field", () => {
    assert.deepEqual(RULE_PROBLEM_FIELD, {
      ruleNumberRequired: "rule_number",
      ruleNumberRange: "rule_number",
      ruleNumberTaken: "rule_number",
      actionRequired: "action",
      actionInvalid: "action",
      descriptionQuote: "description",
      descriptionTooLong: "description",
      descriptionMultiline: "description",
      regexRequired: "regex",
      regexQuote: "regex",
      regexCharacter: "regex",
      regexExactParts: "regex",
      regexMinParts: "regex",
    });
  });
});

describe("save check texts", () => {
  const large14 = caps({ regex_format: LARGE_1_4 });
  const large15 = caps({ regex_format: LARGE_1_5 });
  const list = (name: string, description = "", pattern: string | null = null) =>
    policyListProblem({ name, description }, ["ASP"], caps({ name_pattern: pattern }));
  const rule = (over: Partial<PolicyListRuleForm>, c: PolicyListCapabilities = caps()) =>
    policyListRuleProblem(null, form({ rule_number: "20", ...over }), c, [RULE]);
  // One issue of every problem the two checks return.
  const issues = [
    list(""),
    list("L'1"),
    list("a b", "", TAG_NAME),
    list("a b"),
    list("ASP"),
    list("L", "it's"),
    list("L", "x".repeat(256)),
    list("L", "a\nb"),
    rule({ rule_number: "" }),
    rule({ rule_number: "0" }),
    rule({ rule_number: "10" }),
    rule({ action: "" }),
    rule({ action: "accept" }),
    rule({ regex: "" }),
    rule({ regex: "a'b" }),
    rule({ regex: "rt:1:1" }, large14),
    rule({ regex: "1:1" }, large14),
    rule({ regex: "1:1" }, large15),
  ];

  it("covers every problem key", () => {
    const keys = [...new Set([...Object.keys(LIST_PROBLEM_FIELD), ...Object.keys(RULE_PROBLEM_FIELD)])];
    assert.deepEqual(issues.map((issue) => issue?.problem).sort(), keys.sort());
  });

  it("each text of both locales reads exactly the values its problem carries", () => {
    for (const locale of ["en", "zh-CN"]) {
      const errors = { ...messageCatalog(locale, "common"), ...messageCatalog(locale, "policyList").errors };
      for (const issue of issues) {
        assert.ok(issue);
        assert.deepEqual(textValues(errors[issue.problem]), issueValues(issue), `${locale} ${issue.problem}`);
      }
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

async function caught(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run();
  } catch (err) {
    return err;
  }
  return assert.fail("the call did not throw");
}

describe("client", () => {
  it("create is one request: the list, its description and the first rule", async () => {
    const stub = stubPost({ success: true });
    try {
      // Name and rule number go through the same normalizers the checks and the emits read.
      await asPathListService.createList({ name: " NEW ", description: " d " }, form({ rule_number: " 100 " }));
      assert.deepEqual(stub.calls, [
        [
          "/vyos/as-path-list/batch",
          {
            name: "NEW",
            rule_number: "100",
            operations: [
              { op: "set_as_path_list" },
              { op: "set_as_path_list_description", value: "d" },
              { op: "set_rule" },
              { op: "set_rule_action", value: "permit" },
              { op: "set_rule_regex", value: "64501 64502" },
            ],
          },
        ],
      ]);
    } finally {
      stub.restore();
    }
  });

  it("only posts the batch: no config refresh after a commit", async () => {
    const stub = stubPost({ success: true });
    try {
      await communityListService.saveRule("CL", "5", null, form({ regex: "65000:100" }));
      assert.equal(stub.calls.length, 1);
      assert.deepEqual(stub.calls[0], [
        "/vyos/community-list/batch",
        {
          name: "CL",
          rule_number: "5",
          operations: [{ op: "set_rule" }, { op: "set_rule_action", value: "permit" }, { op: "set_rule_regex", value: "65000:100" }],
        },
      ]);
    } finally {
      stub.restore();
    }
  });

  it("an edit writes the stored rule number it is given, never the form's", async () => {
    const stub = stubPost({ success: true });
    try {
      await asPathListService.saveRule("ASP", RULE.rule_number, RULE, { ...ruleFormFrom(RULE), rule_number: "999", description: "new" });
      assert.deepEqual(stub.calls[0][1], {
        name: "ASP",
        rule_number: "10",
        operations: [{ op: "set_rule_description", value: "new" }],
      });
    } finally {
      stub.restore();
    }
  });

  it("an unchanged edit makes no request and answers as saved", async () => {
    const stub = stubPost({ success: true });
    try {
      assert.deepEqual(await asPathListService.saveRule("ASP", "10", RULE, ruleFormFrom(RULE)), { success: true });
      assert.deepEqual(await asPathListService.updateList(LIST, listFormFrom(LIST)), { success: true });
      assert.deepEqual(await asPathListService.batchConfigure({ name: "ASP", operations: [] }), { success: true });
      assert.equal(stub.calls.length, 0);
    } finally {
      stub.restore();
    }
  });

  it("list update and the deletes post one op on the stored name", async () => {
    const stub = stubPost({ success: true });
    try {
      await largeCommunityListService.updateList(LIST, { name: "ignored", description: "" });
      await largeCommunityListService.deleteList("ASP");
      await largeCommunityListService.deleteRule("ASP", "10");
      assert.deepEqual(stub.calls, [
        ["/vyos/large-community-list/batch", { name: "ASP", operations: [{ op: "delete_large_community_list_description" }] }],
        ["/vyos/large-community-list/batch", { name: "ASP", operations: [{ op: "delete_large_community_list" }] }],
        ["/vyos/large-community-list/batch", { name: "ASP", rule_number: "10", operations: [{ op: "delete_rule" }] }],
      ]);
    } finally {
      stub.restore();
    }
  });

  it("a rejected commit throws and its device text shows through caughtMessage", async () => {
    const stub = stubPost({ success: false, error: "as-path-list ASP rule 10: regex is not valid" });
    try {
      for (const run of [
        () => asPathListService.deleteList("ASP"),
        () => asPathListService.deleteRule("ASP", "10"),
        () => asPathListService.createList({ name: "N", description: "" }, form()),
        () => asPathListService.updateList(LIST, { name: "ASP", description: "x" }),
        () => asPathListService.saveRule("ASP", "20", null, form()),
        () => asPathListService.reorderRules("ASP", ["20", "10"]),
      ]) {
        assert.equal(caughtMessage(await caught(run), "fallback"), "as-path-list ASP rule 10: regex is not valid");
      }
    } finally {
      stub.restore();
    }
  });

  it("a rejected commit with no error shows the caller's fallback", async () => {
    const stub = stubPost({ success: false });
    try {
      assert.equal(caughtMessage(await caught(() => asPathListService.deleteRule("ASP", "10")), "fallback"), "fallback");
    } finally {
      stub.restore();
    }
  });

  it("reorder posts the name and every rule number in the new order", async () => {
    const stub = stubPost({ success: true });
    try {
      for (const kind of KINDS) await POLICY_LIST_SERVICES[kind].reorderRules("L", ["30", "10", "20"]);
      assert.deepEqual(
        stub.calls,
        KINDS.map((kind) => [`/vyos/${kind}/reorder`, { name: "L", rule_numbers: ["30", "10", "20"] }]),
      );
    } finally {
      stub.restore();
    }
  });

  it("each family reads its lists from its own config field", async () => {
    const client = apiClient as unknown as { get: (path: string, params?: unknown) => Promise<unknown> };
    const original = client.get;
    const calls: [string, unknown][] = [];
    client.get = async (path: string, params?: unknown) => {
      calls.push([path, params]);
      return { as_path_lists: [LIST], community_lists: [], total: 1 };
    };
    try {
      assert.deepEqual((await asPathListService.getConfig()).as_path_lists, [LIST]);
      assert.deepEqual(await asPathListService.getLists(true), [LIST]);
      assert.deepEqual(await communityListService.getLists(), []);
      assert.deepEqual(await largeCommunityListService.getLists(), []);
      assert.deepEqual(calls, [
        ["/vyos/as-path-list/config", { refresh: "false" }],
        ["/vyos/as-path-list/config", { refresh: "true" }],
        ["/vyos/community-list/config", { refresh: "false" }],
        ["/vyos/large-community-list/config", { refresh: "false" }],
      ]);
    } finally {
      client.get = original;
    }
  });
});

// ----------------------------------------------------------------------------
// Op coverage: the client can emit every builder op but the regex delete
// ----------------------------------------------------------------------------

describe("op coverage", () => {
  const BACKEND = fileURLToPath(new URL("../../../../backend/vyos_builders/", import.meta.url));
  const builderOps = (file: string) =>
    [...readFileSync(`${BACKEND}${file}`, "utf8").matchAll(/^\s+def ((?:set|delete|create)_\w+)\(/gm)].map((m) => m[1]);

  /** Every op name the save ops of a family can return. */
  const emitted = (kind: PolicyListKind): Set<string> => {
    const described = { ...LIST, description: "d" };
    const bare = { ...RULE, description: null };
    const ops = [
      ...listCreateOps(kind, { name: "L", description: "d" }, form({ description: "d" })),
      ...listUpdateOps(kind, described, { name: "L", description: "new" }),
      ...listUpdateOps(kind, described, { name: "L", description: "" }),
      ...listDeleteOps(kind),
      ...ruleSaveOps(null, form({ description: "d" })),
      ...ruleSaveOps(RULE, { rule_number: "10", action: "deny", description: "", regex: "other" }),
      ...ruleSaveOps(bare, { ...ruleFormFrom(bare), description: "d" }),
      ...ruleDeleteOps(),
    ];
    return new Set(ops.map((op) => op.op));
  };

  it("reads the builder files", () => {
    assert.deepEqual(builderOps("policy_list/policy_list_batch_builder.py").sort(), [
      "delete_rule",
      "delete_rule_description",
      "delete_rule_regex",
      "set_rule",
      "set_rule_action",
      "set_rule_description",
      "set_rule_regex",
    ]);
    for (const kind of KINDS) {
      const ident = policyListIdent(kind);
      assert.equal(builderOps(`${ident}/${ident}_batch_builder.py`).length, 4, kind);
    }
  });

  for (const kind of KINDS) {
    it(`${kind}: every builder op is emitted, and nothing else`, () => {
      const ident = policyListIdent(kind);
      const builder = [...builderOps("policy_list/policy_list_batch_builder.py"), ...builderOps(`${ident}/${ident}_batch_builder.py`)];
      const client = emitted(kind);
      // The lab refuses a rule without a regex, so its delete is never sent.
      assert.deepEqual(builder.filter((op) => !client.has(op)), ["delete_rule_regex"]);
      assert.deepEqual([...client].filter((op) => !builder.includes(op)), []);
    });
  }
});
