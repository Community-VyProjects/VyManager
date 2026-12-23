import type { ConfigDiff } from "@/lib/api/config";

// Discard leaves `service https` alone: VyManager reaches the router through
// it (backend routers/config/config.py, DISCARD_KEEPS).
// The certificates and the VRF that service names are left with it (_kept_nodes).
// Which those are is not in the diff, so a change to any of them brings the line up.
const KEPT = ["service.https", "pki", "vrf"];

/** The unsaved changes include some that Discard does not revert, or may not. */
export function discardKeepsHttpsChanges(diff: Pick<ConfigDiff, "added" | "removed" | "modified"> | null): boolean {
  if (!diff) return false;
  const under = (path: string) => KEPT.some((node) => path === node || path.startsWith(`${node}.`));
  // A whole `service` node that was added or removed is listed as one entry.
  const inside = (changes: Record<string, unknown>) => {
    const service = changes.service;
    return typeof service === "object" && service !== null && "https" in service;
  };
  return (
    [diff.added, diff.removed, diff.modified].some((changes) => Object.keys(changes).some(under)) ||
    inside(diff.added) ||
    inside(diff.removed)
  );
}
