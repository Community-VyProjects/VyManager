/**
 * Save checks of the syslog, conntrack, flow accounting and sFlow forms. Numeric bounds come from
 * the capabilities `ranges`; a blank field means "unset".
 */

import { nextRuleNumber } from "@/lib/rule-list";
import { canonicalAddress, isIPAddress } from "@/lib/validators/ip-address";
import { isIPv4Address } from "@/lib/validators/ipv4-address";
import { isIPv6Address } from "@/lib/validators/ipv6-address";
import { inRange, type NumberRange } from "@/lib/validators/number-range";

/** A tag name (syslog host, file, user): not blank, no whitespace. */
export function validName(text: string): boolean {
  return /^\S+$/.test(text.trim());
}

/** A value an op sends in a comma-joined value: no whitespace, no comma. */
export function validToken(text: string): boolean {
  const value = text.trim();
  return value === "" || /^[^\s,]+$/.test(value);
}

/**
 * A port list (``port-multi``: ``!22,telnet,http,123,1001-1005``) sent as an op's last value part,
 * so its commas survive the batch split: no whitespace only.
 */
export function validPortList(text: string): boolean {
  const value = text.trim();
  return value === "" || /^\S+$/.test(value);
}

/** Keys under `targetModal` in the systemSyslog messages. */
export type SyslogRemoteProblem =
  | "sourceAddressInvalid"
  | "sourceAddressFamily"
  | "tlsNeedsTcp"
  | "tlsNeedsCa"
  | "tlsNeedsPeer";

/**
 * What the commit refuses in a remote host (lab): a source address of the other family than the host's
 * address (both versions); on 1.5 TLS without protocol tcp (unset is udp), an auth mode other than
 * `anon` (the default) without a CA certificate, and `fingerprint` or `name` without a permitted peer.
 */
export function syslogRemoteProblem(draft: {
  name: string;
  protocol: string;
  sourceAddress: string;
  tls: boolean;
  tlsAuthMode: string;
  tlsCaCertificate: string;
  tlsPermittedPeers: string[];
}): SyslogRemoteProblem | null {
  const host = draft.name.trim();
  const source = draft.sourceAddress.trim();
  if (source !== "") {
    if (!isIPAddress(source)) return "sourceAddressInvalid";
    if (isIPv4Address(source) ? isIPv6Address(host) : isIPv4Address(host)) return "sourceAddressFamily";
  }
  if (!draft.tls) return null;
  if (draft.protocol !== "tcp") return "tlsNeedsTcp";
  if (draft.tlsAuthMode === "" || draft.tlsAuthMode === "anon") return null;
  if (draft.tlsCaCertificate === "") return "tlsNeedsCa";
  if (draft.tlsAuthMode !== "certvalid" && draft.tlsPermittedPeers.length === 0) return "tlsNeedsPeer";
  return null;
}

/** Keys under `flow` in the systemFlowArchive messages. */
export type FlowAccountingProblem = "lastInterface" | "imtNeedsExport";

/** Flow accounting needs an interface; `disable-imt` (1.4) needs NetFlow or flow-accounting sFlow (lab). */
export function flowAccountingProblem(draft: { interfaces: string[]; disableImt: boolean }, exporting: boolean): FlowAccountingProblem | null {
  if (draft.interfaces.length === 0) return "lastInterface";
  if (draft.disableImt && !exporting) return "imtNeedsExport";
  return null;
}

/** NetFlow `engine-id`: a number in `whole`, or `<a>:<b>` with each part in `part`; no leading zero (lab regex). */
export function validEngineId(text: string, bounds: { whole: NumberRange; part: NumberRange }): boolean {
  const value = text.trim();
  if (value === "") return true;
  const number = "(0|[1-9][0-9]*)";
  const pair = new RegExp(`^${number}:${number}$`).exec(value);
  if (pair) return inRange(pair[1], bounds.part) && inRange(pair[2], bounds.part);
  return new RegExp(`^${number}$`).test(value) && inRange(value, bounds.whole);
}

/** Keys under `flow` in the systemFlowArchive messages. */
export type EngineIdProblem = "engineIdInvalid" | "engineIdNeedsPair" | "engineIdNeedsNumber";

/** NetFlow version 5 takes the `<a>:<b>` engine ID only, every other version (unset is 9) the number only (lab). */
export function engineIdProblem(
  draft: { engineId: string; version: string },
  bounds: { whole: NumberRange; part: NumberRange },
): EngineIdProblem | null {
  if (!validEngineId(draft.engineId, bounds)) return "engineIdInvalid";
  const value = draft.engineId.trim();
  if (value === "" || value.includes(":") === (draft.version === "5")) return null;
  return draft.version === "5" ? "engineIdNeedsPair" : "engineIdNeedsNumber";
}

/** An unset address leaf, or one IPv4 or IPv6 address. */
export function validAddress(text: string): boolean {
  const value = text.trim();
  return value === "" || isIPAddress(value);
}

function familiesDiffer(one: string, other: string): boolean {
  return isIPv4Address(one.trim()) !== isIPv4Address(other.trim());
}

/** Keys under `flow` in the systemFlowArchive messages. */
export type CollectorProblem =
  | "serverRequired"
  | "interfaceRequired"
  | "sflowInterfaceRequired"
  | "sflowNeedsSource"
  | "sourceAddressInvalid"
  | "sourceExclusive"
  | "sourceFamily"
  | "faSflowFamily";

/** What a new flow accounting or sFlow tree is set up with beside its first collector. */
export interface CollectorSetup {
  kind: "netflow" | "sflow";
  interfaces: string[];
  /** 1.4 NetFlow only: the interfaces can be set up alone. */
  serverOptional: boolean;
  /** VPP sampling is ticked; undefined where the device has no `sflow vpp`. */
  vpp?: boolean;
}

/**
 * A collector dialog. Setting up (`setup`) takes the interfaces with the first collector: it needs an
 * interface, and a server unless the tree can live without one (`serverOptional`, only for 1.4 NetFlow:
 * a blank server and port set up the interfaces alone; `system sflow` always needs a server). A 1.5
 * NetFlow server takes source-address or source-interface, not both (lab: "cannot have both"), and an
 * address of the server's family. 1.4 `flow-accounting sflow` (`faSflow`: what it holds beside this
 * collector) takes collectors of one family, the agent address included.
 */
export function collectorProblem(
  draft: { server: string; port: string; sourceAddress: string; sourceInterface: string },
  setup: CollectorSetup | null,
  faSflow: { servers: string[]; agentAddress: string } | null = null,
): CollectorProblem | null {
  const blank = draft.server.trim() === "" && draft.port.trim() === "";
  const serverOptional = setup?.kind === "netflow" && setup.serverOptional;
  if (!isIPAddress(draft.server.trim()) && !(serverOptional && blank)) return "serverRequired";
  if (setup && setup.interfaces.length === 0 && !setup.vpp) {
    if (setup.kind === "netflow") return "interfaceRequired";
    return setup.vpp === undefined ? "sflowInterfaceRequired" : "sflowNeedsSource";
  }
  if (draft.sourceAddress.trim() !== "" && draft.sourceInterface.trim() !== "") return "sourceExclusive";
  if (!validAddress(draft.sourceAddress)) return "sourceAddressInvalid";
  if (draft.sourceAddress.trim() !== "" && familiesDiffer(draft.sourceAddress, draft.server)) return "sourceFamily";
  const others = faSflow ? [...faSflow.servers, faSflow.agentAddress].filter((value) => value.trim() !== "") : [];
  if (others.some((value) => familiesDiffer(value, draft.server))) return "faSflowFamily";
  return null;
}

/** The configured collector with this address, in whichever spelling it is stored. */
export function configuredCollector(server: string, existing: string[]): string | undefined {
  const address = canonicalAddress(server.trim());
  return existing.find((stored) => canonicalAddress(stored) === address);
}

/** Keys under `flow` in the systemFlowArchive messages. */
export type SflowProblem = "lastSflowInterface" | "sflowNeedsSource" | "sflowNeedsCollector";

/** `system sflow` needs an interface, or VPP sampling where the device has it (`vppNode`, 1.5), and a server (lab). */
export function sflowProblem(draft: { interfaces: string[]; vpp: boolean }, servers: number, vppNode: boolean): SflowProblem | null {
  if (draft.interfaces.length === 0 && !vppNode) return "lastSflowInterface";
  if (draft.interfaces.length === 0 && !draft.vpp) return "sflowNeedsSource";
  if (servers === 0) return "sflowNeedsCollector";
  return null;
}

/** Keys under `flow` in the systemFlowArchive messages. */
export type FaSflowProblem = "faSflowNeedsCollector" | "agentAddressIPv4" | "sourceAddressInvalid" | "faSflowFamily";

/** 1.4 `flow-accounting sflow`: every leaf needs a server, and the agent address is IPv4 as the servers then are (lab). */
export function faSflowProblem(
  draft: { agentAddress: string; samplingRate: string; sourceAddress: string },
  servers: string[],
): FaSflowProblem | null {
  const agent = draft.agentAddress.trim();
  const used = agent !== "" || draft.samplingRate.trim() !== "" || draft.sourceAddress.trim() !== "";
  if (used && servers.length === 0) return "faSflowNeedsCollector";
  if (agent !== "" && !isIPv4Address(agent)) return "agentAddressIPv4";
  if (!validAddress(draft.sourceAddress)) return "sourceAddressInvalid";
  if (agent !== "" && servers.some((server) => familiesDiffer(agent, server))) return "faSflowFamily";
  return null;
}

/** The TCP flags after a tick: the commit refuses a flag matched both ways, so ticking one way clears the other. */
export function toggledTcpFlags(before: string[], next: string[]): string[] {
  const added = next.find((flag) => !before.includes(flag));
  if (!added) return next;
  const opposite = added.startsWith("not ") ? added.slice(4) : `not ${added}`;
  return next.filter((flag) => flag !== opposite);
}

/** Keys under `rule` in the systemConntrack messages. */
export type ConntrackIgnoreProblem = "portNeedsTcpOrUdp" | "tcpFlagsNeedTcp" | "sourceExclusive" | "destinationExclusive";

const holdsText = (value: string | undefined) => (value ?? "").trim() !== "";

/** The `group` leaves that name addresses; a side takes one of them, or an address (lab). */
const ADDRESS_GROUPS = ["address-group", "network-group", "domain-group"];

function addressMatches(address: string, groups: Record<string, string>): number {
  return [address, ...ADDRESS_GROUPS.map((group) => groups[group])].filter(holdsText).length;
}

/**
 * What the commit refuses in an ignore rule (lab): a port or port group without protocol tcp or udp, TCP
 * flags without protocol tcp (the number 6 is no tcp to it), and a side with more than one of an address,
 * an address group, a network group and a domain group.
 */
export function conntrackIgnoreProblem(draft: {
  protocol: string;
  sourceAddress: string;
  sourcePort: string;
  sourceGroups: Record<string, string>;
  destinationAddress: string;
  destinationPort: string;
  destinationGroups: Record<string, string>;
  tcpFlags: string[];
}): ConntrackIgnoreProblem | null {
  if (addressMatches(draft.sourceAddress, draft.sourceGroups) > 1) return "sourceExclusive";
  if (addressMatches(draft.destinationAddress, draft.destinationGroups) > 1) return "destinationExclusive";
  const hasPort = [
    draft.sourcePort, draft.destinationPort, draft.sourceGroups["port-group"], draft.destinationGroups["port-group"],
  ].some(holdsText);
  const protocol = draft.protocol.trim();
  if (hasPort && protocol !== "tcp" && protocol !== "udp") return "portNeedsTcpOrUdp";
  if (draft.tcpFlags.length > 0 && protocol !== "tcp") return "tcpFlagsNeedTcp";
  return null;
}

/**
 * The number a new rule of a family gets inside `bounds`. With every number taken, one past the max
 * (the save check names the range).
 */
export function nextConntrackRuleNumber(
  rules: { ip_version: string; rule_id: string }[],
  family: string,
  bounds: NumberRange,
): string {
  const numbers = rules.filter((rule) => rule.ip_version === family).map((rule) => rule.rule_id);
  return nextRuleNumber(numbers, bounds, bounds.min) || String(bounds.max + 1);
}
