// Every frontend test file runs from one script, locally and in the PR check.
//
// `npm test` globs the test files, so a new one needs no script of its own, no
// `lint` entry and no workflow step. A per-feature script beside it would be a
// second list that a new test file can be left out of.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const frontend = fileURLToPath(new URL("../..", import.meta.url));
const scripts: Record<string, string> = JSON.parse(fs.readFileSync(path.join(frontend, "package.json"), "utf8")).scripts;
const PATTERNS = ["src/**/*.test.ts", "eslint-rules/*.test.mjs", "scripts/*.test.js"];
const TEST_NAME = /\.(test|spec)\.[cm]?[jt]sx?$/;
const SKIPPED = new Set(["node_modules", ".next", "out", "build"]);

function globbed(file: string): boolean {
  const parts = file.split("/");
  if (parts[0] === "src") return file.endsWith(".test.ts");
  if (parts.length !== 2) return false;
  if (parts[0] === "eslint-rules") return file.endsWith(".test.mjs");
  return parts[0] === "scripts" && file.endsWith(".test.js");
}

function testFiles(folder = ""): string[] {
  return fs.readdirSync(path.join(frontend, folder), { withFileTypes: true }).flatMap((entry) => {
    const file = folder ? `${folder}/${entry.name}` : entry.name;
    if (entry.isDirectory()) return SKIPPED.has(entry.name) ? [] : testFiles(file);
    return TEST_NAME.test(entry.name) ? [file] : [];
  });
}

test("the test script globs every test file", () => {
  assert.ok(scripts.test.startsWith("node --experimental-test-module-mocks --import tsx --test "));
  for (const pattern of PATTERNS) assert.ok(scripts.test.includes(`"${pattern}"`), pattern);
});

test("the name rule matches what the globs run and what they would miss", () => {
  assert.equal(globbed("src/lib/api/lldp-save-ops.test.ts"), true);
  assert.equal(globbed("scripts/ensure-minimatch-callable.test.js"), true);
  assert.equal(globbed("eslint-rules/no-untranslated-text.test.mjs"), true);
  for (const missed of ["src/a/b.test.tsx", "src/a/b.spec.ts", "src/a/b.test.mts", "scripts/deep/x.test.js", "x.test.ts"]) {
    assert.equal(TEST_NAME.test(missed), true, missed);
    assert.equal(globbed(missed), false, missed);
  }
});

test("no test file sits outside the globs", () => {
  const found = testFiles();
  assert.ok(found.length > 200);
  assert.deepEqual(found.filter((file) => !globbed(file)), []);
});

test("there is no second list of test files", () => {
  assert.deepEqual(Object.keys(scripts).filter((name) => name.startsWith("test:") || name === "check:messages"), []);
  assert.ok(scripts.lint.endsWith("&& npm test"));
  // A cached eslint result is kept for a file whose content did not change.
  assert.ok(scripts.lint.startsWith("eslint --cache --cache-strategy content "));
});

test("the PR check runs the same script", () => {
  const workflow = fs.readFileSync(path.join(frontend, "..", ".github/workflows/frontend-auth-tests.yml"), "utf8");
  const runs = workflow.split("\n").map((line) => line.trim()).filter((line) => line.startsWith("run:"));
  assert.deepEqual(runs, ["run: npm ci", "run: npm test", "run: npm ci", "run: npx eslint"]);
});

test("an image is tagged only after both suites pass", () => {
  for (const image of ["backend", "frontend"]) {
    const workflow = fs
      .readFileSync(path.join(frontend, "..", `.github/workflows/docker-publish-${image}.yml`), "utf8")
      .replace(/\r/g, "");
    for (const suite of ["backend-tests.yml", "frontend-auth-tests.yml"]) {
      assert.ok(workflow.includes(`    uses: ./.github/workflows/${suite}\n`), `${image} calls ${suite}`);
      const called = fs.readFileSync(path.join(frontend, "..", ".github/workflows", suite), "utf8");
      assert.ok(called.includes("\n  workflow_call:\n"), `${suite} can be called`);
    }
    const merge = workflow.slice(workflow.indexOf("\n  merge:\n"));
    const needs = merge.slice(merge.indexOf("    needs:\n"), merge.indexOf("    permissions:\n"));
    assert.equal(needs, "    needs:\n      - build\n      - backend-tests\n      - frontend-tests\n", image);
  }
});
