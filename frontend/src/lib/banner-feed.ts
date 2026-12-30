import type { CommitConfirmStatus, ConfigDiff } from "@/lib/api/config";
import type { PowerStatusResponse } from "@/lib/api/power";
import { Answers } from "@/lib/overlapping-reads";

export interface BannerState {
  configDiff: ConfigDiff | null;
  commitConfirm: CommitConfirmStatus | null;
  powerStatus: PowerStatusResponse | null;
}

export const NO_BANNERS: BannerState = { configDiff: null, commitConfirm: null, powerStatus: null };

/** What the banner event stream carries: each part under its own name. */
interface BannerPayload {
  config_diff?: ConfigDiff | null;
  commit_confirm?: CommitConfirmStatus | null;
  power_status?: PowerStatusResponse | null;
}

export interface BannerEvent {
  type: string;
  /** null: something changed, read it again. */
  data: BannerPayload | null;
}

type Reads = { [Part in keyof BannerState]: () => Promise<BannerState[Part]> };

/**
 * Turns the banner events into what the banners show. Reads overlap (two signals close together)
 * and end in any order: an answer never replaces a newer one, nor a state pushed after its read began.
 */
export class BannerFeed {
  private readonly answers = { configDiff: new Answers(), commitConfirm: new Answers(), powerStatus: new Answers() };

  constructor(
    private readonly reads: Reads,
    private readonly show: (parts: Partial<BannerState>) => void,
  ) {}

  hear({ type, data }: BannerEvent): void {
    switch (type) {
      case "banner_state":
        // The full state, sent when the stream (re)connects.
        if (data) {
          this.push({
            configDiff: data.config_diff ?? null,
            commitConfirm: data.commit_confirm ?? null,
            powerStatus: data.power_status ?? null,
          });
        }
        break;
      case "config_diff":
        if (data === null) void this.read("configDiff");
        else if (data.config_diff) this.push({ configDiff: data.config_diff });
        break;
      case "commit_confirm":
        if (data === null) void this.read("commitConfirm");
        else if (data.commit_confirm) this.push({ commitConfirm: data.commit_confirm });
        break;
      case "power_status":
        if (data === null) void this.read("powerStatus");
        else if (data.power_status) this.push({ powerStatus: data.power_status });
        break;
    }
  }

  /** What is known without a read: pushed by the stream, or the outcome of the user's own action. */
  push(parts: Partial<BannerState>): void {
    for (const part of Object.keys(parts) as (keyof BannerState)[]) this.answers[part].supersede();
    this.show(parts);
  }

  private async read<Part extends keyof BannerState>(part: Part): Promise<void> {
    const read = this.answers[part].begin();
    try {
      const answer = await this.reads[part]();
      if (read.answered()) this.show({ [part]: answer } as Pick<BannerState, Part>);
    } catch {
      // The next event of the stream catches up.
    }
  }
}
