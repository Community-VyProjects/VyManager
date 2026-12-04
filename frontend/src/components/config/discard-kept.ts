import type { ConfigDiff } from "@/lib/api/config";

// Discard leaves `service https` alone: VyManager reaches the router through
// it (backend routers/config/config.py, DISCARD_KEEPS).
const KEPT = "service.https";

/** The unsaved changes include some under `service https`, which Discard will not revert. */
export function discardKeepsHttpsChanges(diff: Pick<ConfigDiff, "added" | "removed" | "modified"> | null): boolean {
  if (!diff) return false;
  const under = (path: string) => path === KEPT || path.startsWith(`${KEPT}.`);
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
