import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
    assert.equal(readAccess(true, false, null), "loading");
    assert.equal(readAccess(true, true, null), "loading");
    assert.equal(readAccess(true, false, "Refused"), "loading");
  });

  it("opens with the permission, also when a later read for the same instance failed", () => {
    assert.equal(readAccess(false, true, null), "granted");
    assert.equal(readAccess(false, true, "Backend down"), "granted");
  });

  it("refuses only when an answered read lacks the permission", () => {
    assert.equal(readAccess(false, false, null), "denied");
  });

  it("reports a failed read as a failure, not as a refusal", () => {
    assert.equal(readAccess(false, false, "Backend down"), "failed");
  });

  it("is what the read gate renders: the page for a grant, else one view per answer", () => {
    const gate = readFileSync("src/components/layout/ReadGate.tsx", "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, "");
    const body = gate.slice(gate.indexOf("export function ReadGate"));
    // The page is returned for a grant before anything else, and nowhere else.
    assert.match(body, /^export function ReadGate\([^)]*\) \{\n\s*if \(access === "granted"\) return children;\n/);
    assert.equal(body.match(/\bchildren\b/g)?.length, 2);
    assert.match(body, /\{access === "loading" && \(/);
    assert.match(body, /\{access === "failed" && <FormErrorLine message=\{error\} \/>\}/);
    assert.match(body, /\{access === "denied" && \(/);
    assert.match(body, /\{deniedTitle\}/);
    assert.match(body, /\{deniedText\}/);
    assert.match(body, /\{loadingLabel\}/);
  });
});
