import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DHCPLease } from "@/lib/api/dhcp-server";
import {
  effectiveFilter,
  leaseMatchesSubnetFilter,
  leaseStateFilterOptions,
  leaseStateLabelKey,
  leaseSubnet,
  networkLeases,
  type LeaseNetwork,
} from "./dhcp-leases";

const SUBNET_A = "192.0.2.0/24";
const SUBNET_B = "198.51.100.0/24";

const lan: LeaseNetwork = { name: "LAN", subnets: [{ subnet: SUBNET_A }, { subnet: SUBNET_B }] };

function lease(ip_address: string, pool: string, state = "active"): DHCPLease {
  return {
    ip_address,
    mac_address: "00:53:00:00:00:01",
    state,
    lease_start: "",
    lease_expiration: "",
    remaining: "",
    pool,
    origin: "local",
  };
}

describe("lease subnet filter", () => {
  it("keeps a lease in subnet A when filtered by A and drops it when filtered by B", () => {
    const l = lease("192.0.2.15", "LAN");
    assert.equal(leaseMatchesSubnetFilter(l, SUBNET_A), true);
    assert.equal(leaseMatchesSubnetFilter(l, SUBNET_B), false);
    assert.equal(leaseMatchesSubnetFilter(l, "all"), true);
  });
});

describe("network leases", () => {
  it("keeps a lease whose pool is the network name", () => {
    const l = lease("203.0.113.9", "LAN");
    assert.deepEqual(networkLeases([l], lan), [l]);
  });

  it("keeps a lease whose IP is in one of the network's subnets", () => {
    const l = lease("198.51.100.20", "renamed");
    assert.deepEqual(networkLeases([l], lan), [l]);
  });

  it("drops a lease of another network", () => {
    const other = lease("203.0.113.9", "GUEST");
    assert.deepEqual(networkLeases([other], lan), []);
  });

  it("returns nothing without a current network", () => {
    assert.deepEqual(networkLeases([lease("192.0.2.15", "LAN")], undefined), []);
  });
});

describe("lease subnet column", () => {
  it("names the subnet that holds the lease IP", () => {
    assert.equal(leaseSubnet(lease("198.51.100.20", "LAN"), lan), SUBNET_B);
  });

  it("is null for a lease outside every subnet", () => {
    assert.equal(leaseSubnet(lease("203.0.113.9", "LAN"), lan), null);
  });
});

describe("lease state options and labels", () => {
  it("offers the seven 1.4 states plus rejected, plus an unknown present state once", () => {
    const options = leaseStateFilterOptions([
      lease("192.0.2.1", "LAN", "active"),
      lease("192.0.2.2", "LAN", "weird"),
      lease("192.0.2.3", "LAN", "weird"),
    ]);
    for (const s of ["active", "free", "expired", "released", "abandoned", "reset", "backup", "rejected"]) {
      assert.ok(options.includes(s), s);
    }
    assert.equal(options.filter((o) => o === "weird").length, 1);
    assert.equal(options.length, 9);
  });

  it("maps known states to message keys and unknown states to null", () => {
    assert.equal(leaseStateLabelKey("active"), "page.active");
    assert.equal(leaseStateLabelKey("expired"), "page.expired");
    assert.equal(leaseStateLabelKey("rejected"), "page.leaseStates.rejected");
    assert.equal(leaseStateLabelKey("weird"), null);
    assert.equal(leaseStateLabelKey("toString"), null);
    assert.equal(leaseStateLabelKey("__proto__"), null);
  });
});

describe("effectiveFilter", () => {
  it("keeps a value that is still offered", () => {
    assert.equal(effectiveFilter(SUBNET_A, [SUBNET_A, SUBNET_B]), SUBNET_A);
  });

  it("falls back to all for a subnet of another network or one a refresh dropped", () => {
    assert.equal(effectiveFilter("203.0.113.0/24", [SUBNET_A, SUBNET_B]), "all");
    assert.equal(effectiveFilter(SUBNET_A, []), "all");
  });

  it("falls back to all for a lease state no longer present", () => {
    assert.equal(effectiveFilter("weird", leaseStateFilterOptions([lease("192.0.2.5", "LAN")])), "all");
    assert.equal(effectiveFilter("all", [SUBNET_A]), "all");
  });
});
