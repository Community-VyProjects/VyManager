// Reads of the same thing can overlap (a refresh and a save, two signals, another selection) and
// end in any order. Before a read sets state it asks `Loads` or `Answers` whether it still counts, or,
// in an effect that owns it, the flag the effect's cleanup sets. `InOrder` does the same for writes.

/**
 * For a screen's load: only the one begun last may set what is shown, its error and its loading
 * state, or an older answer would replace a newer one and hide its failure.
 */
export class Loads {
  private begun = 0;

  /** Begins a load; the function returned says whether another was begun since. */
  begin(): () => boolean {
    const mine = ++this.begun;
    return () => mine !== this.begun;
  }
}

/** One read among those of an `Answers`. */
export interface AnswerRead {
  /** The read answered: true when the answer is to be shown, false when a newer one already is. */
  answered(): boolean;
  /** Whether a newer answer is shown already. For a read that failed: it answered nothing. */
  overtaken(): boolean;
  /** Whether nothing was read or shown since it began. For a failure no later answer would take back. */
  newest(): boolean;
}

/**
 * For reads that signals start (an event, a window focus) or that callers wait for: each answer is
 * shown unless a newer one already is. Unlike with `Loads`, an older answer still counts while the
 * newer read runs, so it is not lost when that one fails.
 */
export class Answers {
  private begun = 0;
  private shown = 0;

  begin(): AnswerRead {
    const mine = ++this.begun;
    const overtaken = () => mine < this.shown;
    return {
      overtaken,
      newest: () => mine === this.begun,
      answered: () => {
        if (overtaken()) return false;
        this.shown = mine;
        return true;
      },
    };
  }

  /** The state came without a read (pushed, or set by a write): every read begun before is older. */
  supersede(): void {
    this.shown = ++this.begun;
  }
}

/** Writes that each answer with the whole state: sent one at a time, so the last answer is of the last write. */
export class InOrder {
  private last: Promise<unknown> = Promise.resolve();

  run<T>(send: () => Promise<T>): Promise<T> {
    const sent = this.last.then(send);
    this.last = sent.catch(() => undefined);
    return sent;
  }
}
