import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { WELL_KNOWN_PROVIDERS, type OAuthProviderConfig, type RoleMapping } from "@/lib/api/oauth";
import { getFlatFeatureCategories } from "@/lib/feature-permissions";
import {
  SITE_ROLE_NONE,
  addableProviders,
  allowTicked,
  catalogueEntryFor,
  discoveryExample,
  editorRole,
  featurePermsFrom,
  grantFeatures,
  grantIsReadOnly,
  grantOffersFeature,
  grantTargetListed,
  grantTargets,
  grantUsesFeatures,
  groupNames,
  mappingGrantSeed,
  presetFeaturePerms,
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
  viewTicked,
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
});

describe("a provider draft", () => {
  it("starts a new provider from the catalogue's endpoints and scopes", () => {
    assert.deepEqual(providerDraftFrom(known("github"), null), {
      displayName: "GitHub",
      clientId: "",
      clientSecret: "",
      discoveryUrl: "",
      authorizationUrl: "https://github.com/login/oauth/authorize",
      tokenUrl: "https://github.com/login/oauth/access_token",
      userInfoUrl: "https://api.github.com/user",
      scopes: "read:user user:email",
    });
  });

  it("starts an edit from the stored fields and never with a secret", () => {
    const draft = providerDraftFrom(
      known("keycloak"),
      stored({ providerId: "keycloak", discoveryUrl: "https://kc.example.com/d", scopes: null }),
    );
    assert.deepEqual(draft, {
      displayName: "Google",
      clientId: "client-1",
      clientSecret: "",
      discoveryUrl: "https://kc.example.com/d",
      authorizationUrl: "",
      tokenUrl: "",
      userInfoUrl: "",
      scopes: "openid email profile",
    });
  });

  it("needs a client id, and a secret on create only", () => {
    const google = providerDraftFrom(known("google"), null);
    assert.equal(providerDraftProblem(known("google"), google, false), "form.clientIdRequired");
    assert.equal(providerDraftProblem(known("google"), { ...google, clientId: " id " }, false), "form.clientSecretRequired");
    assert.equal(providerDraftProblem(known("google"), { ...google, clientId: "id", clientSecret: "   " }, false), "form.clientSecretRequired");
    assert.equal(providerDraftProblem(known("google"), { ...google, clientId: "id", clientSecret: "s" }, false), null);
    // An edit keeps the stored secret when none is typed.
    assert.equal(providerDraftProblem(known("google"), { ...google, clientId: "id" }, true), null);
  });
});

describe("a provider's display name", () => {
  const custom = known("custom-oidc");
  const row = stored({
    providerId: "custom-oidc",
    displayName: "Acme SSO",
    discoveryUrl: "https://idp.example.com/d",
    scopes: "openid email profile",
  });

  it("is what was typed on create, or the catalogue's when left blank", () => {
    const draft = providerDraftFrom(custom, null);
    assert.equal(providerCreateInput(custom, draft).displayName, "Custom OIDC");
    assert.equal(providerCreateInput(custom, { ...draft, displayName: " Acme SSO " }).displayName, "Acme SSO");
    assert.equal(providerCreateInput(custom, { ...draft, displayName: "  " }).displayName, "Custom OIDC");
  });

  it("is sent on an edit only when it changed, and never as an empty text", () => {
    const draft = providerDraftFrom(custom, row);
    assert.equal(draft.displayName, "Acme SSO");
    assert.equal("displayName" in providerUpdateInput(custom, row, draft), false);
    assert.equal(providerUpdateInput(custom, row, { ...draft, displayName: " Acme Login " }).displayName, "Acme Login");
    assert.equal(providerUpdateInput(custom, row, { ...draft, displayName: " " }).displayName, "Custom OIDC");
  });
});

describe("the endpoints a provider save stores", () => {
  const GOOGLE_DISCOVERY = "https://accounts.google.com/.well-known/openid-configuration";
  const filledIn = (providerId: string) => ({ ...providerDraftFrom(known(providerId), null), clientId: "id", clientSecret: "s" });
  const custom = known("custom-oidc");
  // A stored provider the catalogue does not know, as the edit dialog shows it.
  const unknown = catalogueEntryFor(stored({ providerId: "corp-sso", displayName: "Corp", scopes: "openid" }), "Custom provider");

  it("are the catalogue's for a field left blank, on create", () => {
    // What the placeholder shows is what is saved: sign-in has no fallback to the catalogue.
    const google = { ...filledIn("google"), discoveryUrl: "  ", scopes: " " };
    assert.equal(providerDraftProblem(known("google"), google, false), null);
    assert.deepEqual(providerCreateInput(known("google"), google), {
      providerId: "google",
      displayName: "Google",
      clientId: "id",
      clientSecret: "s",
      enabled: false,
      discoveryUrl: GOOGLE_DISCOVERY,
      authorizationUrl: undefined,
      tokenUrl: undefined,
      userInfoUrl: undefined,
      scopes: "openid email profile",
    });
    const github = { ...filledIn("github"), authorizationUrl: "", tokenUrl: " ", userInfoUrl: "", scopes: "" };
    assert.equal(providerDraftProblem(known("github"), github, false), null);
    const created = providerCreateInput(known("github"), github);
    assert.equal(created.discoveryUrl, undefined);
    assert.equal(created.authorizationUrl, "https://github.com/login/oauth/authorize");
    assert.equal(created.tokenUrl, "https://github.com/login/oauth/access_token");
    assert.equal(created.userInfoUrl, "https://api.github.com/user");
    assert.equal(created.scopes, "read:user user:email");
  });

  it("are the catalogue's for a field blanked on an edit, never an empty text or a null", () => {
    const google = stored({ discoveryUrl: "https://old.example.com/d", scopes: "openid" });
    const draft = { ...providerDraftFrom(known("google"), google), discoveryUrl: "  ", scopes: "" };
    assert.equal(providerDraftProblem(known("google"), draft, true), null);
    assert.deepEqual(providerUpdateInput(known("google"), google, draft), {
      clientId: "client-1",
      discoveryUrl: GOOGLE_DISCOVERY,
      scopes: "openid email profile",
    });
    const github = stored({
      providerId: "github",
      authorizationUrl: "https://ghe.example.com/authorize",
      tokenUrl: "https://ghe.example.com/token",
      userInfoUrl: "https://ghe.example.com/user",
      scopes: "read:user user:email",
    });
    const blanked = { ...providerDraftFrom(known("github"), github), tokenUrl: "" };
    assert.deepEqual(providerUpdateInput(known("github"), github, blanked), {
      clientId: "client-1",
      tokenUrl: "https://github.com/login/oauth/access_token",
    });
  });

  it("are what was typed", () => {
    const google = stored({ discoveryUrl: GOOGLE_DISCOVERY, scopes: "openid email profile" });
    const draft = { ...providerDraftFrom(known("google"), google), discoveryUrl: " https://new.example.com/d ", scopes: " openid email " };
    assert.deepEqual(providerUpdateInput(known("google"), google, draft), {
      clientId: "client-1",
      discoveryUrl: "https://new.example.com/d",
      scopes: "openid email",
    });
  });

  it("send nothing for an endpoint or the scopes an edit left as stored", () => {
    const google = stored({ discoveryUrl: GOOGLE_DISCOVERY, scopes: "openid email profile" });
    assert.deepEqual(providerUpdateInput(known("google"), google, providerDraftFrom(known("google"), google)), { clientId: "client-1" });
    const keycloak = stored({ providerId: "keycloak", discoveryUrl: "https://kc.example.com/d", scopes: "openid groups" });
    assert.deepEqual(providerUpdateInput(known("keycloak"), keycloak, providerDraftFrom(known("keycloak"), keycloak)), {
      clientId: "client-1",
    });
    // Endpoints the form does not show for this provider are left alone too.
    const explicit = stored({ providerId: "corp-sso", authorizationUrl: "https://sso/a", tokenUrl: "https://sso/t", scopes: "openid" });
    assert.deepEqual(providerUpdateInput(unknown, explicit, providerDraftFrom(unknown, explicit)), { clientId: "client-1" });
  });

  it("repair a stored provider that lost an endpoint the catalogue has", () => {
    const broken = stored({ discoveryUrl: null, scopes: null });
    assert.deepEqual(providerUpdateInput(known("google"), broken, providerDraftFrom(known("google"), broken)), {
      clientId: "client-1",
      discoveryUrl: GOOGLE_DISCOVERY,
      scopes: "openid email profile",
    });
  });

  it("send the secret only when one was typed", () => {
    const google = stored({ discoveryUrl: GOOGLE_DISCOVERY, scopes: "openid email profile" });
    const draft = providerDraftFrom(known("google"), google);
    assert.equal(providerUpdateInput(known("google"), google, { ...draft, clientSecret: " new " }).clientSecret, "new");
    assert.equal("clientSecret" in providerUpdateInput(known("google"), google, { ...draft, clientSecret: "   " }), false);
  });

  it("are complete for a custom provider with a discovery URL alone", () => {
    const draft = { ...filledIn("custom-oidc"), discoveryUrl: " https://idp.example.com/d " };
    assert.equal(providerDraftProblem(custom, draft, false), null);
    const created = providerCreateInput(custom, draft);
    assert.equal(created.discoveryUrl, "https://idp.example.com/d");
    assert.equal(created.authorizationUrl, undefined);
    assert.equal(created.tokenUrl, undefined);
  });

  it("refuse a custom provider with nothing, on create and on an edit that blanks its discovery URL", () => {
    assert.equal(providerDraftProblem(custom, filledIn("custom-oidc"), false), "form.discoveryRequired");
    assert.equal(providerDraftProblem(known("okta"), filledIn("okta"), false), "form.discoveryRequired");
    const row = stored({ providerId: "custom-oidc", discoveryUrl: "https://idp.example.com/d" });
    assert.equal(providerDraftProblem(custom, providerDraftFrom(custom, row), true), null);
    assert.equal(providerDraftProblem(custom, { ...providerDraftFrom(custom, row), discoveryUrl: " " }, true), "form.discoveryRequired");
    const other = stored({ providerId: "corp-sso", discoveryUrl: "https://sso/d", scopes: "openid" });
    assert.equal(providerDraftProblem(unknown, { ...providerDraftFrom(unknown, other), discoveryUrl: "" }, true), "form.discoveryRequired");
  });

  it("take the explicit endpoints in place of a discovery URL: an authorization URL with a token URL", () => {
    const manual = { displayName: "Corp", defaultScopes: "openid", requiresManualEndpoints: true };
    const draft = { ...filledIn("custom-oidc"), discoveryUrl: "" };
    assert.equal(providerDraftProblem(manual, draft, false), "form.authorizationUrlRequired");
    assert.equal(providerDraftProblem(manual, { ...draft, authorizationUrl: "https://sso/a" }, false), "form.tokenUrlRequired");
    assert.equal(providerDraftProblem(manual, { ...draft, tokenUrl: "https://sso/t" }, false), "form.authorizationUrlRequired");
    // The user-info URL is not needed: the profile is read from the id_token without one.
    assert.equal(providerDraftProblem(manual, { ...draft, authorizationUrl: "https://sso/a", tokenUrl: "https://sso/t" }, false), null);
    // A stored provider with explicit endpoints may lose its discovery URL, and only then is a null sent.
    const row = stored({ providerId: "corp-sso", discoveryUrl: "https://sso/d", authorizationUrl: "https://sso/a", tokenUrl: "https://sso/t", scopes: "openid" });
    const cleared = { ...providerDraftFrom(unknown, row), discoveryUrl: "" };
    assert.equal(providerDraftProblem(unknown, cleared, true), null);
    assert.deepEqual(providerUpdateInput(unknown, row, cleared), { clientId: "client-1", discoveryUrl: null });
  });

  it("leave no catalogue provider without the endpoints sign-in needs, whatever is blanked", () => {
    for (const provider of WELL_KNOWN_PROVIDERS) {
      const blank = { displayName: "", clientId: "id", clientSecret: "s", discoveryUrl: "", authorizationUrl: "", tokenUrl: "", userInfoUrl: "", scopes: "" };
      const created = providerCreateInput(provider, blank);
      const usable = !!created.discoveryUrl || (!!created.authorizationUrl && !!created.tokenUrl);
      // Either the save is refused, or what it stores is a set sign-in can use.
      assert.equal(providerDraftProblem(provider, blank, false) === null, usable, provider.providerId);
      assert.equal(usable, discoveryExample(provider.providerId) === null, provider.providerId);
      assert.ok(created.scopes, provider.providerId);
      assert.equal(created.displayName, provider.displayName);
    }
  });

  it("mirror what the backend stores and what sign-in reads", { skip: !existsSync("../backend") }, () => {
    const backend = readFileSync("../backend/routers/oauth_config/oauth_config.py", "utf8");
    // Create: an empty or missing endpoint is stored as none.
    assert.match(backend, /body\.discoveryUrl or None,\n\s*body\.authorizationUrl or None,\n\s*body\.tokenUrl or None,\n\s*body\.userInfoUrl or None,\n\s*body\.scopes or None,/);
    // Update: a field that is not sent keeps the stored value, a null clears it.
    assert.match(backend, /if field not in body\.model_fields_set:\n\s*return existing\[field\]\n\s*return getattr\(body, field\) or None/);
    for (const field of ["discoveryUrl", "authorizationUrl", "tokenUrl", "userInfoUrl", "scopes", "groupsClaim"]) {
      assert.ok(backend.includes(`_sent_or_stored(body, "${field}", existing)`), field);
    }
    // Sign-in passes the stored endpoints on as they are, with no catalogue behind them.
    const auth = readFileSync("src/lib/auth.ts", "utf8");
    assert.match(auth, /\.\.\.\(p\.discoveryUrl \? \{ discoveryUrl: p\.discoveryUrl \} : \{\}\),\n\s*\.\.\.\(p\.authorizationUrl \? \{ authorizationUrl: p\.authorizationUrl \} : \{\}\),\n\s*\.\.\.\(p\.tokenUrl \? \{ tokenUrl: p\.tokenUrl \} : \{\}\),/);
    assert.doesNotMatch(auth, /WELL_KNOWN_PROVIDERS/);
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

  it("lists every site and every instance with its site, from the sites with their instances", () => {
    const read = [
      { site: { id: "s1", name: "Lab" }, instances: [{ id: "i1", name: "r1" }, { id: "i2", name: "r2" }] },
      { site: { id: "s2", name: "Edge" }, instances: [] },
    ] as unknown as Parameters<typeof grantTargets>[0];
    assert.deepEqual(grantTargets(read), {
      sites: [
        { id: "s1", name: "Lab" },
        { id: "s2", name: "Edge" },
      ],
      instances: [
        { id: "i1", name: "r1", siteId: "s1", siteName: "Lab" },
        { id: "i2", name: "r2", siteId: "s1", siteName: "Lab" },
      ],
    });
    assert.deepEqual(grantTargets([]), { sites: [], instances: [] });
  });
});

describe("a grant's target", () => {
  const targets = {
    sites: [{ id: "s1", name: "Lab" }],
    instances: [{ id: "i1", name: "r1", siteId: "s1", siteName: "Lab" }],
  };

  it("is listed while the read sites and instances hold it", () => {
    assert.equal(grantTargetListed({ instanceId: "i1", siteId: null }, targets), true);
    assert.equal(grantTargetListed({ instanceId: null, siteId: "s1" }, targets), true);
  });

  it("is not listed once it is gone, so the grant is not offered for an edit", () => {
    assert.equal(grantTargetListed({ instanceId: "gone", siteId: null }, targets), false);
    assert.equal(grantTargetListed({ instanceId: null, siteId: "gone" }, targets), false);
    // An instance id is not looked up among the sites, nor a site id among the instances.
    assert.equal(grantTargetListed({ instanceId: "s1", siteId: null }, targets), false);
    assert.equal(grantTargetListed({ instanceId: null, siteId: "i1" }, targets), false);
    assert.equal(grantTargetListed({ instanceId: null, siteId: null }, targets), false);
    assert.equal(grantTargetListed({ instanceId: "i1", siteId: null }, { sites: [], instances: [] }), false);
  });
});

describe("the grant editor's choice", () => {
  const features = [
    { feature: "FIREWALL", canEdit: true, canView: true },
    { feature: "NAT", canEdit: false, canView: true },
  ];

  it("is seeded from a rule's target, role and features", () => {
    assert.deepEqual(mappingGrantSeed(rule({ instanceId: "i1", instanceRole: "OPERATOR", featurePermissions: features })), {
      targetType: "instance",
      targetId: "i1",
      role: "OPERATOR",
      features,
    });
    assert.deepEqual(mappingGrantSeed(rule({ siteId: "s1", instanceRole: "ADMIN" })), {
      targetType: "site",
      targetId: "s1",
      role: "ADMIN",
      features: [],
    });
    // A rule without an instance role is edited as the least one.
    assert.equal(mappingGrantSeed(rule({ instanceId: "i1" })).role, "VIEWER");
    // A rule stored under OPERATOR's old name is edited as OPERATOR, with its features.
    const old = mappingGrantSeed(rule({ instanceId: "i1", instanceRole: "EDITOR" as RoleMapping["instanceRole"], featurePermissions: features }));
    assert.deepEqual([old.role, grantUsesFeatures(old.role), grantFeatures(old.role, featurePermsFrom(old.features))], ["OPERATOR", true, features]);
    for (const role of ["ADMIN", "OPERATOR", "VIEWER"]) assert.equal(editorRole(role), role);
  });

  it("round-trips the features through the tree", () => {
    const perms = featurePermsFrom(features);
    assert.deepEqual(perms, { FIREWALL: { canEdit: true, canView: true }, NAT: { canEdit: false, canView: true } });
    assert.deepEqual(grantFeatures("OPERATOR", perms), features);
  });

  it("sends a read-only grant as view rows alone, whatever was ticked under another role", () => {
    assert.equal(grantIsReadOnly("VIEWER"), true);
    assert.equal(grantIsReadOnly("OPERATOR"), false);
    assert.equal(grantIsReadOnly("ADMIN"), false);
    const ticked = {
      FIREWALL: { canEdit: true, canView: true },
      NAT: { canEdit: false, canView: true },
      // An edit row without view, as the API can hold one.
      SNMP: { canEdit: true, canView: false },
      VRF: { canEdit: false, canView: false },
      // The "Allow" features: one allowed, and one with the view row that allows nothing (an
      // earlier view preset stored those, and a stored VIEWER row for one is listed as one).
      SSH_CONSOLE: { canEdit: true, canView: true },
      MONITORING: { canEdit: false, canView: true },
    };
    assert.deepEqual(grantFeatures("VIEWER", ticked), [
      { feature: "FIREWALL", canEdit: false, canView: true },
      { feature: "NAT", canEdit: false, canView: true },
      { feature: "SNMP", canEdit: false, canView: true },
    ]);
    // The same ticks under OPERATOR are sent as they are, but for the view row that allows nothing.
    assert.deepEqual(grantFeatures("OPERATOR", ticked), [
      { feature: "FIREWALL", canEdit: true, canView: true },
      { feature: "NAT", canEdit: false, canView: true },
      { feature: "SNMP", canEdit: true, canView: false },
      { feature: "SSH_CONSOLE", canEdit: true, canView: true },
    ]);
  });

  it("allows an Allow feature by its edit flag alone, and sends an allowed one with both flags", () => {
    assert.equal(allowTicked(undefined), false);
    assert.equal(allowTicked({ canEdit: false }), false);
    assert.equal(allowTicked({ canEdit: true }), true);
    // A grant listed from a stored VIEWER grant that held the console, changed to OPERATOR: the
    // box is not ticked, and nothing is sent for it until it is.
    const seeded = featurePermsFrom([{ feature: "SSH_CONSOLE", canEdit: false, canView: true }]);
    assert.equal(allowTicked(seeded.SSH_CONSOLE), false);
    assert.deepEqual(grantFeatures("OPERATOR", seeded), []);
    assert.deepEqual(grantFeatures("OPERATOR", { SSH_CONSOLE: { canEdit: true, canView: false } }), [
      { feature: "SSH_CONSOLE", canEdit: true, canView: true },
    ]);
  });

  it("shows the View box of a read-only grant ticked for every row a save sends as a view row", () => {
    const rows = [
      { canEdit: false, canView: false },
      { canEdit: false, canView: true },
      { canEdit: true, canView: false },
      { canEdit: true, canView: true },
    ];
    assert.deepEqual(rows.map((row) => viewTicked(row, false)), [false, true, false, true]);
    assert.deepEqual(rows.map((row) => viewTicked(row, true)), [false, true, true, true]);
    assert.equal(viewTicked(undefined, true), false);
    for (const row of rows) {
      assert.equal(grantFeatures("VIEWER", { NAT: row }).length === 1, viewTicked(row, true));
    }
  });

  it("offers a read-only grant every feature but the Allow ones", () => {
    const binary = getFlatFeatureCategories().flatMap((category) => category.items.filter((item) => item.binary).map((item) => item.feature as string));
    assert.deepEqual([...binary].sort(), ["MONITORING", "SSH_CONSOLE"]);
    for (const category of getFlatFeatureCategories()) {
      for (const item of category.items) {
        assert.equal(grantOffersFeature(item.feature, false), true, item.feature);
        assert.equal(grantOffersFeature(item.feature, true), !item.binary, item.feature);
      }
    }
  });

  it("presets every feature for edit, and every feature with a view level for view", () => {
    const all = getFlatFeatureCategories().flatMap((category) => category.items);
    const edit = presetFeaturePerms("edit");
    assert.deepEqual(Object.keys(edit).sort(), all.map((item) => item.feature as string).sort());
    for (const perm of Object.values(edit)) assert.deepEqual(perm, { canEdit: true, canView: true });
    const view = presetFeaturePerms("view");
    assert.deepEqual(Object.keys(view).sort(), all.filter((item) => !item.binary).map((item) => item.feature as string).sort());
    for (const perm of Object.values(view)) assert.deepEqual(perm, { canEdit: false, canView: true });
    // What a read-only grant sends of the edit preset is the view preset.
    assert.deepEqual(featurePermsFrom(grantFeatures("VIEWER", edit)), view);
  });

  it("moves an edited rule to its new target: the other target is sent as null, which the backend clears", { skip: !existsSync("../backend") }, () => {
    const dialog = readFileSync("src/components/authentication/GrantEditorDialog.tsx", "utf8");
    assert.match(
      dialog,
      /updateMapping\(providerId, existing\.id, \{\n\s*claimValue,\n\s*instanceId: choice\.targetType === "instance" \? id : null,\n\s*siteId: choice\.targetType === "site" \? id : null,/,
    );
    // A bulk edit names no target, so each rule keeps its own.
    assert.match(dialog, /updateMapping\(providerId, grant\.id, \{\n\s*claimValue,\n\s*instanceRole: choice\.role,\n\s*featurePermissions: choice\.features,\n\s*\}\)/);
    const backend = readFileSync("../backend/routers/oauth_config/oauth_config.py", "utf8");
    for (const field of ["siteRole", "instanceId", "siteId", "instanceRole"]) {
      assert.ok(backend.includes(`_sent_or_stored(body, "${field}", existing)`), field);
    }
  });

  it("shows a read-only grant a tree without the edit column, the edit preset and the Allow features", () => {
    const editor = readFileSync("src/components/authentication/GrantEditor.tsx", "utf8");
    assert.match(editor, /<FeaturePermissionTree\b[^>]*\breadOnly=\{grantIsReadOnly\(role\)\}/);
    const tree = readFileSync("src/components/authentication/FeaturePermissionTree.tsx", "utf8");
    assert.match(tree, /\{!readOnly && \(\s*<Button\b[^>]*onClick=\{\(\) => applyAll\("edit"\)\}/);
    assert.match(tree, /\{!readOnly && \(\s*<label\b[^>]*>\s*<Checkbox\s+checked=\{p\.canEdit\}/);
    assert.match(tree, /grantOffersFeature\(i\.feature, readOnly\) &&/);
    assert.match(tree, /onChange\(mode === "clear" \? \{\} : presetFeaturePerms\(mode\)\)/);
    // The boxes show, and a click turns over, what the decisions above say.
    assert.match(tree, /checked=\{allowTicked\(p\)\}\s*onCheckedChange=\{\(\) => toggleBinary\(key\)\}/);
    assert.match(tree, /const allowed = allowTicked\(value\[feature\]\);/);
    assert.match(tree, /checked=\{viewTicked\(p, readOnly\)\}\s*onCheckedChange=\{\(\) => togglePerm\(key, "canView"\)\}/);
    assert.match(tree, /key === "canView" \? viewTicked\(value\[feature\], readOnly\) :/);
    assert.doesNotMatch(tree, /checked=\{p\.canView\}/);
  });

  it("leaves out a feature with nothing ticked", () => {
    assert.deepEqual(grantFeatures("VIEWER", { NAT: { canEdit: false, canView: false }, VRF: { canEdit: false, canView: true } }), [
      { feature: "VRF", canEdit: false, canView: true },
    ]);
  });

  it("is an empty feature list for ADMIN, which the backend stores in place of the old set", () => {
    assert.equal(grantUsesFeatures("ADMIN"), false);
    assert.equal(grantUsesFeatures("OPERATOR"), true);
    assert.equal(grantUsesFeatures("VIEWER"), true);
    // An empty list, never left out: the role mapping update keeps the stored features for a missing list.
    assert.deepEqual(grantFeatures("ADMIN", featurePermsFrom(features)), []);
  });

  it("mirrors how the backend reads a missing feature list", { skip: !existsSync("../backend") }, () => {
    const handler = readFileSync("../backend/routers/oauth_config/oauth_config.py", "utf8");
    assert.match(handler, /if "featurePermissions" in body\.model_fields_set:\s+feature_permissions = _fp_bind\(body\.featurePermissions\)\s+elif existing\["featurePermissions"\] is None:/);
    assert.match(handler, /grant_feature_rows\(existing\["instanceRole"\], _stored_rows\(existing\["featurePermissions"\]\)\)/);
  });
});

describe("role mapping", () => {
  const mappings = [
    rule({ id: "m1", claimValue: "admins", siteRole: "ADMIN" }),
    rule({ id: "m2", claimValue: "ops", instanceId: "i1", instanceRole: "OPERATOR" }),
    rule({ id: "m3", claimValue: "ops", siteId: "s1", instanceRole: "VIEWER" }),
    rule({ id: "m4", claimValue: "ops", siteRole: "VIEWER" }),
  ];

  it("lists every mapped group once, with the groups that exist only in the panel", () => {
    assert.deepEqual(groupNames(mappings, []), ["admins", "ops"]);
    assert.deepEqual(groupNames(mappings, ["guests"]), ["admins", "guests", "ops"]);
    assert.deepEqual(groupNames(mappings, ["zeta", "guests"]), ["admins", "guests", "ops", "zeta"]);
    assert.deepEqual(groupNames(mappings, ["ops"]), ["admins", "ops"]);
    assert.deepEqual(groupNames([], []), []);
  });

  it("keeps a group whose last grant was deleted and that has no site role", () => {
    const left = mappings.filter((mapping) => mapping.claimValue !== "ops" || !(mapping.instanceId || mapping.siteId));
    // With a site role the group is still mapped; without one it is listed only as a panel group.
    assert.deepEqual(groupNames(left, []), ["admins", "ops"]);
    const none = left.filter((mapping) => mapping.claimValue !== "ops");
    assert.deepEqual(groupNames(none, []), ["admins"]);
    assert.deepEqual(groupNames(none, ["ops"]), ["admins", "ops"]);
    // Kept while its grants are still stored, it is listed once.
    assert.deepEqual(groupNames(mappings, ["ops"]), ["admins", "ops"]);
  });

  it("keeps a group whose only rule, its site role, was removed", () => {
    const left = mappings.filter((mapping) => mapping.claimValue !== "admins");
    assert.deepEqual(groupNames(left, []), ["ops"]);
    assert.deepEqual(groupNames(left, ["admins"]), ["admins", "ops"]);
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
