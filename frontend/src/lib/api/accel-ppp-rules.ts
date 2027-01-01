/**
 * What the accel-ppp services (IPoE server, L2TP, PPPoE server) refuse in common: VyOS checks all
 * three with one verify (`verify_accel_ppp_authentication`, `verify_accel_ppp_ip_pool`), the same
 * on 1.4 and 1.5. The messages are in the `accelPpp` catalog, by problem.
 */
import { type SaveIssue, saveIssue } from "../save-issue";
import { addedValues, text, textList } from "../save-ops";
import { isIPv4Range } from "../validators/ipv4-address";
import { isIPv4WithLength } from "../validators/ipv4-prefix";
import { isTagName } from "../validators/tag-name";

export interface AccelPppPool {
  name: string;
  ranges?: string[];
  next_pool?: string | null;
}

export interface AccelPppInterface {
  interface: string;
  /** IPoE only. */
  client_subnet?: string | null;
  external_dhcp?: { dhcp_relay?: string | null } | null;
}

/** The part of a service's config response the rules read. */
export interface AccelPppConfig {
  default_pool?: string | null;
  client_ip_pools: AccelPppPool[];
  client_ipv6_pools: { name: string }[];
  /** L2TP has no interfaces. */
  interfaces?: AccelPppInterface[];
  authentication: {
    mode?: string | null;
    /** Who local mode lets in: users on L2TP and PPPoE, MAC addresses by interface on IPoE. */
    local_users?: { username: string }[];
    interfaces?: { interface: string; macs: { mac: string }[] }[];
    radius: { servers: { address: string }[] };
  };
}

// ============================================================================
// What the authentication mode needs
// ============================================================================

const MODE_PROBLEMS = [
  "localModeNeedsUser",
  "localModeNeedsMac",
  "radiusModeNeedsServer",
  "localModeNeedsPool",
  "localModeNeedsAddresses",
] as const;
export type AccelPppModeProblem = (typeof MODE_PROBLEMS)[number];

export function isModeProblem(problem: string): problem is AccelPppModeProblem {
  return (MODE_PROBLEMS as readonly string[]).includes(problem);
}

/** An unset mode is local. */
const effectiveMode = (mode: string | null | undefined) => text(mode) || "local";

/**
 * Local mode needs someone to let in, radius mode a server, and local and noauth mode a source of
 * client addresses: a pool, or on IPoE also an interface with a client subnet or a DHCP relay.
 */
function modeProblems(config: AccelPppConfig): AccelPppModeProblem[] {
  const { local_users: users, interfaces: macInterfaces = [], radius } = config.authentication;
  const mode = effectiveMode(config.authentication.mode);
  const problems: AccelPppModeProblem[] = [];
  if (mode === "local") {
    if (users) {
      if (users.length === 0) problems.push("localModeNeedsUser");
    } else if (macInterfaces.length === 0 || macInterfaces.some((entry) => entry.macs.length === 0)) {
      problems.push("localModeNeedsMac");
    }
  }
  if (mode === "radius" && radius.servers.length === 0) problems.push("radiusModeNeedsServer");
  if (mode === "local" || mode === "noauth") {
    const addressed = (config.interfaces ?? []).some(
      (entry) => !!text(entry.client_subnet) || !!text(entry.external_dhcp?.dhcp_relay),
    );
    if (config.client_ip_pools.length + config.client_ipv6_pools.length === 0 && !addressed) {
      problems.push(users ? "localModeNeedsPool" : "localModeNeedsAddresses");
    }
  }
  return problems;
}

/** Why the config cannot change to the authentication mode `mode`; a save that keeps the mode is not checked. */
export function authModeProblem(config: AccelPppConfig, mode: string): SaveIssue<AccelPppModeProblem> | null {
  if (effectiveMode(mode) === effectiveMode(config.authentication.mode)) return null;
  const [problem] = modeProblems({ ...config, authentication: { ...config.authentication, mode } });
  return problem ? saveIssue(problem) : null;
}

/** The first need of the mode that `before` meets and `after` does not; one already unmet is not the edit's. */
export function takenAwayProblem(before: AccelPppConfig, after: AccelPppConfig): SaveIssue<AccelPppModeProblem> | null {
  const already = modeProblems(before);
  const problem = modeProblems(after).find((found) => !already.includes(found));
  return problem ? saveIssue(problem) : null;
}

// ============================================================================
// Deletes
// ============================================================================

export type AccelPppDeleteSubject =
  | { kind: "interface"; name: string }
  | { kind: "localUser"; username: string }
  | { kind: "authInterface"; name: string }
  | { kind: "authMac"; iface: string; mac: string }
  | { kind: "radiusServer"; address: string }
  | { kind: "ipPool"; name: string }
  | { kind: "ipv6Pool"; name: string };

export type AccelPppDeleteProblem = AccelPppModeProblem | "lastInterface" | "poolIsDefault" | "poolIsNextPool";

/** The config the delete leaves behind. */
function without(config: AccelPppConfig, subject: AccelPppDeleteSubject): AccelPppConfig {
  const auth = config.authentication;
  const withAuth = (change: Partial<AccelPppConfig["authentication"]>): AccelPppConfig => ({
    ...config,
    authentication: { ...auth, ...change },
  });
  switch (subject.kind) {
    case "interface":
      return { ...config, interfaces: config.interfaces?.filter((entry) => entry.interface !== subject.name) };
    case "localUser":
      return withAuth({ local_users: auth.local_users?.filter((user) => user.username !== subject.username) });
    case "authInterface":
      return withAuth({ interfaces: auth.interfaces?.filter((entry) => entry.interface !== subject.name) });
    case "authMac":
      // The last MAC takes its interface along.
      return withAuth({
        interfaces: auth.interfaces?.flatMap((entry) => {
          if (entry.interface !== subject.iface) return [entry];
          const macs = entry.macs.filter((row) => row.mac !== subject.mac);
          return macs.length > 0 ? [{ ...entry, macs }] : [];
        }),
      });
    case "radiusServer":
      return withAuth({ radius: { servers: auth.radius.servers.filter((server) => server.address !== subject.address) } });
    case "ipPool":
      return { ...config, client_ip_pools: config.client_ip_pools.filter((pool) => pool.name !== subject.name) };
    case "ipv6Pool":
      return { ...config, client_ipv6_pools: config.client_ipv6_pools.filter((pool) => pool.name !== subject.name) };
  }
}

/**
 * Why the router refuses the delete: a server keeps one interface, a pool that `default-pool` or
 * another pool's `next-pool` names stays (a default IPv6 pool may go), and the authentication mode
 * keeps what it needs.
 */
export function deleteProblem(
  config: AccelPppConfig,
  subject: AccelPppDeleteSubject,
): SaveIssue<AccelPppDeleteProblem> | null {
  const left = without(config, subject);
  if (subject.kind === "interface" && left.interfaces?.length === 0) return saveIssue("lastInterface");
  if (subject.kind === "ipPool") {
    const { name } = subject;
    if (text(config.default_pool) === name) return saveIssue("poolIsDefault", { name });
    const parent = left.client_ip_pools.find((pool) => text(pool.next_pool) === name);
    if (parent) return saveIssue("poolIsNextPool", { name, pool: parent.name });
  }
  return takenAwayProblem(config, left);
}

// ============================================================================
// Client pools
// ============================================================================

const POOL_NAME_PROBLEMS = ["poolNameRequired", "poolExists", "poolNameInvalid"] as const;
export type AccelPppPoolNameProblem = (typeof POOL_NAME_PROBLEMS)[number];

export function isPoolNameProblem(problem: string): problem is AccelPppPoolNameProblem {
  return (POOL_NAME_PROBLEMS as readonly string[]).includes(problem);
}

/** The name of an IPv4 or IPv6 pool. A stored pool (`adding` false) keeps the name it has. */
export function poolNameProblem(
  value: string,
  adding: boolean,
  configured: string[],
): SaveIssue<AccelPppPoolNameProblem> | null {
  const name = text(value);
  if (!name) return saveIssue("poolNameRequired");
  if (!adding) return null;
  if (configured.includes(name)) return saveIssue("poolExists", { name });
  return isTagName(name) ? null : saveIssue("poolNameInvalid", { name });
}

/**
 * A client-ip-pool range: `a.b.c.d/len` (length 0-32, host bits allowed, no bare address) or a
 * `start-end` range of two IPv4 addresses, start not above end, both in one /24.
 */
export function isPoolRange(value: string): boolean {
  const slash = value.split("/");
  if (slash.length === 2) return isIPv4WithLength(value);
  if (!isIPv4Range(value)) return false;
  const [start, end] = value.split("-");
  return start.split(".").slice(0, 3).join(".") === end.split(".").slice(0, 3).join(".");
}

export interface AccelPppPoolDraft {
  name: string;
  ranges: string[];
  next_pool: string;
}

export type AccelPppPoolProblem = AccelPppPoolNameProblem | "rangeInvalid" | "nextPoolLoop" | "nextPoolWithoutRange";

/** Separates the pool names of a next-pool loop in its message. */
const POOL_CHAIN_SEPARATOR = " → ";

/**
 * The next-pool chain from `start` that comes back to `name`, as the pool names in order
 * (`name`, `start`, ..., `name`), or null. A loop among the other pools that never reaches `name`
 * is not this pool's to report.
 */
function nextPoolLoop(name: string, start: string, pools: AccelPppPool[]): string[] | null {
  const next = new Map(pools.map((pool) => [pool.name, text(pool.next_pool)]));
  const chain = [name];
  let at = start;
  while (at) {
    chain.push(at);
    if (at === name) return chain;
    if (chain.indexOf(at) !== chain.length - 1) return null;
    at = next.get(at) ?? "";
  }
  return null;
}

/** `pools` is every configured IPv4 pool, the edited one included. */
export function ipPoolProblem(
  current: AccelPppPool | null,
  draft: AccelPppPoolDraft,
  pools: AccelPppPool[],
): SaveIssue<AccelPppPoolProblem> | null {
  const named = poolNameProblem(draft.name, !current, pools.map((pool) => pool.name));
  if (named) return named;
  // A stored range is not rechecked.
  const range = addedValues(current?.ranges, draft.ranges).find((value) => !isPoolRange(value));
  if (range) return saveIssue("rangeInvalid", { value: range });
  const loop = nextPoolLoop(text(draft.name), text(draft.next_pool), pools);
  if (loop) return saveIssue("nextPoolLoop", { pools: loop.join(POOL_CHAIN_SEPARATOR) });
  return text(draft.next_pool) && textList(draft.ranges).length === 0 ? saveIssue("nextPoolWithoutRange") : null;
}
