import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { reachabilityOf, type InstanceUpdateState, type InstanceUpdateStatus } from "./system-updates";

const read = (path: string) => readFileSync(`src/components/${path}`, "utf8");

describe("system updates", () => {
  it("takes a router that answered for reachable, whatever its update check said", () => {
    const expected: Record<InstanceUpdateState, string> = {
      ok: "reachable",
      not_configured: "reachable",
      check_failed: "reachable",
      unreachable: "unreachable",
      error: "unreachable",
      inactive: "inactive",
    };
    for (const [status, reach] of Object.entries(expected)) {
      assert.equal(reachabilityOf({ status } as InstanceUpdateStatus), reach, status);
    }
    assert.equal(reachabilityOf(undefined), "unknown");
  });

  it("shows the connected router's check in its settings card, for the URL the router has and not a staged one", () => {
    assert.match(read("system/settings/RouterUpdateStatus.tsx"), /systemUpdatesService\.getActiveInstanceUpdates\(\)/);
    assert.match(
      read("system/settings/AdvancedCards.tsx"),
      /\{!editing && config\.update_check\?\.url && \(\s*<RouterUpdateStatus key=\{config\.update_check\.url\} url=\{config\.update_check\.url\} onUrlChanged=\{onRefresh\} \/>/,
    );
    assert.match(read("system/settings/RouterUpdateStatus.tsx"), /if \(info\.check_url !== url\) return null;/);
    assert.match(read("system/settings/RouterUpdateStatus.tsx"), /if \(answer\.check_url !== url\) void onUrlChanged\(\);/);
  });

  it("calls a site up to date only when every router is", () => {
    assert.match(read("sites/SiteUpdatesPanel.tsx"), /summary\.up_to_date === summary\.total\s*\? t\("updates\.allUpToDate"\)/);
  });
});
