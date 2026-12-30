import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SiteUpdatesSummary } from "@/lib/api/system-updates";
import { siteUpdatesView, type SiteAnswer } from "./useSiteUpdates";

const summary = { instances: [] } as unknown as SiteUpdatesSummary;
const about = (siteId: string, error: SiteAnswer["error"] = null): SiteAnswer => ({ siteId, summary, error });
const NOTHING = { summary: null, loading: false, error: null };

describe("what is shown of a site's update check", () => {
  it("is an answer about that site only", () => {
    assert.deepEqual(siteUpdatesView(about("a"), null, "a"), { summary, loading: false, error: null });
    assert.deepEqual(siteUpdatesView(about("a", "why"), null, "b"), { ...NOTHING, loading: true });
    assert.deepEqual(siteUpdatesView(null, null, "a"), { ...NOTHING, loading: true });
    assert.deepEqual(siteUpdatesView(about("a"), null, null), NOTHING);
  });

  it("keeps the last summary while the site is checked again, without the last failure", () => {
    assert.deepEqual(siteUpdatesView(about("a", "why"), "a", "a"), { summary, loading: true, error: null });
    // A re-check of the site shown before says nothing about this one.
    assert.deepEqual(siteUpdatesView(about("a", "why"), "b", "a"), { summary, loading: false, error: "why" });
  });
});
