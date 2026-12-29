import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

// Every screen that holds an unsaved drag order of rules shows the one RuleReorderBanner. The hosts
// are found by what they do (a drag context and a call of a service's reorder method), so a new
// rule list cannot bring its own banner. Not followed: a reorder sent through a function that is
// not named `reorder...`.
const SRC = new URL("../../", import.meta.url);
const MESSAGES = new URL("../../../messages/", import.meta.url);
const SHARED = "components/ui/rule-reorder-banner.tsx";
const files = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .map((path) => path.replaceAll("\\", "/"))
  .filter((path) => path.endsWith(".tsx"));
const read = (path: string) => readFileSync(new URL(path, SRC), "utf8");
const catalog = (locale: string, name: string) => JSON.parse(readFileSync(new URL(`${locale}/${name}.json`, MESSAGES), "utf8"));

const hosts = files.filter((path) => {
  const source = read(path);
  return /<DndContext\b/.test(source) && /\.reorder\w*\(/.test(source);
});

describe("the rule reorder banner", () => {
  it("finds the screens that hold an unsaved rule order", () => {
    assert.deepEqual(
      hosts.sort(),
      [
        "app/firewall/bridge/page.tsx",
        "app/firewall/policies/page.tsx",
        "app/firewall/zones/page.tsx",
        "app/network/nat/page.tsx",
        "app/policies/access-list/page.tsx",
        "app/policies/local-route/page.tsx",
        "app/policies/prefix-list/page.tsx",
        "app/policies/route-map/page.tsx",
        "app/policies/route/page.tsx",
        "components/policies/PolicyListContent.tsx",
        "components/system/settings/ConntrackPanel.tsx",
      ],
    );
  });

  it("is the only reorder banner, shown once by every such screen", () => {
    assert.deepEqual(files.filter((path) => /reorder-?banner/i.test(path)), [SHARED]);
    for (const path of hosts) {
      const host = read(path);
      assert.match(host, /import \{ RuleReorderBanner \} from "@\/components\/ui\/rule-reorder-banner";/, path);
      assert.equal(host.match(/<RuleReorderBanner\n/g)?.length, 1, path);
      // The banner sits in the page, not floating over it.
      assert.doesNotMatch(host, /\bfixed bottom-/, path);
    }
    // Nothing else draws the banner or reads its texts.
    for (const path of files) {
      if (path === SHARED) continue;
      const source = read(path);
      assert.doesNotMatch(source, /\bruleReorder\./, path);
      if (!hosts.includes(path)) assert.doesNotMatch(source, /<RuleReorderBanner\b/, path);
    }
  });

  it("holds its texts once, in the common catalog", () => {
    const banner = read(SHARED);
    assert.deepEqual(
      [...banner.matchAll(/\bt\("([\w.]+)"/g)].map((m) => m[1]),
      ["ruleReorder.title", "ruleReorder.renumbered", "cancel", "ruleReorder.saving", "ruleReorder.save"],
    );
    for (const locale of ["en", "zh-CN"]) {
      const common = catalog(locale, "common");
      assert.deepEqual(Object.keys(common.ruleReorder), ["title", "renumbered", "save", "saving"], locale);
      assert.ok(common.ruleReorder.renumbered.includes("{count"), locale);
      for (const [name, group] of [
        ["accessList", "banner"],
        ["prefixList", "banner"],
        ["routeMap", "reorder"],
        ["routePolicy", "reorderBanner"],
        ["localRoute", "banner"],
        ["firewallCommon", "reorderBanner"],
        ["nat", "reorder"],
      ]) {
        assert.equal(group in catalog(locale, name), false, `${locale} ${name}`);
      }
      assert.deepEqual(Object.keys(catalog(locale, "policyList").reorder), ["failed"], locale);
    }
  });

  it("is never shown with nothing to renumber", () => {
    // Each of these screens drops an order dragged back to one that renumbers no rule.
    assert.match(read("app/firewall/bridge/page.tsx"), /setReorderedRules\(moved\.some\(\(rule, index\) => rule\.rule_number !== REORDER_BASE \+ index\) \? moved : null\);/);
    assert.match(read("app/network/nat/page.tsx"), /setReorder\(unchanged \? null : \{ type: listType, rules: moved \}\);/);
    assert.match(read("components/system/settings/ConntrackPanel.tsx"), /if \(renumberedCount\(moved\) === 0\) \{\n\s*clearReorder\(\);\n\s*return;/);
  });

  it("counts the rules an order renumbers", () => {
    assert.match(read("app/firewall/bridge/page.tsx"), /<RuleReorderBanner\n\s*count=\{renumbered\}\n/);
    assert.match(read("app/network/nat/page.tsx"), /<RuleReorderBanner\n\s*count=\{reorderMoveCount\(pendingOrder\.map\(\(rule\) => rule\.rule_number\)\)\}\n/);
    const panel = read("components/system/settings/ConntrackPanel.tsx");
    assert.match(panel, /familiesOf\(rules\)\.reduce\(\(count, family\) => count \+ reorderMoveCount\(orderOf\(rules, family\)\), 0\)/);
    assert.match(panel, /<RuleReorderBanner\n\s*count=\{renumberedCount\(reordered\)\}\n\s*saving=\{busy\}\n\s*error=\{reorderError\}/);
  });
});
