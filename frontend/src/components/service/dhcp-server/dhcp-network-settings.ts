import type { DHCPBatchOperation, DHCPSharedNetwork } from "@/lib/api/dhcp-server";
import { flag, leaf, multi } from "@/lib/save-ops";

export interface NetworkSettingsDraft {
  description: string;
  authoritative: boolean;
  pingCheck: boolean;
  nameServers: string[];
  domainName: string;
  domainSearch: string[];
}

export function networkSettingsDraft(network: DHCPSharedNetwork): NetworkSettingsDraft {
  return {
    description: network.description ?? "",
    authoritative: network.authoritative,
    pingCheck: network.ping_check,
    nameServers: [...network.name_servers],
    domainName: network.domain_name ?? "",
    domainSearch: [...network.domain_search],
  };
}

/** Batch ops that move the stored shared network to the draft. */
export function networkSettingsOps(
  network: DHCPSharedNetwork,
  draft: NetworkSettingsDraft,
): DHCPBatchOperation[] {
  const ops: DHCPBatchOperation[] = [];
  leaf(ops, "set_shared_network_description", "delete_shared_network_description", network.description, draft.description);
  flag(ops, "set_shared_network_authoritative", "delete_shared_network_authoritative", network.authoritative, draft.authoritative);
  flag(ops, "set_shared_network_ping_check", "delete_shared_network_ping_check", network.ping_check, draft.pingCheck);
  multi(ops, "set_shared_network_name_server", "delete_shared_network_name_server", network.name_servers, draft.nameServers);
  leaf(ops, "set_shared_network_domain_name", "delete_shared_network_domain_name", network.domain_name, draft.domainName);
  multi(ops, "set_shared_network_domain_search", "delete_shared_network_domain_search", network.domain_search, draft.domainSearch);
  return ops;
}
