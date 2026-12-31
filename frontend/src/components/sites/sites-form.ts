/**
 * Draft, validation and submit logic for the unified site and instance modals and for the site
 * and instance steps of the first-run setup, and the decisions of the sites page's confirms, of
 * the SSH key generation in the instance dialog, of the plain-HTTP warning and of the "Prepare
 * the router" block. The router's setup has its own module, `router-access.ts`.
 *
 * Create sends the fields the operator filled in. Update diffs the draft
 * against the stored record so an unchanged record sends nothing (except a
 * stored 1.4 row that still has commit-confirm on, which is turned off), a cleared
 * optional field is sent as null, and an already-empty one is omitted. The
 * write target is the stored id, never a draft identity field. Name is a
 * mutable label, not identity. A blank API key on edit is omitted so the
 * stored secret is never resent; another address needs the key typed (`apiKeyNeeded`).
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
import { isIPv4Address } from "@/lib/validators/ipv4-address";
import { ipv6Groups } from "@/lib/validators/ipv6-address";
import { isIPv6LinkLocal } from "@/lib/validators/ipv6-link-local";
import { inRange, type NumberRange } from "@/lib/validators/number-range";
import { PORT_RANGE } from "@/lib/validators/port-multi";
import { saveIssue, type SaveIssue } from "@/lib/save-issue";
import { randomHex } from "@/lib/random-hex";
import type { KeyRemoval } from "./router-access";
import { rawText, textOrNull } from "@/lib/save-ops";

/**
 * Whether the signed-in user is a System Administrator: the deployment-wide
 * `users.role`, which the backend's `require_super_admin` checks. A site's own
 * `role` (`Site.role`) is a different thing and does not count.
 */
export function isSystemAdministrator(user: unknown): boolean {
  return !!user && typeof user === "object" && (user as { role?: unknown }).role === "ADMIN";
}

/**
 * Validation failures are returned as keys with the values their text names, so each form can
 * show them in the user's language: useSitesProblemText has the label of each range and reads
 * every other key under "validation" in messages/<locale>/sites.json.
 */
export type SitesFormError =
  | "siteNameRequired"
  | "instanceNameRequired"
  | "hostRequired"
  | "portRange"
  | "sshPortRange"
  | "siteRequired"
  | "apiKeyRequired"
  | "apiKeyForNewAddress"
  | "commitConfirmMinutesRange"
  | "timeoutRange"
  | "httpConfirmRequired";

export type SitesFormIssue<K extends SitesFormError = SitesFormError> = SaveIssue<K>;

/** Backend bounds on the instance request models (session router). */
export const INSTANCE_RANGES = {
  port: PORT_RANGE,
  commitConfirmMinutes: { min: 1, max: 60 },
  timeout: { min: 1, max: 300 },
} satisfies Record<string, NumberRange>;

/** The whole number typed, or null when the text is blank, not plain digits or outside the range. */
const parseInRange = (value: string, range: NumberRange): number | null =>
  value.trim() !== "" && inRange(value, range) ? Number(value.trim()) : null;

const parsePort = (value: string): number | null => parseInRange(value, INSTANCE_RANGES.port);

const parseCommitConfirmMinutes = (value: string): number | null =>
  parseInRange(value, INSTANCE_RANGES.commitConfirmMinutes);

const parseTimeout = (value: string): number | null => parseInRange(value, INSTANCE_RANGES.timeout);

/**
 * A required number the save could not send, as an issue naming the bounds (`{min}`/`{max}`).
 * The check reads the field through the parser the builders use; blank is refused too.
 */
function requiredRangeIssue<K extends SitesFormError>(
  problem: K,
  value: string,
  range: NumberRange,
): SitesFormIssue<K> | null {
  return parseInRange(value, range) === null ? saveIssue(problem, { min: range.min, max: range.max }) : null;
}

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
    description: rawText(site.description),
  };
}

export function validateSiteDraft(draft: SiteDraft): SitesFormIssue<"siteNameRequired"> | null {
  if (!draft.name.trim()) return saveIssue("siteNameRequired");
  return null;
}

export function buildSiteCreate(draft: SiteDraft): SiteCreateRequest {
  return {
    name: draft.name.trim(),
    description: textOrNull(draft.description),
  };
}

export function buildSiteUpdate(existing: Site, draft: SiteDraft): SiteUpdateRequest | null {
  const data: SiteUpdateRequest = {};
  const name = draft.name.trim();
  if (name !== existing.name) data.name = name;

  const nextDescription = textOrNull(draft.description);
  const previousDescription = textOrNull(existing.description);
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
});

export function instanceDraftFrom(instance: Instance): InstanceDraft {
  return {
    name: instance.name,
    description: rawText(instance.description),
    host: instance.host,
    port: instance.port.toString(),
    apiKey: "",
    vyosVersion: instance.vyos_version || "1.5",
    protocol: instance.protocol || "https",
    verifySsl: instance.verify_ssl ?? false,
    isActive: instance.is_active,
    sshPort: (instance.ssh_port ?? 22).toString(),
    sshUsername: rawText(instance.ssh_username),
    commitConfirmEnabled: instance.commit_confirm_enabled ?? false,
    commitConfirmMinutes: (instance.commit_confirm_minutes ?? 5).toString(),
    timeout: (instance.timeout ?? 10).toString(),
  };
}

/** Only a version containing "1.4" is 1.4, as the backend reads it. */
const isVyos14 = (vyosVersion: string): boolean => vyosVersion.includes("1.4");

/** The 1.4 API commits with no timer when asked for commit-confirm, so the option is off there. */
export function commitConfirmSupported(vyosVersion: string): boolean {
  return !isVyos14(vyosVersion);
}

/** The commit-confirm flag the draft would store: never on for 1.4. */
export function draftCommitConfirmEnabled(draft: InstanceDraft): boolean {
  return draft.commitConfirmEnabled && commitConfirmSupported(draft.vyosVersion);
}

export function validateInstanceShared(draft: InstanceDraft): SitesFormIssue | null {
  if (!draft.name.trim()) return saveIssue("instanceNameRequired");
  if (!draft.host.trim()) return saveIssue("hostRequired");
  return (
    requiredRangeIssue("portRange", draft.port, INSTANCE_RANGES.port) ??
    requiredRangeIssue("sshPortRange", draft.sshPort, INSTANCE_RANGES.port) ??
    requiredRangeIssue("timeoutRange", draft.timeout, INSTANCE_RANGES.timeout) ??
    // The window is only shown and checked while commit-confirm is on.
    (draftCommitConfirmEnabled(draft)
      ? requiredRangeIssue(
          "commitConfirmMinutesRange",
          draft.commitConfirmMinutes,
          INSTANCE_RANGES.commitConfirmMinutes,
        )
      : null)
  );
}

/**
 * The checks of a new instance that do not read its site: the first-run setup runs them before
 * the site exists.
 */
export function validateNewInstance(draft: InstanceDraft): SitesFormIssue | null {
  const shared = validateInstanceShared(draft);
  if (shared) return shared;
  if (!draft.apiKey.trim()) return saveIssue("apiKeyRequired");
  return null;
}

export function validateInstanceCreate(draft: InstanceDraft, siteId: string | undefined): SitesFormIssue | null {
  if (!siteId) return saveIssue("siteRequired");
  return validateNewInstance(draft);
}

/**
 * Whether a save of the draft needs the API key typed again: it would send the stored one to
 * another host or port, or over HTTP instead of HTTPS. The update route refuses it without the key.
 */
export function apiKeyNeeded(existing: Instance, draft: InstanceDraft): boolean {
  const data = buildInstanceUpdate(existing, draft);
  return data !== null && (data.host !== undefined || data.port !== undefined || data.protocol === "http");
}

export function validateInstanceUpdate(existing: Instance, draft: InstanceDraft): SitesFormIssue | null {
  const shared = validateInstanceShared(draft);
  if (shared) return shared;
  if (apiKeyNeeded(existing, draft) && !draft.apiKey.trim()) return saveIssue("apiKeyForNewAddress");
  return null;
}

export function buildInstanceCreate(draft: InstanceDraft, siteId: string): InstanceCreateRequest {
  const port = parsePort(draft.port) ?? 443;
  const sshPort = parsePort(draft.sshPort) ?? 22;
  return {
    site_id: siteId,
    name: draft.name.trim(),
    description: textOrNull(draft.description),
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

  const nextDescription = textOrNull(draft.description);
  const previousDescription = textOrNull(existing.description);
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

  const nextUsername = textOrNull(draft.sshUsername);
  const previousUsername = textOrNull(existing.ssh_username);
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
      /** The instances whose key the delete offers to take off their routers, as listed then. */
      keyRemovals: KeyRemoval[];
    }
  | {
      kind: "instance";
      id: string;
      name: string;
      /** The delete offers to take the instance's key off its router: decided when the confirm opened. */
      keyRemovalOffered: boolean;
    }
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
  if (textOrNull(args.draftUsername) !== textOrNull(args.savedUsername)) {
    return "sshKeySaveUsernameFirst";
  }
  return null;
}

/**
 * What the router's setup reads from the saved row: how the router is reached, over the API and
 * over SSH, and how its commit is made (the version's commands, and commit-confirm with its timer).
 */
const SETUP_FIELDS: readonly (keyof InstanceUpdateRequest)[] = [
  "host",
  "port",
  "protocol",
  "api_key",
  "verify_ssl",
  "timeout",
  "is_active",
  "ssh_port",
  "ssh_username",
  "vyos_version",
  "commit_confirm_enabled",
  "commit_confirm_minutes",
];

/**
 * Whether the draft changes a field the router's setup reads. The setup acts on the saved row, so
 * it waits for the save: it would otherwise reach the router the form no longer describes.
 */
export function setupFieldsUnsaved(existing: Instance, draft: InstanceDraft): boolean {
  const data = buildInstanceUpdate(existing, draft);
  if (data === null) return false;
  // What a save of the untouched form would send by itself (commit-confirm off for a 1.4 row that stores
  // it on) is no change of the user's.
  const untouched = buildInstanceUpdate(existing, instanceDraftFrom(existing)) ?? {};
  return SETUP_FIELDS.some((field) => field in data && data[field] !== untouched[field]);
}

// ============================================================================
// Plain HTTP to an address that is not private
// ============================================================================

/**
 * Whether the host is a private, loopback or link-local address (an IPv6 one may be bracketed).
 * A name is not: where it resolves is not known here.
 */
export function isPrivateHost(host: string): boolean {
  const text = host.trim();
  const address = text.startsWith("[") && text.endsWith("]") ? text.slice(1, -1) : text;
  if (isIPv4Address(address)) return isPrivateIPv4(address.split(".").map(Number));
  // An IPv4 address written as IPv6 (`::ffff:192.168.1.1`) is that IPv4 address.
  const mappedTail = /^::ffff:([0-9.]+)$/i.exec(address)?.[1];
  if (mappedTail !== undefined) return isIPv4Address(mappedTail) && isPrivateIPv4(mappedTail.split(".").map(Number));
  // A link-local address may name its interface (`fe80::1%eth0`).
  if (isIPv6LinkLocal(address)) return true;
  const groups = ipv6Groups(address);
  if (!groups) return false;
  const leadingZeros = (count: number) => groups.slice(0, count).every((group) => group === 0);
  if (leadingZeros(5) && groups[5] === 0xffff) {
    return isPrivateIPv4([groups[6] >> 8, groups[6] & 0xff, groups[7] >> 8, groups[7] & 0xff]);
  }
  const loopback = leadingZeros(7) && groups[7] === 1;
  const uniqueLocal = (groups[0] & 0xfe00) === 0xfc00;
  return loopback || uniqueLocal;
}

/** RFC 1918, loopback or link-local, from the four octets. */
function isPrivateIPv4([first, second]: number[]): boolean {
  return (
    first === 10 ||
    first === 127 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168) ||
    (first === 169 && second === 254)
  );
}

/** The two fields the plain-HTTP warning reads, of a draft or of a stored instance. */
interface ApiEndpoint {
  protocol: string;
  host: string;
}

/**
 * Whether the API key would travel in the clear outside a private network: the protocol is HTTP
 * and the host is not a private address. A blank host warns of nothing yet.
 */
export function httpWarningShown(endpoint: ApiEndpoint): boolean {
  return endpoint.protocol === "http" && endpoint.host.trim() !== "" && !isPrivateHost(endpoint.host);
}

/**
 * Whether a save must be confirmed first: the warning is shown and the stored instance, if any,
 * does not already have this protocol and host (a choice confirmed when it was saved).
 */
export function httpConfirmRequired(endpoint: ApiEndpoint, existing?: Instance | null): boolean {
  if (!httpWarningShown(endpoint)) return false;
  if (!existing) return true;
  return (existing.protocol || "https") !== "http" || existing.host !== endpoint.host.trim();
}

/**
 * The warning is confirmed for one host: the form keeps the host the box was ticked for, and
 * another host asks again.
 */
export function httpConfirmedHostAfter(ticked: boolean, endpoint: ApiEndpoint): string | null {
  return ticked ? endpoint.host.trim() : null;
}

/** Whether the confirmation the form keeps is for the host it holds now. */
export function httpConfirmedFor(confirmedHost: string | null, endpoint: ApiEndpoint): boolean {
  return confirmedHost !== null && confirmedHost === endpoint.host.trim();
}

/** The save check of the warning: its confirmation is missing. */
export function httpConfirmProblem(
  endpoint: ApiEndpoint,
  confirmed: boolean,
  existing?: Instance | null,
): SitesFormIssue<"httpConfirmRequired"> | null {
  return httpConfirmRequired(endpoint, existing) && !confirmed ? saveIssue("httpConfirmRequired") : null;
}

// ============================================================================
// Prepare the router: a generated API key and the commands that enable the API with it
// ============================================================================

/** A generated API key and the key id the commands give it on the router. */
export interface GeneratedApiKey {
  id: string;
  key: string;
}

/**
 * A random API key, 32 bytes as 64 hex digits, under a key id of its own. The id is not the
 * `vymanager` of the docs and the appliance installer: setting that id again would replace the key
 * another VyManager already uses on the router.
 */
export function generateApiKey(fill?: (bytes: Uint8Array) => unknown): GeneratedApiKey {
  return { id: `vymanager-${randomHex(4, fill)}`, key: randomHex(32, fill) };
}

/**
 * The lines to paste on the router: the API key, the REST node 1.5 needs (1.4 has no such node:
 * its API is on once a key exists) and GraphQL with key authentication, which the dashboard reads.
 */
export function prepareRouterCommands(vyosVersion: string, generated: GeneratedApiKey): string[] {
  return [
    "configure",
    `set service https api keys id ${generated.id} key ${generated.key}`,
    ...(isVyos14(vyosVersion) ? [] : ["set service https api rest"]),
    "set service https api graphql authentication type key",
    "commit",
    "save",
    "exit",
  ];
}

/**
 * Whether the block shows its commands: only while the API key field still holds the key the
 * block generated. A key the user typed is their own, so the block is collapsed.
 */
export function prepareRouterOpen(apiKey: string, generated: GeneratedApiKey | null): generated is GeneratedApiKey {
  return generated !== null && apiKey === generated.key;
}

// ============================================================================
// Shown values
// ============================================================================

/** `host:port` as shown; an IPv6 literal gets brackets, so its last group is not read as the port. */
export function hostPortText(host: string, port: number | string): string {
  const bracketed = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
  return `${bracketed}:${port}`;
}
