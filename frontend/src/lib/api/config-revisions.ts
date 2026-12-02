/**
 * Which config a page was built from.
 *
 * A backend response whose handler read the router's config names that config
 * (REVISION_HEADER). The client keeps the name per endpoint directory
 * (`/vyos/ntp` for `GET /vyos/ntp/config`) and sends it back with a save to
 * that directory (BASE_HEADER), so the backend judges the save against what
 * the page showed, not against what the router holds when Save is pressed.
 *
 * The first config a page loads for a directory stays that directory's base
 * for as long as the page is open: a later read (a dialog loading a pick
 * list, the search index, a refresh) may be newer than what the form on
 * screen was built from, and a base that is too new hides a real conflict,
 * while one that is too old only reports a change the user may already have
 * seen. Everything is forgotten when the browser goes to another page, when
 * the session turns to another router, and when this client rewrites the
 * router's config itself.
 */

export const REVISION_HEADER = "X-VyManager-Config-Revision";
export const BASE_HEADER = "X-VyManager-Base-Revision";

/** `/vyos/ntp` for `/vyos/ntp/config?refresh=true`; null for an endpoint outside `/vyos/<feature>/`. */
export function directoryOf(endpoint: string): string | null {
  const path = endpoint.split(/[?#]/, 1)[0].replace(/\/+$/, "");
  const parts = path.split("/").filter(Boolean);
  if (parts[0] !== "vyos" || parts.length < 3) {
    return null;
  }
  return `/${parts.slice(0, -1).join("/")}`;
}

export class ConfigRevisions {
  private readonly byDirectory = new Map<string, string>();
  // The directories the page itself read: not those read for it by what stays on screen across
  // pages (the search index, the banners), which read many features' config on any page.
  private readonly ofPage = new Set<string>();
  private page: string | null = null;
  private generation = 0;
  private readonly loadListeners = new Set<() => void>();

  /**
   * A request starts on this page (the browser's path). Returns what its
   * answer must be recorded with: an answer that comes back after the page,
   * the router or the config changed describes none of them.
   */
  begin(page: string): number {
    if (page !== this.page) {
      this.page = page;
      this.clear();
    }
    return this.generation;
  }

  /**
   * A GET answered: the first config named for its directory is kept. A response that names none
   * changes nothing. `byPage` false is a read made for the app's frame, not by the page (see
   * ApiClient.background): it still names the config a later save is judged against, but it
   * does not make the feature one the page shows. Nor does a read of `/vyos/config/...`, the
   * frame's own endpoints (the unsaved and pending changes, the history).
   */
  record(endpoint: string, revision: string | null | undefined, begun: number, byPage = true): void {
    const directory = directoryOf(endpoint);
    if (!directory || !revision || begun !== this.generation) {
      return;
    }
    if (byPage && directory !== "/vyos/config" && !directory.startsWith("/vyos/config/")) {
      this.ofPage.add(directory);
    }
    if (!this.byDirectory.has(directory)) {
      this.byDirectory.set(directory, revision);
    }
  }

  /**
   * The config a save to this endpoint was built from, if this page loaded
   * any for it: its own directory's, or else its parent directory's (the
   * WireGuard screen reads `/vyos/vpn/wireguard/config` and saves to
   * `/vyos/vpn/wireguard/peer/batch`). Never a sibling's and never the
   * feature group's (`/vyos/vpn`, `/vyos/firewall`): those are other screens.
   */
  baseFor(endpoint: string): string | undefined {
    const directory = directoryOf(endpoint);
    if (!directory) {
      return undefined;
    }
    const own = this.byDirectory.get(directory);
    if (own) {
      return own;
    }
    const parent = directory.slice(0, directory.lastIndexOf("/"));
    return parent.split("/").length > 3 ? this.byDirectory.get(parent) : undefined;
  }

  /**
   * Whether the open page was built from the config of this feature: a pending or committed
   * change's `feature` (`firewall/groups`), which is the directory its save went to. Looked up
   * the way a save finds its base (its own directory, or else the one above: see baseFor), among
   * what the page itself read. With no feature: whether the page read any config.
   */
  shows(feature?: string): boolean {
    if (feature === undefined) {
      return this.ofPage.size > 0;
    }
    const directory = `/vyos/${feature}`;
    const parent = directory.slice(0, directory.lastIndexOf("/"));
    return this.ofPage.has(directory) || (parent.split("/").length > 3 && this.ofPage.has(parent));
  }

  /** Names the page's current load: another number once what was loaded no longer counts (see clear). */
  get load(): number {
    return this.generation;
  }

  /** Calls the listener each time `load` changes; returns how to stop. */
  onLoad(listener: () => void): () => void {
    this.loadListeners.add(listener);
    return () => {
      this.loadListeners.delete(listener);
    };
  }

  /** Nothing loaded so far describes what the pages now talk to. */
  clear(): void {
    this.byDirectory.clear();
    this.ofPage.clear();
    this.generation += 1;
    for (const listener of [...this.loadListeners]) {
      listener();
    }
  }
}

function pathOf(endpoint: string): string {
  return endpoint.split(/[?#]/, 1)[0];
}

/** The session endpoints that change which router the pages talk to. */
export function changesRouter(endpoint: string): boolean {
  const path = pathOf(endpoint);
  return path === "/session/connect" || path === "/session/connect-local" || path === "/session/disconnect";
}

/** The endpoints by which this client replaces the router's running config at once. */
export function rewritesConfig(endpoint: string): boolean {
  const path = pathOf(endpoint);
  return path === "/vyos/config/discard" || path === "/vyos/system/config/restore";
}

type HeaderSource = { get(name: string): string | null };

/** For the proxy: the base revision a browser request names, as a header for the backend. */
export function baseRevisionHeader(request: HeaderSource): Record<string, string> {
  const base = request.get(BASE_HEADER);
  return base ? { [BASE_HEADER]: base } : {};
}

/** On the answer to a request that staged a change (a save that is pending, not on the router). */
export const STAGED_HEADER = "X-VyManager-Staged";

/** For the proxy: the backend's word that the request staged a change, as a header for the browser. */
export function stagedHeader(upstream: HeaderSource): Record<string, string> {
  return upstream.get(STAGED_HEADER) === "1" ? { [STAGED_HEADER]: "1" } : {};
}

/** For the proxy: the revision the backend named, as a header for the browser. */
export function revisionHeader(upstream: HeaderSource): Record<string, string> {
  const revision = upstream.get(REVISION_HEADER);
  return revision ? { [REVISION_HEADER]: revision } : {};
}
