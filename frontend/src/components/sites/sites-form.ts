/**
 * Draft, validation and submit logic for the unified site and instance modals, and the
 * decisions of the sites page's confirms and of the SSH key generation in the instance dialog.
 *
 * Create sends the fields the operator filled in. Update diffs the draft
 * against the stored record so an unchanged record sends nothing (except a
 * stored 1.4 row that still has commit-confirm on, which is turned off), a cleared
 * optional field is sent as null, and an already-empty one is omitted. The
 * write target is the stored id, never a draft identity field. Name is a
 * mutable label, not identity. A blank API key on edit is omitted so the
 * stored secret is never resent.
 */

import {
  sessionService,
  SessionService,
  type Instance,
  type InstanceCreateRequest,
  type InstanceUpdateRequest,
  type Site,
  type SiteCreateRequest,
  type SiteUpdateRequest,
} from "@/lib/api/session";

/**
 * Whether the signed-in user is a System Administrator: the deployment-wide
 * `users.role`, which the backend's `require_super_admin` checks. A site's own
 * `role` (`Site.role`) is a different thing and does not count.
 */
export function isSystemAdministrator(user: unknown): boolean {
  return !!user && typeof user === "object" && (user as { role?: unknown }).role === "ADMIN";
}

/**
 * Validation failures are returned as message keys (messages/<locale>/sites.json
 * under "validation") so the modals can show them in the user's language.
 */
export type SitesFormError =
  | "siteNameRequired"
  | "instanceNameRequired"
  | "hostRequired"
  | "portRange"
  | "sshPortRange"
  | "siteRequired"
  | "apiKeyRequired"
  | "commitConfirmMinutesRange"
  | "timeoutRange";

const emptyToNull = (value: string): string | null => value.trim() || null;

const storedText = (value: string | null | undefined): string => value ?? "";

const parseIntInRange = (value: string, min: number, max: number): number | null => {
  const parsed = parseInt(value, 10);
  if (Number.isNaN(parsed) || parsed < min || parsed > max) return null;
  return parsed;
};

const parsePort = (value: string): number | null => parseIntInRange(value, 1, 65535);

/** Backend bounds on the instance request models (session router). */
const COMMIT_CONFIRM_MINUTES = { min: 1, max: 60 } as const;
const TIMEOUT_SECONDS = { min: 1, max: 300 } as const;

const parseCommitConfirmMinutes = (value: string): number | null =>
  parseIntInRange(value, COMMIT_CONFIRM_MINUTES.min, COMMIT_CONFIRM_MINUTES.max);

const parseTimeout = (value: string): number | null =>
  parseIntInRange(value, TIMEOUT_SECONDS.min, TIMEOUT_SECONDS.max);

// ============================================================================
// Site
// ============================================================================

export interface SiteDraft {
  name: string;
  description: string;
}

export const emptySiteDraft = (): SiteDraft => ({
  name: "",
  description: "",
});

export function siteDraftFrom(site: Site): SiteDraft {
  return {
    name: site.name,
    description: storedText(site.description),
  };
}

export function validateSiteDraft(draft: SiteDraft): SitesFormError | null {
  if (!draft.name.trim()) return "siteNameRequired";
  return null;
}

export function buildSiteCreate(draft: SiteDraft): SiteCreateRequest {
  return {
    name: draft.name.trim(),
    description: emptyToNull(draft.description),
  };
}

export function buildSiteUpdate(existing: Site, draft: SiteDraft): SiteUpdateRequest | null {
  const data: SiteUpdateRequest = {};
  const name = draft.name.trim();
  if (name !== existing.name) data.name = name;

  const nextDescription = emptyToNull(draft.description);
  const previousDescription = emptyToNull(storedText(existing.description));
  if (nextDescription !== previousDescription) data.description = nextDescription;

  return Object.keys(data).length === 0 ? null : data;
}

export async function submitSiteCreate(
  draft: SiteDraft,
  service: SessionService = sessionService,
): Promise<Site> {
  return service.createSite(buildSiteCreate(draft));
}

export async function submitSiteUpdate(
  existing: Site,
  draft: SiteDraft,
  service: SessionService = sessionService,
): Promise<Site | null> {
  const data = buildSiteUpdate(existing, draft);
  if (!data) return null;
  return service.updateSite(existing.id, data);
}

// ============================================================================
// Instance
// ============================================================================

export interface InstanceDraft {
  name: string;
  description: string;
  host: string;
  port: string;
  apiKey: string;
  vyosVersion: string;
  protocol: string;
  verifySsl: boolean;
  isActive: boolean;
  sshPort: string;
  sshUsername: string;
  commitConfirmEnabled: boolean;
  commitConfirmMinutes: string;
  timeout: string;
  siteId: string;
}

export const emptyInstanceDraft = (): InstanceDraft => ({
  name: "",
  description: "",
  host: "",
  port: "443",
  apiKey: "",
  vyosVersion: "1.5",
  protocol: "https",
  verifySsl: false,
  isActive: true,
  sshPort: "22",
  sshUsername: "",
  commitConfirmEnabled: false,
  commitConfirmMinutes: "5",
  timeout: "10",
  siteId: "",
});

export function instanceDraftFrom(instance: Instance): InstanceDraft {
  return {
    name: instance.name,
    description: storedText(instance.description),
    host: instance.host,
    port: instance.port.toString(),
    apiKey: "",
    vyosVersion: instance.vyos_version || "1.5",
    protocol: instance.protocol || "https",
    verifySsl: instance.verify_ssl ?? false,
    isActive: instance.is_active,
    sshPort: (instance.ssh_port ?? 22).toString(),
    sshUsername: storedText(instance.ssh_username),
    commitConfirmEnabled: instance.commit_confirm_enabled ?? false,
    commitConfirmMinutes: (instance.commit_confirm_minutes ?? 5).toString(),
    timeout: (instance.timeout ?? 10).toString(),
    siteId: instance.site_id,
  };
}

/**
 * The 1.4 API commits with no timer when asked for commit-confirm, so the
 * option is off there. Only a version containing "1.4" is 1.4, as the backend
 * reads it.
 */
export function commitConfirmSupported(vyosVersion: string): boolean {
  return !vyosVersion.includes("1.4");
}

/** The commit-confirm flag the draft would store: never on for 1.4. */
export function draftCommitConfirmEnabled(draft: InstanceDraft): boolean {
  return draft.commitConfirmEnabled && commitConfirmSupported(draft.vyosVersion);
}

export function validateInstanceShared(draft: InstanceDraft): SitesFormError | null {
  if (!draft.name.trim()) return "instanceNameRequired";
  if (!draft.host.trim()) return "hostRequired";
  if (parsePort(draft.port) == null) return "portRange";
  if (parsePort(draft.sshPort) == null) return "sshPortRange";
  if (parseTimeout(draft.timeout) == null) return "timeoutRange";
  if (draftCommitConfirmEnabled(draft) && parseCommitConfirmMinutes(draft.commitConfirmMinutes) == null) {
    return "commitConfirmMinutesRange";
  }
  return null;
}

export function validateInstanceCreate(draft: InstanceDraft, siteId: string | undefined): SitesFormError | null {
  const shared = validateInstanceShared(draft);
  if (shared) return shared;
  if (!siteId) return "siteRequired";
  if (!draft.apiKey.trim()) return "apiKeyRequired";
  return null;
}

export function buildInstanceCreate(draft: InstanceDraft, siteId: string): InstanceCreateRequest {
  const port = parsePort(draft.port) ?? 443;
  const sshPort = parsePort(draft.sshPort) ?? 22;
  return {
    site_id: siteId,
    name: draft.name.trim(),
    description: emptyToNull(draft.description),
    host: draft.host.trim(),
    port,
    api_key: draft.apiKey.trim(),
    vyos_version: draft.vyosVersion,
    protocol: draft.protocol,
    verify_ssl: draft.verifySsl,
    is_active: draft.isActive,
    ssh_port: sshPort,
    ssh_username: draft.sshUsername.trim() || undefined,
    commit_confirm_enabled: draftCommitConfirmEnabled(draft),
    // The window is only shown and checked while commit-confirm is on.
    ...(draftCommitConfirmEnabled(draft)
      ? { commit_confirm_minutes: parseCommitConfirmMinutes(draft.commitConfirmMinutes) ?? 5 }
      : {}),
    timeout: parseTimeout(draft.timeout) ?? 10,
  };
}

export function buildInstanceUpdate(
  existing: Instance,
  draft: InstanceDraft,
): InstanceUpdateRequest | null {
  const data: InstanceUpdateRequest = {};
  const name = draft.name.trim();
  if (name !== existing.name) data.name = name;

  const nextDescription = emptyToNull(draft.description);
  const previousDescription = emptyToNull(storedText(existing.description));
  if (nextDescription !== previousDescription) data.description = nextDescription;

  const host = draft.host.trim();
  if (host !== existing.host) data.host = host;

  const port = parsePort(draft.port) ?? existing.port;
  if (port !== existing.port) data.port = port;

  if (draft.protocol !== (existing.protocol || "https")) data.protocol = draft.protocol;
  if (draft.vyosVersion !== (existing.vyos_version || "1.5")) data.vyos_version = draft.vyosVersion;
  if (draft.isActive !== existing.is_active) data.is_active = draft.isActive;
  if (draft.verifySsl !== (existing.verify_ssl ?? false)) data.verify_ssl = draft.verifySsl;

  const sshPort = parsePort(draft.sshPort) ?? existing.ssh_port;
  if (sshPort !== (existing.ssh_port ?? 22)) data.ssh_port = sshPort;

  const nextUsername = emptyToNull(draft.sshUsername);
  const previousUsername = emptyToNull(storedText(existing.ssh_username));
  if (nextUsername !== previousUsername) data.ssh_username = nextUsername;

  const commitConfirmEnabled = draftCommitConfirmEnabled(draft);
  if (commitConfirmEnabled !== (existing.commit_confirm_enabled ?? false)) {
    data.commit_confirm_enabled = commitConfirmEnabled;
  }
  const minutes = parseCommitConfirmMinutes(draft.commitConfirmMinutes);
  if (commitConfirmEnabled && minutes != null && minutes !== (existing.commit_confirm_minutes ?? 5)) {
    data.commit_confirm_minutes = minutes;
  }
  const timeout = parseTimeout(draft.timeout) ?? existing.timeout ?? 10;
  if (timeout !== (existing.timeout ?? 10)) data.timeout = timeout;

  if (draft.apiKey.trim()) data.api_key = draft.apiKey.trim();
  if (draft.siteId && draft.siteId !== existing.site_id) data.site_id = draft.siteId;

  return Object.keys(data).length === 0 ? null : data;
}

export async function submitInstanceCreate(
  draft: InstanceDraft,
  siteId: string,
  service: SessionService = sessionService,
): Promise<Instance> {
  return service.createInstance(buildInstanceCreate(draft, siteId));
}

export async function submitInstanceUpdate(
  existing: Instance,
  draft: InstanceDraft,
  service: SessionService = sessionService,
): Promise<Instance | null> {
  const data = buildInstanceUpdate(existing, draft);
  if (!data) return null;
  return service.updateInstance(existing.id, data);
}

// ============================================================================
// Page confirms: delete a site, delete an instance, disconnect
// ============================================================================

/**
 * What a page confirm was opened for. `id` is the stored row id the presence check reads;
 * `name` is the text shown, taken when the confirm opens so a reload cannot reword it.
 */
export type SitesConfirmSubject =
  | {
      kind: "site";
      id: string;
      name: string;
      /** The site's instances counted when the confirm opened; null when that read failed. */
      instanceCount: number | null;
    }
  | { kind: "instance"; id: string; name: string }
  | { kind: "disconnect"; id: string; name: string };

/** What the page shows now, as far as a confirm's subject is concerned. */
interface SitesConfirmView {
  siteIds: readonly string[];
  instanceIds: readonly string[];
  activeInstanceId: string | null;
}

/** Whether the row a confirm was opened for is still there: a reload that dropped it closes the confirm. */
export function sitesConfirmSubjectPresent(subject: SitesConfirmSubject, view: SitesConfirmView): boolean {
  switch (subject.kind) {
    case "site":
      return view.siteIds.includes(subject.id);
    case "instance":
      return view.instanceIds.includes(subject.id);
    case "disconnect":
      return view.activeInstanceId === subject.id;
  }
}

type SiteDeleteQuestion =
  | { key: "deleteConfirm" }
  | { key: "confirm.deleteSiteWithInstances"; count: number };

/**
 * The question a site delete asks: the one naming the instances that go with it only when the
 * count is known and above zero. An unknown count asks the plain question, it claims nothing.
 */
export function siteDeleteQuestion(instanceCount: number | null): SiteDeleteQuestion {
  return instanceCount !== null && instanceCount > 0
    ? { key: "confirm.deleteSiteWithInstances", count: instanceCount }
    : { key: "deleteConfirm" };
}

// ============================================================================
// SSH key generation in the instance dialog
// ============================================================================

/** The message key (`instanceModal.*`) that says what to do before a key can be generated. */
type SshKeyGenerationBlock = "sshKeyConnectFirst" | "sshKeySaveUsernameFirst";

/**
 * Why the instance dialog does not offer to generate an SSH key, or null when it does. A generated
 * key is installed through the session's active instance and for the stored SSH username, so
 * generation needs the instance to be the connected one and the draft's username to be the saved
 * one. The rest of the key setup (status, manual commands, delete, host key) is per instance and
 * is not gated.
 */
export function sshKeyGenerationBlock(args: {
  instanceId: string;
  activeInstanceId: string | null | undefined;
  savedUsername: string | null | undefined;
  draftUsername: string;
}): SshKeyGenerationBlock | null {
  if (args.activeInstanceId !== args.instanceId) return "sshKeyConnectFirst";
  if (emptyToNull(args.draftUsername) !== emptyToNull(storedText(args.savedUsername))) {
    return "sshKeySaveUsernameFirst";
  }
  return null;
}

// ============================================================================
// Shown values
// ============================================================================

/** `host:port` as shown; an IPv6 literal gets brackets, so its last group is not read as the port. */
export function hostPortText(host: string, port: number | string): string {
  const bracketed = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
  return `${bracketed}:${port}`;
}
