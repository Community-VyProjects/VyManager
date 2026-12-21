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

  it("joins the peer's allowed IPs with the locale's list format", () => {
    assert.match(page, /new Intl\.ListFormat\(locale, \{ type: "conjunction" \}\)/);
    assert.doesNotMatch(page, /\.join\(", "\)/);
  });
});
