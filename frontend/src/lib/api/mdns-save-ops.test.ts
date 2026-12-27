import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  draftFromConfig,
  isMdnsServiceName,
  MDNS_MIN_INTERFACES,
  mdnsCacheEntriesRange,
  mdnsDeleteOps,
  mdnsOps,
  mdnsProblem,
  normalizeDraft,
  type MdnsDraft,
} from "./mdns-save-ops";
import { mdnsService, type BatchOperation, type MdnsConfig } from "./mdns";
import { apiClient } from "./client";
import { caughtMessage } from "../api-error";
import { withPendingValue } from "../multi-value-pending";
import { isFqdn } from "../validators/ip-address";

const RANGE = { min: 0, max: 65535 };

const EMPTY: MdnsConfig = {
  configured: false,
  repeater_configured: false,
  disable: false,
  vrrp_disable: false,
  interfaces: [],
  allow_services: [],
  browse_domains: [],
  cache_entries: null,
  ip_version: null,
};

const STORED: MdnsConfig = {
  configured: true,
  repeater_configured: true,
  disable: true,
  vrrp_disable: true,
  interfaces: ["eth0", "eth1"],
  allow_services: ["_airplay._tcp", "_ipp._tcp"],
  browse_domains: ["local", "example.com"],
  cache_entries: "1024",
  ip_version: "ipv4",
};

function draft(patch: Partial<MdnsDraft> = {}): MdnsDraft {
  return { ...draftFromConfig(STORED), ...patch };
}

/** Every op list a test below emits, for the coverage test at the end. */
const emitted = new Set<string>();
function ops(original: MdnsConfig, updated: MdnsDraft): BatchOperation[] {
  const result = mdnsOps(original, updated);
  for (const { op } of result) emitted.add(op);
  return result;
}

describe("ranges", () => {
  it("reads the cache-entries bounds from capabilities", () => {
    assert.deepEqual(mdnsCacheEntriesRange({ ranges: { cache_entries: { min: 0, max: 65535 } } }), RANGE);
    assert.equal(mdnsCacheEntriesRange(null), null);
    assert.equal(mdnsCacheEntriesRange({ ranges: {} } as unknown as Parameters<typeof mdnsCacheEntriesRange>[0]), null);
  });
});

describe("draft", () => {
  it("loads unset leaves as empty strings and flags as booleans", () => {
    assert.deepEqual(draftFromConfig(EMPTY), {
      disable: false,
      vrrpDisable: false,
      interfaces: [],
      allowServices: [],
      browseDomains: [],
      cacheEntries: "",
      ipVersion: "",
    });
    assert.deepEqual(draftFromConfig(STORED), {
      disable: true,
      vrrpDisable: true,
      interfaces: ["eth0", "eth1"],
      allowServices: ["_airplay._tcp", "_ipp._tcp"],
      browseDomains: ["local", "example.com"],
      cacheEntries: "1024",
      ipVersion: "ipv4",
    });
  });

  it("trims, drops blank list values and reads a padded number as the number", () => {
    assert.deepEqual(
      normalizeDraft({
        disable: true,
        vrrpDisable: false,
        interfaces: [" eth0 ", " "],
        allowServices: [" _ipp._tcp ", ""],
        browseDomains: [" local "],
        cacheEntries: " 010 ",
        ipVersion: " ipv6 ",
      }),
      {
        disable: true,
        vrrpDisable: false,
        interfaces: ["eth0"],
        allowServices: ["_ipp._tcp"],
        browseDomains: ["local"],
        cacheEntries: "10",
        ipVersion: "ipv6",
      },
    );
    // Text that is no number stays, so the save check refuses it instead of it reading as cleared.
    assert.equal(normalizeDraft(draft({ cacheEntries: " 64e " })).cacheEntries, "64e");
  });
});

describe("save check", () => {
  it("accepts what the labs commit", () => {
    assert.equal(mdnsProblem(draft(), RANGE), null);
    assert.equal(mdnsProblem(draft({ disable: false }), RANGE), null);
    // A swap that keeps two interfaces.
    assert.equal(mdnsProblem(draft({ disable: false, interfaces: ["eth0", "eth2"] }), RANGE), null);
  });

  it("needs two interfaces unless the repeater is disabled", () => {
    const problem = { key: "interfacesMin", values: { min: MDNS_MIN_INTERFACES } };
    assert.equal(MDNS_MIN_INTERFACES, 2);
    for (const interfaces of [[], ["eth0"], ["eth0", " "], ["eth0", "eth0"]]) {
      assert.deepEqual(mdnsProblem(draft({ disable: false, interfaces }), RANGE), problem);
      assert.equal(mdnsProblem(draft({ disable: true, interfaces }), RANGE), null);
    }
    // A bare repeater, and turning a disabled one with one interface on.
    assert.deepEqual(mdnsProblem(draftFromConfig(EMPTY), RANGE), problem);
    assert.deepEqual(
      mdnsProblem({ ...draftFromConfig({ ...STORED, interfaces: ["eth0"] }), disable: false }, RANGE),
      problem,
    );
    assert.equal(mdnsProblem({ ...draftFromConfig(EMPTY), disable: true }, RANGE), null);
  });

  it("takes cache entries as a whole number inside the served range", () => {
    for (const cacheEntries of ["0", "65535", "010", " 4096 ", ""]) {
      assert.equal(mdnsProblem(draft({ cacheEntries }), RANGE), null, cacheEntries);
    }
    for (const cacheEntries of ["65536", "64e", "1.5", "-1", "abc", "0x10"]) {
      assert.deepEqual(mdnsProblem(draft({ cacheEntries }), RANGE), { key: "cacheEntriesRange", values: RANGE }, cacheEntries);
      // Bad text is a problem and never reads as a cleared leaf.
      assert.ok(!mdnsOps(STORED, draft({ cacheEntries })).some(({ op }) => op === "delete_cache_entries"), cacheEntries);
    }
    assert.deepEqual(mdnsProblem(draft({ cacheEntries: "5" }), { min: 10, max: 20 }), {
      key: "cacheEntriesRange",
      values: { min: 10, max: 20 },
    });
  });

  it("refuses an allowed service the lab regex refuses, by name", () => {
    for (const value of ["_airplay._tcp", "http", "a-b_c.d", "9"]) assert.ok(isMdnsServiceName(value), value);
    assert.ok(!isMdnsServiceName("a\n"));
    for (const value of ["bad/name", "with space", "a,b", "é"]) {
      assert.ok(!isMdnsServiceName(value), value);
      assert.deepEqual(mdnsProblem(draft({ allowServices: ["_ipp._tcp", value] }), RANGE), {
        key: "allowServiceInvalid",
        values: { value: value.trim() },
      });
    }
  });

  it("refuses a browse domain the lab fqdn validator refuses, by name", () => {
    for (const value of ["local", "example.com", "a-1.example"]) assert.ok(isFqdn(value), value);
    for (const value of ["-bad", "under_score.example", ".local", "a b"]) {
      assert.deepEqual(mdnsProblem(draft({ browseDomains: ["local", value] }), RANGE), {
        key: "browseDomainInvalid",
        values: { value },
      });
    }
  });

  it("refuses a value listed twice after trim", () => {
    assert.deepEqual(mdnsProblem(draft({ allowServices: ["_ipp._tcp", " _ipp._tcp "] }), RANGE), {
      key: "duplicate",
      values: { value: "_ipp._tcp" },
    });
    assert.deepEqual(mdnsProblem(draft({ browseDomains: ["local", "local "] }), RANGE), {
      key: "duplicate",
      values: { value: "local" },
    });
  });

  it("checks and saves a value typed into an add box but not added", () => {
    const typedService = (typed: string) => draft({ allowServices: withPendingValue(draft().allowServices, typed) });
    const typedDomain = (typed: string) => draft({ browseDomains: withPendingValue(draft().browseDomains, typed) });
    assert.deepEqual(mdnsProblem(typedService(" bad/name "), RANGE), {
      key: "allowServiceInvalid",
      values: { value: "bad/name" },
    });
    assert.deepEqual(mdnsProblem(typedDomain(" -bad "), RANGE), { key: "browseDomainInvalid", values: { value: "-bad" } });
    assert.deepEqual(ops(STORED, typedService(" _ipp._tcp ")), []);
    assert.deepEqual(ops(STORED, typedService(" _http._tcp ")), [{ op: "set_allow_service", value: "_http._tcp" }]);
    assert.deepEqual(ops(STORED, typedDomain(" example.org ")), [{ op: "set_browse_domain", value: "example.org" }]);
  });
});

describe("ops", () => {
  it("emits nothing for an untouched save", () => {
    assert.deepEqual(ops(STORED, draft()), []);
    // No default leaf is written into an unconfigured or bare tree.
    assert.deepEqual(ops(EMPTY, draftFromConfig(EMPTY)), []);
    assert.deepEqual(ops({ ...EMPTY, configured: true }, draftFromConfig(EMPTY)), []);
  });

  it("creates the repeater from an unconfigured config", () => {
    assert.deepEqual(ops(EMPTY, { ...draftFromConfig(EMPTY), interfaces: ["eth0", "eth1"] }), [
      { op: "set_interface", value: "eth0" },
      { op: "set_interface", value: "eth1" },
    ]);
    assert.deepEqual(ops(EMPTY, draftFromConfig(STORED)), [
      { op: "set_disable" },
      { op: "set_vrrp_disable" },
      { op: "set_interface", value: "eth0" },
      { op: "set_interface", value: "eth1" },
      { op: "set_allow_service", value: "_airplay._tcp" },
      { op: "set_allow_service", value: "_ipp._tcp" },
      { op: "set_browse_domain", value: "local" },
      { op: "set_browse_domain", value: "example.com" },
      { op: "set_cache_entries", value: "1024" },
      { op: "set_ip_version", value: "ipv4" },
    ]);
    assert.deepEqual(ops(EMPTY, { ...draftFromConfig(EMPTY), disable: true }), [{ op: "set_disable" }]);
  });

  it("changes every leaf with a set and per-value list ops in one batch", () => {
    assert.deepEqual(
      ops(
        STORED,
        draft({
          disable: false,
          vrrpDisable: false,
          interfaces: ["eth1", " eth2 "],
          allowServices: ["_ipp._tcp", "_http._tcp"],
          browseDomains: ["example.org", "local"],
          cacheEntries: " 0 ",
          ipVersion: "both",
        }),
      ),
      [
        { op: "delete_disable" },
        { op: "delete_vrrp_disable" },
        { op: "delete_interface", value: "eth0" },
        { op: "set_interface", value: "eth2" },
        { op: "delete_allow_service", value: "_airplay._tcp" },
        { op: "set_allow_service", value: "_http._tcp" },
        { op: "delete_browse_domain", value: "example.com" },
        { op: "set_browse_domain", value: "example.org" },
        { op: "set_cache_entries", value: "0" },
        { op: "set_ip_version", value: "both" },
      ],
    );
  });

  it("clears every leaf with its delete and every emptied list with the list delete", () => {
    assert.deepEqual(
      ops(STORED, draft({ interfaces: [], allowServices: [" "], browseDomains: [], cacheEntries: " ", ipVersion: "" })),
      [
        { op: "delete_interfaces" },
        { op: "delete_allow_services" },
        { op: "delete_browse_domains" },
        { op: "delete_cache_entries" },
        { op: "delete_ip_version" },
      ],
    );
    // A list that was never stored has nothing to delete.
    assert.deepEqual(ops(EMPTY, { ...draftFromConfig(EMPTY), disable: true, interfaces: [" "] }), [{ op: "set_disable" }]);
  });

  it("deletes one list value by its name while others stay", () => {
    assert.deepEqual(ops(STORED, draft({ interfaces: ["eth1"] })), [{ op: "delete_interface", value: "eth0" }]);
    assert.deepEqual(ops(STORED, draft({ allowServices: ["_airplay._tcp"] })), [
      { op: "delete_allow_service", value: "_ipp._tcp" },
    ]);
    assert.deepEqual(ops(STORED, draft({ browseDomains: ["local"] })), [
      { op: "delete_browse_domain", value: "example.com" },
    ]);
  });

  it("reads padded and blank values through the normalizer", () => {
    // A padded number equal to the stored one is no change, either way round.
    assert.deepEqual(ops(STORED, draft({ cacheEntries: " 01024 " })), []);
    assert.deepEqual(ops({ ...STORED, cache_entries: "010" }, { ...draft(), cacheEntries: "10" }), []);
    assert.deepEqual(ops(STORED, draft({ cacheEntries: "010" })), [{ op: "set_cache_entries", value: "10" }]);
    assert.deepEqual(ops(STORED, draft({ interfaces: [" eth0 ", "eth1", " "], allowServices: ["_airplay._tcp", "_ipp._tcp", ""] })), []);
    assert.deepEqual(ops(STORED, draft({ browseDomains: ["local", "example.com", "local"] })), []);
  });

  it("deletes the service", () => {
    assert.deepEqual(mdnsDeleteOps(), [{ op: "delete_mdns" }]);
  });
});

type Post = (path: string, body?: unknown) => Promise<unknown>;

function stubPost(result: unknown): { calls: [string, unknown][]; restore: () => void } {
  const calls: [string, unknown][] = [];
  const client = apiClient as unknown as { post: Post };
  const original = client.post;
  client.post = async (path: string, body?: unknown) => {
    calls.push([path, body]);
    return result;
  };
  return { calls, restore: () => (client.post = original) };
}

describe("client", () => {
  it("posts each save and skips an empty batch", async () => {
    const stub = stubPost({ success: true });
    try {
      await mdnsService.updateSettings(STORED, draft({ interfaces: ["eth0"], ipVersion: "" }));
      await mdnsService.deleteService();
      const result = await mdnsService.updateSettings(STORED, draft());
      assert.deepEqual(result, { success: true });
      assert.deepEqual(
        stub.calls.map(([path, body]) => [path, (body as { operations: BatchOperation[] }).operations]),
        [
          [
            "/vyos/mdns/batch",
            [
              { op: "delete_interface", value: "eth1" },
              { op: "delete_ip_version" },
            ],
          ],
          ["/vyos/mdns/batch", [{ op: "delete_mdns" }]],
        ],
      );
    } finally {
      stub.restore();
    }
  });

  it("shows the device error of a refused commit through caughtMessage", async () => {
    const refusal = "mDNS repeater requires at least 2 configured interfaces!";
    const stub = stubPost({ success: false, error: refusal });
    try {
      await assert.rejects(mdnsService.updateSettings(STORED, draft({ disable: false })), (err: unknown) => {
        assert.ok(!(err instanceof Error));
        assert.deepEqual(err, { message: refusal, status: 200, details: { detail: refusal } });
        assert.equal(caughtMessage(err, "fallback"), refusal);
        return true;
      });
    } finally {
      stub.restore();
    }
    const empty = stubPost({ success: false, error: null });
    try {
      await assert.rejects(mdnsService.deleteService(), (err: unknown) => {
        assert.equal(caughtMessage(err, "fallback"), "fallback");
        return true;
      });
    } finally {
      empty.restore();
    }
  });
});

const BUILDER = fileURLToPath(new URL("../../../../backend/vyos_builders/mdns/mdns_batch_builder.py", import.meta.url));

describe("op coverage", () => {
  // Declared last: the suites above have filled `emitted` by the time this runs.
  it("emits every builder op and nothing else", { skip: !existsSync(BUILDER) }, () => {
    const builder = new Set(
      [...readFileSync(BUILDER, "utf8").matchAll(/def ((?:set|delete|create)_\w+)/g)].map((match) => match[1]),
    );
    const sent = new Set([...emitted, ...mdnsDeleteOps().map(({ op }) => op)]);
    assert.equal(builder.size, 18);
    assert.deepEqual([...sent].sort(), [...builder].sort());
  });
});
