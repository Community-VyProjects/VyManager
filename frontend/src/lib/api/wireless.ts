/**
 * Wireless (WiFi) interface API service: capabilities, config and the batch
 * write. The interface has ethernet's shared interface-level leaves without
 * `mtu`, and each of its VLANs has the ethernet sub-interface shape. The
 * builder takes the ethernet op names for every shared leaf, so the shared
 * VLAN dialogs drive this service directly. Every save goes through
 * `batchConfigure`, which posts nothing for an empty diff and throws a
 * rejected commit's error.
 */

import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import { wireOperations } from "./ethernet-save-ops";
import { wirelessDeleteOps, wirelessSaveOps, type WirelessForm } from "./wireless-save-ops";
import type {
  EthernetOp,
  SubInterfaceConfig,
  SubInterfaceRangeKey,
  SubInterfaceValueLists,
  VIFConfig,
  VIFSConfig,
  VlanBatchService,
  VlanParent,
  VyOSResponse,
} from "./types/ethernet";
import type { NumberRange } from "../validators/number-range";

// ============================================================================
// Config (GET /vyos/wireless/config)
// ============================================================================

export interface WirelessRadiusServer {
  server: string;
  /** `"***"` when the device holds a key; the value is never returned. */
  key: string | null;
  port: string | null;
  accounting: boolean;
  disable: boolean;
}

export interface WirelessWpaRadius {
  /** True when the `radius` node exists, even with no server under it. */
  configured: boolean;
  source_address: string | null;
  servers: WirelessRadiusServer[];
}

export interface WirelessWpa {
  /** True when the `wpa` node exists. */
  configured: boolean;
  mode: string | null;
  /** `"***"` when the device holds a passphrase; the value is never returned. */
  passphrase: string | null;
  username: string | null;
  cipher: string[];
  group_cipher: string | null;
  group_mgmt_cipher: string | null;
  radius: WirelessWpaRadius;
}

export interface WirelessSecurity {
  wpa: WirelessWpa;
  /** One `"***"` per stored key; the values are never returned. */
  wep: { keys: string[] };
  station_address: { mode: string | null; accept_mac: string[]; deny_mac: string[] };
}

export interface WirelessHt {
  /** True when the `ht` node exists, even with no leaf under it. */
  configured: boolean;
  mhz_incapable_40: boolean;
  auto_powersave: boolean;
  delayed_block_ack: boolean;
  dsss_cck_40: boolean;
  greenfield: boolean;
  ldpc: boolean;
  lsig_protection: boolean;
  channel_set_width: string[];
  max_amsdu: string | null;
  short_gi: string[];
  smps: string | null;
  stbc_rx: string | null;
  stbc_tx: boolean;
}

export interface WirelessVht {
  configured: boolean;
  antenna_pattern_fixed: boolean;
  ldpc: boolean;
  tx_powersave: boolean;
  vht_cf: boolean;
  antenna_count: string | null;
  beamform: string[];
  center_channel_freq_1: string | null;
  center_channel_freq_2: string | null;
  channel_set_width: string | null;
  link_adaptation: string | null;
  max_mpdu_exp: string | null;
  max_mpdu: string | null;
  short_gi: string[];
  stbc_rx: string | null;
  stbc_tx: boolean;
}

export interface WirelessHe {
  configured: boolean;
  antenna_pattern_fixed: boolean;
  beamform: string[];
  bss_color: string | null;
  center_channel_freq_1: string | null;
  center_channel_freq_2: string | null;
  channel_set_width: string | null;
  coding_scheme: string | null;
}

/** The `capabilities` tree of one interface (its radio's HT, VHT and HE settings). */
export interface WirelessRadioCapabilities {
  /** True when the `capabilities` node exists, even with nothing under it. */
  configured: boolean;
  require_ht: boolean;
  require_vht: boolean;
  require_he: boolean;
  ht: WirelessHt;
  vht: WirelessVht;
  he: WirelessHe;
}

export interface WirelessInterface extends Omit<SubInterfaceConfig, "mtu"> {
  name: string;
  type: string;
  wireless_type: string | null;
  mode: string | null;
  ssid: string | null;
  channel: string | null;
  hw_id: string | null;
  physical_device: string | null;
  country_code: string | null;
  bssid: string | null;
  disable_broadcast_ssid: boolean;
  expunge_failing_stations: boolean;
  isolate_stations: boolean;
  max_stations: string | null;
  mgmt_frame_protection: string | null;
  per_client_thread: boolean;
  reduce_transmit_power: string | null;
  stationary_ap: boolean;
  enable_bf_protection: boolean;
  security: WirelessSecurity;
  capabilities: WirelessRadioCapabilities;
  vif: VIFConfig[];
  vif_s: VIFSConfig[];
}

export interface WirelessConfigResponse {
  interfaces: WirelessInterface[];
  total: number;
}

// ============================================================================
// Capabilities (GET /vyos/wireless/capabilities)
// ============================================================================

/** Leaves and values only some VyOS versions have; every other leaf exists on both. */
export type WirelessFeature =
  | "address_ipv6_network"
  | "country_code"
  | "bssid"
  | "wpa_username"
  | "dhcpv6_no_request_dns"
  | "dhcpv6_no_request_domain_name"
  | "ipv6_interface_identifier";

/** The fixed values of the interface's own leaves. */
export type WirelessValueKey =
  | "type"
  | "mode"
  | "mgmt_frame_protection"
  | "country_code"
  | "wpa_mode"
  | "wpa_cipher"
  | "wpa_group_mgmt_cipher"
  | "station_address_mode"
  | "ht_channel_set_width"
  | "ht_max_amsdu"
  | "ht_short_gi"
  | "ht_smps"
  | "vht_beamform"
  | "vht_channel_set_width"
  | "vht_link_adaptation"
  | "vht_max_mpdu"
  | "vht_short_gi"
  | "he_beamform"
  | "he_channel_set_width"
  | "he_coding_scheme";

/** The bounds of the interface's own numeric leaves. */
export type WirelessRangeKey =
  | "channel"
  | "max_stations"
  | "reduce_transmit_power"
  | "wpa_passphrase"
  | "radius_port"
  | "vht_antenna_count"
  | "vht_center_channel_freq"
  | "vht_max_mpdu_exp"
  | "he_bss_color"
  | "he_center_channel_freq";

export interface WirelessCapabilities {
  version: string;
  features: Record<WirelessFeature, { supported: boolean; description: string }>;
  values: SubInterfaceValueLists & Record<WirelessValueKey, string[]>;
  /** The lab regex of each pattern-checked leaf, unanchored. */
  patterns: { ht_stbc_rx: string; vht_stbc_rx: string; wep_key: string };
  /** `mtu` and `vlan_id` bound the VLANs; the interface has no `mtu`. */
  ranges: Record<SubInterfaceRangeKey | WirelessRangeKey, NumberRange> & {
    /** The passphrase length beside a WPA username; served only where the username leaf exists. */
    wpa_enterprise_passphrase?: NumberRange;
  };
  /** The value the device uses while the leaf is unset. */
  defaults: {
    type: string;
    mode: string;
    channel: string;
    physical_device: string;
    mgmt_frame_protection: string;
    wpa_mode: string;
    station_address_mode: string;
    radius_port: string;
    dhcpv6_pd_length: string;
  };
  /** The longest value each leaf takes; `wpa_username` only where the leaf exists. */
  limits: { ssid: number; radius_key: number; wpa_username?: number };
}

// ============================================================================
// API Service
// ============================================================================

const NO_CHANGES: VyOSResponse = { success: true };

class WirelessService implements VlanBatchService {
  async getCapabilities(): Promise<WirelessCapabilities> {
    return apiClient.get<WirelessCapabilities>("/vyos/wireless/capabilities");
  }

  /** Every wireless interface; `refresh` re-reads the device instead of the cached config. */
  async getConfig(refresh = false): Promise<WirelessConfigResponse> {
    return apiClient.get<WirelessConfigResponse>("/vyos/wireless/config", {
      refresh: refresh.toString(),
    });
  }

  /**
   * Commit one batch on `interfaceName`; each op's arguments are joined with
   * `:` as the router splits them. An empty list posts nothing. A rejected
   * commit (HTTP 200 with `success: false`) throws its error as an ApiError.
   */
  async batchConfigure(interfaceName: string, operations: EthernetOp[]): Promise<VyOSResponse> {
    if (operations.length === 0) return NO_CHANGES;
    const result = await apiClient.post<VyOSResponse>("/vyos/wireless/batch", {
      interface: interfaceName,
      operations: wireOperations(operations),
    });
    return throwIfFailed(result);
  }

  /** Create (`original` null) or edit an interface: only the changed leaves are sent. */
  async saveInterface(
    original: WirelessInterface | null,
    form: WirelessForm,
    caps: WirelessCapabilities | null,
  ): Promise<VyOSResponse> {
    const name = original ? original.name : form.name.trim();
    return this.batchConfigure(name, wirelessSaveOps(original, form, caps));
  }

  async deleteInterface(name: string): Promise<VyOSResponse> {
    return this.batchConfigure(name, wirelessDeleteOps());
  }
}

export const wirelessService = new WirelessService();

/** A wireless interface as the parent of its VLANs in the shared VLAN dialogs; without an `mtu` leaf it has the default MTU. */
export function wirelessAsVlanParent(iface: WirelessInterface): VlanParent {
  return {
    name: iface.name,
    description: iface.description,
    mtu: null,
    vif: iface.vif,
    vif_s: iface.vif_s,
  };
}
