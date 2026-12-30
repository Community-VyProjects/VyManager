import assert from "node:assert/strict";
import { describe, it } from "node:test";

// The search index is rebuilt on every page (SearchContext, in the root layout). It reads many
// features' config, and none of that makes the open page one that shows those features: each
// read is made through ApiClient.whenFree.

type Globals = { window?: unknown; fetch?: unknown };
const globals = globalThis as Globals;

describe("the search index", { timeout: 20_000 }, () => {
  it("reads the router's config without making it the open page's", async () => {
    const asked: string[] = [];
    let open = 0;
    let most = 0;
    globals.window = { location: { pathname: "/service/ntp" } };
    globals.fetch = async (url: string) => {
      asked.push(String(url));
      open += 1;
      most = Math.max(most, open);
      await new Promise(setImmediate);
      open -= 1;
      return new Response("{}", { status: 200, headers: { "X-VyManager-Config-Revision": "b".repeat(32) } });
    };
    const { apiClient } = await import("@/lib/api/client");
    const { buildDynamicSearchIndex } = await import("./index");
    const { englishSearchI18n } = await import("../i18n");

    await buildDynamicSearchIndex(englishSearchI18n, () => true);

    const config = asked.filter((url) => url.includes("/vyos/"));
    assert.ok(config.length >= 15, `the index read ${config.length} endpoints`);
    assert.equal(apiClient.pageShows(), false);
    // The page always finds a turn beside the index (router-reads.ts).
    assert.equal(most, 2);
    // Asked together, so that a switch of routers drops them together.
    assert.deepEqual(asked.slice(0, 2), ["/api/vyos/ethernet/config?refresh=false", "/api/vyos/show/all-interfaces"]);

    // The same client does take a page's own read for the page's.
    await apiClient.get("/vyos/ntp/config");
    assert.equal(apiClient.pageShows("ntp"), true);
  });
});
