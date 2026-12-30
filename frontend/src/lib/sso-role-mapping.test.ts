import assert from "node:assert/strict";
import test from "node:test";
import type { Role } from "@prisma/client";
import {
  extractClaimValues,
  resolveRoleMapping,
  DEFAULT_GROUPS_CLAIM,
  type ProviderMappingConfig,
  type RoleMappingRule,
} from "./sso-role-mapping";

const ADMIN = "ADMIN" as Role;
const VIEWER = "VIEWER" as Role;

function rule(claimValue: string, siteRole: Role | null = null): RoleMappingRule {
  return { claimValue, siteRole };
}

function config(rules: RoleMappingRule[], enabled = true): ProviderMappingConfig {
  return { enabled, groupsClaim: DEFAULT_GROUPS_CLAIM, rules };
}

test("reads an array of strings", () => {
  assert.deepEqual(
    extractClaimValues({ groups: ["a", "b"] }, "groups"),
    ["a", "b"],
  );
});
test("splits a space/comma separated string", () => {
  assert.deepEqual(
    extractClaimValues({ groups: "a, b  c" }, "groups"),
    ["a", "b", "c"],
  );
});
test("filters non-strings and empties out of arrays", () => {
  assert.deepEqual(
    extractClaimValues({ groups: ["a", "", 5, null] as unknown[] }, "groups"),
    ["a"],
  );
});
test("missing claim or null profile yields []", () => {
  assert.deepEqual(extractClaimValues({ roles: ["a"] }, "groups"), []);
  assert.deepEqual(extractClaimValues(null, "groups"), []);
  assert.deepEqual(extractClaimValues(undefined, "groups"), []);
});

test("disabled mapping never denies and changes nothing", () => {
  assert.deepEqual(resolveRoleMapping(config([rule("x", ADMIN)], false), ["x"]), {
    denied: false,
    siteRole: null,
  });
});
test("enabled + no matching claim is denied", () => {
  const mapping = config([rule("admins", ADMIN)]);
  assert.deepEqual(resolveRoleMapping(mapping, ["users"]), { denied: true, siteRole: null });
  assert.deepEqual(resolveRoleMapping(mapping, []), { denied: true, siteRole: null });
});
test("enabled + matching claim is allowed with the rule's site role", () => {
  assert.deepEqual(resolveRoleMapping(config([rule("admins", ADMIN)]), ["admins"]), {
    denied: false,
    siteRole: ADMIN,
  });
});
test("a matched rule without a site role allows the login and sets none", () => {
  assert.deepEqual(resolveRoleMapping(config([rule("ops")]), ["ops"]), {
    denied: false,
    siteRole: null,
  });
});
test("ADMIN outranks VIEWER in either rule order", () => {
  const rules = [rule("staff", VIEWER), rule("admins", ADMIN)];
  for (const ordered of [rules, [...rules].reverse()]) {
    assert.equal(resolveRoleMapping(config(ordered), ["staff", "admins"]).siteRole, ADMIN);
  }
});

// The same pairs are in backend/tests/test_sso_reconcile.py: a login
// the frontend allows and the backend denies ends up with a site role and no grants.
for (const [ruleValue, claimValue, matches] of [
  ["{11111111-2222-3333-4444-55555555ABCD}", "11111111-2222-3333-4444-55555555abcd", true],
  ["11111111222233334444555555555555", "11111111-2222-3333-4444-555555555555", true],
  [" Admins ", "admins", true],
  ["{admins}", "admins", true],
  ["net{admins}", "netadmins", false],
  ["net-admins", "netadmins", false],
] as const) {
  test(`rule "${ruleValue}" ${matches ? "matches" : "does not match"} claim "${claimValue}"`, () => {
    const { denied } = resolveRoleMapping(config([rule(ruleValue, ADMIN)]), [claimValue]);
    assert.equal(denied, !matches);
  });
}
