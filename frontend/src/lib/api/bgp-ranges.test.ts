import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  afiFamily,
  bgpFieldRanges,
  bgpRange,
  BMP_TARGET_RANGE_KEYS,
  isIbgpRemoteAs,
  labeledUnicastConflict,
  NEIGHBOR_AF_RANGE_KEYS,
  NEIGHBOR_RANGE_KEYS,
  OVERVIEW_RANGE_KEYS,
  PARAMETERS_RANGE_KEYS,
  PEER_GROUP_RANGE_KEYS,
  peerGroupMembersOf,
  peerProblem,
  remoteAsNumber,
  sameNeighborAddress,
} from "./bgp-ranges.ts";
import { RANGES } from "./bgp-test-fixtures.ts";
import { ANY_WHOLE, firstRangeProblem } from "../validators/number-range.ts";

const blank = <F extends string>(keys: Record<F, unknown>) =>
  Object.fromEntries(Object.keys(keys).map((key) => [key, ""])) as Record<F, string>;
const NEIGHBOR = bgpFieldRanges(RANGES, NEIGHBOR_RANGE_KEYS);
const EMPTY = blank(NEIGHBOR_RANGE_KEYS);
const PARAMETERS = bgpFieldRanges(RANGES, PARAMETERS_RANGE_KEYS);
const EMPTY_PARAMS = blank(PARAMETERS_RANGE_KEYS);

describe("BGP ranges", () => {
  it("come from the served table; a key the device does not serve takes any whole number", () => {
    assert.deepEqual(bgpRange(RANGES, "port"), { min: 1, max: 65535 });
    assert.equal(bgpRange({}, "port"), ANY_WHOLE);
    assert.equal(bgpRange(null, "bfd_strict_hold_time"), ANY_WHOLE);
    assert.deepEqual(bgpFieldRanges({ port: { min: 1, max: 9 } }, BMP_TARGET_RANGE_KEYS), {
      port: { min: 1, max: 9 }, minRetry: ANY_WHOLE, maxRetry: ANY_WHOLE,
    });
    // Without a served range a value is still a whole number.
    assert.equal(firstRangeProblem({ ...EMPTY, port: "1.5" }, bgpFieldRanges(null, NEIGHBOR_RANGE_KEYS))?.field, "port");
    assert.equal(firstRangeProblem({ ...EMPTY, port: "99999999" }, bgpFieldRanges(null, NEIGHBOR_RANGE_KEYS)), null);
  });

  it("accepts empty values and the served bounds", () => {
    assert.equal(firstRangeProblem(EMPTY, NEIGHBOR), null);
    assert.equal(
      firstRangeProblem(
        {
          ...EMPTY,
          ebgpMultihop: "255",
          ttlSecurityHops: "1",
          port: "65535",
          advertisementInterval: "0",
          connect: "0",
          keepalive: "1",
          holdtime: "0",
          bfdHoldTime: "4294967295",
          localAs: "4294967294",
          remoteAs: "4294967294",
          treatAsWithdraw: "255",
        },
        NEIGHBOR,
      ),
      null,
    );
  });

  it("rejects values outside the served range or that are not whole numbers", () => {
    assert.equal(firstRangeProblem({ ...EMPTY, ebgpMultihop: "256" }, NEIGHBOR)?.field, "ebgpMultihop");
    assert.equal(firstRangeProblem({ ...EMPTY, ttlSecurityHops: "255" }, NEIGHBOR)?.field, "ttlSecurityHops");
    assert.equal(firstRangeProblem({ ...EMPTY, port: "0" }, NEIGHBOR)?.field, "port");
    assert.equal(firstRangeProblem({ ...EMPTY, advertisementInterval: "601" }, NEIGHBOR)?.field, "advertisementInterval");
    assert.equal(firstRangeProblem({ ...EMPTY, keepalive: "0" }, NEIGHBOR)?.field, "keepalive");
    assert.equal(firstRangeProblem({ ...EMPTY, holdtime: "1e3" }, NEIGHBOR)?.field, "holdtime");
    assert.equal(firstRangeProblem({ ...EMPTY, bfdHoldTime: "0" }, NEIGHBOR)?.field, "bfdHoldTime");
    assert.equal(firstRangeProblem({ ...EMPTY, localAs: "4294967295" }, NEIGHBOR)?.field, "localAs");
    assert.equal(firstRangeProblem({ ...EMPTY, treatAsWithdraw: "0" }, NEIGHBOR)?.field, "treatAsWithdraw");
    assert.deepEqual(firstRangeProblem({ ...EMPTY, connect: "-1" }, NEIGHBOR)?.range, { min: 0, max: 65535 });
    const group = bgpFieldRanges(RANGES, PEER_GROUP_RANGE_KEYS);
    assert.equal(firstRangeProblem({ ...blank(PEER_GROUP_RANGE_KEYS), bfdHoldTime: "1.5" }, group)?.field, "bfdHoldTime");
    assert.equal(firstRangeProblem({ ...blank(PEER_GROUP_RANGE_KEYS), localAs: "0" }, group)?.field, "localAs");
    const overview = bgpFieldRanges(RANGES, OVERVIEW_RANGE_KEYS);
    assert.equal(firstRangeProblem({ systemAs: "", keepalive: "65536", holdtime: "" }, overview)?.field, "keepalive");
    assert.equal(firstRangeProblem({ systemAs: "4294967295", keepalive: "", holdtime: "" }, overview)?.field, "systemAs");
  });

  it("checks the neighbor address-family numbers", () => {
    const ranges = bgpFieldRanges(RANGES, NEIGHBOR_AF_RANGE_KEYS);
    assert.equal(firstRangeProblem({ maximumPrefixOut: "", maximumPrefix: "1", allowasIn: "10", weight: "65535" }, ranges), null);
    assert.equal(firstRangeProblem({ maximumPrefixOut: "", maximumPrefix: "", allowasIn: "11", weight: "" }, ranges)?.field, "allowasIn");
    assert.equal(firstRangeProblem({ maximumPrefixOut: "", maximumPrefix: "", allowasIn: "", weight: "0" }, ranges)?.field, "weight");
    assert.equal(firstRangeProblem({ maximumPrefixOut: "", maximumPrefix: "NaN", allowasIn: "", weight: "" }, ranges)?.field, "maximumPrefix");
  });

  it("checks the page parameters and BMP numbers", () => {
    assert.equal(firstRangeProblem(EMPTY_PARAMS, PARAMETERS), null);
    assert.equal(firstRangeProblem({ ...EMPTY_PARAMS, defaultLocalPref: "0" }, PARAMETERS), null);
    assert.equal(firstRangeProblem({ ...EMPTY_PARAMS, distanceInternal: "256" }, PARAMETERS)?.field, "distanceInternal");
    assert.equal(firstRangeProblem({ ...EMPTY_PARAMS, inputQueueLimit: "0" }, PARAMETERS)?.field, "inputQueueLimit");
    assert.equal(firstRangeProblem({ ...EMPTY_PARAMS, updateDelayEstablishWait: "3601" }, PARAMETERS)?.field, "updateDelayEstablishWait");
    assert.equal(firstRangeProblem({ ...EMPTY_PARAMS, updateDelayMaxDelay: "0" }, PARAMETERS), null);
    assert.equal(firstRangeProblem({ ...EMPTY_PARAMS, dampeningHalfLife: "46" }, PARAMETERS)?.field, "dampeningHalfLife");
    assert.equal(firstRangeProblem({ ...EMPTY_PARAMS, confederationIdentifier: "0" }, PARAMETERS)?.field, "confederationIdentifier");
    const bmp = bgpFieldRanges(RANGES, BMP_TARGET_RANGE_KEYS);
    assert.equal(firstRangeProblem({ port: "", minRetry: "99", maxRetry: "" }, bmp)?.field, "minRetry");
    assert.equal(firstRangeProblem({ port: "65535", minRetry: "100", maxRetry: "4294967295" }, bmp), null);
  });

  it("applies the lab verify rules across neighbor and peer-group leaves", () => {
    const base = { localAs: "", systemAs: "65000", remoteAs: "", ebgpMultihop: "", ttlSecurityHops: "", overrideCapability: false, password: "", routeReflectorClient: false };
    const peer = { address: "192.0.2.1", peerGroup: "", peerGroupRemoteAs: null, memberRemoteAs: [] };
    const n = { ...base, remoteAs: "65001" };
    assert.equal(peerProblem(base), null);
    assert.equal(peerProblem({ ...base, localAs: "65000" }), "localAsIsSystemAs");
    // Numerically, on a neighbor and a peer group alike.
    assert.equal(peerProblem({ ...base, localAs: "065000" }), "localAsIsSystemAs");
    assert.equal(peerProblem({ ...base, localAs: "65000", systemAs: "065000", members: [] }), "localAsIsSystemAs");
    // localAsIsRemoteAs compares numerically too.
    assert.equal(peerProblem({ ...base, remoteAs: "065001", localAs: "65001", neighbor: peer }), "localAsIsRemoteAs");
    assert.equal(peerProblem({ ...n, localAs: "65001", neighbor: peer }), "localAsIsRemoteAs");
    // The remote-as the neighbor inherits from its peer group counts as well.
    const inheriting = { ...peer, peerGroup: "PG", peerGroupRemoteAs: "65001" };
    assert.equal(peerProblem({ ...base, localAs: "65001", neighbor: inheriting }), "localAsIsRemoteAs");
    assert.equal(peerProblem({ ...base, localAs: "65009", neighbor: inheriting }), null);
    assert.equal(peerProblem({ ...base, localAs: "65009", neighbor: { ...inheriting, peerGroupRemoteAs: "auto" } }), null);
    assert.equal(peerProblem({ ...base, localAs: "65001" }), null);
    assert.equal(peerProblem({ ...base, ebgpMultihop: "2", ttlSecurityHops: "1" }), "multihopWithTtl");
    assert.equal(peerProblem({ ...base, overrideCapability: true, strictCapabilityMatch: true }), "overrideWithStrict");
    assert.equal(peerProblem({ ...base, password: "a b" }), "passwordWhitespace");
    assert.equal(peerProblem({ ...base, password: " ab " }), null);
    assert.equal(peerProblem({ ...base, neighbor: peer }), "remoteAsRequired");
    assert.equal(peerProblem({ ...base, neighbor: { ...peer, peerGroup: "PG" } }), "remoteAsRequired");
    assert.equal(peerProblem({ ...base, neighbor: { ...peer, peerGroup: "PG", peerGroupRemoteAs: "65002" } }), null);
    assert.equal(peerProblem({ ...n, neighbor: { ...peer, peerGroup: "PG", peerGroupRemoteAs: "65002" } }), "remoteAsOverridesPeerGroup");
    // Interface neighbors take remote-as and peer-group under the interface node.
    assert.equal(peerProblem({ ...base, neighbor: { ...peer, address: "eth0" } }), null);
    assert.equal(peerProblem({ ...n, neighbor: { ...peer, address: "eth0" } }), "interfaceRemoteAs");
    assert.equal(peerProblem({ ...base, neighbor: { ...peer, address: "eth0", peerGroup: "PG" } }), "interfaceRemoteAs");
    assert.equal(peerProblem({ ...base, ebgpMultihop: "2", neighbor: { ...peer, address: "eth0" } }), "interfaceMultihop");
    // Route-reflector-client is allowed only for iBGP peers.
    assert.equal(peerProblem({ ...n, routeReflectorClient: true, neighbor: peer }), "routeReflectorNeedsIbgp");
    assert.equal(peerProblem({ ...base, routeReflectorClient: true, neighbor: { ...peer, peerGroup: "PG", peerGroupRemoteAs: "65002" } }), "routeReflectorNeedsIbgp");
    assert.equal(peerProblem({ ...base, remoteAs: "internal", routeReflectorClient: true, neighbor: peer }), null);
    assert.equal(peerProblem({ ...base, remoteAs: "65000", routeReflectorClient: true, neighbor: peer }), null);
    assert.equal(peerProblem({ ...n, routeReflectorClient: true }), "routeReflectorNeedsIbgp");
    // Local-AS is allowed only for eBGP peers.
    assert.equal(peerProblem({ ...base, remoteAs: "65000", localAs: "65009", neighbor: peer }), "localAsNeedsEbgp");
    assert.equal(peerProblem({ ...base, localAs: "65009", neighbor: { ...peer, peerGroup: "PG", peerGroupRemoteAs: "65000" } }), "localAsNeedsEbgp");
    assert.equal(peerProblem({ ...base, remoteAs: "internal", localAs: "65009", neighbor: peer }), null);
    assert.equal(peerProblem({ ...base, remoteAs: "65000", localAs: "65009" }), "localAsNeedsEbgp");
    // Lab: only a numeric remote-as equal to the system AS is refused; `internal`, own or inherited, commits.
    assert.equal(peerProblem({ ...base, remoteAs: "065000", localAs: "65009", neighbor: peer }), "localAsNeedsEbgp");
    // Lab: `auto` counts as external — local-as commits, route-reflector-client is refused.
    assert.equal(peerProblem({ ...base, remoteAs: "auto", localAs: "65009", neighbor: peer }), null);
    assert.equal(peerProblem({ ...base, remoteAs: "auto", routeReflectorClient: true, neighbor: peer }), "routeReflectorNeedsIbgp");
    assert.equal(peerProblem({ ...base, localAs: "65009", neighbor: { ...peer, peerGroup: "PG", peerGroupRemoteAs: "internal" } }), null);
    assert.equal(peerProblem({ ...base, remoteAs: "internal", localAs: "65009" }), null);
    // Peer-group members must be all internal or all external.
    const member = { ...peer, peerGroup: "PG" };
    assert.equal(peerProblem({ ...n, neighbor: { ...member, memberRemoteAs: ["65002", null] } }), null);
    assert.equal(peerProblem({ ...n, neighbor: { ...member, memberRemoteAs: ["internal"] } }), "peerGroupMixed");
    assert.equal(peerProblem({ ...n, neighbor: { ...member, memberRemoteAs: ["65000"] } }), "peerGroupMixed");
    assert.equal(peerProblem({ ...base, remoteAs: "internal", neighbor: { ...member, memberRemoteAs: ["65000"] } }), null);
    // A peer group's members.
    assert.equal(peerProblem({ ...n, members: [{ address: "192.0.2.1", remoteAs: null, localAs: null }] }), null);
    assert.equal(peerProblem({ ...n, members: [{ address: "192.0.2.1", remoteAs: "65003", localAs: null }] }), "memberOverridesRemoteAs");
    assert.equal(peerProblem({ ...base, members: [{ address: "192.0.2.1", remoteAs: null, localAs: null }] }), "memberNeedsRemoteAs");
    assert.equal(peerProblem({ ...base, members: [{ address: "192.0.2.1", remoteAs: "65003", localAs: null }] }), null);
    assert.equal(peerProblem({ ...base, members: [{ address: "eth0", remoteAs: null, localAs: null }] }), null);
    assert.equal(peerProblem({ ...base, remoteAs: "65000", members: [{ address: "192.0.2.1", remoteAs: null, localAs: "65010" }] }), "memberLocalAsNeedsEbgp");
    assert.equal(peerProblem({ ...base, remoteAs: "065000", members: [{ address: "192.0.2.1", remoteAs: null, localAs: "65010" }] }), "memberLocalAsNeedsEbgp");
    // A member's local-as under a peer group remote-as `auto` commits (lab: auto is external).
    assert.equal(peerProblem({ ...base, remoteAs: "auto", members: [{ address: "192.0.2.1", remoteAs: null, localAs: "65010" }] }), null);
    assert.equal(peerProblem({ ...n, members: [{ address: "192.0.2.1", remoteAs: null, localAs: "65010" }] }), null);
    assert.equal(peerProblem({ ...base, remoteAs: "internal", members: [{ address: "192.0.2.1", remoteAs: null, localAs: "65010" }] }), null);
    assert.deepEqual(
      peerGroupMembersOf([
        { address: "192.0.2.1", remote_as: null, peer_group: "PG", local_as: { asn: null } },
        { address: "192.0.2.2", remote_as: "65003", peer_group: null, local_as: { asn: null } },
        { address: "192.0.2.3", remote_as: "65004", peer_group: "PG", local_as: { asn: "65010" } },
      ]),
      { PG: [{ address: "192.0.2.1", remoteAs: null, localAs: null }, { address: "192.0.2.3", remoteAs: "65004", localAs: "65010" }] },
    );
    assert.equal(labeledUnicastConflict(["ipv4-unicast", "ipv6-labeled-unicast"]), null);
    assert.equal(labeledUnicastConflict(["ipv4-unicast", "ipv4-labeled-unicast"]), "IPv4");
    assert.equal(labeledUnicastConflict(new Set(["ipv6-unicast", "ipv6-labeled-unicast"])), "IPv6");
    assert.equal(remoteAsNumber("65001"), "65001");
    assert.equal(remoteAsNumber("internal"), "");
    assert.equal(firstRangeProblem({ ...EMPTY, remoteAs: remoteAsNumber("4294967295") }, NEIGHBOR)?.field, "remoteAs");
    assert.equal(firstRangeProblem({ ...blank(PEER_GROUP_RANGE_KEYS), remoteAs: remoteAsNumber("0") }, bgpFieldRanges(RANGES, PEER_GROUP_RANGE_KEYS))?.field, "remoteAs");
    assert.equal(firstRangeProblem({ ...EMPTY, remoteAs: remoteAsNumber("external") }, NEIGHBOR), null);
  });

  it("maps an AFI to its address family", () => {
    assert.equal(afiFamily("ipv6-unicast"), "ipv6");
    assert.equal(afiFamily("ipv4-multicast"), "ipv4");
  });

  it("treats other spellings of one address or prefix as the same", () => {
    assert.equal(sameNeighborAddress("2001:DB8::1", "2001:db8::1"), true);
    assert.equal(sameNeighborAddress("2001:db8:0::1", "2001:db8::1"), true);
    assert.equal(sameNeighborAddress("2001:0db8::0001", "2001:db8::1"), true);
    assert.equal(sameNeighborAddress(" 192.0.2.1 ", "192.0.2.1"), true);
    assert.equal(sameNeighborAddress("192.0.2.1", "192.0.2.2"), false);
  });
});

describe("isIbgpRemoteAs", () => {
  it("is internal or the numeric system AS; auto and the rest are eBGP", () => {
    for (const asn of ["internal", "65000", "065000", " 65000 "]) assert.equal(isIbgpRemoteAs(asn, "65000"), true, asn);
    for (const asn of ["external", "auto", "65001", ""]) assert.equal(isIbgpRemoteAs(asn, "65000"), false, asn);
    assert.equal(isIbgpRemoteAs("65000", null), false);
    assert.equal(isIbgpRemoteAs("internal", null), true);
  });
});
