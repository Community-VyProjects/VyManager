import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { configSources } from "./config-sources";

describe("static route search hits", () => {
  it("open the section that shows each config list", () => {
    const source = configSources.find((s) => s.id === "static-routes");
    if (!source?.hrefParams) throw new Error("static-routes search source has no hrefParams");
    const cases: Array<[string[], string]> = [
      [["ipv4_routes", "0", "destination"], "routes"],
      [["arp_interfaces", "0", "entries", "0", "mac_address"], "arp"],
      [["multicast_routes", "0", "prefix"], "mroute"],
      [["routing_tables", "0", "description"], "tables"],
      [["neighbor_proxy", "arp_entries", "0", "ip_address"], "neighbor-proxy"],
      [["neighbor_proxy", "nd_entries", "0", "ipv6_address"], "neighbor-proxy"],
    ];
    for (const [path, section] of cases) assert.deepEqual(source.hrefParams(path), { section }, path.join("."));
  });
});
