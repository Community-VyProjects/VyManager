import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const dir = dirname(fileURLToPath(import.meta.url));
const clients = readdirSync(dir).filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"));

/** Clients that still check `success` by hand, each waiting on its open issue. */
const LEFTOVERS: Record<string, string> = {
  "babel.ts": "#1273",
  "dhcp-server.ts": "#1625",
  "ipsec.ts": "#2068",
  "load-balancing.ts": "#1340",
  "webproxy.ts": "#1499",
  "wireguard.ts": "#2068",
};

const API_ERROR_MODULES = new Set(["@/lib/api-error", "../api-error"]);
const HAND_CHECK =
  /(?:if \(\s*!\s*\w+\.success\s*\)|\.success === false\s*\))\s*(?:\{(?:[^{}]|\{[^{}]*\})*?)?throw\b/;

function importsOf(source: string, name: string): string[] {
  const modules: string[] = [];
  for (const match of source.matchAll(/import\s*\{([^}]*)\}\s*from\s*"([^"]+)"/g)) {
    if (match[1].split(",").some((part) => part.trim() === name)) modules.push(match[2]);
  }
  return modules;
}

describe("API clients throw a rejected commit through the shared helper", () => {
  for (const file of clients) {
    it(`${file} keeps no copy of the batch failure helper`, () => {
      const source = readFileSync(join(dir, file), "utf8");
      if (!(file in LEFTOVERS)) assert.doesNotMatch(source, HAND_CHECK);
      for (const name of ["throwIfFailed", "rejectedCommit"]) {
        for (const from of importsOf(source, name)) {
          assert.ok(API_ERROR_MODULES.has(from), `${name} is imported from ${from}`);
        }
      }
      if (source.includes("throwIfFailed(")) assert.equal(importsOf(source, "throwIfFailed").length, 1);
    });
  }

  for (const [file, issue] of Object.entries(LEFTOVERS)) {
    it(`${file} still checks by hand (${issue}); drop it from the list once it uses throwIfFailed`, () => {
      assert.match(readFileSync(join(dir, file), "utf8"), HAND_CHECK);
    });
  }

  it("ethernet re-exports nothing from api-error", () => {
    const source = readFileSync(join(dir, "ethernet.ts"), "utf8");
    assert.doesNotMatch(source, /export\s*\*/);
    assert.doesNotMatch(source, /export\s*\{[^}]*\b(rejectedCommit|throwIfFailed)\b/);
  });
});
