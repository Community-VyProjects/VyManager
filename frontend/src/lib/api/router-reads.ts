/**
 * How many reads of the router are open at once.
 *
 * A browser holds six connections to a site over HTTP/1.1, and a read of a router that does not
 * answer keeps one until it times out. The search index sends some 55 reads on a page load and the
 * interfaces page 39: together they took every connection, and the session and permission reads
 * the next page waits for stood behind them for minutes. Three reads, beside the two event streams
 * of the dashboard, leave a connection free.
 */
const MOST = 3;
/** Of those, how many the search index may hold: the page always finds one. */
const MOST_WHEN_FREE = 2;

/** Whose read it is, first served first: the app's frame, the pages, what can wait until nothing else does. */
export type Reader = "frame" | "page" | "whenFree";

/** What a read still waiting fails with once the session is on another router: it would be answered from that one. */
const ROUTER_LEFT = { message: "The session turned to another router" };

interface Waiting {
  reader: Reader;
  page: string;
  go: () => void;
  leave: () => void;
}

/**
 * What the backend answers without asking the session's router: from its database, its own state or
 * GitHub, or (the updates of a site) from every router of the site, whichever the session is on.
 */
const NOT_THE_ROUTER = [
  /\/capabilities$/, // from the version stored with the instance
  /^\/vyos\/(sites|monitoring)\//,
  /^\/vyos\/(permissions|version\/check|console\/status|bug-report\/status|pppoe-server\/labels|firewall\/separators)$/,
  /^\/vyos\/config\/(pending|pending\/history|commit-confirm\/status)$/,
];

/** Whether a request asks the session's router: those take a turn. */
export function readsRouter(endpoint: string, method: string): boolean {
  const path = endpoint.split("?", 1)[0];
  return method === "GET" && path.startsWith("/vyos/") && !NOT_THE_ROUTER.some((answered) => answered.test(path));
}

/** Whether a read failed only because the session turned to another router before its turn. */
export const routerLeft = (error: unknown): boolean => error === ROUTER_LEFT;

export class RouterReads {
  private open = 0;
  private openWhenFree = 0;
  private waiting: Waiting[] = [];

  constructor(private readonly page: () => string) {}

  /** Takes a turn: null when the read may be sent now, else the wait for it. Each turn taken is given back with `end`. */
  begin(reader: Reader): Promise<void> | null {
    if (this.free(reader)) {
      this.take(reader);
      return null;
    }
    const page = this.page();
    return new Promise((go, leave) => this.waiting.push({ reader, page, go, leave: () => leave(ROUTER_LEFT) }));
  }

  end(reader: Reader): void {
    this.open -= 1;
    if (reader === "whenFree") this.openWhenFree -= 1;
    const next = this.next();
    if (!next) return;
    this.waiting.splice(this.waiting.indexOf(next), 1);
    this.take(next.reader);
    next.go();
  }

  /** The session turned to another router: nothing asked of the last one is read from it. */
  leaveRouter(): void {
    for (const read of this.waiting.splice(0)) read.leave();
  }

  private free(reader: Reader): boolean {
    return this.open < MOST && (reader !== "whenFree" || this.openWhenFree < MOST_WHEN_FREE);
  }

  private take(reader: Reader): void {
    this.open += 1;
    if (reader === "whenFree") this.openWhenFree += 1;
  }

  /** The frame's reads, then the open page's, then those of a page that was left, then the rest. */
  private next(): Waiting | undefined {
    const page = this.page();
    return (
      this.waiting.find((read) => read.reader === "frame") ??
      this.waiting.find((read) => read.reader === "page" && read.page === page) ??
      this.waiting.find((read) => read.reader === "page") ??
      this.waiting.find((read) => this.free(read.reader))
    );
  }
}
