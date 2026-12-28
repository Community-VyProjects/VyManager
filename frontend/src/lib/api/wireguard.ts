import { apiClient } from "./client";
import type { ApiError } from "@/lib/types/api";
import { throwIfFailed } from "@/lib/api-error";
import {
  interfaceCreateBatch,
  interfaceDeleteBatch,
  interfaceUpdateBatch,
  peerCreateBatch,
  peerDeleteBatch,
  peerUpdateBatch,
  type InterfaceForm,
  type PeerForm,
  type WireGuardBatch,
} from "./wireguard-save-ops";
import type { NumberRange } from "@/lib/validators/number-range";

// ============================================================================
// TypeScript Interfaces
// ============================================================================

export interface WireGuardPeer {
  name: string;
  public_key?: string | null;
  preshared_key?: string | null; // Will be "***" if set
  allowed_ips: string[];
  address?: string | null; // Endpoint IP address
  port?: string | null; // Endpoint port
  persistent_keepalive?: string | null;
  description?: string | null;
  disabled?: boolean;
  host_name?: string | null; // Endpoint hostname (alternative to address)
}

/** `ip` options; `ip adjust-mss` is `mss_clamping` on the interface. */
export interface WireGuardIpOptions {
  arp_cache_timeout?: string | null;
  disable_arp_filter: boolean;
  disable_forwarding: boolean;
  enable_arp_accept: boolean;
  enable_arp_announce: boolean;
  enable_arp_ignore: boolean;
  enable_directed_broadcast: boolean;
  enable_proxy_arp: boolean;
  proxy_arp_pvlan: boolean;
  source_validation?: string | null;
}

export interface WireGuardIpv6Options {
  accept_dad?: string | null;
  address: {
    autoconf: boolean;
    eui64: string[];
    no_default_link_local: boolean;
  };
  adjust_mss?: string | null;
  base_reachable_time?: string | null;
  disable_forwarding: boolean;
  dup_addr_detect_transmits?: string | null;
  source_validation?: string | null;
}

export interface WireGuardInterface {
  name: string;
  description?: string | null;
  addresses: string[];
  port?: string | null;
  private_key?: string | null; // Will be "***" if set
  mtu?: string | null;
  fwmark?: string | null;
  per_client_thread: boolean;
  mss_clamping?: string | null;
  max_dns_retry?: string | null; // 1.5 only
  disabled?: boolean;
  vrf?: string | null;
  redirect?: string | null;
  mirror: { ingress?: string | null; egress?: string | null };
  /** True when a `mirror` node exists, even a bare one left by leaf deletes. */
  mirror_configured: boolean;
  ip: WireGuardIpOptions;
  ipv6: WireGuardIpv6Options;
  peers: WireGuardPeer[];
  peer_count: number;
}

export interface WireGuardConfigResponse {
  interfaces: WireGuardInterface[];
  total: number;
}

export interface WireGuardFeature {
  supported: boolean;
  description: string;
}

export interface WireGuardCapabilities {
  version: string;
  features: {
    peer_host_name: WireGuardFeature;
    max_dns_retry: WireGuardFeature;
    peer_required_on_create: WireGuardFeature;
    /** `address` takes an IPv6 network address (all-zero host bits below /127): 1.5 yes, 1.4 no. */
    address_ipv6_network: WireGuardFeature;
  };
  values: {
    /** `ip`/`ipv6 source-validation` values. */
    source_validation: string[];
    /** `ipv6 accept-dad` values. */
    accept_dad: string[];
    /** `ip`/`ipv6 adjust-mss` keywords beside a number. */
    adjust_mss_keywords: string[];
  };
  ranges: {
    port: NumberRange;
    mtu: NumberRange;
    fwmark: NumberRange;
    /** `ip`/`ipv6 adjust-mss`. */
    adjust_mss: NumberRange;
    arp_cache_timeout: NumberRange;
    base_reachable_time: NumberRange;
    dup_addr_detect_transmits: NumberRange;
    peer_port: NumberRange;
    persistent_keepalive: NumberRange;
    /** 1.5 only. */
    max_dns_retry?: NumberRange;
  };
  limits: {
    description_max: number;
    peer_name_max: number;
    key_bytes: number;
  };
}

export interface VyOSResponse {
  success: boolean;
  data?: Record<string, unknown> | null;
  error?: string | null;
}

export interface WireGuardBatchOperation {
  op: string;
  value?: string;
}

export interface PeerBatchGroup {
  peer: string;
  operations: WireGuardBatchOperation[];
}

export interface KeypairResult {
  private_key: string;
  public_key: string;
}

export interface PSKResult {
  preshared_key: string;
}

export interface PeerStatus {
  public_key: string;
  latest_handshake: string | null;
  latest_handshake_seconds: number | null;
  transfer_rx: string | null;
  transfer_tx: string | null;
  endpoint: string | null;
}

export interface InterfaceStatusResponse {
  interface: string;
  peers: Record<string, PeerStatus>;
}

// Connection status based on handshake time
export type ConnectionStatus = "connected" | "idle" | "never";

// Helper to determine connection status from handshake seconds
export function getConnectionStatus(handshakeSeconds: number | null): ConnectionStatus {
  if (handshakeSeconds === null) {
    return "never";
  }
  // Connected if handshake within last 3 minutes (180 seconds)
  if (handshakeSeconds <= 180) {
    return "connected";
  }
  return "idle";
}

type Caps = WireGuardCapabilities | null;

const NO_CHANGES: VyOSResponse = { success: true };

// ============================================================================
// API Service
// ============================================================================

class WireGuardService {
  /**
   * Get WireGuard capabilities based on VyOS version
   */
  async getCapabilities(): Promise<WireGuardCapabilities> {
    return apiClient.get<WireGuardCapabilities>("/vyos/vpn/wireguard/capabilities");
  }

  /**
   * Get all WireGuard configurations
   */
  async getConfig(refresh: boolean = false): Promise<WireGuardConfigResponse> {
    return apiClient.get<WireGuardConfigResponse>("/vyos/vpn/wireguard/config", {
      refresh: refresh.toString(),
    });
  }

  /**
   * Refresh the cached configuration
   */
  async refreshConfig(): Promise<VyOSResponse> {
    return apiClient.post("/vyos/config/refresh");
  }

  /**
   * Commit interface ops and per-peer ops in one batch; a rejected commit
   * throws `rejectedCommit` (the device's text, which `caughtMessage` shows).
   * A batch with no ops has nothing to send, so no POST is made (the backend
   * refuses an empty batch).
   */
  async batchConfigure(
    interfaceName: string,
    operations: WireGuardBatchOperation[],
    peers: PeerBatchGroup[] = []
  ): Promise<VyOSResponse> {
    const groups = peers.filter((group) => group.operations.length > 0);
    if (operations.length === 0 && groups.length === 0) return NO_CHANGES;
    const result = throwIfFailed(
      await apiClient.post<VyOSResponse>("/vyos/vpn/wireguard/batch", {
        interface: interfaceName,
        operations,
        peers: groups,
      })
    );
    // The commit result stands when the cache refresh fails.
    await this.refreshConfig().catch(() => undefined);
    return result;
  }

  private send(batch: WireGuardBatch): Promise<VyOSResponse> {
    return this.batchConfigure(batch.interface, batch.operations, batch.peers);
  }

  // ==========================================================================
  // Interface Operations
  // ==========================================================================

  /** Create an interface, with its first peers in the same commit. */
  async createInterface(form: InterfaceForm, caps: Caps, peers: PeerForm[] = []): Promise<VyOSResponse> {
    return this.send(interfaceCreateBatch(form, caps, peers));
  }

  /** Edit an interface: only the leaves the form changed are sent. */
  async updateInterface(original: WireGuardInterface, form: InterfaceForm, caps: Caps): Promise<VyOSResponse> {
    return this.send(interfaceUpdateBatch(original, form, caps));
  }

  async deleteInterface(name: string): Promise<VyOSResponse> {
    return this.send(interfaceDeleteBatch(name));
  }

  // ==========================================================================
  // Peer Operations
  // ==========================================================================

  async createPeer(interfaceName: string, form: PeerForm, caps: Caps): Promise<VyOSResponse> {
    return this.send(peerCreateBatch(interfaceName, form, caps));
  }

  /** Edit a peer: only the leaves the form changed are sent. */
  async updatePeer(
    interfaceName: string,
    original: WireGuardPeer,
    form: PeerForm,
    caps: Caps
  ): Promise<VyOSResponse> {
    return this.send(peerUpdateBatch(interfaceName, original, form, caps));
  }

  async deletePeer(interfaceName: string, peerName: string): Promise<VyOSResponse> {
    return this.send(peerDeleteBatch(interfaceName, peerName));
  }

  // ==========================================================================
  // Key Generation (uses pyvyos generate)
  // ==========================================================================

  /**
   * Generate a new WireGuard keypair
   */
  async generateKeypair(): Promise<KeypairResult> {
    const response = await apiClient.post<VyOSResponse>("/vyos/vpn/wireguard/generate-keypair", {});
    return response.data as unknown as KeypairResult;
  }

  /**
   * Generate a preshared key
   */
  async generatePSK(): Promise<PSKResult> {
    const response = await apiClient.post<VyOSResponse>("/vyos/vpn/wireguard/generate-psk", {});
    return response.data as unknown as PSKResult;
  }

  /**
   * Get the public key for a WireGuard interface.
   * Null when the device has no key for it (404); other failures throw the ApiError.
   */
  async getInterfacePublicKey(interfaceName: string): Promise<{ interface: string; public_key: string } | null> {
    try {
      const response = await apiClient.get<VyOSResponse>(
        `/vyos/vpn/wireguard/interface/${encodeURIComponent(interfaceName)}/public-key`
      );
      return response.data as { interface: string; public_key: string };
    } catch (err) {
      if ((err as ApiError).status === 404) return null;
      throw err;
    }
  }

  /**
   * Get runtime status for a WireGuard interface (handshake times, transfer stats).
   * Null when the interface is not up on the device (404); other failures throw the ApiError.
   */
  async getInterfaceStatus(interfaceName: string): Promise<InterfaceStatusResponse | null> {
    try {
      const response = await apiClient.get<VyOSResponse>(
        `/vyos/vpn/wireguard/interface/${encodeURIComponent(interfaceName)}/status`
      );
      return response.data as unknown as InterfaceStatusResponse;
    } catch (err) {
      if ((err as ApiError).status === 404) return null;
      throw err;
    }
  }
}

export const wireguardService = new WireGuardService();
