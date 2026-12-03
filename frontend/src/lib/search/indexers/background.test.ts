import assert from "node:assert/strict";
import { describe, it } from "node:test";

// The search index is rebuilt on every page (SearchContext, in the root layout). It reads many
// features' config, and none of that makes the open page one that shows those features: each
// read is made through ApiClient.background.

type Globals = { window?: unknown; fetch?: unknown };
const globals = globalThis as Globals;

describe("the search index", () => {
  it("reads the router's config without making it the open page's", async () => {
    const asked: string[] = [];
    globals.window = { location: { pathname: "/service/ntp" } };
    globals.fetch = async (url: string) => {
      asked.push(String(url));
      return new Response("{}", { status: 200, headers: { "X-VyManager-Config-Revision": "b".repeat(32) } });
    };
    const { apiClient } = await import("@/lib/api/client");
    const { buildDynamicSearchIndex } = await import("./index");

    await buildDynamicSearchIndex();

    const config = asked.filter((url) => url.includes("/vyos/"));
    assert.ok(config.length >= 15, `the index read ${config.length} endpoints`);
    assert.equal(apiClient.pageShows(), false);

    // The same client does take a page's own read for the page's.
    await apiClient.get("/vyos/ntp/config");
    assert.equal(apiClient.pageShows("ntp"), true);
  });
});
