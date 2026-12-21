import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";

// The API client throws plain objects, so a catch that reads `err.message` itself shows the
// client's English on a transport failure; the OpenVPN and WireGuard screens use caughtMessage
// instead. Their error lines are the shared FormErrorLine, not a hand-copied block.
const tsx = (dir: string) =>
  readdirSync(dir)
    .filter((name) => name.endsWith(".tsx"))
    .map((name) => `${dir}/${name}`);
const sources = [
  ...tsx("src/components/vpn"),
  ...tsx("src/components/openvpn"),
  "src/app/vpn/openvpn/page.tsx",
  "src/app/vpn/wireguard/page.tsx",
];

const lines = (pattern: RegExp) => {
  const found: string[] = [];
  for (const path of sources) {
    const source = readFileSync(path, "utf8");
    for (const match of source.matchAll(pattern)) {
      found.push(`${path}:${source.slice(0, match.index).split("\n").length}`);
    }
  }
  return found;
};

describe("the OpenVPN and WireGuard screens' catches", () => {
  it("cover every screen file", () => {
    assert.ok(sources.includes("src/components/vpn/InterfaceModal.tsx"));
    assert.ok(sources.includes("src/components/openvpn/OpenvpnModal.tsx"));
    assert.ok(!sources.some((path) => path.includes("/ipsec/") || path.includes("/l2tp/")));
  });

  it("do not read the thrown message themselves", () => {
    assert.deepEqual(lines(/\binstanceof\s+Error\b|\bthrownMessage\(|\bansweredMessage\(|as ApiError\)\.message/g), []);
  });

  it("render errors through the shared error line", () => {
    // A hover tint on a delete button is not an error box.
    assert.deepEqual(lines(/(?<![\w:-])bg-destructive\/10/g), []);
    // No hand-styled red text showing a value (an error): red icons, the required `*` and the
    // fixed `page.*` load-failure titles are not error text.
    assert.deepEqual(lines(/<(?:p|span|div)\b[^>]*\btext-destructive\b[^>]*>\s*\{(?!t\("page\.)/g), []);
  });
});

describe("the WireGuard dialogs' secret inputs", () => {
  it("ask the browser not to fill a saved password into a masked key", () => {
    const inputs: string[] = [];
    for (const path of tsx("src/components/vpn")) {
      for (const match of readFileSync(path, "utf8").matchAll(/<Input\b[\s\S]*?\/>/g)) {
        if (/type=\{?[^}\n]*"password"/.test(match[0])) {
          inputs.push(path);
          assert.match(match[0], /autoComplete="new-password"/, `${path}: ${match[0]}`);
        }
      }
    }
    assert.deepEqual(inputs.sort(), [
      "src/components/vpn/GenerateClientConfigModal.tsx",
      "src/components/vpn/InterfaceModal.tsx",
      "src/components/vpn/PeerModal.tsx",
    ]);
  });
});

describe("the WireGuard page", () => {
  const page = readFileSync("src/app/vpn/wireguard/page.tsx", "utf8");

  it("waits for permissions and refuses a user without read access", () => {
    assert.match(page, /const hasRead = canRead\(FeatureGroup\.WIREGUARD\);/);
    assert.match(page, /if \(!hasRead && !permissionsLoading\) \{/);
    assert.match(page, /if \(hasRead\) fetchConfig\(\);/);
  });

  it("selects an interface with a button of its own, beside its delete button", () => {
    assert.match(page, /<button\n\s*type="button"\n\s*aria-pressed=\{isSelected\}/);
    assert.doesNotMatch(page, /<div[^>]*\n?[^>]*onClick=\{\(\) => setSelectedInterface/);
    assert.doesNotMatch(page, /stopPropagation/);
  });

  it("shows hover-only row actions to the keyboard too, and labels the peer search", () => {
    const hoverOnly = page.match(/opacity-0 group-hover:opacity-100[^"]*/g) ?? [];
    assert.equal(hoverOnly.length, 2);
    for (const classes of hoverOnly) assert.match(classes, /focus-within:opacity-100/);
    assert.match(page, /aria-label=\{t\("page\.searchPeers"\)\}\n\s*placeholder=\{t\("page\.searchPeers"\)\}/);
  });

  it("joins address lists with the narrow list format: no \"and\", and a separator in every locale", () => {
    const importModal = readFileSync("src/components/vpn/ImportConfigModal.tsx", "utf8");
    for (const source of [page, importModal]) {
      assert.match(source, /new Intl\.ListFormat\(locale, \{ type: "conjunction", style: "narrow" \}\)/);
      assert.doesNotMatch(source, /type: "unit"|\.join\(", "\)/);
    }
    const values = ["10.0.0.1/24", "fd00::1/64", "10.0.0.2/32"];
    assert.equal(new Intl.ListFormat("en", { type: "conjunction", style: "narrow" }).format(values), "10.0.0.1/24, fd00::1/64, 10.0.0.2/32");
    assert.equal(new Intl.ListFormat("zh-CN", { type: "conjunction", style: "narrow" }).format(values), "10.0.0.1/24、fd00::1/64、10.0.0.2/32");
  });

  it("tells a search that matches no peer apart from an interface without peers", () => {
    const noMatch = page.indexOf('t("page.noPeersMatchTitle")');
    const empty = page.indexOf('t("page.noPeers")');
    assert.ok(noMatch > 0 && empty > noMatch);
    assert.match(page, /\{filteredPeers\.length === 0 && currentInterface\.peers\.length > 0 \? \(/);
    // The no-match state offers no "Add First Peer".
    assert.doesNotMatch(page.slice(noMatch, empty), /addFirstPeer/);
  });

  it("keys repeated value lists by position", () => {
    const importModal = readFileSync("src/components/vpn/ImportConfigModal.tsx", "utf8");
    assert.doesNotMatch(page, /key=\{ip\}/);
    assert.doesNotMatch(importModal, /key=\{addr\}|Unknown interface fields/);
  });
});
