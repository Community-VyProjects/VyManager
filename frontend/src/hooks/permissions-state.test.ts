import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NO_PERMISSIONS, permissionsAfterFailure, type PermissionsState } from "./permissions-state";

const routerA: PermissionsState = {
  answeredFor: "router-a",
  permissions: { FIREWALL: "WRITE", NAT: "READ" },
  hasActiveSession: true,
  instanceId: "router-a",
  error: null,
};

describe("a failed permissions read", () => {
  it("keeps the last answer when it was for the same instance", () => {
    assert.deepEqual(permissionsAfterFailure(routerA, "router-a", "Backend down"), {
      ...routerA,
      error: "Backend down",
    });
  });

  it("leaves no permissions when the last answer was for another instance", () => {
    assert.deepEqual(permissionsAfterFailure(routerA, "router-b", { key: "fetchFailed" }), {
      answeredFor: "router-b",
      permissions: {},
      hasActiveSession: false,
      error: { key: "fetchFailed" },
    });
    // Disconnecting counts as another instance too.
    assert.deepEqual(permissionsAfterFailure(routerA, "", "Refused").permissions, {});
    assert.equal("instanceId" in permissionsAfterFailure(routerA, "router-b", "Refused"), false);
  });

  it("leaves no permissions when the first read fails", () => {
    assert.deepEqual(permissionsAfterFailure(NO_PERMISSIONS, "router-a", "Refused"), {
      answeredFor: "router-a",
      permissions: {},
      hasActiveSession: false,
      error: "Refused",
    });
  });

  it("keeps an earlier failure's cleared state on a second failure for the same instance", () => {
    const first = permissionsAfterFailure(routerA, "router-b", "Refused");
    assert.deepEqual(permissionsAfterFailure(first, "router-b", "Refused again"), { ...first, error: "Refused again" });
  });
});
