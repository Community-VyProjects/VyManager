/**
 * Decisions of the API tokens panel and its create dialog, kept out of React so they can be tested.
 */

import type { ApiTokenMetadata, CreateTokenRequest } from "@/lib/api/tokens";
import { utcTime } from "@/lib/utc-timestamp";

/** The longest name the backend's `TokenCreateRequest` accepts; the name field takes no more. */
export const TOKEN_NAME_MAX = 100;

/** The lifetimes the dialog offers, in days ("0" = no expiry); the backend accepts 1 to 3650. */
export const TOKEN_EXPIRY_DAYS = ["0", "30", "90", "365"] as const;
export type TokenExpiry = (typeof TOKEN_EXPIRY_DAYS)[number];

export type TokenAccessMode = "all" | "sites" | "instances";

export interface TokenDraft {
  name: string;
  expiry: TokenExpiry;
  readOnly: boolean;
  accessMode: TokenAccessMode;
  siteIds: string[];
  instanceIds: string[];
}

export const emptyTokenDraft = (): TokenDraft => ({
  name: "",
  expiry: "0",
  readOnly: true,
  accessMode: "all",
  siteIds: [],
  instanceIds: [],
});

/** Message keys (namespace `admin`) of what stops a create. */
type TokenDraftProblem =
  | "createToken.nameRequired"
  | "createToken.selectSite"
  | "createToken.selectInstance";

export function tokenDraftProblem(draft: TokenDraft): TokenDraftProblem | null {
  const name = draft.name.trim();
  if (!name) return "createToken.nameRequired";
  if (draft.accessMode === "sites" && draft.siteIds.length === 0) return "createToken.selectSite";
  if (draft.accessMode === "instances" && draft.instanceIds.length === 0) return "createToken.selectInstance";
  return null;
}

/** What the create sends: only the list of the chosen access mode, and no expiry for "never". */
export function tokenCreateRequest(draft: TokenDraft): CreateTokenRequest {
  return {
    name: draft.name.trim(),
    expires_in_days: draft.expiry === "0" ? null : Number(draft.expiry),
    scopes: draft.readOnly ? ["read"] : [],
    allowed_site_ids: draft.accessMode === "sites" ? draft.siteIds : [],
    allowed_instance_ids: draft.accessMode === "instances" ? draft.instanceIds : [],
  };
}

export type TokenStatus = "revoked" | "expired" | "active";

/** `now` is the time the list was read (milliseconds). The backend's timestamps are UTC without a zone. */
export function tokenStatus(token: Pick<ApiTokenMetadata, "revoked_at" | "expires_at">, now: number): TokenStatus {
  if (token.revoked_at) return "revoked";
  if (token.expires_at && utcTime(token.expires_at) < now) return "expired";
  return "active";
}

/** What a token may reach: the instances it names, else the sites it names, else everything its owner can. */
type TokenAccess = { kind: "instances" | "sites"; count: number } | { kind: "all" };

export function tokenAccess(token: Pick<ApiTokenMetadata, "allowed_instance_ids" | "allowed_site_ids">): TokenAccess {
  if (token.allowed_instance_ids.length > 0) return { kind: "instances", count: token.allowed_instance_ids.length };
  if (token.allowed_site_ids.length > 0) return { kind: "sites", count: token.allowed_site_ids.length };
  return { kind: "all" };
}

/** Whether the token a revoke was opened for can still be revoked: listed and not revoked yet. */
export function tokenRevocable(tokens: Pick<ApiTokenMetadata, "id" | "revoked_at">[], id: string): boolean {
  return tokens.some((token) => token.id === id && !token.revoked_at);
}
