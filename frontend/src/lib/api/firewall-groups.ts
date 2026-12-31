/**
 * Firewall Groups API Service
 */

import { apiClient } from "./client";
import { throwIfFailed } from "@/lib/api-error";
import type { VyOSResponse } from "@/lib/types/api";
import { groupDeleteOps, groupSaveOps, normalizeGroupDraft, type GroupDraft } from "./firewall-groups-save-ops";
import type {
  FirewallGroup,
  FirewallGroupsCapabilities,
  GroupBatchRequest,
  GroupsConfigResponse,
} from "./types/firewall-groups";

const NO_CHANGES: VyOSResponse = { success: true };

class FirewallGroupsService {
  /**
   * Get firewall groups capabilities based on VyOS version
   */
  async getCapabilities(): Promise<FirewallGroupsCapabilities> {
    return apiClient.get<FirewallGroupsCapabilities>("/vyos/firewall/groups/capabilities");
  }

  /**
   * Get all firewall group configurations
   */
  async getConfig(refresh = false): Promise<GroupsConfigResponse> {
    return apiClient.get<GroupsConfigResponse>("/vyos/firewall/groups/config", {
      refresh: refresh.toString(),
    });
  }

  /**
   * Commit one batch; a rejected commit throws its error as an ApiError. An
   * empty op list has nothing to send, so no POST is made.
   */
  async batchConfigure(request: GroupBatchRequest): Promise<VyOSResponse> {
    if (request.operations.length === 0) return NO_CHANGES;
    return throwIfFailed(await apiClient.post<VyOSResponse>("/vyos/firewall/groups/batch", request));
  }

  async createGroup(draft: GroupDraft): Promise<VyOSResponse> {
    return this.batchConfigure({
      group_name: normalizeGroupDraft(draft).name,
      operations: groupSaveOps(null, draft),
    });
  }

  /** Edit a stored group: only what changed is sent, to the stored name. */
  async updateGroup(original: FirewallGroup, draft: GroupDraft): Promise<VyOSResponse> {
    return this.batchConfigure({ group_name: original.name, operations: groupSaveOps(original, draft) });
  }

  async deleteGroup(group: Pick<FirewallGroup, "name" | "type">): Promise<VyOSResponse> {
    return this.batchConfigure({ group_name: group.name, operations: groupDeleteOps(group.type) });
  }
}

export const firewallGroupsService = new FirewallGroupsService();

// Re-export types for convenience
export type { FirewallGroup } from "./types/firewall-groups";
