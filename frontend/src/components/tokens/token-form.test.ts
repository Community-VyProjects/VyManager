// The cases below hold only when a timestamp without a zone is read as UTC. In a UTC process the
// plain `new Date(text)` reads it the same way, so the tests run in a zone that is not UTC. Node
// re-reads TZ when it is assigned; nothing above this line touches a Date.
process.env.TZ = "America/Chicago";

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  TOKEN_EXPIRY_DAYS,
  TOKEN_NAME_MAX,
  emptyTokenDraft,
  tokenAccess,
  tokenCreateRequest,
  tokenDraftProblem,
  tokenRevocable,
  tokenStatus,
} from "./token-form";

const draft = (fields: Partial<ReturnType<typeof emptyTokenDraft>>) => ({ ...emptyTokenDraft(), name: "mcp", ...fields });

describe("a token draft", () => {
  it("starts read-only, without expiry, for everything the owner can reach", () => {
    assert.deepEqual(emptyTokenDraft(), {
      name: "", expiry: "0", readOnly: true, accessMode: "all", siteIds: [], instanceIds: [],
    });
  });

  it("needs a name the backend takes", () => {
    assert.equal(tokenDraftProblem(draft({ name: "   " })), "createToken.nameRequired");
    assert.equal(tokenDraftProblem(draft({ name: "" })), "createToken.nameRequired");
    // The name field takes no more than the longest name, so length is not a problem of the draft.
    assert.equal(tokenDraftProblem(draft({ name: "x".repeat(TOKEN_NAME_MAX) })), null);
  });

  it("needs a pick for the access mode chosen, and only for that one", () => {
    assert.equal(tokenDraftProblem(draft({ accessMode: "sites" })), "createToken.selectSite");
    assert.equal(tokenDraftProblem(draft({ accessMode: "sites", instanceIds: ["i1"] })), "createToken.selectSite");
    assert.equal(tokenDraftProblem(draft({ accessMode: "sites", siteIds: ["s1"] })), null);
    assert.equal(tokenDraftProblem(draft({ accessMode: "instances" })), "createToken.selectInstance");
    assert.equal(tokenDraftProblem(draft({ accessMode: "instances", instanceIds: ["i1"] })), null);
    assert.equal(tokenDraftProblem(draft({ accessMode: "all" })), null);
  });

  it("sends the trimmed name, the scope, and only the list of its access mode", () => {
    assert.deepEqual(tokenCreateRequest(draft({ name: " mcp ", siteIds: ["s1"], instanceIds: ["i1"] })), {
      name: "mcp", expires_in_days: null, scopes: ["read"], allowed_site_ids: [], allowed_instance_ids: [],
    });
    assert.deepEqual(
      tokenCreateRequest(draft({ expiry: "90", readOnly: false, accessMode: "sites", siteIds: ["s1"], instanceIds: ["i1"] })),
      { name: "mcp", expires_in_days: 90, scopes: [], allowed_site_ids: ["s1"], allowed_instance_ids: [] },
    );
    assert.deepEqual(
      tokenCreateRequest(draft({ expiry: "365", accessMode: "instances", siteIds: ["s1"], instanceIds: ["i1"] })),
      { name: "mcp", expires_in_days: 365, scopes: ["read"], allowed_site_ids: [], allowed_instance_ids: ["i1"] },
    );
  });

  it("mirrors the limits of the backend's request model", { skip: !existsSync("../backend") }, () => {
    const model = readFileSync("../backend/routers/tokens/tokens.py", "utf8");
    assert.match(model, new RegExp(`name: str = Field\\(\\.\\.\\., min_length=1, max_length=${TOKEN_NAME_MAX},`));
    const days = model.match(/expires_in_days: Optional\[int\] = Field\(\s*None, ge=(\d+), le=(\d+),/);
    assert.ok(days);
    for (const offered of TOKEN_EXPIRY_DAYS.filter((value) => value !== "0")) {
      assert.ok(Number(offered) >= Number(days[1]) && Number(offered) <= Number(days[2]), offered);
    }
    assert.match(model, /_ALLOWED_SCOPES = \{"read"\}/);
  });
});

describe("a listed token", () => {
  const now = Date.parse("2026-06-01T00:00:00Z");

  it("is revoked before it is expired, and active otherwise", () => {
    assert.equal(tokenStatus({ revoked_at: "2026-01-01T00:00:00Z", expires_at: "2026-02-01T00:00:00Z" }, now), "revoked");
    assert.equal(tokenStatus({ revoked_at: null, expires_at: "2026-05-31T23:59:59Z" }, now), "expired");
    assert.equal(tokenStatus({ revoked_at: null, expires_at: "2026-06-01T00:00:01Z" }, now), "active");
    assert.equal(tokenStatus({ revoked_at: null, expires_at: null }, now), "active");
  });

  it("reads the backend's timestamps, which carry no zone, as UTC", () => {
    // The process zone is not UTC, so local time would give another answer.
    assert.notEqual(new Date("2026-06-01T00:00:00").getTimezoneOffset(), 0);
    // What the backend sends: `timestamp without time zone`, serialized without `Z`.
    assert.equal(tokenStatus({ revoked_at: null, expires_at: "2026-05-31T23:59:59" }, now), "expired");
    assert.equal(tokenStatus({ revoked_at: null, expires_at: "2026-06-01T00:00:01" }, now), "active");
    assert.equal(tokenStatus({ revoked_at: null, expires_at: "2026-06-01T00:00:00.500000" }, now), "active");
    assert.equal(tokenStatus({ revoked_at: null, expires_at: "2026-05-31T23:59:59.999999" }, now), "expired");
    // West of UTC, local time would call this hour-old expiry still active.
    assert.equal(tokenStatus({ revoked_at: null, expires_at: "2026-05-31T23:00:00" }, now), "expired");
  });

  it("reaches the instances it names, else the sites it names, else everything", () => {
    assert.deepEqual(tokenAccess({ allowed_instance_ids: ["a", "b"], allowed_site_ids: ["s"] }), { kind: "instances", count: 2 });
    assert.deepEqual(tokenAccess({ allowed_instance_ids: [], allowed_site_ids: ["s"] }), { kind: "sites", count: 1 });
    assert.deepEqual(tokenAccess({ allowed_instance_ids: [], allowed_site_ids: [] }), { kind: "all" });
  });

  it("can be revoked only while it is listed and not revoked", () => {
    const tokens = [{ id: "t1", revoked_at: null }, { id: "t2", revoked_at: "2026-01-01T00:00:00Z" }];
    assert.equal(tokenRevocable(tokens, "t1"), true);
    assert.equal(tokenRevocable(tokens, "t2"), false);
    assert.equal(tokenRevocable(tokens, "t3"), false);
    assert.equal(tokenRevocable([], "t1"), false);
  });
});
