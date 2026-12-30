import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { apiClient } from "@/lib/api/client";
import { FeatureGroup } from "@/lib/api/user-management";
import { INTERFACE_TYPE_FEATURES } from "@/lib/interface-types";
import { navigation } from "@/lib/navigation";
import {
  INFRASTRUCTURE_FEATURES, MULTICAST_FEATURES, PAGE_FEATURES, STATIC_FAILOVER_FEATURES, UNICAST_PROTOCOL_FEATURES, readableTabs,
} from "@/lib/page-features";
import { historyShown } from "@/components/config/commit-history";
import { englishSearchI18n } from "./i18n";
import { buildDynamicSearchIndex } from "./indexers";
import { buildNavigationIndex, openable } from "./navigation-index";

/** The endpoints the index asks a user who may read only this feature. */
async function askedWith(feature: FeatureGroup): Promise<string[]> {
  const asked: string[] = [];
  const { get } = apiClient;
  const { warn } = console;
  apiClient.get = (async (endpoint: string) => {
    asked.push(endpoint.split("?")[0]);
    throw new Error("not under test");
  }) as typeof apiClient.get;
  console.warn = () => {};
  try {
    await buildDynamicSearchIndex(englishSearchI18n, (other) => other === feature);
  } finally {
    apiClient.get = get;
    console.warn = warn;
  }
  return asked;
}

const BACKEND = "../backend/routers";

/** The permission each config read of the backend asks for, by endpoint. */
function backendPermissions(): Map<string, string> {
  const found = new Map<string, string>();
  for (const file of readdirSync(BACKEND, { recursive: true, encoding: "utf8" })) {
    if (!file.endsWith(".py")) continue;
    const source = readFileSync(`${BACKEND}/${file}`, "utf8");
    // Two files build one router for each family, or for each kind of list with its own permission.
    for (const [, kind, permission] of source.matchAll(/^    "([\w-]+)": FeatureGroup\.(\w+),$/gm)) {
      found.set(`/vyos/${kind}/config`, permission);
    }
    const prefixes = [...source.matchAll(/prefix=f?"([^"]+)"/g)].flatMap(([, prefix]) =>
      prefix.includes("{family}") ? ["ipv4", "ipv6"].map((family) => prefix.replace("{family}", family)) : [prefix],
    );
    const read = /@router\.get\(\s*"\/config"[\s\S]*?require_read_permission\(\s*\w+,\s*FeatureGroup\.(\w+)/.exec(source);
    if (read) for (const prefix of prefixes) found.set(`${prefix}/config`, read[1]);
  }
  return found;
}

/** Every menu entry that names a page. */
const pages = navigation.flatMap((item) => [item, ...(item.children ?? [])]);

describe("what the search index asks and offers by permission", () => {
  it("asks each config with the permission its route checks", { skip: !existsSync(BACKEND) }, async () => {
    const checked = backendPermissions();
    const missing = new Set<string>();
    let asked = 0;
    for (const feature of Object.values(FeatureGroup)) {
      for (const endpoint of await askedWith(feature)) {
        if (endpoint === "/vyos/show/all-interfaces") continue; // any grant opens it
        asked += 1;
        if (!checked.has(endpoint)) missing.add(endpoint);
        else assert.equal(checked.get(endpoint), feature, endpoint);
      }
    }
    assert.deepEqual([...missing], []);
    assert.ok(asked > 50);
  });

  it("offers a page, its tabs and its fields only to a user who may open it", () => {
    const paths = (...granted: FeatureGroup[]) =>
      new Set(openable(buildNavigationIndex(), (feature) => granted.includes(feature)).map((page) => page.href!.split("?")[0]));
    assert.deepEqual([...paths()], ["/"]);
    assert.deepEqual([...paths(FeatureGroup.SYSTEM)].sort(), ["/", "/system/settings"]);
    assert.deepEqual([...paths(FeatureGroup.FIREWALL_GLOBAL_OPTIONS)].sort(), ["/", "/firewall/global-options"]);
    // A page of several features opens with any one of them, as in the menu.
    for (const [entry, features] of Object.entries(PAGE_FEATURES)) {
      const page = pages.find(({ requiredPermission }) => requiredPermission === entry)?.href;
      assert.ok(page, entry);
      for (const feature of features) assert.ok(paths(feature).has(page), `${page} with ${feature}`);
    }
  });

  it("offers a setting only to a user who may open the page that has it", () => {
    const fields = (...granted: FeatureGroup[]) =>
      openable(buildNavigationIndex(), (feature) => granted.includes(feature)).filter(({ kind }) => kind === "ui-field").map((field) => field.href!.split("?")[0]);
    const all = buildNavigationIndex().filter(({ kind }) => kind === "ui-field");
    const system = fields(FeatureGroup.SYSTEM);
    const firewall = fields(FeatureGroup.FIREWALL_GLOBAL_OPTIONS);
    assert.deepEqual([...new Set(system)], ["/system/settings"]);
    assert.deepEqual([...new Set(firewall)], ["/firewall/global-options"]);
    assert.equal(system.length + firewall.length, all.length);
  });

  it("offers a tab only to a user the page shows it to", () => {
    // The parameter that names a tab, and the table the page's own list goes by.
    const TABLES: Record<string, [string, Record<string, readonly FeatureGroup[]>]> = {
      "/network/interfaces": ["type", INTERFACE_TYPE_FEATURES],
      "/routing/unicast-protocols": ["protocol", UNICAST_PROTOCOL_FEATURES],
      "/routing/infrastructure": ["section", INFRASTRUCTURE_FEATURES],
    };
    let checked = 0;
    for (const { title, requiredPermission, sections = [] } of pages) {
      for (const section of sections) {
        const name = `${title}: ${section.id}`;
        if (section.href === "/system/settings" && section.searchParams?.tab === "history") continue; // below
        if (!requiredPermission || !(requiredPermission in PAGE_FEATURES)) {
          assert.equal(section.features, undefined, `${name} goes by its page`);
          continue;
        }
        const [parameter, table] = TABLES[section.href] ?? [];
        const expected = table ? table[section.searchParams?.[parameter!] ?? ""] : STATIC_FAILOVER_FEATURES.static;
        assert.ok(expected, name);
        assert.deepEqual(section.features, expected, name);
        checked += 1;
      }
    }
    assert.ok(checked > 40);

    const tabs = (...granted: FeatureGroup[]) => openable(buildNavigationIndex(), (feature) => granted.includes(feature)).map((page) => page.href);
    assert.deepEqual(tabs(FeatureGroup.OSPF).sort(), ["/", "/routing/unicast-protocols", "/routing/unicast-protocols?protocol=ospf"]);
    assert.deepEqual(tabs(FeatureGroup.FAILOVER).sort(), ["/", "/routing/static-failover"]);

    // The commit history needs more than its page, and the page's own rule says what.
    const history = "/system/settings?tab=history";
    for (const granted of [[FeatureGroup.SYSTEM], [FeatureGroup.CONFIGURATION], [FeatureGroup.SYSTEM, FeatureGroup.CONFIGURATION]]) {
      const shown = granted.includes(FeatureGroup.SYSTEM) && historyShown((feature) => granted.includes(feature));
      assert.equal(tabs(...granted).includes(history), shown, granted.join());
    }
  });

  it("opens a page of several features by the features of its tabs, and lists only the readable ones", () => {
    for (const [entry, table, name, file] of [
      [FeatureGroup.UNICAST_PROTOCOLS, UNICAST_PROTOCOL_FEATURES, "UNICAST_PROTOCOL_FEATURES", "unicast-protocols/page.tsx"],
      [FeatureGroup.STATIC_ROUTES, STATIC_FAILOVER_FEATURES, "STATIC_FAILOVER_FEATURES", "static-failover/layout.tsx"],
      [FeatureGroup.ROUTING_INFRASTRUCTURE, INFRASTRUCTURE_FEATURES, "INFRASTRUCTURE_FEATURES", "infrastructure/page.tsx"],
      [FeatureGroup.MULTICAST, MULTICAST_FEATURES, "MULTICAST_FEATURES", "multicast/page.tsx"],
    ] as const) {
      assert.deepEqual([...PAGE_FEATURES[entry]].sort(), Object.values(table).flat().sort(), entry);
      const calls = readFileSync(`src/app/routing/${file}`, "utf8").match(/readableTabs\([^)]*\)/g);
      assert.deepEqual(calls, [`readableTabs(${name}, canRead)`], file);
    }
    assert.deepEqual(readableTabs(MULTICAST_FEATURES, (feature) => feature !== FeatureGroup.PIM), ["igmp-proxy", "pim6"]);
  });
});
