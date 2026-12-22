import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { WELL_KNOWN_PROVIDERS, type OAuthProviderConfig, type RoleMapping } from "@/lib/api/oauth";
import {
  SITE_ROLE_NONE,
  addableProviders,
  catalogueEntryFor,
  discoveryExample,
  groupNames,
  needsDiscoveryUrl,
  providerConfirmSubjectPresent,
  providerCreateInput,
  providerDraftFrom,
  providerDraftProblem,
  providerUpdateInput,
  roleMappingConfirmSubjectPresent,
  siteRoleChange,
  siteRoleRule,
  stillListed,
  takenTargetIds,
  withoutSecret,
} from "./authentication-form";

const known = (providerId: string) => {
  const provider = WELL_KNOWN_PROVIDERS.find((candidate) => candidate.providerId === providerId);
  assert.ok(provider, providerId);
  return provider;
};

const stored = (fields: Partial<OAuthProviderConfig>): OAuthProviderConfig => ({
  id: "row-1",
  providerId: "google",
  displayName: "Google",
  enabled: false,
  clientId: "client-1",
  pkce: true,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  ...fields,
});

const rule = (fields: Partial<RoleMapping>): RoleMapping => ({
  id: "m1",
  providerId: "google",
  claimValue: "admins",
  siteRole: null,
  instanceId: null,
  siteId: null,
  instanceRole: null,
  featurePermissions: null,
  priority: 0,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  ...fields,
});

describe("the provider catalogue", () => {
  it("asks for a discovery URL exactly where the catalogue has none, and has an example for each", () => {
    for (const provider of WELL_KNOWN_PROVIDERS) {
      const typed = !provider.discoveryUrl && !provider.requiresManualEndpoints;
      assert.equal(needsDiscoveryUrl(provider.providerId), typed, provider.providerId);
      assert.equal(discoveryExample(provider.providerId) !== null, typed, provider.providerId);
    }
    assert.match(discoveryExample("keycloak") ?? "", /^https:\/\/.+\/\.well-known\/openid-configuration$/);
    assert.equal(discoveryExample("google"), null);
  });

  it("offers only the providers that are not configured yet", () => {
    assert.equal(addableProviders([]).length, WELL_KNOWN_PROVIDERS.length);
    const left = addableProviders(["google", "okta"]).map((provider) => provider.providerId);
    assert.equal(left.includes("google"), false);
    assert.equal(left.includes("okta"), false);
    assert.equal(left.length, WELL_KNOWN_PROVIDERS.length - 2);
    assert.deepEqual(addableProviders(WELL_KNOWN_PROVIDERS.map((provider) => provider.providerId)), []);
  });

  it("shows a configured provider the catalogue does not know as a custom one", () => {
    assert.equal(catalogueEntryFor(stored({}), "Custom provider"), known("google"));
    assert.deepEqual(catalogueEntryFor(stored({ providerId: "corp-sso", displayName: "Corp", scopes: "openid" }), "Custom provider"), {
      providerId: "corp-sso",
      displayName: "Corp",
      description: "Custom provider",
      defaultScopes: "openid",
      iconKey: "custom",
    });
  });

  it("drops the stored secret from the provider it keeps", () => {
    const answer = stored({ clientSecret: "s3cret" });
    const kept = withoutSecret(answer);
    assert.equal("clientSecret" in kept, false);
    assert.equal(kept.clientId, "client-1");
    assert.equal(answer.clientSecret, "s3cret");
  });
});

describe("a provider draft", () => {
  it("starts a new provider from the catalogue's endpoints and scopes", () => {
    assert.deepEqual(providerDraftFrom(known("github"), null), {
      clientId: "",
      clientSecret: "",
      discoveryUrl: "",
      authorizationUrl: "https://github.com/login/oauth/authorize",
      tokenUrl: "https://github.com/login/oauth/access_token",
      userInfoUrl: "https://api.github.com/user",
      scopes: "read:user user:email",
    });
  });

  it("starts an edit from the stored fields and never from the stored secret", () => {
    const draft = providerDraftFrom(
      known("keycloak"),
      stored({ providerId: "keycloak", clientSecret: "s3cret", discoveryUrl: "https://kc.example.com/d", scopes: null }),
    );
    assert.deepEqual(draft, {
      clientId: "client-1",
      clientSecret: "",
      discoveryUrl: "https://kc.example.com/d",
      authorizationUrl: "",
      tokenUrl: "",
      userInfoUrl: "",
      scopes: "openid email profile",
    });
  });

  it("needs a client id, a secret on create only, and a discovery URL where one is typed", () => {
    const google = providerDraftFrom(known("google"), null);
    assert.equal(providerDraftProblem(known("google"), google, false), "form.clientIdRequired");
    assert.equal(providerDraftProblem(known("google"), { ...google, clientId: " id " }, false), "form.clientSecretRequired");
    assert.equal(providerDraftProblem(known("google"), { ...google, clientId: "id", clientSecret: "   " }, false), "form.clientSecretRequired");
    assert.equal(providerDraftProblem(known("google"), { ...google, clientId: "id", clientSecret: "s" }, false), null);
    // An edit keeps the stored secret when none is typed.
    assert.equal(providerDraftProblem(known("google"), { ...google, clientId: "id" }, true), null);
    const okta = { ...providerDraftFrom(known("okta"), null), clientId: "id", clientSecret: "s" };
    assert.equal(providerDraftProblem(known("okta"), okta, false), "form.discoveryRequired");
    assert.equal(providerDraftProblem(known("okta"), { ...okta, discoveryUrl: "https://x.okta.com/d" }, false), null);
  });

  it("creates the provider disabled, leaving empty endpoints out", () => {
    const draft = { ...providerDraftFrom(known("google"), null), clientId: " id ", clientSecret: " s ", scopes: " " };
    assert.deepEqual(providerCreateInput(known("google"), draft), {
      providerId: "google",
      displayName: "Google",
      clientId: "id",
      clientSecret: "s",
      enabled: false,
      discoveryUrl: "https://accounts.google.com/.well-known/openid-configuration",
      authorizationUrl: undefined,
      tokenUrl: undefined,
      userInfoUrl: undefined,
      scopes: undefined,
    });
  });

  it("sends a cleared endpoint as empty text on an edit, and the secret only when one was typed", () => {
    const draft = providerDraftFrom(known("google"), stored({ discoveryUrl: "https://old.example.com/d", scopes: "openid" }));
    assert.deepEqual(providerUpdateInput({ ...draft, discoveryUrl: "  ", scopes: " openid email " }), {
      clientId: "client-1",
      discoveryUrl: "",
      authorizationUrl: "",
      tokenUrl: "",
      userInfoUrl: "",
      scopes: "openid email",
    });
    assert.equal(providerUpdateInput({ ...draft, clientSecret: " new " }).clientSecret, "new");
    assert.equal("clientSecret" in providerUpdateInput({ ...draft, clientSecret: "   " }), false);
  });
});

describe("the providers confirm", () => {
  const configs = [
    { providerId: "google", enabled: true },
    { providerId: "okta", enabled: false },
  ];

  it("stays for a removal while the provider is listed", () => {
    assert.equal(providerConfirmSubjectPresent({ kind: "remove", providerId: "google", name: "Google" }, configs), true);
    assert.equal(providerConfirmSubjectPresent({ kind: "remove", providerId: "okta", name: "Okta" }, configs), true);
    assert.equal(providerConfirmSubjectPresent({ kind: "remove", providerId: "gone", name: "Gone" }, configs), false);
  });

  it("closes an enable or disable once the provider already shows that state", () => {
    assert.equal(providerConfirmSubjectPresent({ kind: "enable", providerId: "okta", name: "Okta" }, configs), true);
    assert.equal(providerConfirmSubjectPresent({ kind: "enable", providerId: "google", name: "Google" }, configs), false);
    assert.equal(providerConfirmSubjectPresent({ kind: "disable", providerId: "google", name: "Google" }, configs), true);
    assert.equal(providerConfirmSubjectPresent({ kind: "disable", providerId: "okta", name: "Okta" }, configs), false);
    assert.equal(providerConfirmSubjectPresent({ kind: "enable", providerId: "gone", name: "Gone" }, configs), false);
  });
});

describe("grant targets", () => {
  const grants = [
    { instanceId: "i1", siteId: null },
    { instanceId: null, siteId: "s1" },
    { instanceId: "i2", siteId: null },
    { instanceId: null, siteId: null },
  ];

  it("names the targets of the asked kind that already hold a grant", () => {
    assert.deepEqual(takenTargetIds(grants, "instance"), ["i1", "i2"]);
    assert.deepEqual(takenTargetIds(grants, "site"), ["s1"]);
    assert.deepEqual(takenTargetIds([], "site"), []);
  });

  it("keeps of a list of ids those still listed, in their order", () => {
    assert.deepEqual(stillListed(["a", "b", "c"], ["c", "a"]), ["a", "c"]);
    assert.deepEqual(stillListed(["a"], []), []);
  });
});

describe("role mapping", () => {
  const mappings = [
    rule({ id: "m1", claimValue: "admins", siteRole: "ADMIN" }),
    rule({ id: "m2", claimValue: "ops", instanceId: "i1", instanceRole: "OPERATOR" }),
    rule({ id: "m3", claimValue: "ops", siteId: "s1", instanceRole: "VIEWER" }),
    rule({ id: "m4", claimValue: "ops", siteRole: "VIEWER" }),
  ];

  it("lists every mapped group once, with the group just added", () => {
    assert.deepEqual(groupNames(mappings, null), ["admins", "ops"]);
    assert.deepEqual(groupNames(mappings, "guests"), ["admins", "guests", "ops"]);
    assert.deepEqual(groupNames(mappings, "ops"), ["admins", "ops"]);
    assert.deepEqual(groupNames([], null), []);
  });

  it("finds a group's site role in the rule without a target", () => {
    assert.equal(siteRoleRule(mappings, "ops")?.id, "m4");
    assert.equal(siteRoleRule(mappings, "admins")?.id, "m1");
    assert.equal(siteRoleRule(mappings, "guests"), null);
    // A grant that also carries a site role is not the group's site role rule.
    assert.equal(siteRoleRule([rule({ id: "m9", siteRole: "VIEWER", instanceId: "i1" })], "admins"), null);
  });

  it("deletes a rule only for None on a group that has a site role", () => {
    assert.deepEqual(siteRoleChange({ id: "m4", siteRole: "VIEWER" }, SITE_ROLE_NONE), { kind: "remove", mappingId: "m4" });
    assert.deepEqual(siteRoleChange(null, SITE_ROLE_NONE), { kind: "none" });
  });

  it("edits or creates the rule for a real role, and sends nothing for the same role", () => {
    assert.deepEqual(siteRoleChange({ id: "m4", siteRole: "VIEWER" }, "ADMIN"), { kind: "update", mappingId: "m4", siteRole: "ADMIN" });
    assert.deepEqual(siteRoleChange(null, "VIEWER"), { kind: "create", siteRole: "VIEWER" });
    assert.deepEqual(siteRoleChange({ id: "m4", siteRole: "VIEWER" }, "VIEWER"), { kind: "none" });
  });

  it("keeps its confirm while the subject is listed", () => {
    assert.equal(roleMappingConfirmSubjectPresent({ kind: "group", group: "ops" }, mappings), true);
    assert.equal(roleMappingConfirmSubjectPresent({ kind: "group", group: "guests" }, mappings), false);
    assert.equal(roleMappingConfirmSubjectPresent({ kind: "siteRole", group: "ops", mappingId: "m4" }, mappings), true);
    assert.equal(roleMappingConfirmSubjectPresent({ kind: "siteRole", group: "ops", mappingId: "gone" }, mappings), false);
    assert.equal(roleMappingConfirmSubjectPresent({ kind: "grant", group: "ops", id: "m2", target: "r1" }, mappings), true);
    assert.equal(roleMappingConfirmSubjectPresent({ kind: "grant", group: "ops", id: "gone", target: "r1" }, mappings), false);
  });

  it("keeps the confirm of a selection while one of its rules is left", () => {
    assert.equal(roleMappingConfirmSubjectPresent({ kind: "grants", group: "ops", ids: ["m2", "gone"] }, mappings), true);
    assert.equal(roleMappingConfirmSubjectPresent({ kind: "grants", group: "ops", ids: ["gone", "gone2"] }, mappings), false);
    assert.equal(roleMappingConfirmSubjectPresent({ kind: "grants", group: "ops", ids: [] }, mappings), false);
  });
});
