/**
 * Decisions of the authentication panel, its provider dialogs and the role mapping view, kept out
 * of React so they can be tested.
 */

import {
  WELL_KNOWN_PROVIDERS,
  type OAuthProviderConfig,
  type InstanceRoleValue,
  type RoleMapping,
  type SaveProviderInput,
  type SiteRoleValue,
  type UpdateProviderInput,
  type WellKnownProvider,
} from "@/lib/api/oauth";
import { readSiteInstances, type SiteInstances } from "@/lib/api/site-instances";
import { getFlatFeatureCategories, isBinaryFeature } from "@/lib/feature-permissions";
import type { FeaturePermsMap } from "./FeaturePermissionTree";
import type { InstanceOption, SiteOption, TargetType } from "./TargetSelector";

// ---------------------------------------------------------------------------
// Providers
// ---------------------------------------------------------------------------

/** Providers whose discovery document sits on the customer's own host, with an example of its URL. */
const DISCOVERY_EXAMPLES: Record<string, string> = {
  auth0: "https://YOUR_DOMAIN.auth0.com/.well-known/openid-configuration",
  okta: "https://YOUR_DOMAIN.okta.com/.well-known/openid-configuration",
  keycloak: "https://keycloak.example.com/realms/REALM/.well-known/openid-configuration",
  authentik: "https://authentik.example.com/application/o/APP_SLUG/.well-known/openid-configuration",
  authelia: "https://auth.example.com/.well-known/openid-configuration",
  "custom-oidc": "https://idp.example.com/.well-known/openid-configuration",
};

/** An example discovery URL of a provider that needs one typed, else null. */
export function discoveryExample(providerId: string): string | null {
  return DISCOVERY_EXAMPLES[providerId] ?? null;
}

/** The catalogue entries the Add dialog offers: those not configured yet. */
export function addableProviders(configuredIds: string[]): WellKnownProvider[] {
  return WELL_KNOWN_PROVIDERS.filter((provider) => !configuredIds.includes(provider.providerId));
}

/** The catalogue entry of a configured provider; one the catalogue does not know is shown as a custom one. */
export function catalogueEntryFor(config: OAuthProviderConfig, customDescription: string): WellKnownProvider {
  return (
    WELL_KNOWN_PROVIDERS.find((provider) => provider.providerId === config.providerId) ?? {
      providerId: config.providerId,
      displayName: config.displayName,
      description: customDescription,
      defaultScopes: config.scopes ?? "openid email profile",
      iconKey: "custom",
    }
  );
}

/**
 * A provider as the screens keep it. The backend's single-provider answer carries the stored
 * client secret; nothing shows it, so it is dropped as soon as the answer arrives.
 */
export function withoutSecret(config: OAuthProviderConfig): OAuthProviderConfig {
  const kept = { ...config };
  delete kept.clientSecret;
  return kept;
}

export interface ProviderDraft {
  /** The name on the login page and the provider's card. */
  displayName: string;
  clientId: string;
  /** Typed anew; the stored secret is never loaded into the form. */
  clientSecret: string;
  discoveryUrl: string;
  authorizationUrl: string;
  tokenUrl: string;
  userInfoUrl: string;
  scopes: string;
}

/** A new provider starts from the catalogue's endpoints; an edit from the stored ones. */
export function providerDraftFrom(provider: WellKnownProvider, existing: OAuthProviderConfig | null): ProviderDraft {
  if (!existing) {
    return {
      displayName: provider.displayName,
      clientId: "",
      clientSecret: "",
      discoveryUrl: provider.discoveryUrl ?? "",
      authorizationUrl: provider.authorizationUrl ?? "",
      tokenUrl: provider.tokenUrl ?? "",
      userInfoUrl: provider.userInfoUrl ?? "",
      scopes: provider.defaultScopes,
    };
  }
  return {
    displayName: existing.displayName,
    clientId: existing.clientId ?? "",
    clientSecret: "",
    discoveryUrl: existing.discoveryUrl ?? provider.discoveryUrl ?? "",
    authorizationUrl: existing.authorizationUrl ?? "",
    tokenUrl: existing.tokenUrl ?? "",
    userInfoUrl: existing.userInfoUrl ?? "",
    scopes: existing.scopes ?? provider.defaultScopes,
  };
}

const ENDPOINTS = ["discoveryUrl", "authorizationUrl", "tokenUrl", "userInfoUrl"] as const;
type Endpoint = (typeof ENDPOINTS)[number];

type CatalogueDefaults = Pick<WellKnownProvider, "displayName" | Endpoint | "defaultScopes" | "requiresManualEndpoints">;

/**
 * What a save stores for the name, the endpoints and the scopes: what was typed, and for a blank
 * field the catalogue's value, which the field shows as its placeholder. The login page shows the
 * stored name, and sign-in builds the provider from the stored row alone (`lib/auth.ts`,
 * `oauthConfig`): neither falls back to the catalogue, so a blank must not reach the backend where
 * the catalogue has a value. An endpoint the catalogue has none for stays empty.
 */
export function providerStored(
  provider: CatalogueDefaults,
  draft: ProviderDraft,
): Record<"displayName" | Endpoint | "scopes", string> {
  const endpoint = (field: Endpoint) => draft[field].trim() || provider[field] || "";
  return {
    displayName: draft.displayName.trim() || provider.displayName,
    discoveryUrl: endpoint("discoveryUrl"),
    authorizationUrl: endpoint("authorizationUrl"),
    tokenUrl: endpoint("tokenUrl"),
    userInfoUrl: endpoint("userInfoUrl"),
    scopes: draft.scopes.trim() || provider.defaultScopes,
  };
}

/** Message keys (namespace `authentication`) of what stops a provider save. */
type ProviderDraftProblem =
  | "form.clientIdRequired"
  | "form.clientSecretRequired"
  | "form.discoveryRequired"
  | "form.authorizationUrlRequired"
  | "form.tokenUrlRequired";

/**
 * What stops a save. An edit may leave the secret blank: the stored one is kept.
 *
 * The endpoints a save would store have to be a set sign-in can use. `lib/auth.ts` hands the
 * stored discovery, authorization, token and user-info URLs to better-auth as they are, and
 * better-auth takes a discovery URL alone (it reads the endpoints from the document), or else an
 * authorization URL with a token URL; without either it skips the provider. The user-info URL is
 * never required: `buildGetUserInfo` reads the profile from the id_token without one. The problem
 * names the first missing field the form shows for this provider.
 */
export function providerDraftProblem(
  provider: CatalogueDefaults,
  draft: ProviderDraft,
  editing: boolean,
): ProviderDraftProblem | null {
  if (!draft.clientId.trim()) return "form.clientIdRequired";
  if (!editing && !draft.clientSecret.trim()) return "form.clientSecretRequired";
  const stored = providerStored(provider, draft);
  if (stored.discoveryUrl || (stored.authorizationUrl && stored.tokenUrl)) return null;
  if (!provider.requiresManualEndpoints) return "form.discoveryRequired";
  return stored.authorizationUrl ? "form.tokenUrlRequired" : "form.authorizationUrlRequired";
}

/** A new provider is saved disabled; it is enabled from its card. The backend stores an endpoint left out as none. */
export function providerCreateInput(
  provider: Pick<WellKnownProvider, "providerId"> & CatalogueDefaults,
  draft: ProviderDraft,
): SaveProviderInput {
  const stored = providerStored(provider, draft);
  return {
    providerId: provider.providerId,
    displayName: stored.displayName,
    clientId: draft.clientId.trim(),
    clientSecret: draft.clientSecret.trim(),
    enabled: false,
    discoveryUrl: stored.discoveryUrl || undefined,
    authorizationUrl: stored.authorizationUrl || undefined,
    tokenUrl: stored.tokenUrl || undefined,
    userInfoUrl: stored.userInfoUrl || undefined,
    scopes: stored.scopes,
  };
}

/**
 * An edit sends the name, an endpoint, or the scopes only when what the save would store differs
 * from what is stored: the backend keeps a field left out, and stores an empty text as it is or
 * as none. So a field left as it was sends nothing, a blanked one sends the catalogue's value, and
 * an empty text goes out only for an endpoint that had a value, has no catalogue value, and that
 * `providerDraftProblem` found the set complete without. The secret is sent only when one was typed.
 */
export function providerUpdateInput(
  provider: CatalogueDefaults,
  existing: Pick<OAuthProviderConfig, "displayName" | Endpoint | "scopes">,
  draft: ProviderDraft,
): UpdateProviderInput {
  const secret = draft.clientSecret.trim();
  const stored = providerStored(provider, draft);
  const input: UpdateProviderInput = {
    clientId: draft.clientId.trim(),
    ...(secret ? { clientSecret: secret } : {}),
  };
  for (const field of ["displayName", ...ENDPOINTS, "scopes"] as const) {
    if (stored[field] !== (existing[field] ?? "")) input[field] = stored[field];
  }
  return input;
}

/** What the panel's confirm was opened for: the provider id, the name its question shows, and the change. */
export interface ProviderConfirmSubject {
  kind: "remove" | "enable" | "disable";
  providerId: string;
  name: string;
}

/** Whether the change can still be made: the provider is listed, and not already in the asked state. */
export function providerConfirmSubjectPresent(
  subject: ProviderConfirmSubject,
  configs: Pick<OAuthProviderConfig, "providerId" | "enabled">[],
): boolean {
  const config = configs.find((candidate) => candidate.providerId === subject.providerId);
  if (!config) return false;
  if (subject.kind === "enable") return !config.enabled;
  if (subject.kind === "disable") return config.enabled;
  return true;
}

// ---------------------------------------------------------------------------
// Grants (role mapping and user access share the editor and the target picker)
// ---------------------------------------------------------------------------

export interface GrantTargets {
  sites: SiteOption[];
  instances: InstanceOption[];
}

/** The sites and instances a grant can name, from the sites with their instances. */
export function grantTargets(read: SiteInstances[]): GrantTargets {
  return {
    sites: read.map(({ site }) => ({ id: site.id, name: site.name })),
    instances: read.flatMap(({ site, instances }) =>
      instances.map((instance) => ({ id: instance.id, name: instance.name, siteId: site.id, siteName: site.name })),
    ),
  };
}

/** Every site and instance a grant can name. One unreadable site fails the read: a part list would hide targets. */
export async function readGrantTargets(): Promise<GrantTargets> {
  return grantTargets(await readSiteInstances());
}

/**
 * Whether the target a grant names is among the sites and instances that were read. A grant whose
 * target is gone cannot be edited (the editor has no target to show for it), only deleted.
 */
export function grantTargetListed(
  grant: { instanceId: string | null; siteId: string | null },
  targets: GrantTargets,
): boolean {
  if (grant.siteId) return targets.sites.some((site) => site.id === grant.siteId);
  return targets.instances.some((instance) => instance.id === grant.instanceId);
}

/** One feature of a grant, as the grant editor hands it to its save. */
interface GrantFeature {
  feature: string;
  canEdit: boolean;
  canView: boolean;
}

/** The grant an edit opened for (the first one of a bulk edit), in the editor's own terms. */
export interface GrantSeed {
  targetType: TargetType;
  targetId: string;
  role: InstanceRoleValue;
  features: GrantFeature[];
}

/** What the grant editor hands to its save. */
export interface GrantChoice {
  targetType: TargetType;
  /** The picked targets of an Add, or the one target of an edit; unused by a bulk edit. */
  targetIds: string[];
  role: InstanceRoleValue;
  /** The features of an OPERATOR or VIEWER grant; empty for ADMIN, which has every feature. */
  features: GrantFeature[];
}

/**
 * A stored role as the editor offers it. EDITOR is the deprecated name of OPERATOR, which stored
 * grants and rules can still carry: the editor has no item for it, and would send it without features.
 */
export function editorRole(role: string): InstanceRoleValue {
  return role === "EDITOR" ? "OPERATOR" : (role as InstanceRoleValue);
}

/** A role mapping rule as the editor's seed. */
export function mappingGrantSeed(
  rule: Pick<RoleMapping, "siteId" | "instanceId" | "instanceRole" | "featurePermissions">,
): GrantSeed {
  return {
    targetType: rule.siteId ? "site" : "instance",
    targetId: rule.siteId ?? rule.instanceId ?? "",
    role: editorRole(rule.instanceRole ?? "VIEWER"),
    features: rule.featurePermissions ?? [],
  };
}

/** Only OPERATOR and VIEWER grants carry a feature set. */
export function grantUsesFeatures(role: InstanceRoleValue): boolean {
  return role === "OPERATOR" || role === "VIEWER";
}

/** A VIEWER grant is read-only: the backend refuses an edit row for one, and reads a stored one as view. */
export function grantIsReadOnly(role: InstanceRoleValue): boolean {
  return role === "VIEWER";
}

/** Whether the feature tree offers a feature: a read-only grant cannot hold an "Allow" feature. */
export function grantOffersFeature(feature: string, readOnly: boolean): boolean {
  return !(readOnly && isBinaryFeature(feature));
}

/**
 * The tree's "all view" and "all edit" presets. "All view" leaves out the "Allow" features: they
 * have no view level, so a view row for one would show as allowed and allow nothing.
 */
export function presetFeaturePerms(mode: "view" | "edit"): FeaturePermsMap {
  const features = getFlatFeatureCategories().flatMap((category) => category.items.map((item) => item.feature as string));
  if (mode === "edit") return Object.fromEntries(features.map((feature) => [feature, { canEdit: true, canView: true }]));
  return Object.fromEntries(
    features.filter((feature) => !isBinaryFeature(feature)).map((feature) => [feature, { canEdit: false, canView: true }]),
  );
}

/** Whether an "Allow" feature is allowed: its edit flag alone decides, a view row for one allows nothing. */
export function allowTicked(perm: { canEdit: boolean } | undefined): boolean {
  return perm?.canEdit ?? false;
}

/**
 * Whether the tree shows a feature's View box ticked. A read-only grant holds a row with either
 * flag as a view row (an edit row without view can come from the API), so it shows it ticked.
 */
export function viewTicked(perm: { canEdit: boolean; canView: boolean } | undefined, readOnly: boolean): boolean {
  if (!perm) return false;
  return perm.canView || (readOnly && perm.canEdit);
}

/**
 * The feature list a save sends: the ticked features, and an empty list for ADMIN. The list is
 * always sent, never left out: the role mapping update keeps the stored set for a missing one, so
 * a grant changed to ADMIN would keep its old features. A read-only grant sends every ticked
 * feature as a view row and none of the "Allow" features, whatever was ticked under another role.
 * An allowed "Allow" feature is sent with both flags, and one that is not allowed is not sent.
 */
export function grantFeatures(role: InstanceRoleValue, perms: FeaturePermsMap): GrantFeature[] {
  if (!grantUsesFeatures(role)) return [];
  const readOnly = grantIsReadOnly(role);
  const rows: GrantFeature[] = [];
  for (const [feature, perm] of Object.entries(perms)) {
    if (isBinaryFeature(feature)) {
      if (!readOnly && allowTicked(perm)) rows.push({ feature, canEdit: true, canView: true });
    } else if (readOnly) {
      if (viewTicked(perm, true)) rows.push({ feature, canEdit: false, canView: true });
    } else if (perm.canEdit || perm.canView) {
      rows.push({ feature, canEdit: perm.canEdit, canView: perm.canView });
    }
  }
  return rows;
}

/** The editor's tree state for a seed's features. */
export function featurePermsFrom(features: GrantFeature[]): FeaturePermsMap {
  return Object.fromEntries(features.map((item) => [item.feature, { canEdit: item.canEdit, canView: item.canView }]));
}

/** The targets of one kind that already hold a grant, so an Add does not offer them again. */
export function takenTargetIds(
  grants: { instanceId: string | null; siteId: string | null }[],
  targetType: "instance" | "site",
): string[] {
  const ids = grants.map((grant) => (targetType === "site" ? grant.siteId : grant.instanceId));
  return ids.filter((id): id is string => !!id);
}

/** The ids of a multi-row removal that are still listed: a retry after a part failure skips the removed ones. */
export function stillListed(ids: string[], listedIds: string[]): string[] {
  return ids.filter((id) => listedIds.includes(id));
}

// ---------------------------------------------------------------------------
// Role mapping
// ---------------------------------------------------------------------------

/** The Select value for "no site role". */
export const SITE_ROLE_NONE = "__none__";

/**
 * The group names on screen: every mapped claim value, plus the groups that exist only in the
 * panel (typed in, or left without a rule when their site role was removed).
 */
export function groupNames(mappings: Pick<RoleMapping, "claimValue">[], panelOnly: string[]): string[] {
  const names = new Set([...mappings.map((mapping) => mapping.claimValue), ...panelOnly]);
  return [...names].sort((a, b) => a.localeCompare(b));
}

/** The rule that gives a group its site role: the one without an instance or site target. */
export function siteRoleRule<Rule extends Pick<RoleMapping, "claimValue" | "siteRole" | "instanceId" | "siteId">>(
  mappings: Rule[],
  group: string,
): Rule | null {
  return (
    mappings.find((rule) => rule.claimValue === group && !!rule.siteRole && !rule.instanceId && !rule.siteId) ?? null
  );
}

/** What choosing a site role sends. Only `remove` deletes a rule, so only that one is asked first. */
type SiteRoleChange =
  | { kind: "none" }
  | { kind: "remove"; mappingId: string }
  | { kind: "update"; mappingId: string; siteRole: SiteRoleValue }
  | { kind: "create"; siteRole: SiteRoleValue };

export function siteRoleChange(rule: Pick<RoleMapping, "id" | "siteRole"> | null, value: string): SiteRoleChange {
  if (value === SITE_ROLE_NONE) return rule ? { kind: "remove", mappingId: rule.id } : { kind: "none" };
  const siteRole = value as SiteRoleValue;
  if (!rule) return { kind: "create", siteRole };
  return rule.siteRole === siteRole ? { kind: "none" } : { kind: "update", mappingId: rule.id, siteRole };
}

/** What the role mapping view's confirm was opened for: rule ids, and the names its question shows. */
export type RoleMappingConfirmSubject =
  | { kind: "group"; group: string }
  | { kind: "siteRole"; group: string; mappingId: string }
  | { kind: "grant"; group: string; id: string; target: string }
  | { kind: "grants"; group: string; ids: string[] };

/** Whether the subject is still listed: the group has rules, the rule exists, one of the selected rules is left. */
export function roleMappingConfirmSubjectPresent(
  subject: RoleMappingConfirmSubject,
  mappings: Pick<RoleMapping, "id" | "claimValue">[],
): boolean {
  switch (subject.kind) {
    case "group":
      return mappings.some((mapping) => mapping.claimValue === subject.group);
    case "siteRole":
      return mappings.some((mapping) => mapping.id === subject.mappingId);
    case "grant":
      return mappings.some((mapping) => mapping.id === subject.id);
    case "grants":
      return stillListed(subject.ids, mappings.map((mapping) => mapping.id)).length > 0;
  }
}
