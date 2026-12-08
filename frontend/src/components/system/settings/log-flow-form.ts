/**
 * Save checks of the syslog, conntrack, flow accounting and sFlow forms. Numeric bounds come from
 * the capabilities `ranges`; a blank field means "unset".
 */

import { inRange, type NumberBounds } from "./settings-ranges";

/** A tag name (host, file, user, collector): not blank, no whitespace. */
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

/** NetFlow `engine-id`: a number in `whole`, or `<a>:<b>` with each part in `part`; no leading zero (lab regex). */
export function validEngineId(text: string, bounds: { whole: NumberBounds; part: NumberBounds }): boolean {
  const value = text.trim();
  if (value === "") return true;
  const number = "(0|[1-9][0-9]*)";
  const pair = new RegExp(`^${number}:${number}$`).exec(value);
  if (pair) return inRange(pair[1], bounds.part) && inRange(pair[2], bounds.part);
  return new RegExp(`^${number}$`).test(value) && inRange(value, bounds.whole);
}

/** Keys under `flow` in the systemFlowArchive messages. */
export type CollectorProblem = "serverRequired" | "interfaceRequired" | "sflowInterfaceRequired" | "sourceExclusive";

/**
 * A collector dialog. Setting up (`setup`) takes the interfaces with the first collector: it needs an
 * interface, and a server unless the tree can live without one (`serverOptional`, only for 1.4 NetFlow:
 * a blank server and port set up the interfaces alone; `system sflow` always needs a server). A 1.5
 * NetFlow server takes source-address or source-interface, not both (lab: "cannot have both").
 */
export function collectorProblem(
  draft: { server: string; port: string; sourceAddress: string; sourceInterface: string },
  setup: { kind: "netflow" | "sflow"; interfaces: string[]; serverOptional: boolean } | null,
): CollectorProblem | null {
  const blank = draft.server.trim() === "" && draft.port.trim() === "";
  const serverOptional = setup?.kind === "netflow" && setup.serverOptional;
  if (!validName(draft.server) && !(serverOptional && blank)) return "serverRequired";
  if (setup && setup.interfaces.length === 0) return setup.kind === "sflow" ? "sflowInterfaceRequired" : "interfaceRequired";
  if (draft.sourceAddress.trim() !== "" && draft.sourceInterface.trim() !== "") return "sourceExclusive";
  return null;
}

/** Keys under `flow` in the systemFlowArchive messages. */
export type SflowProblem = "lastSflowInterface" | "sflowNeedsCollector";

/** `system sflow` needs an interface and a server while it is configured (lab, both versions). */
export function sflowProblem(draft: { interfaces: string[] }, servers: number): SflowProblem | null {
  if (draft.interfaces.length === 0) return "lastSflowInterface";
  if (servers === 0) return "sflowNeedsCollector";
  return null;
}

/** Keys under `flow` in the systemFlowArchive messages. */
export type FaSflowProblem = "faSflowNeedsCollector";

/** 1.4 `flow-accounting sflow`: agent-address and sampling-rate need a server (lab). */
export function faSflowProblem(draft: { agentAddress: string; samplingRate: string }, servers: number): FaSflowProblem | null {
  const used = draft.agentAddress.trim() !== "" || draft.samplingRate.trim() !== "";
  return used && servers === 0 ? "faSflowNeedsCollector" : null;
}

/** Keys under `rule` in the systemConntrack messages. */
export type ConntrackIgnoreProblem = "portNeedsTcpOrUdp";

/** An ignore rule with a source or destination port needs protocol tcp or udp (lab: "Port requires tcp or udp"). */
export function conntrackIgnoreProblem(draft: {
  protocol: string;
  sourcePort: string;
  destinationPort: string;
}): ConntrackIgnoreProblem | null {
  const hasPort = draft.sourcePort.trim() !== "" || draft.destinationPort.trim() !== "";
  const protocol = draft.protocol.trim();
  if (hasPort && protocol !== "tcp" && protocol !== "udp") return "portNeedsTcpOrUdp";
  return null;
}

/**
 * Next free rule number of a family inside `bounds`: one past the highest, or the lowest free number
 * when that runs past the max. Past the max with no gap, one past the highest (the save check names the range).
 */
export function nextRuleNumber(
  rules: { ip_version: string; rule_id: number }[],
  family: string,
  bounds: NumberBounds,
): number {
  const numbers = new Set(rules.filter((rule) => rule.ip_version === family).map((rule) => rule.rule_id));
  const next = numbers.size === 0 ? bounds.min : Math.max(bounds.min, ...numbers) + 1;
  if (next <= bounds.max) return next;
  for (let candidate = bounds.min; candidate <= bounds.max; candidate++) {
    if (!numbers.has(candidate)) return candidate;
  }
  return next;
}
