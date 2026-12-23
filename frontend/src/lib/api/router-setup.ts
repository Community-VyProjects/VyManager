import { apiClient } from "./client";
import type { NumberRange } from "@/lib/validators/number-range";

// ============================================================================
// TypeScript Interfaces
// ============================================================================

export type WanMode = "dhcp" | "static" | "pppoe";

export interface RouterSetupPort {
  name: string;
  description: string | null;
  /** As configured, `dhcp` among them. */
  configured: string[];
  /** As the router has them now. */
  addresses: string[];
}

/** Whether the first-run setup is offered, and with it what to pick from and to start from. */
export interface RouterSetupOffer {
  offered: boolean;
  ports: RouterSetupPort[];
  /** The addresses of the Ethernet and PPPoE interfaces. */
  addresses: { interface: string; address: string }[];
  /** The interface an appliance publishes VyManager on: the LAN has to be that one. */
  published_on: string | null;
  host_name: string | null;
  time_zone: string | null;
  time_zones: string[];
  name_servers: string[];
  default_gateway: string | null;
  ranges: { vlan?: NumberRange; lan_prefix?: NumberRange; prefix_length?: NumberRange };
  limits: { authentication_username?: number; authentication_password?: number; name_servers?: number };
  /** The commit gets a rollback timer: it is taken back unless it is confirmed. */
  rollback: boolean;
}

export interface RouterSetupWanRequest {
  port: string;
  mode: WanMode;
  vlan: number | null;
  address: string | null;
  gateway: string | null;
  name_servers: string[];
  username: string | null;
  password: string | null;
  prefix_length: number | null;
}

export interface RouterSetupRequest {
  wan: RouterSetupWanRequest;
  lan_port: string;
  lan_address: string;
  host_name: string;
  time_zone: string;
  zones: boolean;
  hardware_offload: boolean;
}

/** Why a choice is not set: a reason code, and the router's own text or the names it is about. */
export interface RouterSetupFailure {
  reason: string | null;
  detail: string | null;
}

export interface RouterSetupPreview extends RouterSetupFailure {
  sections: { id: string; commands: string[] }[];
}

export interface RouterSetupResult extends RouterSetupFailure {
  success: boolean;
  /** When the router takes the setup back unless it is confirmed; null without a rollback timer. */
  confirm_until: string | null;
}

// ============================================================================
// API Service
// ============================================================================

class RouterSetupService {
  async getOffer(): Promise<RouterSetupOffer> {
    return apiClient.get<RouterSetupOffer>("/vyos/router-setup");
  }

  /** Whether the network cards of these ports can forward in hardware. */
  async getHardwareOffload(ports: string[]): Promise<{ available: boolean }> {
    const query = new URLSearchParams(ports.map((port) => ["port", port]));
    return apiClient.get<{ available: boolean }>(`/vyos/router-setup/hardware-offload?${query}`);
  }

  /** The commands a choice would send; nothing is written. */
  async preview(request: RouterSetupRequest): Promise<RouterSetupPreview> {
    return apiClient.post<RouterSetupPreview>("/vyos/router-setup/preview", request);
  }

  async apply(request: RouterSetupRequest): Promise<RouterSetupResult> {
    return apiClient.post<RouterSetupResult>("/vyos/router-setup", request);
  }
}

export const routerSetupService = new RouterSetupService();
