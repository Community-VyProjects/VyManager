/** Tabs, sections and controls of the ipv4/ipv6 rule form: which leaf sits where, and how it is edited. */

import type { FirewallCapabilitiesResponse, RuleNodes } from "@/lib/api/firewall-family";
import { MULTI_LEAVES, withNode, type RuleSide } from "@/lib/api/firewall-rule-save-ops";
import { withPendingValue } from "@/lib/multi-value-pending";
import { splitNegation } from "@/lib/validators/firewall-values";

export const RULE_TABS = ["basic", "source", "destination", "matching", "protocol", "limits", "actions"] as const;
export type RuleTab = (typeof RULE_TABS)[number];

/** A leaf below `source` or `destination`, without the side. */
const SIDE_NODES = [
  "address",
  "address-mask",
  "fqdn",
  "mac-address",
  "mac-address-mask",
  "port",
  "group port-group",
  "group address-group",
  "group network-group",
  "group domain-group",
  "group mac-group",
  "group remote-group",
  "group dynamic-address-group",
  "geoip country-code",
  "geoip asn",
  "geoip inverse-match",
] as const;

/** Leaves of each tab in display order; `source` and `destination` hold the same ones. */
const TAB_NODES: Record<Exclude<RuleTab, RuleSide>, readonly string[]> = {
  basic: [
    "action",
    "jump-target",
    "offload-target",
    "queue",
    "queue-options",
    "synproxy tcp mss",
    "synproxy tcp window-scale",
    "protocol",
    "description",
    "disable",
    "last-used",
    "log",
    "log-options level",
    "log-options group",
    "log-options queue-threshold",
    "log-options snapshot-length",
  ],
  matching: [
    "state",
    "inbound-interface name",
    "inbound-interface group",
    "outbound-interface name",
    "outbound-interface group",
    "connection-status nat",
    "conntrack-helper",
    "connection-mark",
    "mark",
    "packet-type",
    "packet-length",
    "packet-length-exclude",
    "dscp",
    "dscp-exclude",
    "ttl eq",
    "ttl gt",
    "ttl lt",
    "hop-limit eq",
    "hop-limit gt",
    "hop-limit lt",
    "fragment match-frag",
    "fragment match-non-frag",
    "ipsec match-ipsec",
    "ipsec match-none",
    "ipsec match-ipsec-in",
    "ipsec match-none-in",
    "ipsec match-ipsec-out",
    "ipsec match-none-out",
    "fib lookup",
    "fib match route-type",
  ],
  protocol: [
    "tcp flags",
    "tcp mss",
    "icmp type-name",
    "icmp type",
    "icmp code",
    "icmpv6 type-name",
    "icmpv6 type",
    "icmpv6 code",
    "gre version",
    "gre inner-proto",
    "gre key",
    "gre flags checksum",
    "gre flags checksum unset",
    "gre flags key",
    "gre flags key unset",
    "gre flags sequence",
    "gre flags sequence unset",
  ],
  limits: [
    "limit rate",
    "limit burst",
    "recent count",
    "recent time",
    "time startdate",
    "time stopdate",
    "time starttime",
    "time stoptime",
    "time weekdays",
  ],
  actions: [
    "set dscp",
    "set mark",
    "set connection-mark",
    "set tcp-mss",
    "set ttl",
    "set hop-limit",
    "add-address-to-group source-address address-group",
    "add-address-to-group source-address timeout",
    "add-address-to-group destination-address address-group",
    "add-address-to-group destination-address timeout",
  ],
};

export function tabNodes(tab: RuleTab): readonly string[] {
  return tab === "source" || tab === "destination" ? SIDE_NODES.map((node) => `${tab} ${node}`) : TAB_NODES[tab];
}

/** Tab holding a leaf's control, so a save check can show it. */
export function tabOfNode(node: string): RuleTab {
  return RULE_TABS.find((tab) => tabNodes(tab).includes(node)) ?? "basic";
}

/** Leaves shown only while their action (or logging) is chosen. */
const SHOWN_WITH: readonly [RegExp, (draft: RuleNodes) => boolean][] = [
  [/^jump-target$/, (draft) => draft.action?.[0] === "jump"],
  [/^offload-target$/, (draft) => draft.action?.[0] === "offload"],
  [/^queue(-options)?$/, (draft) => draft.action?.[0] === "queue"],
  [/^synproxy /, (draft) => draft.action?.[0] === "synproxy"],
  [/^log-options /, (draft) => "log" in draft],
];

export function shownNodes(tab: RuleTab, draft: RuleNodes, offered: readonly string[]): string[] {
  return tabNodes(tab).filter(
    (node) => offered.includes(node) && SHOWN_WITH.every(([pattern, shown]) => !pattern.test(node) || shown(draft)),
  );
}

type NodeControl =
  | "flag"
  | "pick"
  | "checks"
  | "countries"
  | "chips"
  | "number"
  | "text"
  | "tcpFlags"
  | "weekdays"
  | "rate"
  | "interface";

const FLAG_LEAF = /^(disable|log|last-used|fragment .+|ipsec .+|gre flags .+|(source|destination) geoip inverse-match)$/;
const NAME_LEAF = /( group [\w-]+-group|-interface group|address-to-group .+ address-group|^jump-target|^offload-target)$/;

export function controlOf(node: string, caps: FirewallCapabilitiesResponse): NodeControl {
  if (node === "tcp flags") return "tcpFlags";
  if (node === "time weekdays") return "weekdays";
  if (node === "limit rate") return "rate";
  if (/-interface name$/.test(node)) return "interface";
  if (FLAG_LEAF.test(node)) return "flag";
  if (/ geoip country-code$/.test(node)) return "countries";
  if (node === "state" || (MULTI_LEAVES.has(node) && node in caps.values)) return "checks";
  if (MULTI_LEAVES.has(node)) return "chips";
  if (node === "action" || node === "protocol" || node in caps.values || NAME_LEAF.test(node)) return "pick";
  return node in caps.ranges ? "number" : "text";
}

/** Leaves whose value takes a leading `!`, shown as an Invert checkbox. */
export function takesNegation(node: string): boolean {
  return (
    /^(source|destination) (address|mac-address|port|group [\w-]+)$/.test(node) ||
    /-interface (name|group)$/.test(node) ||
    ["protocol", "mark", "fib match route-type"].includes(node)
  );
}

/** `value` with or without its leading `!`; an empty value stays empty. */
export function withNegation(value: string, negated: boolean): string {
  const plain = splitNegation(value).value;
  return negated ? `!${plain}` : plain;
}

/** The draft with the text still in its chip boxes. */
export function withPendingChips(draft: RuleNodes, pending: Record<string, string>): RuleNodes {
  let next = draft;
  for (const [node, typed] of Object.entries(pending)) {
    if (typed.trim()) next = withNode(next, node, withPendingValue(next[node] ?? [], typed));
  }
  return next;
}
