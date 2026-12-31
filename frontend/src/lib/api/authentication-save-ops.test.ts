import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MASKED_SECRET } from "../save-ops";
import { authenticationOps, authenticationProblem } from "./authentication-save-ops";

describe("a password of only spaces", () => {
  const limits = { username: null, password: null };
  const none = { username: "", password: "" };
  const stored = { username: "u", password: MASKED_SECRET };

  it("is none for the check, as the batch route refuses it", () => {
    for (const from of [none, stored]) {
      assert.equal(authenticationProblem({ username: "u", password: "  " }, from, limits)?.problem, "authenticationIncomplete");
      assert.equal(authenticationProblem({ username: "", password: "  " }, from, limits), null);
    }
  });

  it("is none for the ops, while spaces around a password are sent", () => {
    assert.deepEqual(authenticationOps(stored, { username: "", password: "  " }), [{ op: "delete_authentication" }]);
    assert.deepEqual(authenticationOps(none, { username: "", password: "  " }), []);
    assert.deepEqual(authenticationOps(stored, { username: "u", password: " p " }),
      [{ op: "set_authentication_password", value: " p " }]);
  });
});
