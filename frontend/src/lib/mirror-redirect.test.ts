import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { describe, it } from "node:test";
import { isMirrorProblem, mirrorIssue, mirrorOps, type MirrorLeaves } from "./mirror-redirect";
import type { SaveOp } from "./save-ops";
import { messageCatalog } from "./test-messages";
import { sourceCode } from "./test-source";

const leaves = (mirror_ingress = "", mirror_egress = "", redirect = ""): MirrorLeaves => ({ mirror_ingress, mirror_egress, redirect });

function ops(before: MirrorLeaves, after: MirrorLeaves, mirrorNode: boolean, prefix?: string): SaveOp[] {
  const out: SaveOp[] = [];
  mirrorOps(out, before, after, mirrorNode, prefix);
  return out;
}

describe("mirrorOps", () => {
  it("sets and deletes each leaf while the mirror keeps one", () => {
    assert.deepEqual(ops(leaves(), leaves("eth1", "eth2"), false), [
      { op: "set_mirror_ingress", value: "eth1" },
      { op: "set_mirror_egress", value: "eth2" },
    ]);
    assert.deepEqual(ops(leaves("eth1", "eth2"), leaves("", "eth3"), true), [
      { op: "delete_mirror_ingress" },
      { op: "set_mirror_egress", value: "eth3" },
    ]);
    assert.deepEqual(ops(leaves("eth1", "eth2"), leaves("eth1", ""), true), [{ op: "delete_mirror_egress" }]);
    assert.deepEqual(ops(leaves("eth1"), leaves("eth1"), true), []);
  });

  it("deletes the node of a mirror that ends empty, and a bare node only for a redirect", () => {
    assert.deepEqual(ops(leaves("eth1", "eth2"), leaves(), true), [{ op: "delete_mirror" }]);
    assert.deepEqual(ops(leaves("", "eth2"), leaves("", "", "eth3"), true), [{ op: "delete_mirror" }]);
    assert.deepEqual(ops(leaves(), leaves("", "", "eth3"), true), [{ op: "delete_mirror" }]);
    assert.deepEqual(ops(leaves(), leaves("", "", "eth3"), false), []);
    assert.deepEqual(ops(leaves(), leaves(), true), []);
  });

  it("names the feature's ops", () => {
    assert.deepEqual(ops(leaves("eth1"), leaves(), true, "interface_"), [{ op: "delete_interface_mirror" }]);
    assert.deepEqual(ops(leaves(), leaves("eth1"), false, "interface_"), [{ op: "set_interface_mirror_ingress", value: "eth1" }]);
  });
});

describe("mirrorIssue", () => {
  it("refuses a mirror to the interface itself, on either side", () => {
    const self = { problem: "mirrorSelf", params: { name: "lo" } };
    assert.deepEqual(mirrorIssue(leaves("lo"), "lo"), self);
    assert.deepEqual(mirrorIssue(leaves("eth1", "lo"), "lo"), self);
    assert.equal(mirrorIssue(leaves("eth1", "eth2"), "lo"), null);
    // No name typed yet: nothing to compare with.
    assert.equal(mirrorIssue(leaves(), ""), null);
  });

  it("refuses a mirror beside a redirect, and takes a redirect to itself", () => {
    assert.equal(mirrorIssue(leaves("eth1", "", "eth2"), "lo")?.problem, "mirrorWithRedirect");
    assert.equal(mirrorIssue(leaves("", "eth1", "eth2"), "lo")?.problem, "mirrorWithRedirect");
    assert.equal(mirrorIssue(leaves("", "", "lo"), "lo"), null);
    assert.equal(mirrorIssue({ mirror_ingress: "eth1", mirror_egress: "" }, "l2tpeth0"), null);
  });

  it("has a text for each problem in both locales", () => {
    for (const locale of ["en", "zh-CN"]) {
      const common = messageCatalog(locale, "common");
      assert.match(common.mirrorSelf, /\{name\}/, locale);
      assert.equal(typeof common.mirrorWithRedirect, "string", locale);
    }
    assert.equal(isMirrorProblem("mirrorSelf") && isMirrorProblem("mirrorWithRedirect"), true);
    assert.equal(isMirrorProblem("addressInvalid"), false);
  });
});

// ----------------------------------------------------------------------------
// The project
// ----------------------------------------------------------------------------

const sources = new Map(
  readdirSync("src", { recursive: true, encoding: "utf8" })
    .map((path) => path.replaceAll("\\", "/"))
    .filter((path) => /\.tsx?$/.test(path) && !/(?:\.test|-test-fixtures)\.tsx?$/.test(path))
    .map((path) => [path, sourceCode(path)]),
);

/** An API file with the mirror leaves of its interface type: it reads or normalizes one. */
const HAS_MIRROR = /\bmirror_?ingress\b/i;
/** Types whose leaves are the shared sub-interface form, checked and sent by `subProblem` and `subOps`. */
const SUB_FORM = /\bsubProblem\(/;
/** The op names of a mirror, or its leaves tested against the redirect or a name, outside the shared module. */
const COPIES = [
  /["'`](?:set|delete)_(?:interface_)?mirror/,
  /mirror_?[ie]n?gress\b[^;\n]*(?:&&|===)/i,
  /["']mirror(?:Self|WithRedirect)["'][,)]/,
];

describe("every interface type with a mirror", () => {
  it("is checked and sent through the shared module", () => {
    const types = [...sources].filter(([path, text]) => path.endsWith("-save-ops.ts") && HAS_MIRROR.test(text)).map(([path]) => path);
    // The types with a form of their own; `ethernet` is the sub-interface form the others share.
    for (const type of ["dummy", "ethernet", "geneve", "l2tpv3", "loopback", "macsec", "openvpn", "pppoe", "tunnel", "vti", "vxlan", "wireguard"]) {
      assert.ok(types.includes(`lib/api/${type}-save-ops.ts`), type);
    }
    for (const path of types) {
      const text = sources.get(path)!;
      assert.match(text, /\bmirrorIssue\(/, path);
      assert.match(text, /\b(?:mirrorOps|removesMirrorNode)\(/, path);
    }
  });

  it("passes the interface's own name to the shared sub-interface check", () => {
    const callers = [...sources].filter(([path, text]) => path.endsWith("-save-ops.ts") && SUB_FORM.test(text));
    assert.ok(callers.length >= 7);
    for (const [path, text] of callers) {
      for (const [call] of text.matchAll(/= subProblem\([^;]*;|return subProblem\([^;]*;/g)) {
        assert.match(call, /subProblem\(stored, n, (?:original\?\.name \?\? n\.name|vlanFullName\(level, n\)), /, path);
      }
    }
  });

  it("has no copy of the rules", () => {
    const found = [...sources]
      .filter(([path, text]) => path.startsWith("lib/api/") && COPIES.some((copy) => copy.test(text)))
      .map(([path]) => path);
    assert.deepEqual(found, []);
  });

  it("the scan sees the copies there were", () => {
    for (const line of [
      '    ops.push(op("delete_mirror"));',
      '  leaf(ops, "set_interface_mirror_egress", "delete_interface_mirror_egress", a, b);',
      '  if ((n.mirror_ingress || n.mirror_egress) && n.redirect) return problem("x");',
      "  if (n.mirrorIngress === ownName) return null;",
      '  return problem("mirrorSelf");',
    ]) {
      assert.ok(COPIES.some((copy) => copy.test(line)), line);
    }
  });

  it("offers no interface itself as its mirror target", () => {
    const screens: string[] = [];
    for (const [path, text] of sources) {
      if (!path.endsWith(".tsx")) continue;
      for (const [picker] of text.matchAll(/<InterfaceSelect\b(?:(?!\/>)[\s\S])*\/>/g)) {
        if (!/value=\{[^}]*mirror_?(?:ingress|egress)/i.test(picker)) continue;
        screens.push(path);
        assert.match(picker, /filter=\{notSelf\}/, path);
      }
    }
    // Two screens draw their picks through one helper, whose picker does not name the leaf.
    const helpers: [string, RegExp][] = [
      ["components/network/EthernetSubInterfaceFields.tsx", /value=\{form\[p\.key\]\}[^/]*filter=\{p\.self \? undefined : notSelf\}/],
      ["components/vpn/InterfaceModal.tsx", /value=\{value\} onValueChange=\{onChange\} filter=\{notSelf\}/],
    ];
    for (const [path, picker] of helpers) assert.match(sources.get(path)!, picker, path);
    // Every screen with a picker and a mirror leaf is one of those.
    const known = new Set([...screens, ...helpers.map(([path]) => path)]);
    const others = [...sources]
      .filter(([path, text]) => path.endsWith(".tsx") && text.includes("<InterfaceSelect") && HAS_MIRROR.test(text) && !known.has(path))
      .map(([path]) => path);
    assert.deepEqual(others, []);
    assert.ok(known.has("components/interfaces/LoopbackModal.tsx"));
  });
});
