import type { QoSCapabilities, QoSLeafTable } from "@/lib/api/qos";
import type { NumberRange } from "@/lib/validators/number-range";
import { qosNameList, qosValueList } from "@/lib/api/qos-save-ops";

/**
 * Message key of each leaf, ip/ipv6 match leaves by their suffix. `description`
 * and `sourceAddress` are read from `common`; every other key is under
 * `qos.fields`. The order is the display order.
 */
const QOS_LEAF_LABELS = {
  description: "description",
  bandwidth: "bandwidth",
  ceiling: "ceiling",
  burst: "burst",
  rtt: "rtt",
  latency: "latency",
  priority: "priority",
  quantum: "quantum",
  mtu: "mtu",
  exceed: "exceed",
  "not-exceed": "notExceed",
  "queue-type": "queueType",
  "queue-limit": "queueLimit",
  "hash-interval": "hashInterval",
  "codel-quantum": "codelQuantum",
  flows: "flows",
  interval: "interval",
  target: "target",
  "set-dscp": "setDscp",
  "average-packet": "averagePacket",
  "mark-probability": "markProbability",
  "minimum-threshold": "minimumThreshold",
  "maximum-threshold": "maximumThreshold",
  delay: "delay",
  loss: "loss",
  corruption: "corruption",
  duplicate: "duplicate",
  reordering: "reordering",
  "linkshare/m1": "linkshareM1",
  "linkshare/d": "linkshareD",
  "linkshare/m2": "linkshareM2",
  "realtime/m1": "realtimeM1",
  "realtime/d": "realtimeD",
  "realtime/m2": "realtimeM2",
  "upperlimit/m1": "upperlimitM1",
  "upperlimit/d": "upperlimitD",
  "upperlimit/m2": "upperlimitM2",
  interface: "interface",
  mark: "mark",
  vif: "vif",
  "ether/source": "etherSource",
  "ether/destination": "etherDestination",
  "ether/protocol": "protocol",
  "source/address": "sourceAddress",
  "source/port": "sourcePort",
  "destination/address": "destinationAddress",
  "destination/port": "destinationPort",
  protocol: "protocol",
  dscp: "dscp",
  "max-length": "maxLength",
  "tcp/ack": "tcpAck",
  "tcp/syn": "tcpSyn",
  "ack-filter": "ackFilter",
  "no-split-gso": "noSplitGso",
} as const;

export type QoSLeafLabelKey = (typeof QOS_LEAF_LABELS)[keyof typeof QOS_LEAF_LABELS];

const LEAF_ORDER = Object.keys(QOS_LEAF_LABELS);

/** `ip/` or `ipv6/` before a match leaf; the rest of the path names the label. */
const ADDRESS_FAMILY = /^ip(v6)?\//;

/** The label key of a leaf, or null for a leaf this screen has no label for (shown by its CLI name). */
export function qosLeafLabelKey(leaf: string): QoSLeafLabelKey | null {
  const labels: Record<string, QoSLeafLabelKey> = QOS_LEAF_LABELS;
  if (labels[leaf]) return labels[leaf];
  const suffix = leaf.replace(ADDRESS_FAMILY, "");
  return labels[suffix] ?? null;
}

function orderOf(leaf: string): number {
  const index = LEAF_ORDER.indexOf(leaf.replace(ADDRESS_FAMILY, ""));
  return index === -1 ? LEAF_ORDER.length : index;
}

/** The table's leaves in display order (leaves this screen does not know go last). */
export function qosOrderedLeaves(table: QoSLeafTable, keep: (leaf: string) => boolean = () => true): string[] {
  return Object.keys(table)
    .filter(keep)
    .sort((a, b) => orderOf(a) - orderOf(b));
}

export type QoSFieldKind = "text" | "number" | "nameOrNumber" | "select" | "interface";

export function qosFieldKind(leaf: string, range: NumberRange | null, caps: QoSCapabilities): QoSFieldKind {
  if (leaf === "interface") return "interface";
  if (qosValueList(leaf, caps)) return "select";
  if (qosNameList(leaf, caps)) return "nameOrNumber";
  return range ? "number" : "text";
}

/** Match sections in display order; a leaf's section is its first path part. */
export const QOS_MATCH_SECTIONS = ["general", "ether", "ip", "ipv6"] as const;
export type QoSMatchSection = (typeof QOS_MATCH_SECTIONS)[number];

export function qosMatchSection(leaf: string): QoSMatchSection {
  const head = leaf.split("/")[0];
  return head === "ether" || head === "ip" || head === "ipv6" ? head : "general";
}

/** Message key (under `qos.types`) of each policy type. */
const QOS_TYPE_LABELS = {
  cake: "cake",
  "drop-tail": "dropTail",
  "fair-queue": "fairQueue",
  "fq-codel": "fqCodel",
  limiter: "limiter",
  "network-emulator": "networkEmulator",
  "priority-queue": "priorityQueue",
  "random-detect": "randomDetect",
  "rate-control": "rateControl",
  "round-robin": "roundRobin",
  shaper: "shaper",
  "shaper-hfsc": "shaperHfsc",
} as const;

export type QoSTypeLabelKey = (typeof QOS_TYPE_LABELS)[keyof typeof QOS_TYPE_LABELS];

export function qosTypeLabelKey(type: string): QoSTypeLabelKey | null {
  const labels: Record<string, QoSTypeLabelKey> = QOS_TYPE_LABELS;
  return labels[type] ?? null;
}
