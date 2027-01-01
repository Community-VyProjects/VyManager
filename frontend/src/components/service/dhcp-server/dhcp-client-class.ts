import type { DHCPBatchOperation, DHCPClientClass, DHCPSharedNetwork } from "@/lib/api/dhcp-server";
import {
  clientClassDeleteProblem,
  clientClassInUse,
  clientClassProblem,
  clientClassUser,
  type ClientClassIssue,
} from "@/lib/api/dhcp-client-class";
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

/** The subnets and ranges that name this class. */
function classUsers(name: string, networks: DHCPSharedNetwork[]): string[] {
  return networks.flatMap((network) =>
    network.subnets.flatMap(({ subnet, catalog, ranges }) => [
      ...(catalog?.["client-class"] === name ? [clientClassUser(subnet)] : []),
      ...ranges
        .filter((range) => range.catalog?.["client-class"] === name)
        .map((range) => clientClassUser(subnet, range.range_id)),
    ]),
  );
}

/** Why the commit would refuse the draft, or null. A rename deletes the old name, so nothing may use it. */
export function draftProblem(
  draft: ClientClassDraft,
  classes: DHCPClientClass[],
  networks: DHCPSharedNetwork[],
): ClientClassIssue | null {
  const name = draft.name.trim();
  const { originalName } = draft;
  const others = classes.filter((item) => item.name !== (originalName ?? name));
  const problem = clientClassProblem(
    { disable: draft.disable, circuit_id: draft.circuitId, remote_id: draft.remoteId },
    others,
  );
  if (problem || !originalName || originalName === name) return problem;
  return clientClassInUse(originalName, classUsers(originalName, networks));
}

/** Why the commit would refuse a delete of this class, or null. */
export function removeProblem(
  removed: DHCPClientClass,
  classes: DHCPClientClass[],
  networks: DHCPSharedNetwork[],
): ClientClassIssue | null {
  const others = classes.filter((item) => item.name !== removed.name);
  return clientClassDeleteProblem(removed, others, classUsers(removed.name, networks));
}

export function duplicateClassName(
  name: string,
  rows: { name: string }[],
  originalName: string | null,
): boolean {
  const cleaned = name.trim();
  return rows.some((item) => item.name === cleaned && item.name !== originalName);
}
