import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CommitConfirmStatus, ConfigDiff } from "@/lib/api/config";
import type { PowerStatusResponse } from "@/lib/api/power";
import { BannerFeed, NO_BANNERS, type BannerEvent, type BannerState } from "./banner-feed";

// Told apart by one field each; the feed looks into none of them.
const diff = (discard_keeps: boolean) => ({ has_changes: true, discard_keeps }) as unknown as ConfigDiff;
const timer = (active: boolean) => ({ active }) as CommitConfirmStatus;
const power = (scheduled: boolean) => ({ scheduled }) as PowerStatusResponse;

/** One kind of banner: its event, its place in the state, and an older and a newer value of it. */
const KINDS = [
  { type: "config_diff", part: "configDiff", older: diff(false), newer: diff(true) },
  { type: "commit_confirm", part: "commitConfirm", older: timer(true), newer: timer(false) },
  { type: "power_status", part: "powerStatus", older: power(true), newer: power(false) },
] as const;

function setup() {
  const seen: { state: BannerState } = { state: NO_BANNERS };
  const open: Record<keyof BannerState, { answer: (value: unknown) => void; fail: () => void }[]> = {
    configDiff: [], commitConfirm: [], powerStatus: [],
  };
  const read = <T,>(part: keyof BannerState) => () =>
    new Promise<T>((resolve, reject) => {
      open[part].push({ answer: (value) => resolve(value as T), fail: () => reject(new Error("no answer")) });
    });
  const feed = new BannerFeed(
    { configDiff: read("configDiff"), commitConfirm: read("commitConfirm"), powerStatus: read("powerStatus") },
    (parts) => { seen.state = { ...seen.state, ...parts }; },
  );
  return { seen, open, feed };
}

const settled = () => new Promise<void>((resolve) => setImmediate(resolve));

describe("the banner feed", () => {
  for (const { type, part, older, newer } of KINDS) {
    const signal: BannerEvent = { type, data: null };
    const push: BannerEvent = { type, data: { [type]: newer } };

    it(`${type}: reads again on a signal, and only its own part`, async () => {
      const { seen, open, feed } = setup();
      feed.hear(signal);
      assert.deepEqual(Object.values(open).map((reads) => reads.length).reduce((a, b) => a + b), 1);
      open[part][0].answer(newer);
      await settled();
      assert.deepEqual(seen.state, { ...NO_BANNERS, [part]: newer });
    });

    it(`${type}: an older read that answers last changes nothing`, async () => {
      const { seen, open, feed } = setup();
      feed.hear(signal);
      feed.hear(signal);
      open[part][1].answer(newer);
      await settled();
      open[part][0].answer(older);
      await settled();
      assert.equal(seen.state[part], newer);
    });

    it(`${type}: a read that answers in order is shown, also when the newer one fails`, async () => {
      const { seen, open, feed } = setup();
      feed.hear(signal);
      feed.hear(signal);
      open[part][1].fail();
      await settled();
      open[part][0].answer(older);
      await settled();
      assert.equal(seen.state[part], older);
    });

    it(`${type}: a state pushed while a read runs is not replaced by it, but by the next`, async () => {
      const { seen, open, feed } = setup();
      feed.hear(signal);
      feed.hear(push);
      assert.equal(seen.state[part], newer);
      open[part][0].answer(older);
      await settled();
      assert.equal(seen.state[part], newer);
      feed.hear(signal);
      open[part][1].answer(older);
      await settled();
      assert.equal(seen.state[part], older);
    });

    it(`${type}: the full state of a new connection outranks a read from before it`, async () => {
      const { seen, open, feed } = setup();
      feed.hear(signal);
      feed.hear({ type: "banner_state", data: { [type]: newer } });
      open[part][0].answer(older);
      await settled();
      assert.deepEqual(seen.state, { ...NO_BANNERS, [part]: newer });
    });
  }

  it("a push of one part leaves the reads of the others", async () => {
    const { seen, open, feed } = setup();
    feed.hear({ type: "power_status", data: null });
    feed.hear({ type: "config_diff", data: { config_diff: diff(true) } });
    const answer = power(true);
    open.powerStatus[0].answer(answer);
    await settled();
    assert.equal(seen.state.powerStatus, answer);
  });

  it("clears what the full state leaves out, and ignores other events", () => {
    const { seen, open, feed } = setup();
    feed.hear({ type: "power_status", data: { power_status: power(true) } });
    feed.hear({ type: "config_committed", data: null });
    feed.hear({ type: "pending_changes", data: null });
    assert.notEqual(seen.state.powerStatus, null);
    assert.deepEqual(open, { configDiff: [], commitConfirm: [], powerStatus: [] });
    feed.hear({ type: "banner_state", data: {} });
    assert.deepEqual(seen.state, NO_BANNERS);
  });
});
