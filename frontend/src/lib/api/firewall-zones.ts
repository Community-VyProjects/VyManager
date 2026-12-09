/**
 * Firewall Zones API Service
 */

import { apiClient } from "./client";
import type { ApiError } from "../types/api";
import {
  fromPolicyOps,
  intraZoneOps,
  zoneProvisionRequest,
  zoneUpdateOps,
  type IntraZoneDraft,
  type ZoneDraft,
  type ZoneFromDraft,
} from "./firewall-zones-save-ops";
import type {
  ZonesCapabilities,
  ZonesConfigResponse,
  ZoneBatchRequest,
  ZoneFromPolicy,
  ZoneIntraFiltering,
  VyOSResponse,
  FirewallZone,
} from "./types/firewall-zones";

const NO_CHANGES: VyOSResponse = { success: true, data: { message: "No changes to apply" } };

/** Throws the device error of a refused commit as an ApiError. */
function checked(result: VyOSResponse): VyOSResponse {
  if (!result.success) {
    const error: ApiError = { message: result.error || "" };
    throw error;
  }
  return result;
}

class FirewallZonesService {
  async getCapabilities(): Promise<ZonesCapabilities> {
    return apiClient.get<ZonesCapabilities>("/vyos/firewall/zones/capabilities");
  }

  async getConfig(refresh = false): Promise<ZonesConfigResponse> {
    return apiClient.get<ZonesConfigResponse>("/vyos/firewall/zones/config", {
      refresh: refresh.toString(),
    });
  }

  /** One commit for one zone. Throws ApiError on a rejected commit. */
  async batchConfigure(request: ZoneBatchRequest): Promise<VyOSResponse> {
    if (request.operations.length === 0) return NO_CHANGES;
    return checked(await apiClient.post<VyOSResponse>("/vyos/firewall/zones/batch", request));
  }

  // ---------------------------------------------------------------------------
  // Zone provisioning — single-payload create/delete with chains
  // ---------------------------------------------------------------------------

  /**
   * Provision a zone in one atomic transaction:
   * - Creates the zone with its description, default action (left unset when
   *   omitted), log flag, members and, on 1.5, its default-firewall rulesets
   * - Creates an IPv4 + IPv6 chain (default drop, rule 10 accept) for the zone
   *   itself and for every pair with the other zones and the local zone, both
   *   directions, and wires them as from-zone and intra-zone rulesets
   * - If the device has no zone yet, also creates the local zone LOCAL;
   *   otherwise the device's local zone keeps its own name
   */
  async provisionZone(
    draft: ZoneDraft,
    existingZones: string[],
    isFirstZone: boolean,
    capabilities: ZonesCapabilities | null
  ): Promise<VyOSResponse> {
    return checked(
      await apiClient.post<VyOSResponse>(
        "/vyos/firewall/zones/provision",
        zoneProvisionRequest(draft, existingZones, isFirstZone, capabilities)
      )
    );
  }

  /**
   * Deprovision a zone in one atomic transaction:
   * - Deletes the zone
   * - Deletes the IPv4 + IPv6 chains named for its pairs that exist and that no
   *   remaining zone still references
   * - Removes the from-zone references other zones still hold to it
   * - If isLastZone: also deletes the device's local zone, under its own name
   */
  async deprovisionZone(name: string, peerZones: string[], isLastZone: boolean): Promise<VyOSResponse> {
    return checked(
      await apiClient.post<VyOSResponse>("/vyos/firewall/zones/deprovision", {
        zone_name: name,
        peer_zones: peerZones,
        is_last_zone: isLastZone,
      })
    );
  }

  /** Description, default action, log, members and (1.5) default firewall. */
  async saveZone(
    original: FirewallZone,
    draft: ZoneDraft,
    capabilities: ZonesCapabilities | null
  ): Promise<VyOSResponse> {
    return this.batchConfigure({
      zone_name: original.name,
      operations: zoneUpdateOps(original, draft, capabilities),
    });
  }

  /** The `from <zone>` rulesets of `destZone` (original null when absent). */
  async saveFromPolicy(
    destZone: string,
    original: ZoneFromPolicy | null,
    draft: ZoneFromDraft
  ): Promise<VyOSResponse> {
    return this.batchConfigure({ zone_name: destZone, operations: fromPolicyOps(original, draft) });
  }

  /** Intra-zone filtering of `zoneName` (original null when absent). */
  async saveIntraZone(
    zoneName: string,
    original: ZoneIntraFiltering | null,
    draft: IntraZoneDraft
  ): Promise<VyOSResponse> {
    return this.batchConfigure({ zone_name: zoneName, operations: intraZoneOps(original, draft) });
  }
}

export const firewallZonesService = new FirewallZonesService();

// ---------------------------------------------------------------------------
// Utility: resolve the VyOS chain name from a source→dest zone pair
// ---------------------------------------------------------------------------

/**
 * Looks up the actual firewall chain name for a given zone pair from the
 * live zone configuration. Uses the stored from_zones/intra_zone_filtering
 * entries rather than constructing a name, so it works regardless of how
 * chains were provisioned.
 */
export function resolveChainName(
  srcZone: string,
  dstZone: string,
  ipVersion: "ipv4" | "ipv6",
  zones: FirewallZone[]
): string | null {
  if (!srcZone || !dstZone) return null;

  // Intra-zone: same source and destination
  if (srcZone === dstZone) {
    const zone = zones.find((z) => z.name === srcZone);
    const intra = zone?.intra_zone_filtering;
    if (!intra) return null;
    return ipVersion === "ipv4"
      ? (intra.firewall_name ?? null)
      : (intra.firewall_ipv6_name ?? null);
  }

  // Regular zone pair: look in dest zone's from_zones for the source zone
  const destZoneObj = zones.find((z) => z.name === dstZone);
  if (!destZoneObj) return null;
  const fromEntry = destZoneObj.from_zones.find((f) => f.from_zone === srcZone);
  if (!fromEntry) return null;
  return ipVersion === "ipv4"
    ? (fromEntry.firewall_name ?? null)
    : (fromEntry.firewall_ipv6_name ?? null);
}
