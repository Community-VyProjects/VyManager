import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  BFD_RANGE_KEYS,
  bfdDeleteOps,
  bfdDeleteSubjectPresent,
  bfdPeerFields,
  bfdPeerMinimumTtl,
  bfdPeerOps,
  bfdPeerProblem,
  bfdProfileFields,
  bfdProfileOps,
  bfdProfileProblem,
  bfdProfileUsers,
  type BfdPeerFields,
  type BfdProfileFields,
} from "./bfd-save-ops";
import { bfdService, type BfdBatchOperation, type BfdPeer, type BfdProfile, type BfdRanges } from "./bfd";
import { apiClient } from "./client";

/** As the capabilities serve them. */
const RANGES: BfdRanges = {
  transmit: { min: 10, max: 60000 },
  receive: { min: 10, max: 60000 },
  echo_interval: { min: 10, max: 60000 },
  multiplier: { min: 2, max: 255 },
  minimum_ttl: { min: 1, max: 254 },
};

const EMPTY_INTERVAL = { echo_interval: null, multiplier: null, receive: null, transmit: null };

function peer(over: Partial<BfdPeer> = {}): BfdPeer {
  return {
    address: "192.0.2.1",
    echo_mode: false,
    interval: EMPTY_INTERVAL,
    minimum_ttl: null,
    multihop: false,
    passive: false,
    profile: null,
    shutdown: false,
    source: { address: null, interface: null },
    vrf: null,
    ...over,
  };
}

function profile(over: Partial<BfdProfile> = {}): BfdProfile {
  return {
    name: "CORE",
    echo_mode: false,
    interval: EMPTY_INTERVAL,
    minimum_ttl: null,
    passive: false,
    shutdown: false,
    ...over,
  };
}

const FULL_PEER = peer({
  address: "192.0.2.1",
  interval: { echo_interval: 50, multiplier: 3, receive: 300, transmit: 300 },
  minimum_ttl: 10,
  multihop: true,
  passive: true,
  profile: "CORE",
  shutdown: true,
  source: { address: "192.0.2.2", interface: null },
  vrf: "BLUE",
});

const FULL_PROFILE = profile({
  echo_mode: true,
  interval: { echo_interval: 50, multiplier: 3, receive: 300, transmit: 300 },
  minimum_ttl: 10,
  passive: true,
  shutdown: true,
});

function peerFields(over: Partial<BfdPeerFields> = {}, base: BfdPeer | null = null): BfdPeerFields {
  return { ...bfdPeerFields(base), ...over };
}

function profileFields(over: Partial<BfdProfileFields> = {}, base: BfdProfile | null = null): BfdProfileFields {
  return { ...bfdProfileFields(base), ...over };
}

describe("addresses", () => {
  const address = (value: string) => bfdPeerProblem(null, peerFields({ address: value, sourceAddress: "2001:db8::2" }), RANGES, []);

  it("takes IPv4 and IPv6 as the lab ip-address validator does", () => {
    for (const ok of ["192.0.2.1", "2001:db8::1", "::1"]) {
      assert.equal(address(ok), null, ok);
    }
    for (const bad of ["foo.bar", "999.1.1.1", "1.2.3", "2001:db8::1::2", "fe80::1%eth0", "::ffff:192.0.2.1"]) {
      assert.deepEqual(address(bad), { problem: "addressInvalid", params: {} }, bad);
    }
  });

  it("finds a configured peer whatever its IPv6 spelling", () => {
    assert.deepEqual(bfdPeerProblem(null, peerFields({ address: "2001:DB8:0::1", sourceAddress: "2001:db8::2" }), RANGES, ["2001:db8::1"]), { problem: "addressExists", params: { name: "2001:db8::1" } });
    assert.equal(bfdPeerProblem(null, peerFields({ address: "2001:db8::3", sourceAddress: "2001:db8::2" }), RANGES, ["2001:db8::1"]), null);
  });
});

describe("profile check", () => {
  it("takes the lab tag syntax, underscores included", () => {
    assert.equal(bfdProfileProblem(null, profileFields({ name: "fast_detect" }), RANGES, []), null);
    assert.equal(bfdProfileProblem(null, profileFields({ name: "a".repeat(32) }), RANGES, []), null);
    assert.deepEqual(bfdProfileProblem(null, profileFields({ name: "  " }), RANGES, []), { problem: "nameRequired", params: {} });
    for (const bad of ["a b", "a.b", "a".repeat(33)]) {
      assert.deepEqual(bfdProfileProblem(null, profileFields({ name: bad }), RANGES, []), { problem: "nameInvalid", params: {} }, bad);
    }
  });

  it("rejects a name already configured, trimmed and case-sensitive", () => {
    assert.deepEqual(bfdProfileProblem(null, profileFields({ name: " CORE " }), RANGES, ["CORE"]), { problem: "nameExists", params: { name: "CORE" } });
    assert.equal(bfdProfileProblem(null, profileFields({ name: "core" }), RANGES, ["CORE"]), null);
    assert.equal(bfdProfileProblem(FULL_PROFILE, profileFields({}, FULL_PROFILE), RANGES, ["CORE"]), null);
  });

  it("checks both ends of every range", () => {
    for (const [field, served] of Object.entries(BFD_RANGE_KEYS)) {
      const key = field as keyof typeof BFD_RANGE_KEYS;
      const range = RANGES[served];
      for (const ok of [String(range.min), String(range.max), ` ${range.min} `]) {
        assert.equal(bfdProfileProblem(null, profileFields({ name: "P", [key]: ok }), RANGES, []), null, `${key}=${ok}`);
      }
      for (const bad of [String(range.min - 1), String(range.max + 1), "1e1", "2.5", "x"]) {
        assert.deepEqual(
          bfdProfileProblem(null, profileFields({ name: "P", [key]: bad }), RANGES, []),
          { problem: "range", params: { ...range }, field: key },
          `${key}=${bad}`,
        );
      }
    }
  });
});

describe("peer check (lab verify rules, proven on 1.4 and 1.5)", () => {
  const ok = (over: Partial<BfdPeerFields>) => bfdPeerProblem(null, peerFields({ address: "192.0.2.1", ...over }), RANGES, []);

  it("requires a valid, new address", () => {
    assert.deepEqual(ok({ address: " " }), { problem: "addressRequired", params: {} });
    assert.deepEqual(ok({ address: "foo.bar" }), { problem: "addressInvalid", params: {} });
    assert.deepEqual(ok({ address: "999.1.1.1" }), { problem: "addressInvalid", params: {} });
    assert.deepEqual(bfdPeerProblem(null, peerFields({ address: "2001:DB8::1", sourceAddress: "2001:db8::2" }), RANGES, ["2001:db8::1"]), { problem: "addressExists", params: { name: "2001:db8::1" } });
    assert.equal(ok({ address: " 192.0.2.1 " }), null);
  });

  it("rejects a malformed source address", () => {
    assert.deepEqual(ok({ sourceAddress: "10.0.0" }), { problem: "sourceAddressInvalid", params: {} });
  });

  it("requires a source address for an IPv6 peer", () => {
    assert.deepEqual(ok({ address: "2001:db8::1" }), { problem: "ipv6SourceAddressRequired", params: {} });
    assert.deepEqual(ok({ address: "2001:db8::1", sourceInterface: "eth0" }), { problem: "ipv6SourceAddressRequired", params: {} });
    assert.equal(ok({ address: "2001:db8::1", sourceAddress: "2001:db8::2" }), null);
  });

  it("requires source address and interface for a link-local peer", () => {
    assert.deepEqual(ok({ address: "fe80::1", sourceAddress: "fe80::2" }), { problem: "linkLocalSourceRequired", params: {} });
    assert.deepEqual(ok({ address: "FEBF::1", sourceInterface: "eth0" }), { problem: "linkLocalSourceRequired", params: {} });
    assert.equal(ok({ address: "fe80::1", sourceAddress: "fe80::2", sourceInterface: "eth0" }), null);
    assert.deepEqual(ok({ address: "fec0::1" }), { problem: "ipv6SourceAddressRequired", params: {} });
  });

  it("refuses the multihop combinations the commit rejects", () => {
    assert.deepEqual(ok({ multihop: true }), { problem: "multihopSourceAddressRequired", params: {} });
    assert.deepEqual(ok({ multihop: true, sourceAddress: "192.0.2.2", echoMode: true }), { problem: "multihopEchoMode", params: {} });
    assert.deepEqual(ok({ multihop: true, sourceAddress: "192.0.2.2", sourceInterface: "eth0" }), { problem: "multihopSourceInterface", params: {} });
    assert.equal(ok({ multihop: true, sourceAddress: "192.0.2.2", minimumTtl: "10" }), null);
    assert.equal(ok({ echoMode: true, sourceInterface: "eth0" }), null);
  });

  it("checks the minimum TTL range only while multihop keeps it", () => {
    assert.deepEqual(ok({ multihop: true, sourceAddress: "192.0.2.2", minimumTtl: "255" }), { problem: "range", params: { ...RANGES.minimum_ttl }, field: "minimumTtl" });
    assert.equal(ok({ minimumTtl: "255" }), null);
    assert.equal(bfdPeerMinimumTtl({ multihop: false, minimumTtl: "10" }), "");
    assert.equal(bfdPeerMinimumTtl({ multihop: true, minimumTtl: " 10 " }), "10");
  });

  it("does not re-check the address of a stored peer", () => {
    const stored = peer({ address: "2001:db8::1", source: { address: "2001:db8::2", interface: null } });
    assert.equal(bfdPeerProblem(stored, peerFields({}, stored), RANGES, ["2001:db8::1"]), null);
  });
});

describe("profile emit", () => {
  it("creates with every filled leaf", () => {
    assert.deepEqual(
      bfdProfileOps(null, profileFields({ ...bfdProfileFields(FULL_PROFILE), name: " fast_detect " })),
      [
        { op: "set_profile", value: "fast_detect" },
        { op: "set_profile_echo_mode", value: "fast_detect" },
        { op: "set_profile_passive", value: "fast_detect" },
        { op: "set_profile_shutdown", value: "fast_detect" },
        { op: "set_profile_interval_transmit", value: "fast_detect,300" },
        { op: "set_profile_interval_receive", value: "fast_detect,300" },
        { op: "set_profile_interval_echo_interval", value: "fast_detect,50" },
        { op: "set_profile_interval_multiplier", value: "fast_detect,3" },
        { op: "set_profile_minimum_ttl", value: "fast_detect,10" },
      ],
    );
  });

  it("emits nothing for an unchanged or padded form", () => {
    assert.deepEqual(bfdProfileOps(FULL_PROFILE, profileFields({ multiplier: " 3 " }, FULL_PROFILE)), []);
  });

  it("sets changed leaves and deletes cleared ones in one batch", () => {
    const cleared = profileFields(
      { echoMode: false, passive: false, shutdown: false, transmit: "", receive: "500", echoInterval: "", multiplier: "", minimumTtl: "" },
      FULL_PROFILE,
    );
    assert.deepEqual(bfdProfileOps(FULL_PROFILE, cleared), [
      { op: "delete_profile_echo_mode", value: "CORE" },
      { op: "delete_profile_passive", value: "CORE" },
      { op: "delete_profile_shutdown", value: "CORE" },
      { op: "delete_profile_interval_transmit", value: "CORE" },
      { op: "set_profile_interval_receive", value: "CORE,500" },
      { op: "delete_profile_interval_echo_interval", value: "CORE" },
      { op: "delete_profile_interval_multiplier", value: "CORE" },
      { op: "delete_profile_minimum_ttl", value: "CORE" },
    ]);
  });
});

describe("peer emit", () => {
  it("creates with every filled leaf", () => {
    const fields = peerFields({ ...bfdPeerFields(FULL_PEER), address: " 192.0.2.9 " });
    assert.deepEqual(bfdPeerOps(null, fields), [
      { op: "set_peer", value: "192.0.2.9" },
      { op: "set_peer_passive", value: "192.0.2.9" },
      { op: "set_peer_shutdown", value: "192.0.2.9" },
      { op: "set_peer_interval_transmit", value: "192.0.2.9,300" },
      { op: "set_peer_interval_receive", value: "192.0.2.9,300" },
      { op: "set_peer_interval_echo_interval", value: "192.0.2.9,50" },
      { op: "set_peer_interval_multiplier", value: "192.0.2.9,3" },
      { op: "set_peer_minimum_ttl", value: "192.0.2.9,10" },
      { op: "set_peer_multihop", value: "192.0.2.9" },
      { op: "set_peer_profile", value: "192.0.2.9,CORE" },
      { op: "set_peer_source_address", value: "192.0.2.9,192.0.2.2" },
      { op: "set_peer_vrf", value: "192.0.2.9,BLUE" },
    ]);
  });

  it("emits nothing for an unchanged form", () => {
    assert.deepEqual(bfdPeerOps(FULL_PEER, peerFields({ sourceAddress: " 192.0.2.2 " }, FULL_PEER)), []);
  });

  it("drops the minimum TTL with multihop, in the same batch", () => {
    assert.deepEqual(bfdPeerOps(FULL_PEER, peerFields({ multihop: false }, FULL_PEER)), [
      { op: "delete_peer_minimum_ttl", value: "192.0.2.1" },
      { op: "delete_peer_multihop", value: "192.0.2.1" },
    ]);
  });

  it("sets changed leaves and deletes cleared ones", () => {
    const updated = peerFields(
      { echoMode: true, multihop: false, profile: "", sourceAddress: "", sourceInterface: "eth0", vrf: "", minimumTtl: "" },
      FULL_PEER,
    );
    assert.deepEqual(bfdPeerOps(FULL_PEER, updated), [
      { op: "set_peer_echo_mode", value: "192.0.2.1" },
      { op: "delete_peer_minimum_ttl", value: "192.0.2.1" },
      { op: "delete_peer_multihop", value: "192.0.2.1" },
      { op: "delete_peer_profile", value: "192.0.2.1" },
      { op: "delete_peer_source_address", value: "192.0.2.1" },
      { op: "set_peer_source_interface", value: "192.0.2.1,eth0" },
      { op: "delete_peer_vrf", value: "192.0.2.1" },
    ]);
  });
});

describe("profile users", () => {
  it("lists the peers that name the profile", () => {
    const peers = [peer({ address: "192.0.2.1", profile: "CORE" }), peer({ address: "192.0.2.2" }), peer({ address: "192.0.2.3", profile: "EDGE" })];
    assert.deepEqual(bfdProfileUsers("CORE", peers), ["192.0.2.1"]);
    assert.deepEqual(bfdProfileUsers("OTHER", peers), []);
  });
});

describe("op coverage", () => {
  const BUILDER = fileURLToPath(new URL("../../../../backend/vyos_builders/bfd/bfd_batch_builder.py", import.meta.url));

  // The frontend image is built from frontend/ alone, so the backend file is only there in the repo.
  it("emits every builder op and nothing else", { skip: !existsSync(BUILDER) }, () => {
    const emitted = new Set<string>();
    const add = (ops: BfdBatchOperation[]) => ops.forEach((o) => emitted.add(o.op));
    add(bfdPeerOps(null, bfdPeerFields(FULL_PEER)));
    add(bfdPeerOps(null, peerFields({ address: "192.0.2.5", echoMode: true, sourceInterface: "eth0" })));
    add(bfdPeerOps(FULL_PEER, peerFields({ address: FULL_PEER.address })));
    add(bfdPeerOps(peer({ echo_mode: true, source: { address: null, interface: "eth0" } }), peerFields()));
    add(bfdProfileOps(null, bfdProfileFields(FULL_PROFILE)));
    add(bfdProfileOps(FULL_PROFILE, profileFields({ name: "CORE" })));
    add(bfdDeleteOps.peer("192.0.2.1"));
    add(bfdDeleteOps.profile("CORE"));
    const source = readFileSync(BUILDER, "utf8");
    const builder = new Set([...source.matchAll(/def ((?:set|delete|create)_\w+)\(/g)].map((m) => m[1]));
    assert.deepEqual([...emitted].sort(), [...builder].sort());
  });
});

describe("service", () => {
  function stub() {
    const sent: BfdBatchOperation[][] = [];
    const service = Object.create(bfdService) as typeof bfdService;
    service.batchConfigure = async (ops: BfdBatchOperation[]) => {
      if (ops.length) sent.push(ops);
      return { success: true };
    };
    return { service, sent };
  }

  it("an unchanged form sends nothing", async () => {
    const { service, sent } = stub();
    await service.updatePeer(FULL_PEER, peerFields({ vrf: " BLUE " }, FULL_PEER));
    await service.updateProfile(FULL_PROFILE, profileFields({}, FULL_PROFILE));
    assert.deepEqual(sent, []);
  });

  it("sends each save as one batch", async () => {
    const { service, sent } = stub();
    await service.createPeer(peerFields({ address: "192.0.2.7" }));
    await service.updatePeer(FULL_PEER, peerFields({ shutdown: false }, FULL_PEER));
    await service.deletePeer("192.0.2.7");
    await service.createProfile(profileFields({ name: "P1", multiplier: "5" }));
    await service.updateProfile(FULL_PROFILE, profileFields({ passive: false }, FULL_PROFILE));
    await service.deleteProfile("P1");
    assert.deepEqual(sent, [
      [{ op: "set_peer", value: "192.0.2.7" }],
      [{ op: "delete_peer_shutdown", value: "192.0.2.1" }],
      [{ op: "delete_peer", value: "192.0.2.7" }],
      [
        { op: "set_profile", value: "P1" },
        { op: "set_profile_interval_multiplier", value: "P1,5" },
      ],
      [{ op: "delete_profile_passive", value: "CORE" }],
      [{ op: "delete_profile", value: "P1" }],
    ]);
  });
});

describe("batchConfigure", () => {
  it("throws the device error (or an empty message) on success:false and skips an empty batch", async () => {
    const posts: unknown[] = [];
    const original = apiClient.post;
    let error: string | null = "Commit failed";
    apiClient.post = (async (endpoint: string, body?: unknown) => {
      posts.push([endpoint, body]);
      return { success: false, error };
    }) as typeof apiClient.post;
    try {
      assert.deepEqual(await bfdService.batchConfigure([]), { success: true, data: null });
      assert.equal(posts.length, 0);
      await assert.rejects(bfdService.batchConfigure([{ op: "delete_peer", value: "192.0.2.1" }]), {
        message: "Commit failed",
      });
      assert.deepEqual(posts, [["/vyos/bfd/batch", { operations: [{ op: "delete_peer", value: "192.0.2.1" }] }]]);
      error = null;
      await assert.rejects(bfdService.batchConfigure([{ op: "delete_peer", value: "192.0.2.1" }]), { message: "" });
    } finally {
      apiClient.post = original;
    }
  });
});

describe("bfd page deletes", () => {
  it("keep the confirm only while the loaded config holds the subject", () => {
    const loaded = { peers: [FULL_PEER], profiles: [FULL_PROFILE] };
    assert.equal(bfdDeleteSubjectPresent(loaded, { kind: "peer", name: FULL_PEER.address }), true);
    assert.equal(bfdDeleteSubjectPresent(loaded, { kind: "profile", name: FULL_PROFILE.name }), true);
    assert.equal(bfdDeleteSubjectPresent(loaded, { kind: "peer", name: FULL_PROFILE.name }), false);
    assert.equal(bfdDeleteSubjectPresent(loaded, { kind: "profile", name: FULL_PEER.address }), false);
  });
});
