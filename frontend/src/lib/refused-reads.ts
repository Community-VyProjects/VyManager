/** Whether a thrown API failure is the backend refusing the read to this user's role (403). */
export function isRefused(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { status?: unknown }).status === 403;
}

/**
 * Reads for a page that shows several kinds of things, each under its own permission. A read
 * the user's role does not allow gives null and its kind is remembered as refused, so the page
 * shows the kinds the user may read instead of failing as a whole. Any other failure is thrown
 * as before.
 */
export class RefusedReads<Kind extends string> {
  readonly refused = new Set<Kind>();

  async read<T>(kind: Kind, read: Promise<T>): Promise<T | null> {
    try {
      return await read;
    } catch (err) {
      if (!isRefused(err)) {
        throw err;
      }
      this.refused.add(kind);
      return null;
    }
  }
}

/**
 * Tells a page's load whether one begun later has overtaken it. Loads of the same page can
 * overlap (a refresh and a save, two saves close together) and may end in any order: only
 * the one begun last may set what the page shows, or an older answer would replace a newer one
 * and hide its failure.
 */
export class Loads {
  private begun = 0;

  /** Begins a load; the function returned says whether another was begun since. */
  begin(): () => boolean {
    const mine = ++this.begun;
    return () => mine !== this.begun;
  }
}

/**
 * For reads that signals start (an event, a window focus): each answer is shown unless a newer
 * one already is. Unlike `Loads`, an older answer still counts while the newer read runs, so it
 * is not lost when that one fails.
 */
export class Answers {
  private begun = 0;
  private shown = 0;

  /** Begins a read; call the function returned when it answered: false says to drop the answer. */
  begin(): () => boolean {
    const mine = ++this.begun;
    return () => {
      if (mine < this.shown) return false;
      this.shown = mine;
      return true;
    };
  }

  /** The state came without a read (pushed, or set by a write): every read begun before is older. */
  supersede(): void {
    this.shown = ++this.begun;
  }
}
