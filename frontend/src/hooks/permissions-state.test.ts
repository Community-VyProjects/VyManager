import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  NO_PERMISSIONS,
  permissionsAfterFailure,
  permissionsShown,
  readAccess,
  type PermissionsState,
} from "./permissions-state";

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

describe("what the hook answers with", () => {
  const nothing = { permissions: {}, hasActiveSession: false, isLoading: true, error: null };

  it("is nothing before the first read answers", () => {
    assert.deepEqual(permissionsShown(NO_PERMISSIONS, "router-a"), nothing);
    assert.deepEqual(permissionsShown(NO_PERMISSIONS, ""), nothing);
  });

  it("is the answer for the active instance", () => {
    assert.deepEqual(permissionsShown(routerA, "router-a"), {
      permissions: { FIREWALL: "WRITE", NAT: "READ" },
      hasActiveSession: true,
      instanceId: "router-a",
      isLoading: false,
      error: null,
    });
  });

  it("is nothing while the read for a newly active instance runs", () => {
    const shown = permissionsShown(routerA, "router-b");
    assert.deepEqual(shown, nothing);
    assert.equal("instanceId" in shown, false);
    // Disconnecting is a change of instance too.
    assert.deepEqual(permissionsShown(routerA, ""), nothing);
  });

  it("is nothing, with the error, after the read for another instance failed", () => {
    const failed = permissionsAfterFailure(routerA, "router-b", "Refused");
    assert.deepEqual(permissionsShown(failed, "router-b"), {
      permissions: {},
      hasActiveSession: false,
      instanceId: undefined,
      isLoading: false,
      error: "Refused",
    });
  });

  it("keeps the answer, with the error, after a read for the same instance failed", () => {
    const failed = permissionsAfterFailure(routerA, "router-a", { key: "fetchFailed" });
    assert.deepEqual(permissionsShown(failed, "router-a"), {
      permissions: { FIREWALL: "WRITE", NAT: "READ" },
      hasActiveSession: true,
      instanceId: "router-a",
      isLoading: false,
      error: { key: "fetchFailed" },
    });
  });
});

describe("what a page behind a read permission shows", () => {
  it("waits while the read runs, whatever the last answer said", () => {
    assert.equal(readAccess(true, false, null, true), "loading");
    assert.equal(readAccess(true, true, null, true), "loading");
    assert.equal(readAccess(true, false, "Refused", true), "loading");
    // While a read runs the hook shows no session: that is a wait, not a missing session.
    assert.equal(readAccess(true, false, null, false), "loading");
  });

  it("opens with the permission, also when a later read for the same instance failed", () => {
    assert.equal(readAccess(false, true, null, true), "granted");
    assert.equal(readAccess(false, true, "Backend down", true), "granted");
  });

  it("refuses only when an answered read for a router session lacks the permission", () => {
    assert.equal(readAccess(false, false, null, true), "denied");
  });

  it("reports a failed read as a failure, not as a refusal", () => {
    assert.equal(readAccess(false, false, "Backend down", true), "failed");
    // A failed first read leaves no session either: still the failure, with its message.
    assert.equal(readAccess(false, false, "Backend down", false), "failed");
  });

  it("reports an answered read without a router session as that, not as a refusal", () => {
    assert.equal(readAccess(false, false, null, false), "noSession");
  });

  it("gives each of those answers for what the hook shows in that case", () => {
    const access = (state: PermissionsState, instanceKey: string) => {
      const shown = permissionsShown(state, instanceKey);
      const error = shown.error !== null && typeof shown.error === "object" ? shown.error.key : shown.error;
      return readAccess(shown.isLoading, shown.permissions.FIREWALL !== undefined, error, shown.hasActiveSession);
    };
    // The backend's answer for a user with no router session: no permissions, no session.
    const noSession: PermissionsState = { answeredFor: "", permissions: {}, hasActiveSession: false, error: null };
    assert.equal(access(noSession, ""), "noSession");
    assert.equal(access(NO_PERMISSIONS, ""), "loading");
    assert.equal(access(noSession, "router-a"), "loading");
    assert.equal(access(permissionsAfterFailure(NO_PERMISSIONS, "", "Backend down"), ""), "failed");
    assert.equal(access(permissionsAfterFailure(noSession, "", { key: "fetchFailed" }), ""), "failed");
    assert.equal(access(routerA, "router-a"), "granted");
    assert.equal(access({ ...routerA, permissions: { NAT: "READ" } }, "router-a"), "denied");
  });
});
