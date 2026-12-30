import type { FirewallSeparator } from "@/lib/api/firewall-separators";
import { Answers, InOrder } from "@/lib/overlapping-reads";

/**
 * The separators as the backend last answered with them. Reads and writes both answer with the whole
 * list and overlap (a refresh and a save, two quick drags): an older list never replaces a newer one.
 */
export class SeparatorList {
  private readonly answers = new Answers();
  private readonly writes = new InOrder();
  private stored: FirewallSeparator[] = [];

  constructor(private readonly show: (list: FirewallSeparator[]) => void) {}

  /** Reads the list. A failure is thrown only when no newer read or write speaks for the list. */
  async read(send: () => Promise<FirewallSeparator[]>): Promise<void> {
    const read = this.answers.begin();
    try {
      const list = await send();
      if (read.answered()) this.keep(list);
    } catch (err) {
      if (read.newest()) throw err;
    }
  }

  /** Every write goes through here: a read begun before its answer is older than the list it answers with. */
  async write(send: () => Promise<FirewallSeparator[]>): Promise<void> {
    const list = await this.writes.run(send);
    this.answers.supersede();
    this.keep(list);
  }

  /** Shows what is stored again, after a change shown ahead of its save was refused. */
  restore(): void {
    this.show(this.stored);
  }

  private keep(list: FirewallSeparator[]): void {
    this.stored = list;
    this.show(list);
  }
}
