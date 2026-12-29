import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import { answeredMessage } from "../api-error";
import { apiClient } from "./client";
import { oauthConfigService } from "./oauth";
import { orgManagementService } from "./organizations";
import { tokenService } from "./tokens";
import { userManagementService } from "./user-management";

// The administration clients pass a failure on as the API client threw it, so every screen shows
// the backend's own text through answeredMessage and its own translated fallback otherwise.

const original = {
  get: apiClient.get.bind(apiClient),
  post: apiClient.post.bind(apiClient),
  put: apiClient.put.bind(apiClient),
  patch: apiClient.patch.bind(apiClient),
  delete: apiClient.delete.bind(apiClient),
};

const calls: { method: string; endpoint: string; data?: unknown }[] = [];

function everyCall(answer: () => Promise<unknown>): void {
  for (const method of ["get", "post", "put", "patch", "delete"] as const) {
    apiClient[method] = (async (endpoint: string, data?: unknown) => {
      calls.push({ method, endpoint, data });
      return answer();
    }) as never;
  }
}

async function failure(call: () => Promise<unknown>): Promise<unknown> {
  try {
    await call();
  } catch (err) {
    return err;
  }
  assert.fail("the call did not throw");
}

afterEach(() => {
  Object.assign(apiClient, original);
  calls.length = 0;
});

const refusal = { message: "Cannot delete your own account", status: 400, details: { detail: "Cannot delete your own account" } };
// What the client throws when the backend is down: the proxy's answer, with the client's own text.
const proxyDown = { message: "Failed to proxy request to backend", status: 500, details: { error: "Failed to proxy request to backend" } };
const network = { message: "Network error occurred", details: new TypeError("fetch failed") };
const validation = { message: "password: too short", status: 422, details: { detail: [{ loc: ["body", "password"], msg: "too short" }] } };

const USER_CALLS: [string, () => Promise<unknown>][] = [
  ["getMyPermissions", () => userManagementService.getMyPermissions()],
  ["listUsers", () => userManagementService.listUsers()],
  ["getUser", () => userManagementService.getUser("u1")],
  ["getUserAssignments", () => userManagementService.getUserAssignments("u1")],
  ["createUser", () => userManagementService.createUser({ email: "a@example.com", password: "12345678", site_role: "VIEWER" as never })],
  ["updateUser", () => userManagementService.updateUser("u1", { name: "A" })],
  ["deleteUser", () => userManagementService.deleteUser("u1")],
  ["assignUser", () => userManagementService.assignUser({ user_id: "u1", role: "VIEWER" as never })],
  ["removeAssignment", () => userManagementService.removeAssignment("a1")],
  ["getInstanceUsers", () => userManagementService.getInstanceUsers("i1")],
];

const OAUTH_CALLS: [string, () => Promise<unknown>][] = [
  ["listProviders", () => oauthConfigService.listProviders()],
  ["getProvider", () => oauthConfigService.getProvider("google")],
  ["saveProvider", () => oauthConfigService.saveProvider({ providerId: "google", displayName: "Google", clientId: "id", clientSecret: "s" })],
  ["updateProvider", () => oauthConfigService.updateProvider("google", { clientId: "id" })],
  ["toggleProvider", () => oauthConfigService.toggleProvider("google", false)],
  ["deleteProvider", () => oauthConfigService.deleteProvider("google")],
  ["listMappings", () => oauthConfigService.listMappings("google")],
  ["createMapping", () => oauthConfigService.createMapping("google", { claimValue: "admins", siteRole: "ADMIN" })],
  ["updateMapping", () => oauthConfigService.updateMapping("google", "m1", { claimValue: "admins" })],
  ["deleteMapping", () => oauthConfigService.deleteMapping("google", "m1")],
];

const OTHER_CALLS: [string, () => Promise<unknown>][] = [
  ["orgs.list", () => orgManagementService.list()],
  ["orgs.create", () => orgManagementService.create({ name: "Lab", description: null })],
  ["orgs.update", () => orgManagementService.update("lab", { name: "Lab 2" })],
  ["orgs.remove", () => orgManagementService.remove("lab")],
  ["orgs.listMembers", () => orgManagementService.listMembers("lab")],
  ["orgs.addMember", () => orgManagementService.addMember("lab", "u1", "MEMBER")],
  ["orgs.setMemberRole", () => orgManagementService.setMemberRole("lab", "u1", "OWNER")],
  ["orgs.removeMember", () => orgManagementService.removeMember("lab", "u1")],
  ["tokens.list", () => tokenService.list()],
  ["tokens.create", () => tokenService.create({ name: "mcp" })],
  ["tokens.revoke", () => tokenService.revoke("t1")],
];

describe("the administration clients' failures", () => {
  for (const [name, call] of [...USER_CALLS, ...OAUTH_CALLS, ...OTHER_CALLS]) {
    it(`${name} passes a failure on as the client threw it`, async () => {
      everyCall(() => Promise.reject(refusal));
      assert.equal(await failure(call), refusal);
    });
  }

  it("show the backend's own text through answeredMessage", async () => {
    everyCall(() => Promise.reject(refusal));
    assert.equal(answeredMessage(await failure(() => userManagementService.deleteUser("u1")), "translated"), "Cannot delete your own account");
    assert.equal(answeredMessage(await failure(() => oauthConfigService.deleteProvider("google")), "translated"), "Cannot delete your own account");
  });

  it("show the caller's translated text for a transport failure and for a 422 list", async () => {
    for (const thrown of [proxyDown, network, validation]) {
      everyCall(() => Promise.reject(thrown));
      for (const call of [USER_CALLS[1][1], USER_CALLS[4][1], OAUTH_CALLS[0][1], OAUTH_CALLS[5][1], OTHER_CALLS[0][1], OTHER_CALLS[10][1]]) {
        assert.equal(answeredMessage(await failure(call), "translated"), "translated");
      }
    }
  });

  it("carry no text of their own", () => {
    for (const file of ["user-management", "oauth", "organizations", "tokens"]) {
      const source = readFileSync(`src/lib/api/${file}.ts`, "utf8");
      assert.doesNotMatch(source, /\bcatch\b|\bthrow\b|new Error\(|ApiError/, file);
      // Every request goes through the API client, which throws the one failure shape.
      assert.doesNotMatch(source, /\bfetch\(/, file);
    }
  });
});

describe("the user and token clients' requests", () => {
  it("escape the ids they put into a path", async () => {
    everyCall(() => Promise.resolve([]));
    await userManagementService.getUser("u/1");
    await userManagementService.getUserAssignments("u 1");
    await userManagementService.updateUser("u?1", { name: "A" });
    await userManagementService.deleteUser("u#1");
    await userManagementService.removeAssignment("a/1");
    await userManagementService.getInstanceUsers("i/1");
    await tokenService.revoke("t/1");
    assert.deepEqual(
      calls.map((call) => `${call.method} ${call.endpoint}`),
      [
        "get /user-management/users/u%2F1",
        "get /user-management/users/u%201/assignments",
        "put /user-management/users/u%3F1",
        "delete /user-management/users/u%231",
        "delete /user-management/assignments/a%2F1",
        "get /user-management/instances/i%2F1/users",
        "delete /tokens/t%2F1",
      ],
    );
  });

  it("put every id into a path escaped, in all four clients", () => {
    for (const file of ["user-management", "oauth", "organizations", "tokens"]) {
      const source = readFileSync(`src/lib/api/${file}.ts`, "utf8");
      for (const match of source.matchAll(/\$\{([^}]*)\}/g)) {
        assert.match(match[1], /^(?:encodeURIComponent|providerPath)\(\w+\)$/, `${file}: ${match[0]}`);
      }
    }
  });
});

describe("the OAuth client's requests", () => {
  it("go to the oauth-config route, which forwards to the backend, with the ids escaped", async () => {
    everyCall(() => Promise.resolve({ provider: {}, providers: [], mapping: {}, mappings: [] }));
    await oauthConfigService.listProviders();
    await oauthConfigService.getProvider("custom/oidc");
    await oauthConfigService.toggleProvider("google", false);
    await oauthConfigService.deleteMapping("google", "m 1");
    assert.deepEqual(calls, [
      { method: "get", endpoint: "/oauth-config", data: undefined },
      { method: "get", endpoint: "/oauth-config/custom%2Foidc", data: undefined },
      { method: "patch", endpoint: "/oauth-config/google", data: { enabled: false } },
      { method: "delete", endpoint: "/oauth-config/google/role-mappings/m%201", data: undefined },
    ]);
  });
});
