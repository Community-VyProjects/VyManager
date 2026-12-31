import type { Messages } from "next-intl";
import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import type { NumberRange } from "../validators/number-range";
import {
  qosBindingSaveOps,
  qosDeleteBindingOps,
  qosDeleteOps,
  qosDeletePolicyOps,
  qosDeleteTmgOps,
  qosPolicySaveOps,
  qosTmgSaveOps,
  type QoSBindingDraft,
  type QoSPolicyDraft,
  type QoSTmgDraft,
} from "./qos-save-ops";

// ============================================================================
// Config types (mirror routers/qos/qos.py)
// ============================================================================

export interface QoSMatchAddr {
  destination_address: string | null;
  destination_port: string | null;
  source_address: string | null;
  source_port: string | null;
  dscp: string | null;
  max_length: string | null;
  protocol: string | null;
  tcp_ack: boolean;
  tcp_syn: boolean;
}

export interface QoSMatchEther {
  destination: string | null;
  source: string | null;
  protocol: string | null;
}

export interface QoSMatchRule {
  name: string;
  description: string | null;
  interface: string | null;
  mark: string | null;
  vif: string | null;
  ether: QoSMatchEther | null;
  ip: QoSMatchAddr | null;
  ipv6: QoSMatchAddr | null;
}

export interface QoSServiceCurve {
  d: string | null;
  m1: string | null;
  m2: string | null;
}

export interface QoSClass {
  class_id: string;
  description: string | null;
  average_packet: string | null;
  bandwidth: string | null;
  burst: string | null;
  ceiling: string | null;
  codel_quantum: string | null;
  exceed: string | null;
  flows: string | null;
  interval: string | null;
  mark_probability: string | null;
  maximum_threshold: string | null;
  minimum_threshold: string | null;
  mtu: string | null;
  not_exceed: string | null;
  priority: string | null;
  quantum: string | null;
  queue_limit: string | null;
  queue_type: string | null;
  set_dscp: string | null;
  target: string | null;
  linkshare: QoSServiceCurve | null;
  realtime: QoSServiceCurve | null;
  upperlimit: QoSServiceCurve | null;
  match_groups: string[];
  matches: QoSMatchRule[];
}

export interface QoSPrecedence {
  precedence: string;
  average_packet: string | null;
  mark_probability: string | null;
  maximum_threshold: string | null;
  minimum_threshold: string | null;
  queue_limit: string | null;
}

export interface QoSPolicy {
  type: string;
  name: string;
  description: string | null;
  bandwidth: string | null;
  rtt: string | null;
  queue_limit: string | null;
  hash_interval: string | null;
  codel_quantum: string | null;
  flows: string | null;
  interval: string | null;
  target: string | null;
  corruption: string | null;
  delay: string | null;
  duplicate: string | null;
  loss: string | null;
  reordering: string | null;
  burst: string | null;
  latency: string | null;
  /** cake: one mode on 1.5; 1.4 can hold several. */
  flow_isolation_modes: string[];
  flow_isolation_nat: boolean;
  /** cake (1.5): null, "filter" or "aggressive". */
  ack_filter: string | null;
  no_split_gso: boolean;
  classes: QoSClass[];
  default: QoSClass | null;
  precedences: QoSPrecedence[];
}

export interface QoSInterface {
  name: string;
  ingress: string | null;
  egress: string | null;
}

export interface QoSTrafficMatchGroup {
  name: string;
  description: string | null;
  match_groups: string[];
  matches: QoSMatchRule[];
}

export interface QoSConfig {
  /** `qos` exists (a bare node counts). */
  configured: boolean;
  interfaces: QoSInterface[];
  policies: QoSPolicy[];
  traffic_match_groups: QoSTrafficMatchGroup[];
}

/** Leaf name ("/"-joined) -> range of a numeric leaf, or null for a text/enum leaf. */
export type QoSLeafTable = Record<string, NumberRange | null>;

/** Mirrors QoSBatchBuilder.get_capabilities(). */
export interface QoSCapabilities {
  version: string;
  features: {
    traffic_match_group: boolean;
    class_match_group: boolean;
    /** 1.5: `flow-isolation` holds one mode; 1.4: each mode is its own child. */
    cake_flow_isolation_single: boolean;
  };
  values: {
    policy_types: string[];
    ingress_policy_types: string[];
    egress_policy_types: string[];
    flow_isolation_modes: string[];
    queue_types: string[];
    exceed_actions: string[];
    dscp_names: string[];
    ether_protocols: string[];
    ip_protocols: string[];
  };
  leaves: {
    policy: Record<string, QoSLeafTable>;
    policy_flags: Record<string, string[]>;
    class: Record<string, QoSLeafTable>;
    default: Record<string, QoSLeafTable>;
    class_id: Record<string, NumberRange>;
    precedence_id: NumberRange;
    precedence: QoSLeafTable;
    match: QoSLeafTable;
    match_flags: string[];
    tmg_match: QoSLeafTable;
    tmg_match_flags: string[];
  };
  instance_name?: string;
  instance_id?: string;
}

/** A zero-argument op (`delete_qos`) carries no value. */
export interface BatchOperation {
  op: string;
  value?: string;
}

// ----- Live statistics (mirror backend/qos_status.py, from `show qos shaper interface <if> detail` and `show qos cake interface <if>`) -----

export interface QoSClassStats {
  class_name: string;          // "root", "default", or a class id like "10"
  queue_type: string | null;   // htb, fq_codel, sfq, ...
  direction: string | null;    // egress
  bandwidth: number | null;    // configured rate, bits/s
  ceiling: number | null;      // max bandwidth (ceil), bits/s
  bytes: number;
  packets: number;
  drops: number;
  queued: number;
  overlimits: number;
  requeues: number;
  lended: number;
  borrowed: number;
  giants: number;
}

export interface QoSInterfaceStats {
  interface: string;
  policy_name: string | null;
  classes: QoSClassStats[];
}

/** A CAKE tin is named by its key in `qos.cake.tins`. */
export type QoSCakeTinKey = keyof Messages["qos"]["cake"]["tins"];

export interface QoSCakeTin {
  index: number;                   // position in the qdisc's tins
  key: QoSCakeTinKey | null;       // null when the diffserv mode names no tins: the screen numbers it
  threshold_rate: number | null;   // bits/s
  sent_bytes: number;
  sent_packets: number;
  drops: number;
  marks: number;
  backlog_bytes: number;
}

export interface QoSCakeStats {
  interface: string;
  policy_name: string | null;
  bandwidth: number | null;         // configured shaper rate, bits/s (null = unlimited)
  diffserv: string | null;          // diffserv3 / besteffort / ...
  flow_mode: string | null;         // flows / triple-isolate / ...
  capacity_estimate: number | null; // bits/s
  memory_used: number | null;       // bytes
  memory_limit: number | null;      // bytes
  bytes: number;                     // aggregate counters
  packets: number;
  drops: number;
  overlimits: number;
  requeues: number;
  backlog: number;
  tins: QoSCakeTin[];
}

export interface QoSStatsResponse {
  applied: boolean;                  // false when no QoS is applied to any interface
  interfaces: QoSInterfaceStats[];   // shaper policies
  cake: QoSCakeStats[];              // cake policies
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

const NO_CHANGES: VyOSResponse = { success: true };

// ============================================================================
// Service. Every save is a diff of (original, updated) from qos-save-ops.
// ============================================================================

class QoSService {
  async getCapabilities(): Promise<QoSCapabilities> {
    return apiClient.get<QoSCapabilities>("/vyos/qos/capabilities");
  }

  async getConfig(refresh = false): Promise<QoSConfig> {
    return apiClient.get<QoSConfig>("/vyos/qos/config", { refresh: refresh.toString() });
  }

  /** Post one batch (none when empty); a rejected commit throws an `ApiError`. */
  async batchConfigure(operations: BatchOperation[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/qos/batch", { operations });
    return throwIfFailed(result);
  }

  /** `original` is null for a new policy. */
  async savePolicy(original: QoSPolicy | null, updated: QoSPolicyDraft, caps: QoSCapabilities): Promise<VyOSResponse> {
    return this.batchConfigure(qosPolicySaveOps(original, updated, caps));
  }

  /** Deletes the policy and, in the same commit, the bindings that name it. */
  async deletePolicy(policy: Pick<QoSPolicy, "type" | "name">, interfaces: QoSInterface[]): Promise<VyOSResponse> {
    return this.batchConfigure(qosDeletePolicyOps(policy, interfaces));
  }

  /** `original` is null for a new binding. */
  async saveBinding(original: QoSInterface | null, updated: QoSBindingDraft): Promise<VyOSResponse> {
    return this.batchConfigure(qosBindingSaveOps(original, updated));
  }

  async deleteBinding(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(qosDeleteBindingOps(name));
  }

  /** `original` is null for a new traffic-match-group. */
  async saveTmg(
    original: QoSTrafficMatchGroup | null,
    updated: QoSTmgDraft,
    caps: QoSCapabilities,
  ): Promise<VyOSResponse> {
    return this.batchConfigure(qosTmgSaveOps(original, updated, caps));
  }

  async deleteTmg(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(qosDeleteTmgOps(name));
  }

  /** `delete qos`, bare node included. */
  async deleteQos(): Promise<VyOSResponse> {
    return this.batchConfigure(qosDeleteOps());
  }
}

export const qosService = new QoSService();
