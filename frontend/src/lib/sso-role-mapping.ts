// SSO Group/Role Mapping: the sign-in decision (issue #359)
//
// Decides from the IdP claims whether a login is allowed and which site role it
// gets. The instance and site grants of the matched rules are built only by the
// backend (backend/routers/internal/sso_reconcile.py), which matches claims to
// rules the same way: a change to extractClaimValues, normalizeClaimValue or the
// site role ranking here belongs in that file too.
//
// Decisions (locked with maintainer):
//   - The site role is re-evaluated on EVERY login (the IdP is authoritative).
//   - A user whose claims match no rule is DENIED access.

import type { Role } from "@prisma/client";

/** The part of an oauth_role_mappings row the sign-in decision reads. */
export interface RoleMappingRule {
  claimValue: string;
  /** Null when the rule only grants an instance or a site. */
  siteRole: Role | null;
}

/** A provider's complete mapping configuration. */
export interface ProviderMappingConfig {
  enabled: boolean;
  /** Claim that carries the group/role names. Defaults to "groups". */
  groupsClaim: string;
  rules: RoleMappingRule[];
}

export interface ResolvedMapping {
  /** True when mapping is enabled and the user matched no rule. */
  denied: boolean;
  /** Highest-ranked site role among matched rules, or null to leave unchanged. */
  siteRole: Role | null;
}

export const DEFAULT_GROUPS_CLAIM = "groups";

// ADMIN outranks VIEWER when multiple site roles match.
const SITE_ROLE_RANK: Record<Role, number> = {
  ADMIN: 2,
  VIEWER: 1,
};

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

/**
 * Resolve a provider's mapping rules against the claim values seen on a login.
 *
 * When mapping is disabled, nothing is denied or changed (existing behavior).
 * When enabled and no rule matches, `denied` is true and the caller must block
 * the login. Otherwise the site role is the highest-ranked one that matched.
 */
export function resolveRoleMapping(
  config: ProviderMappingConfig,
  claimValues: string[],
): ResolvedMapping {
  if (!config.enabled) {
    return { denied: false, siteRole: null };
  }

  const claimSet = new Set(claimValues.map((value) => normalizeClaimValue(value)));
  const matched = config.rules.filter((rule) =>
    claimSet.has(normalizeClaimValue(rule.claimValue)),
  );

  if (matched.length === 0) {
    return { denied: true, siteRole: null };
  }

  // Highest-ranked site role across all matched rules.
  let siteRole: Role | null = null;
  let bestSiteRank = 0;
  for (const rule of matched) {
    if (!rule.siteRole) continue;
    const rank = SITE_ROLE_RANK[rule.siteRole];
    if (rank > bestSiteRank) {
      bestSiteRank = rank;
      siteRole = rule.siteRole;
    }
  }

  return { denied: false, siteRole };
}
