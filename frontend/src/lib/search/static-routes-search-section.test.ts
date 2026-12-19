import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { configSources } from "./config-sources";
import { walkConfig } from "./config-walker";
import { staticRouteFamilyFromSearch, staticRouteTabFromSearch } from "../query-tabs";

describe("static route search hits", () => {
  it("open the section that shows each config list", () => {
    const source = configSources.find((s) => s.id === "static-routes");
    if (!source?.hrefParams) throw new Error("static-routes search source has no hrefParams");
    const cases: Array<[string[], Record<string, string>]> = [
      [["ipv4_routes", "0", "destination"], { section: "routes", family: "ipv4" }],
      [["ipv4_routes", "0", "next_hops", "0", "address"], { section: "routes", family: "ipv4" }],
      [["ipv6_routes", "0", "destination"], { section: "routes", family: "ipv6" }],
      [["ipv6_routes", "0", "interfaces", "0", "interface"], { section: "routes", family: "ipv6" }],
      [["route_map"], { section: "routes", family: "ipv4" }],
      [["arp_interfaces", "0", "entries", "0", "mac_address"], { section: "arp" }],
      [["multicast_routes", "0", "prefix"], { section: "mroute" }],
      [["routing_tables", "0", "description"], { section: "tables" }],
      [["routing_tables", "0", "ipv6_routes", "0", "destination"], { section: "tables" }],
      [["neighbor_proxy", "arp_entries", "0", "ip_address"], { section: "neighbor-proxy" }],
      [["neighbor_proxy", "nd_entries", "0", "ipv6_address"], { section: "neighbor-proxy" }],
    ];
    for (const [path, params] of cases) assert.deepEqual(source.hrefParams(path), params, path.join("."));
  });

  it("an IPv6 route hit opens the routes section on the IPv6 list the page reads from the URL", () => {
    const source = configSources.find((s) => s.id === "static-routes");
    if (!source?.hrefParams) throw new Error("static-routes search source has no hrefParams");
    const hits = walkConfig(
      {
        ipv4_routes: [{ destination: "198.51.100.0/24" }],
        ipv6_routes: [{ destination: "2001:db8:100::/48" }],
      },
      { sourceId: source.id, feature: source.feature, hrefBase: source.hrefBase, hrefParams: source.hrefParams },
    );
    const params = (prefix: string) => {
      const hit = hits.find((h) =>
        (((h.data as { path?: string[] } | undefined)?.path) ?? []).join(".").startsWith(prefix),
      );
      if (!hit) throw new Error(`no hit under ${prefix}`);
      const search = new URL(hit.href, "http://x").searchParams;
      return [staticRouteTabFromSearch((k) => search.get(k)), staticRouteFamilyFromSearch((k) => search.get(k))];
    };
    assert.deepEqual(params("ipv6_routes"), ["routes", "ipv6"]);
    assert.deepEqual(params("ipv4_routes"), ["routes", "ipv4"]);
  });

  it("the family reader takes only the two families", () => {
    const get = (value: string | null) => (key: string) => (key === "family" ? value : null);
    assert.equal(staticRouteFamilyFromSearch(get("ipv6")), "ipv6");
    assert.equal(staticRouteFamilyFromSearch(get("ipv4")), "ipv4");
    assert.equal(staticRouteFamilyFromSearch(get("ipv7")), null);
    assert.equal(staticRouteFamilyFromSearch(get(null)), null);
  });
});
