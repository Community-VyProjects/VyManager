/**
 * Which config a page was built from.
 *
 * A backend response whose handler read the router's config names that config
 * (REVISION_HEADER). The client keeps the name per endpoint directory
 * (`/vyos/ntp` for `GET /vyos/ntp/config`) and sends it back with a save to
 * that directory (BASE_HEADER), so the backend judges the save against what
 * the page showed, not against what the router holds when Save is pressed.
 */

export const REVISION_HEADER = "X-VyManager-Config-Revision";
export const BASE_HEADER = "X-VyManager-Base-Revision";

type Named = { revision: string; order: number };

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
  private readonly byDirectory = new Map<string, Named>();
  private order = 0;

  /** A GET answered: remember the config it named. A response that names none changes nothing. */
  record(endpoint: string, revision: string | null | undefined): void {
    const directory = directoryOf(endpoint);
    if (!directory || !revision) {
      return;
    }
    if (this.byDirectory.get(directory)?.revision === revision) {
      return; // still the same config: it keeps its age
    }
    this.order += 1;
    this.byDirectory.set(directory, { revision, order: this.order });
  }

  /**
   * The config a save to this endpoint was built from, if any page data was
   * loaded for it. A save whose own directory loaded nothing (a few batch
   * routes sit one level above or beside their page's reads) takes the oldest
   * config loaded below it, or else below the nearest parent that has any,
   * never above the feature (`/vyos/<feature>`): too old flags a conflict
   * that is not one, too new would miss a real one.
   */
  baseFor(endpoint: string): string | undefined {
    const directory = directoryOf(endpoint);
    if (!directory) {
      return undefined;
    }
    const own = this.byDirectory.get(directory);
    if (own) {
      return own.revision;
    }
    // Below the save's own directory first, then below each parent up to the feature.
    for (let scope = directory; scope.split("/").length > 2; scope = scope.slice(0, scope.lastIndexOf("/"))) {
      let oldest: Named | undefined;
      for (const [key, named] of this.byDirectory) {
        if ((key === scope || key.startsWith(`${scope}/`)) && (!oldest || named.order < oldest.order)) {
          oldest = named;
        }
      }
      if (oldest) {
        return oldest.revision;
      }
    }
    return undefined;
  }

  /** Another router from now on: nothing loaded so far describes it. */
  clear(): void {
    this.byDirectory.clear();
  }
}

/** The session endpoints that change which router the pages talk to. */
export function changesRouter(endpoint: string): boolean {
  const path = endpoint.split(/[?#]/, 1)[0];
  return path === "/session/connect" || path === "/session/connect-local" || path === "/session/disconnect";
}

type HeaderSource = { get(name: string): string | null };

/** For the proxy: the base revision a browser request names, as a header for the backend. */
export function baseRevisionHeader(request: HeaderSource): Record<string, string> {
  const base = request.get(BASE_HEADER);
  return base ? { [BASE_HEADER]: base } : {};
}

/** For the proxy: the revision the backend named, as a header for the browser. */
export function revisionHeader(upstream: HeaderSource): Record<string, string> {
  const revision = upstream.get(REVISION_HEADER);
  return revision ? { [REVISION_HEADER]: revision } : {};
}
