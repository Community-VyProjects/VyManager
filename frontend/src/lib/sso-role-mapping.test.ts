import assert from "node:assert/strict";
import test from "node:test";
import {
  extractClaimValues,
  isLoginDenied,
  DEFAULT_GROUPS_CLAIM,
  type ProviderMappingConfig,
} from "./sso-role-mapping";

function config(ruleClaimValues: string[], enabled = true): ProviderMappingConfig {
  return { enabled, groupsClaim: DEFAULT_GROUPS_CLAIM, ruleClaimValues };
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

test("disabled mapping never denies", () => {
  assert.equal(isLoginDenied(config(["admins"], false), ["users"]), false);
});
test("enabled mapping denies a login no rule matches", () => {
  assert.equal(isLoginDenied(config(["admins"]), ["users"]), true);
  assert.equal(isLoginDenied(config(["admins"]), []), true);
  assert.equal(isLoginDenied(config([]), ["admins"]), true);
});
test("one matching rule allows the login", () => {
  assert.equal(isLoginDenied(config(["admins", "ops"]), ["users", "ops"]), false);
});

// The same pairs are in backend/tests/test_sso_reconcile.py: a login the frontend
// allows and the backend denies is signed in without the mapped role and grants.
for (const [ruleValue, claimValue, matches] of [
  ["{11111111-2222-3333-4444-55555555ABCD}", "11111111-2222-3333-4444-55555555abcd", true],
  ["11111111222233334444555555555555", "11111111-2222-3333-4444-555555555555", true],
  [" Admins ", "admins", true],
  ["{admins}", "admins", true],
  ["net{admins}", "netadmins", false],
  ["net-admins", "netadmins", false],
] as const) {
  test(`rule "${ruleValue}" ${matches ? "matches" : "does not match"} claim "${claimValue}"`, () => {
    assert.equal(isLoginDenied(config([ruleValue]), [claimValue]), !matches);
  });
}
