import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isPublicRoute } from "./public-routes";

describe("isPublicRoute", () => {
  it("is true for the pages and routes that answer without a login", () => {
    for (const path of ["/login", "/onboarding", "/onboarding/restore", "/api/auth/get-session", "/api/session/onboarding-status"]) {
      assert.equal(isPublicRoute(path), true, path);
    }
  });

  it("is false for everything else", () => {
    for (const path of ["/", "/sites", "/console", "/monitoring", "/api/session/current", "/api/vyos/config"]) {
      assert.equal(isPublicRoute(path), false, path);
    }
  });
});
