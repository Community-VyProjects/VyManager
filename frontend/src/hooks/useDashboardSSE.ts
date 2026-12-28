"use client";

import { useEffect, useRef, useState } from "react";
import { InterfaceCounter } from "@/lib/api/show";
import { QoSStatsResponse } from "@/lib/api/qos";
import { OpenVpnStatus } from "@/lib/api/openvpn";
import { IPSecStatus } from "@/lib/api/ipsec";
import { PPPoESessionsResponse } from "@/lib/api/pppoe-server";
import { HardwareSensorsResponse } from "@/lib/api/show";

// ============================================================================
// Types
// ============================================================================

export type SSEStatus = "disconnected" | "connecting" | "connected" | "error";

/** A payload drawn over time: `receivedAt` (ms) is the time of the sample. */
export type Sampled<T> = T & { receivedAt: number };

export interface InterfaceCountersData {
  interfaces: InterfaceCounter[];
  total: number;
}

export interface SystemMemoryData {
  total: string | null;
  free: string | null;
  used: string | null;
}

export interface SystemVersionData {
  version?: string | null;
  release_train?: string | null;
  release_flavor?: string | null;
  built_by?: string | null;
  built_on?: string | null;
  build_uuid?: string | null;
  build_commit_id?: string | null;
  architecture?: string | null;
  boot_via?: string | null;
  system_type?: string | null;
  secure_boot?: string | null;
  hardware_vendor?: string | null;
  hardware_model?: string | null;
  hardware_s_n?: string | null;
  [key: string]: string | null | undefined;
}

export interface DiskPartition {
  filesystem: string;
  size: string;
  used: string;
  available: string;
  use_percent: string;
  mounted_on?: string;
}

export interface LoadData {
  uptime: string | null;
  load_1min: number | null;
  load_5min: number | null;
  load_15min: number | null;
}

export interface SystemInfoData {
  memory: SystemMemoryData;
  version: SystemVersionData;
  disk: DiskPartition[];
  load: LoadData | null;
}

export interface WireGuardPeerData {
  name: string;
  public_key: string | null;
  allowed_ips: string[];
  endpoint: string | null;
  latest_handshake: string | null;
  latest_handshake_seconds: number | null;
  transfer_rx: string | null;
  transfer_tx: string | null;
  status: "connected" | "idle" | "never";
}

export interface WireGuardInterfaceData {
  name: string;
  description: string | null;
  addresses: string[];
  port: string | null;
  disabled: boolean;
  peers: WireGuardPeerData[];
}

export interface WireGuardPeersData {
  interfaces: WireGuardInterfaceData[];
  total: number;
}

export interface VrrpGroupData {
  name: string;
  interface: string | null;
  vrid: number | null;
  state: string | null;          // "MASTER" | "BACKUP" | "FAULT"
  priority: number | null;
  last_transition: string | null;
}

export interface VrrpStatusData {
  groups: VrrpGroupData[];
  total: number;
}

export interface BgpPeerData {
  neighbor: string;
  remote_as: number | null;
  state: string | null;          // "Established" | "Active" | "Connect" | "Idle" | ...
  established: boolean;
  uptime: string | null;
  msg_rcvd: number | null;
  msg_sent: number | null;
  pfx_rcd: number | null;
  pfx_snt: number | null;
}

export interface BgpAddressFamilyData {
  afi: string;                   // raw key, e.g. "ipv4_unicast"
  label: string;                 // display label, e.g. "IPv4 Unicast"
  router_id: string | null;
  local_as: number | null;
  vrf_name: string | null;
  rib_count: number | null;
  peers: BgpPeerData[];
}

export interface BgpStatusData {
  address_families: BgpAddressFamilyData[];
  total_peers: number;
  established_peers: number;
}

export interface TransceiverMeasurementData {
  value?: string | null;
  low_alarm?: string | null;
  low_warning?: string | null;
  high_warning?: string | null;
  high_alarm?: string | null;
}

export interface TransceiverPortData {
  interface: string;
  present: boolean;
  unsupported?: boolean;
  read_error?: boolean;
  transceiver?: string | null;
  vendor?: string | null;
  part_number?: string | null;
  serial_number?: string | null;
  measurements: Record<string, TransceiverMeasurementData>;
  alarms: string[];
  warnings: string[];
}

export interface TransceiverHealthData {
  interfaces: TransceiverPortData[];
  total: number;
}

export interface FirewallHit {
  family: string;
  chain: string;
  custom: boolean;
  rule: string;
  action: string;
  packets: number;
  bytes: number;
}

export interface FirewallHitsData {
  hits: FirewallHit[];
  total: number;
}

export interface DashboardSSEData {
  interfaceCounters: Sampled<InterfaceCountersData> | null;
  systemInfo: SystemInfoData | null;
  wireguardPeers: WireGuardPeersData | null;
  qosStats: Sampled<QoSStatsResponse> | null;
  openvpnStatus: OpenVpnStatus | null;
  vrrpStatus: VrrpStatusData | null;
  bgpStatus: BgpStatusData | null;
  ipsecStatus: IPSecStatus | null;
  pppoeSessions: Sampled<PPPoESessionsResponse> | null;
  hardwareSensors: HardwareSensorsResponse | null;
  transceiverHealth: TransceiverHealthData | null;
  firewallHits: FirewallHitsData | null;
}

/** The event names of the stream; an `error` event names the one it is about. */
export type DashboardChannel =
  | "interface-counters"
  | "system-info"
  | "wireguard-peers"
  | "qos-stats"
  | "openvpn-status"
  | "vrrp-status"
  | "bgp-status"
  | "ipsec-status"
  | "pppoe-sessions"
  | "hardware-sensors"
  | "transceiver-health"
  | "firewall-statistics";

export interface DashboardSSEState {
  status: SSEStatus;
  data: DashboardSSEData;
  /** The router's text per channel whose last read failed ("" when it gave none); cleared by its next payload. */
  channelErrors: Partial<Record<DashboardChannel, string>>;
  /** Error events received per channel; a repeat of the same message still advances it. */
  channelErrorSeq: Partial<Record<DashboardChannel, number>>;
}

// ============================================================================
// Hook
// ============================================================================

export function useDashboardSSE(options?: {
  interests?: string[];
  enabled?: boolean;
}): DashboardSSEState {
  const interests = options?.interests ?? [];
  const enabled = options?.enabled ?? true;
  const interestsKey = interests.join(",");
  const [status, setStatus] = useState<SSEStatus>("disconnected");
  const [data, setData] = useState<DashboardSSEData>({
    interfaceCounters: null,
    systemInfo: null,
    wireguardPeers: null,
    qosStats: null,
    openvpnStatus: null,
    vrrpStatus: null,
    bgpStatus: null,
    ipsecStatus: null,
    pppoeSessions: null,
    hardwareSensors: null,
    transceiverHealth: null,
    firewallHits: null,
  });
  const [channelErrors, setChannelErrors] = useState<DashboardSSEState["channelErrors"]>({});
  const [channelErrorSeq, setChannelErrorSeq] = useState<DashboardSSEState["channelErrorSeq"]>({});
  const esRef = useRef<EventSource | null>(null);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    setStatus("connecting");

    const params = new URLSearchParams();
    for (const name of interests) {
      params.append("interest", name);
    }
    const qs = params.toString();
    const es = new EventSource(qs ? `/api/vyos/show/stream?${qs}` : "/api/vyos/show/stream");
    esRef.current = es;

    // A newer payload on a channel resolves that channel's last error, so a
    // repeat of the same error text is reported again instead of being lost.
    const clearChannelError = (channel: DashboardChannel) => {
      setChannelErrors((prev) => {
        if (!(channel in prev)) return prev;
        const next = { ...prev };
        delete next[channel];
        return next;
      });
    };

    es.addEventListener("connected", () => {
      setStatus("connected");
      setChannelErrors({});
    });

    es.addEventListener("interface-counters", (event: MessageEvent) => {
      try {
        const payload = { ...(JSON.parse(event.data) as InterfaceCountersData), receivedAt: Date.now() };
        setData((prev) => ({ ...prev, interfaceCounters: payload }));
        clearChannelError("interface-counters");
      } catch {
        // Ignore malformed payloads
      }
    });

    es.addEventListener("system-info", (event: MessageEvent) => {
      try {
        const payload = JSON.parse(event.data) as SystemInfoData;
        setData((prev) => ({ ...prev, systemInfo: payload }));
        clearChannelError("system-info");
      } catch {
        // Ignore malformed payloads
      }
    });

    es.addEventListener("wireguard-peers", (event: MessageEvent) => {
      try {
        const payload = JSON.parse(event.data) as WireGuardPeersData;
        setData((prev) => ({ ...prev, wireguardPeers: payload }));
        clearChannelError("wireguard-peers");
      } catch {
        // Ignore malformed payloads
      }
    });

    es.addEventListener("qos-stats", (event: MessageEvent) => {
      try {
        const payload = { ...(JSON.parse(event.data) as QoSStatsResponse), receivedAt: Date.now() };
        setData((prev) => ({ ...prev, qosStats: payload }));
        clearChannelError("qos-stats");
      } catch {
        // Ignore malformed payloads
      }
    });

    es.addEventListener("openvpn-status", (event: MessageEvent) => {
      try {
        const payload = JSON.parse(event.data) as OpenVpnStatus;
        setData((prev) => ({ ...prev, openvpnStatus: payload }));
        clearChannelError("openvpn-status");
      } catch {
        // Ignore malformed payloads
      }
    });

    es.addEventListener("vrrp-status", (event: MessageEvent) => {
      try {
        const payload = JSON.parse(event.data) as VrrpStatusData;
        setData((prev) => ({ ...prev, vrrpStatus: payload }));
        clearChannelError("vrrp-status");
      } catch {
        // Ignore malformed payloads
      }
    });

    es.addEventListener("bgp-status", (event: MessageEvent) => {
      try {
        const payload = JSON.parse(event.data) as BgpStatusData;
        setData((prev) => ({ ...prev, bgpStatus: payload }));
        clearChannelError("bgp-status");
      } catch {
        // Ignore malformed payloads
      }
    });

    es.addEventListener("ipsec-status", (event: MessageEvent) => {
      try {
        const payload = JSON.parse(event.data) as IPSecStatus;
        setData((prev) => ({ ...prev, ipsecStatus: payload }));
        clearChannelError("ipsec-status");
      } catch {
        // Ignore malformed payloads
      }
    });

    es.addEventListener("pppoe-sessions", (event: MessageEvent) => {
      try {
        const payload = { ...(JSON.parse(event.data) as PPPoESessionsResponse), receivedAt: Date.now() };
        setData((prev) => ({ ...prev, pppoeSessions: payload }));
        clearChannelError("pppoe-sessions");
      } catch {
        // Ignore malformed payloads
      }
    });

    es.addEventListener("hardware-sensors", (event: MessageEvent) => {
      try {
        const payload = JSON.parse(event.data) as HardwareSensorsResponse;
        setData((prev) => ({ ...prev, hardwareSensors: payload }));
        clearChannelError("hardware-sensors");
      } catch {
        // Ignore malformed payloads
      }
    });

    es.addEventListener("transceiver-health", (event: MessageEvent) => {
      try {
        const payload = JSON.parse(event.data) as TransceiverHealthData;
        setData((prev) => ({ ...prev, transceiverHealth: payload }));
        clearChannelError("transceiver-health");
      } catch {
        // Ignore malformed payloads
      }
    });

    es.addEventListener("firewall-statistics", (event: MessageEvent) => {
      try {
        const payload = JSON.parse(event.data) as FirewallHitsData;
        setData((prev) => ({ ...prev, firewallHits: payload }));
        clearChannelError("firewall-statistics");
      } catch {
        // Ignore malformed payloads
      }
    });

    // The backend's `error` events and the browser's own connection errors share this name.
    es.addEventListener("error", (event: Event) => {
      if (!("data" in event)) {
        // EventSource auto-reconnects; update status to show it's recovering
        setStatus("error");
        return;
      }
      try {
        const payload = JSON.parse(event.data as string) as { channel: DashboardChannel; message: string };
        setChannelErrors((prev) => ({ ...prev, [payload.channel]: payload.message }));
        setChannelErrorSeq((prev) => ({ ...prev, [payload.channel]: (prev[payload.channel] ?? 0) + 1 }));
      } catch {
        // Ignore malformed payloads
      }
    });

    return () => {
      es.close();
      esRef.current = null;
      setStatus("disconnected");
    };
    // interests is represented by interestsKey so a new array identity does not reconnect.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- interestsKey is the stable serialization of interests
  }, [enabled, interestsKey]);

  return { status, data, channelErrors, channelErrorSeq };
}
