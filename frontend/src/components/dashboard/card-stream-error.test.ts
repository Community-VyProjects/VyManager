import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

const DIR = "src/components/dashboard";
const hook = readFileSync("src/hooks/useDashboardSSE.ts", "utf8");

/** Every card that draws from the dashboard stream. */
const streamCards = readdirSync(DIR)
  .filter((name) => name.endsWith(".tsx"))
  .map((name) => ({ name, source: readFileSync(`${DIR}/${name}`, "utf8") }))
  .filter(({ source }) => /\bdata\b.*= useDashboardData\(\)/.test(source));

/** `sseData.bgpStatus` -> `bgp-status`, from the hook's own listeners. */
const channelOfField = new Map(
  [...hook.matchAll(/addEventListener\("([a-z-]+)", \(event: MessageEvent\) => \{\s*try \{[^;]*;\s*setData\(\(prev\) => \(\{ \.\.\.prev, (\w+): payload/g)]
    .map(([, channel, field]) => [field, channel]),
);

describe("a failed read on the dashboard", () => {
  it("finds the cards and the channels", () => {
    assert.ok(streamCards.length > 0);
    const union = hook.slice(hook.indexOf("export type DashboardChannel"), hook.indexOf("export interface DashboardSSEState"));
    assert.deepEqual([...channelOfField.values()].sort(), [...union.matchAll(/"([a-z-]+)"/g)].map(([, name]) => name).sort());
  });

  for (const { name, source } of streamCards) {
    it(`${name} shows the error of the channel it draws from`, () => {
      const fields = new Set([...source.matchAll(/\b(?:sseData|data)\.(\w+)/g)].map(([, field]) => field).filter((field) => channelOfField.has(field)));
      assert.equal(fields.size, 1, `reads ${[...fields].join(", ")}`);
      const channel = channelOfField.get([...fields][0]);
      if (name === "PppoeStatsCard.tsx") {
        // Its line also covers the card's own refresh button.
        assert.ok(source.includes(`channelErrors["${channel}"]`));
        assert.match(source, /<FormErrorLine message=\{shownError\} \/>/);
        return;
      }
      assert.ok(source.includes(`const streamError = useChannelError("${channel}");`));
      assert.match(source, /<CardStreamError message=\{streamError\} \/>/);
      assert.match(source, /<CardWaiting live=\{autoRefresh[^}]*\} error=\{streamError\} \/>/);
      assert.match(source, /<CardLiveButton live=\{autoRefresh\} onLiveChange=\{setAutoRefresh\}/);
    });
  }
});
