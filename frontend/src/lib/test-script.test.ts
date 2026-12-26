// The frontend checks are one list, locally and in CI.
//
// `npm test` globs the test files, so a new one needs no script of its own, no
// `lint` entry and no workflow step. A per-feature script beside it would be a
// second list that a new test file can be left out of. The PR check runs the
// same two scripts `npm run lint` runs, and an image is tagged only after them.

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

function workflowFile(name: string): string {
  return fs.readFileSync(path.join(frontend, "..", ".github/workflows", name), "utf8").replace(/\r/g, "");
}

// The lines of one top-level job, without its `  <id>:` line.
function job(workflow: string, id: string): string {
  const start = workflow.indexOf(`\n  ${id}:\n`);
  assert.notEqual(start, -1, `job ${id}`);
  const body = workflow.slice(start + id.length + 5);
  const next = body.search(/\n  [\w-]+:\n/);
  return next === -1 ? body : body.slice(0, next + 1);
}

test("there is no second list of test files", () => {
  assert.deepEqual(Object.keys(scripts).filter((name) => name.startsWith("test:") || name === "check:messages"), []);
  assert.equal(scripts.lint, "npm run lint:eslint && npm test");
  // A cached eslint result is kept for a file whose content did not change.
  assert.ok(scripts["lint:eslint"].startsWith("eslint --cache --cache-strategy content "));
});

test("the PR check runs the two scripts `npm run lint` runs", () => {
  const workflow = workflowFile("frontend-checks.yml");
  const runs = (id: string) => job(workflow, id).split("\n").map((line) => line.trim()).filter((line) => line.startsWith("run:"));
  assert.deepEqual(runs("frontend-tests"), ["run: npm ci", "run: npm test"]);
  assert.deepEqual(runs("frontend-lint"), ["run: npm ci", "run: npm run lint:eslint"]);
  for (const file of ["frontend-checks.yml", "backend-tests.yml"]) {
    assert.ok(workflowFile(file).includes("\n  pull_request:\n"), `${file} runs on pull requests`);
  }
});

test("an image is tagged only after the backend tests and the frontend checks pass", () => {
  const called = { "backend-tests": "backend-tests.yml", "frontend-checks": "frontend-checks.yml" };
  for (const image of ["backend", "frontend"]) {
    const workflow = workflowFile(`docker-publish-${image}.yml`);
    for (const [id, file] of Object.entries(called)) {
      assert.ok(job(workflow, id).includes(`    uses: ./.github/workflows/${file}\n`), `${image}: ${id} calls ${file}`);
      assert.ok(workflowFile(file).includes("\n  workflow_call:\n"), `${file} can be called`);
    }
    const merge = job(workflow, "merge");
    // A plain condition: with always() or !cancelled() the job would run past a failed check.
    assert.ok(merge.includes("\n    if: github.event_name != 'pull_request'\n"), image);
    assert.equal(merge.match(/^    if:/gm)?.length, 1, image);
    const needs = merge.slice(merge.indexOf("    needs:\n"), merge.indexOf("    permissions:\n"));
    assert.equal(needs, "    needs:\n      - build\n      - backend-tests\n      - frontend-checks\n", image);
    // One group per ref: a per-event or per-run key would let an older commit be tagged last.
    assert.ok(
      workflow.includes(
        "\nconcurrency:\n  group: ${{ github.workflow }}-${{ github.ref }}\n" +
          "  cancel-in-progress: ${{ github.event_name == 'pull_request' }}\n",
      ),
      image,
    );
  }
});
