import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { configSources } from "./config-sources";
import { ipsecTab } from "./config-tabs";
import { walkConfig } from "./config-walker";

describe("IPsec search hits", () => {
  it("open the tab that shows each config section", () => {
    const cases: Array<[string[], string]> = [
      [["site_to_site_peers", "0", "ike_group"], "s2s"],
      [["site_to_site_peers", "0", "authentication", "mode"], "s2s"],
      [["site_to_site_peers", "0", "default_esp_group"], "s2s"],
      [["ike_groups", "0", "proposals", "0", "encryption"], "ike"],
      [["esp_groups", "0", "pfs"], "esp"],
      [["authentication", "psk", "0", "secret_type"], "auth"],
      [["authentication", "ppk", "0"], "auth"],
      [["remote_access", "connections", "0", "pools", "0"], "ra"],
      [["remote_access", "connections", "0", "authentication", "server_mode"], "ra"],
      [["remote_access", "pools", "0", "prefix"], "pools"],
      [["remote_access", "radius", "servers", "0", "address"], "settings"],
      [["remote_access", "radius", "nas_identifier"], "settings"],
      [["remote_access", "dhcp", "server"], "settings"],
      [["profiles", "0", "ike_group"], "settings"],
      [["options", "interface"], "settings"],
      [["log", "level"], "settings"],
      [["interfaces", "0"], "settings"],
      [["disable_uniqreqids"], "settings"],
      [["totals", "profiles"], "s2s"],
    ];
    for (const [path, tab] of cases) assert.equal(ipsecTab(path), tab, path.join("."));
  });

  it("puts the tab into the hits the config walker builds", () => {
    const source = configSources.find((s) => s.id === "ipsec");
    if (!source?.hrefParams) throw new Error("ipsec search source has no hrefParams");
    const hits = walkConfig(
      {
        site_to_site_peers: [{ name: "peer-a", ike_group: "IKE-A" }],
        remote_access: { connections: [], pools: [{ name: "pool-a", prefix: "10.0.0.0/24" }], radius: { nas_identifier: "nas-a" } },
        profiles: [{ name: "prof-a" }],
      },
      { sourceId: source.id, feature: source.feature, hrefBase: source.hrefBase, hrefParams: source.hrefParams },
    );
    const href = (match: (path: string[]) => boolean) =>
      hits.find((hit) => match(((hit.data as { path?: string[] } | undefined)?.path) ?? []))?.href ?? "";
    assert.match(href((p) => p.join(".") === "site_to_site_peers.0.ike_group"), /[?&]tab=s2s(&|$)/);
    assert.match(href((p) => p.join(".") === "remote_access.pools.0.prefix"), /[?&]tab=pools(&|$)/);
    assert.match(href((p) => p.join(".") === "remote_access.radius.nas_identifier"), /[?&]tab=settings(&|$)/);
    assert.match(href((p) => p.join(".") === "profiles.0"), /[?&]tab=settings(&|$)/);
  });
});
