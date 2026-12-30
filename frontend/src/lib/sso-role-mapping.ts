// SSO Group/Role Mapping: the deny decision at sign-in (issue #359)
//
// Decides from the IdP claims whether a login is allowed: when mapping is on, a
// user whose claims match no rule is denied. What the matched rules give (site
// role, instance and site grants) is resolved and stored only by the backend
// (backend/routers/internal/sso_reconcile.py), which matches claims to rules the
// same way: a change to extractClaimValues or normalizeClaimValue belongs in that
// file too.

/** The part of a provider's mapping configuration the deny decision reads. */
export interface ProviderMappingConfig {
  enabled: boolean;
  /** Claim that carries the group/role names. Defaults to "groups". */
  groupsClaim: string;
  /** The claim value of every rule. */
  ruleClaimValues: string[];
}

export const DEFAULT_GROUPS_CLAIM = "groups";

/**
 * Extract the list of group/role values from an OIDC profile.
 * Accepts an array of strings, or a single space/comma-separated string.
 * Unknown shapes yield an empty list.
 */
export function extractClaimValues(
  profile: Record<string, unknown> | null | undefined,
  claimName: string,
): string[] {
  if (!profile) return [];
  const raw = profile[claimName];
  if (Array.isArray(raw)) {
    return raw.filter((v): v is string => typeof v === "string" && v.length > 0);
  }
  if (typeof raw === "string") {
    return raw.split(/[\s,]+/).filter(Boolean);
  }
  return [];
}

function normalizeClaimValue(value: string): string {
  const trimmed = value.trim();
  const withoutBraces = trimmed.replace(/^\{/, "").replace(/\}$/, "").trim();
  const lowered = withoutBraces.toLowerCase();
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(lowered)) {
    return lowered.replace(/-/g, "");
  }
  return lowered;
}

/** True when mapping is enabled and no rule matches a claim value of the login. */
export function isLoginDenied(config: ProviderMappingConfig, claimValues: string[]): boolean {
  if (!config.enabled) return false;
  const claimSet = new Set(claimValues.map(normalizeClaimValue));
  return !config.ruleClaimValues.some((value) => claimSet.has(normalizeClaimValue(value)));
}
