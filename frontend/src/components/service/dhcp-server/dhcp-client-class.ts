import type { DHCPBatchOperation, DHCPClientClass } from "@/lib/api/dhcp-server";
import { flag, leaf } from "@/lib/save-ops";

export interface ClientClassDraft {
  name: string;
  disable: boolean;
  circuitId: string;
  remoteId: string;
  originalName: string | null;
}

export function clientClassOperations(
  draft: ClientClassDraft,
  stored: DHCPClientClass | undefined,
): DHCPBatchOperation[] {
  const name = draft.name.trim();
  const previous = draft.originalName;
  const renaming = Boolean(previous && previous !== name);
  const operations: DHCPBatchOperation[] = [];
  if (renaming && previous) {
    operations.push({ op: "delete_client_class", value: previous });
  }
  operations.push({ op: "set_client_class", value: name });
  // A rename creates the class anew, so nothing is stored under the new name.
  const before = renaming ? undefined : stored;
  flag(operations, "set_client_class_disable", "delete_client_class_disable", before?.disable, draft.disable, name);
  leaf(operations, "set_client_class_circuit_id", "delete_client_class_circuit_id",
    before?.circuit_id, draft.circuitId, name, "|");
  leaf(operations, "set_client_class_remote_id", "delete_client_class_remote_id",
    before?.remote_id, draft.remoteId, name, "|");
  return operations;
}

export function duplicateClassName(
  name: string,
  rows: { name: string }[],
  originalName: string | null,
): boolean {
  const cleaned = name.trim();
  return rows.some((item) => item.name === cleaned && item.name !== originalName);
}
