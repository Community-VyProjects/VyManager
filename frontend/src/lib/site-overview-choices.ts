/** What the overview remembers in this browser: the view of the Sites page, and a router's WAN interface. */

const VIEW_KEY = "sites-view";
const WAN_PREFIX = "site-overview-wan:";

export type SitesView = "overview" | "instances";

/** The choices made since the page was loaded: all there is where storage is refused (private windows). */
const chosen = new Map<string, string | null>();

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function read(key: string): string | null {
  const own = chosen.get(key);
  if (own !== undefined) return own;
  try {
    return storage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  chosen.set(key, value);
  try {
    if (value === null) storage()?.removeItem(key);
    else storage()?.setItem(key, value);
  } catch {
    // Storage is full or refused.
  }
}

export const lastSitesView = (): SitesView => (read(VIEW_KEY) === "overview" ? "overview" : "instances");
export const rememberSitesView = (view: SitesView) => write(VIEW_KEY, view);

/** The interface picked for a router, or null for the one of its default route. */
export const pickedWan = (instanceId: string) => read(WAN_PREFIX + instanceId);
export const rememberWan = (instanceId: string, name: string | null) => write(WAN_PREFIX + instanceId, name);
