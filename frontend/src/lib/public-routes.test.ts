import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isPublicRoute, PUBLIC_ROUTES } from "./public-routes";

describe("isPublicRoute", () => {
  it("lets exactly these through without a login", () => {
    // The proxy's gate: a path added here is open to everyone.
    assert.deepEqual(PUBLIC_ROUTES, [
      "/login",
      "/onboarding",
      "/api/auth",
      "/api/session/onboarding-status",
      "/api/session/restore",
      "/api/internal",
      "/api/oauth-config/public",
    ]);
  });

  it("is true for a path under one of them", () => {
    for (const path of [...PUBLIC_ROUTES, "/onboarding/restore", "/api/auth/get-session", "/api/internal/create-user"]) {
      assert.equal(isPublicRoute(path), true, path);
    }
  });

  it("is false for everything else, a path that only contains one of them too", () => {
    for (const path of [
      "/", "/sites", "/console", "/monitoring", "/administration", "/api/session/current", "/api/vyos/config",
      "/settings/login", "/api/vyos/api/auth", "/x/onboarding",
    ]) {
      assert.equal(isPublicRoute(path), false, path);
    }
  });
});
