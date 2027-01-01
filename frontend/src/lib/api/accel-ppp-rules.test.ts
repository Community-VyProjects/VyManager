import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  type AccelPppConfig,
  type AccelPppDeleteSubject,
  type AccelPppInterface,
  authModeProblem,
  deleteProblem,
  ipPoolProblem,
  isModeProblem,
  isPoolNameProblem,
  isPoolRange,
  poolNameProblem,
  takenAwayProblem,
} from "./accel-ppp-rules";

const R = ["10.0.0.0/24"];
const POOLS = [{ name: "P", ranges: R }, { name: "Q", ranges: ["10.0.1.0/24"] }];

interface Parts {
  mode?: string | null;
  servers?: string[];
  pools?: AccelPppConfig["client_ip_pools"];
  v6?: string[];
  interfaces?: AccelPppInterface[];
  default_pool?: string;
}

const base = ({ mode, servers = [], pools = POOLS, v6 = [], interfaces, default_pool }: Parts) => ({
  default_pool,
  client_ip_pools: pools,
  client_ipv6_pools: v6.map((name) => ({ name })),
  interfaces,
  authentication: { mode, radius: { servers: servers.map((address) => ({ address })) } },
});

/** L2TP and PPPoE: local mode reads users. */
function withUsers(users: string[], parts: Parts = {}): AccelPppConfig {
  const config = base(parts);
  return { ...config, authentication: { ...config.authentication, local_users: users.map((username) => ({ username })) } };
}

/** IPoE: local mode reads the MAC addresses of each authentication interface. */
function withMacs(macs: Record<string, string[]>, parts: Parts = {}): AccelPppConfig {
  const config = base({ interfaces: [{ interface: "eth1" }], ...parts });
  const interfaces = Object.entries(macs).map(([name, list]) => ({ interface: name, macs: list.map((mac) => ({ mac })) }));
  return { ...config, authentication: { ...config.authentication, interfaces } };
}

const problemOf = (config: AccelPppConfig, subject: AccelPppDeleteSubject) => deleteProblem(config, subject)?.problem ?? null;

describe("what an authentication mode needs", () => {
  /** A stored mode that differs from `mode`, so the save changes it. */
  const from = (mode: string) => (mode === "radius" ? "local" : "radius");

  it("is a user for local mode (also unset) and a server for radius mode", () => {
    for (const mode of ["", "  ", "local"]) {
      assert.deepEqual(authModeProblem(withUsers([], { mode: "radius" }), mode), { problem: "localModeNeedsUser", params: {} });
      assert.equal(authModeProblem(withUsers(["u"], { mode: "noauth" }), mode), null);
    }
    assert.equal(authModeProblem(withUsers(["u"]), "radius")?.problem, "radiusModeNeedsServer");
    assert.equal(authModeProblem(withUsers([], { servers: ["192.0.2.1"], pools: [] }), "radius"), null);
    assert.equal(authModeProblem(withUsers([]), "noauth"), null);
  });

  it("is a MAC on every authentication interface for local mode on IPoE", () => {
    const mode = "radius";
    assert.equal(authModeProblem(withMacs({}, { mode }), "local")?.problem, "localModeNeedsMac");
    assert.equal(authModeProblem(withMacs({ eth1: ["m1"], eth2: [] }, { mode }), "")?.problem, "localModeNeedsMac");
    assert.equal(authModeProblem(withMacs({ eth1: ["m1"] }, { mode }), ""), null);
    assert.equal(authModeProblem(withMacs({}, { mode }), "noauth"), null);
  });

  it("is an IPv4 or IPv6 pool for local and noauth mode", () => {
    for (const mode of ["", "local", "noauth"]) {
      const needs = (parts: Parts) => authModeProblem(withUsers(["u"], { mode: from(mode), pools: [], ...parts }), mode)?.problem ?? null;
      assert.equal(needs({}), "localModeNeedsPool");
      assert.equal(needs({ v6: ["V"] }), null);
      assert.equal(needs({ interfaces: [{ interface: "eth1" }] }), "localModeNeedsPool");
    }
  });

  it("is on IPoE a pool, or a client subnet or DHCP relay on any interface", () => {
    const check = (interfaces: AccelPppInterface[], v6: string[] = []) =>
      authModeProblem(withMacs({ eth1: ["m1"] }, { mode: "radius", pools: [], v6, interfaces }), "noauth")?.problem ?? null;
    assert.equal(check([{ interface: "eth1", client_subnet: " ", external_dhcp: { dhcp_relay: "" } }]), "localModeNeedsAddresses");
    assert.equal(check([{ interface: "eth1" }, { interface: "eth2", client_subnet: "10.0.0.0/24" }]), null);
    assert.equal(check([{ interface: "eth1", external_dhcp: { dhcp_relay: "192.0.2.1" } }]), null);
    assert.equal(check([{ interface: "eth1" }], ["V"]), null);
  });

  it("is not checked by a save that keeps the mode", () => {
    for (const [stored, chosen] of [["local", "local"], [null, ""], [null, "local"], ["local", ""], ["noauth", "noauth"], ["radius", "radius"]] as const) {
      assert.equal(authModeProblem(withUsers([], { mode: stored, pools: [] }), chosen), null, `${stored} -> ${chosen}`);
    }
  });

  it("reports only what an edit takes away", () => {
    const none = withUsers([], { pools: [] });
    assert.equal(takenAwayProblem(none, none), null);
    assert.equal(takenAwayProblem(withUsers([]), none)?.problem, "localModeNeedsPool");
    assert.equal(takenAwayProblem(withUsers(["u"], { pools: [] }), none)?.problem, "localModeNeedsUser");
  });

  it("tells its problems from a feature's own", () => {
    assert.equal(isModeProblem("localModeNeedsAddresses"), true);
    assert.equal(isModeProblem("lastInterface"), false);
    assert.equal(isPoolNameProblem("poolNameInvalid"), true);
    assert.equal(isPoolNameProblem("rangeInvalid"), false);
  });
});

describe("deletes the router refuses", () => {
  it("keeps the last user of local mode and the last server of radius mode", () => {
    const user = { kind: "localUser", username: "u" } as const;
    assert.equal(problemOf(withUsers(["u"]), user), "localModeNeedsUser");
    assert.equal(problemOf(withUsers(["u"], { mode: "local" }), user), "localModeNeedsUser");
    assert.equal(problemOf(withUsers(["u", "v"]), user), null);
    assert.equal(problemOf(withUsers(["u"], { mode: "radius", servers: ["192.0.2.1"] }), user), null);
    const server = { kind: "radiusServer", address: "192.0.2.1" } as const;
    assert.equal(problemOf(withUsers([], { mode: "radius", servers: ["192.0.2.1"] }), server), "radiusModeNeedsServer");
    assert.equal(problemOf(withUsers([], { mode: "radius", servers: ["192.0.2.1", "192.0.2.2"] }), server), null);
    assert.equal(problemOf(withUsers(["u"], { mode: "local", servers: ["192.0.2.1"] }), server), null);
    // Local mode without a user is not this delete's doing.
    assert.equal(problemOf(withUsers([], { mode: "local", servers: ["192.0.2.1"] }), server), null);
  });

  it("keeps the last MAC of local mode, deleted alone or with its interface", () => {
    const mac = { kind: "authMac", iface: "eth1", mac: "m1" } as const;
    const iface = { kind: "authInterface", name: "eth1" } as const;
    assert.equal(problemOf(withMacs({ eth1: ["m1"] }), mac), "localModeNeedsMac");
    assert.equal(problemOf(withMacs({ eth1: ["m1"] }), iface), "localModeNeedsMac");
    assert.equal(problemOf(withMacs({ eth1: ["m1", "m2"] }), mac), null);
    // The last MAC of one interface takes that interface along.
    assert.equal(problemOf(withMacs({ eth1: ["m1"], eth2: ["m1"] }), mac), null);
    assert.equal(problemOf(withMacs({ eth1: ["m1"], eth2: ["m1"] }), iface), null);
    assert.equal(problemOf(withMacs({ eth1: ["m1"] }, { mode: "radius", servers: ["192.0.2.1"] }), mac), null);
  });

  it("keeps the last interface, and the last one that gives client addresses", () => {
    const iface = { kind: "interface", name: "eth1" } as const;
    assert.equal(problemOf(withMacs({ eth1: ["m1"] }), iface), "lastInterface");
    assert.equal(problemOf(withUsers(["u"], { interfaces: [{ interface: "eth1" }] }), iface), "lastInterface");
    const interfaces = [{ interface: "eth1", client_subnet: "10.0.0.0/24" }, { interface: "eth2" }];
    assert.equal(problemOf(withMacs({ eth1: ["m1"] }, { interfaces, pools: [] }), iface), "localModeNeedsAddresses");
    assert.equal(problemOf(withMacs({ eth1: ["m1"] }, { interfaces }), iface), null);
  });

  it("keeps the last pool of local and noauth mode, counting IPv4 and IPv6 pools together", () => {
    const pools = [{ name: "P", ranges: R }];
    const v4 = { kind: "ipPool", name: "P" } as const;
    const v6 = { kind: "ipv6Pool", name: "V" } as const;
    assert.equal(problemOf(withUsers([], { mode: "noauth", pools }), v4), "localModeNeedsPool");
    assert.equal(problemOf(withUsers([], { mode: "noauth", pools, v6: ["V"] }), v4), null);
    assert.equal(problemOf(withUsers([], { mode: "noauth", pools: [], v6: ["V"] }), v6), "localModeNeedsPool");
    assert.equal(problemOf(withUsers([], { mode: "radius", servers: ["192.0.2.1"], pools: [], v6: ["V"] }), v6), null);
    assert.equal(problemOf(withMacs({ eth1: ["m1"] }, { pools }), v4), "localModeNeedsAddresses");
    const interfaces = [{ interface: "eth1", client_subnet: "10.9.0.0/24" }];
    assert.equal(problemOf(withMacs({ eth1: ["m1"] }, { pools, interfaces }), v4), null);
  });

  it("keeps a pool the default pool or another pool's next pool names", () => {
    const subject = { kind: "ipPool", name: "P" } as const;
    assert.deepEqual(deleteProblem(withUsers(["u"], { default_pool: "P" }), subject), {
      problem: "poolIsDefault", params: { name: "P" },
    });
    const pools = [{ name: "P", ranges: R }, { name: "Q", ranges: R, next_pool: "P" }];
    assert.deepEqual(deleteProblem(withUsers(["u"], { pools }), subject), {
      problem: "poolIsNextPool", params: { name: "P", pool: "Q" },
    });
    assert.equal(problemOf(withUsers(["u"], { pools }), { kind: "ipPool", name: "Q" }), null);
    // Only an IPv4 pool is held by name, and a pool does not hold itself.
    assert.equal(problemOf(withUsers(["u"], { default_pool: "P", v6: ["P"] }), { kind: "ipv6Pool", name: "P" }), null);
    const own = [{ name: "P", ranges: R, next_pool: "P" }, { name: "Q", ranges: R }];
    assert.equal(problemOf(withUsers(["u"], { pools: own }), subject), null);
  });
});

describe("client pools", () => {
  const pool = (over: Partial<{ name: string; ranges: string[]; next_pool: string }>) => ({ name: "p1", ranges: R, next_pool: "", ...over });

  it("checks the name of a new pool", () => {
    for (const name of ["p1", " p1 ", "_p", "-p", "p.1+x", "pool_1"]) assert.equal(poolNameProblem(name, true, ["p2"]), null, name);
    assert.equal(poolNameProblem(" ", true, [])?.problem, "poolNameRequired");
    assert.deepEqual(poolNameProblem(" p1 ", true, ["p1"]), { problem: "poolExists", params: { name: "p1" } });
    for (const name of [".p", "+p", "p 1", "p/1"]) {
      assert.deepEqual(poolNameProblem(name, true, []), { problem: "poolNameInvalid", params: { name } }, name);
    }
    assert.equal(poolNameProblem("old name", false, ["old name"]), null);
  });

  it("takes an IPv4 prefix or a start-end range inside one /24", () => {
    for (const range of ["10.0.0.0/24", "10.0.0.5/24", "10.0.0.5/32", "0.0.0.0/0", "10.0.0.5-10.0.0.5", "10.0.0.1-10.0.0.254"]) {
      assert.equal(isPoolRange(range), true, range);
    }
    for (const range of ["10.0.0.0/33", "10.0.0.5", "10.0.0.9-10.0.0.5", "10.0.0.5-10.0.1.3", "010.0.0.1/24", "10.0.0.0/024", "10.0.0.1 -10.0.0.2"]) {
      assert.equal(isPoolRange(range), false, range);
    }
  });

  it("checks the ranges an edit adds and a next pool without a range", () => {
    assert.equal(ipPoolProblem(null, pool({ name: "" }), [])?.problem, "poolNameRequired");
    assert.equal(ipPoolProblem(null, pool({}), [{ name: "p1" }])?.problem, "poolExists");
    assert.deepEqual(ipPoolProblem(null, pool({ ranges: [...R, "10.0.0.5"] }), []), { problem: "rangeInvalid", params: { value: "10.0.0.5" } });
    const stored = { name: "old name", ranges: ["10.0.0.5"] };
    assert.equal(ipPoolProblem(stored, pool({ ...stored, ranges: ["10.0.0.5", "10.0.1.0/24"] }), [stored]), null);
    assert.equal(ipPoolProblem(stored, pool({ ...stored, ranges: ["10.0.0.5", "10.0.1.9-10.0.1.1"] }), [stored])?.problem, "rangeInvalid");
    assert.equal(ipPoolProblem(null, pool({ ranges: [" "], next_pool: "p2" }), [{ name: "p2" }])?.problem, "nextPoolWithoutRange");
    assert.equal(ipPoolProblem(null, pool({ next_pool: "p2" }), [{ name: "p2" }]), null);
  });

  it("refuses a next-pool chain that comes back to the pool", () => {
    const loop = (pools: string) => ({ problem: "nextPoolLoop", params: { pools } });
    assert.deepEqual(ipPoolProblem(null, pool({ name: " A ", next_pool: "A" }), []), loop("A → A"));
    const two = [{ name: "A", ranges: R }, { name: "B", ranges: R, next_pool: "A" }];
    assert.deepEqual(ipPoolProblem(two[0], pool({ name: "A", next_pool: "B" }), two), loop("A → B → A"));
    const three = [{ name: "A", ranges: R, next_pool: "B" }, { name: "B", ranges: R, next_pool: "C" }];
    assert.deepEqual(ipPoolProblem(null, pool({ name: "C", next_pool: "A" }), three), loop("C → A → B → C"));
    // A chain that ends, or loops without reaching this pool, is not this pool's loop.
    assert.equal(ipPoolProblem(null, pool({ name: "D", next_pool: "B" }), two), null);
    const otherLoop = [{ name: "A", ranges: R, next_pool: "B" }, { name: "B", ranges: R, next_pool: "A" }];
    assert.equal(ipPoolProblem(null, pool({ name: "D", next_pool: "A" }), otherLoop), null);
    // The draft decides, not the stored next pool: clearing it breaks the loop.
    assert.equal(ipPoolProblem(otherLoop[0], pool({ name: "A" }), otherLoop), null);
  });
});

describe("the accel-ppp screens", () => {
  const SRC = join(import.meta.dirname, "../..");
  const sources = (readdirSync(SRC, { recursive: true }) as string[])
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
    .map((file) => ({ file, source: readFileSync(join(SRC, file), "utf8") }));

  /** The dialogs that call the service method `save`: each stops on the issue of `check`. */
  const assertChecked = (save: RegExp, check: RegExp, atLeast: number) => {
    const dialogs = sources.filter(({ file, source }) => file.endsWith("Modal.tsx") && save.test(source));
    assert.ok(dialogs.length >= atLeast, `${save}: ${dialogs.length} dialogs`);
    for (const { file, source } of dialogs) {
      const [, body] = source.match(/const issue = (.*?);\n/s) ?? [];
      assert.match(body ?? "", check, file);
      assert.match(source, /const issue = [^;]*;\n {4}if \(issue\) \{\n(?: {6}.*\n)* {6}return;\n {4}\}\n/, file);
    }
  };

  it("check a pool and its next pool only here", () => {
    assertChecked(/\.saveIPPool\(/, /^ipPoolProblem\(existingPool, \w+, pools\)$/, 3);
    const copies = sources.filter(({ source }) => /"(?:nextPool\w*|poolNameRequired|localModeNeeds\w*)"/.test(source));
    assert.deepEqual(copies.map(({ file }) => file), ["lib/api/accel-ppp-rules.ts"]);
  });

  it("check the chosen authentication mode", () => {
    const accel = /(?:ipoe|pppoe)ServerService\.updateAuth(?:Mode|Settings)\(|l2tpService\.updateAuthSettings\(/;
    assertChecked(accel, /^authModeProblem\(config, (?:draft\.)?mode\)$/, 3);
    assertChecked(/ipoeServerService\.saveInterface\(/, /^interfaceProblem\(existingInterface, draft, capabilities\.ranges, config\)$/, 1);
  });

  it("check every page delete but the whole service's", () => {
    const pages = sources.filter(({ file, source }) => file.endsWith("page.tsx") && /\.deleteIPPool\(/.test(source));
    assert.ok(pages.length >= 3, "no accel-ppp pages found");
    const WHOLE = /^delete(?:IPoEServer|PPPoEServer|L2TP|IPSecSettings)$/;
    for (const { file, source } of pages) {
      assert.match(source, /const checkedDelete = useCheckedAccelPppDelete\(\);/, file);
      const deletes = [...source.matchAll(/(.*)\b\w+Service\.(delete\w+)\(/g)].filter(([, , name]) => !WHOLE.test(name));
      assert.ok(deletes.length >= 4, file);
      for (const [, before, name] of deletes) assert.match(before, /run: checkedDelete\(config, subject, \(\) => $/, `${file}: ${name}`);
    }
  });

  it("show the IPoE MAC entries in every mode: local mode needs one before it can be chosen", () => {
    const page = sources.find(({ file }) => file === "app/service/ipoe-server/page.tsx")?.source ?? "";
    const tab = page.slice(page.indexOf('<TabsContent value="local-auth"'), page.indexOf('<TabsContent value="radius"'));
    // The mode decides the note alone; the table and its Add button stand beside it.
    assert.deepEqual(tab.match(/authMode\b.*/g), ['authMode !== "local" && (', "authMode}</Badge>"]);
    assert.match(tab, /\{authMode !== "local" && \(\n\s*<Card [^]*?<\/Card>\n\s*\)\}\n\s*<div [^]*openModal\("mac", setShowMacModal\)/);
  });
});
