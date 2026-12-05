#!/usr/bin/env node
"use strict";

/* eslint-disable @typescript-eslint/no-require-imports -- patches minimatch's CJS require() export */

// The minimatch advisories (GHSA-g3hv-75wg-m249, GHSA-cf2h-pxjq-68xw,
// GHSA-hqmv-qgp3-jx75, GHSA-c859-jr93-m5j4, GHSA-3924-r96c-gp9w) are all
// fixed from minimatch 11.0.10 on, and in no older line. eslint 9, its
// plugins, and serve-handler still call require("minimatch") or the Babel
// default interop. v11's CJS build is a namespace, so those calls throw.
// Keep the registry 11.x algorithm and restore the callable export.

const fs = require("fs");
const path = require("path");
const Module = require("module");
const { spawnSync } = require("child_process");

const MARKER = "vymanager-minimatch-callable-default";
const FLOOR = [11, 0, 10];
const FLOOR_TEXT = FLOOR.join(".");
const SCRIPT_NAME = "ensure-minimatch-callable.js";

function versionAtLeast(version, floor) {
  const parts = String(version).split(".").map((part) => {
    const match = /^(\d+)/.exec(part);
    return match ? Number(match[1]) : 0;
  });
  for (let i = 0; i < floor.length; i += 1) {
    const got = parts[i] || 0;
    if (got > floor[i]) return true;
    if (got < floor[i]) return false;
  }
  return true;
}

function assertCopiesMatch(fileName) {
  const mine = path.resolve(__dirname, fileName);
  if (!fs.existsSync(mine)) return;
  const text = fs.readFileSync(mine, "utf8");
  const candidates = [
    path.resolve(__dirname, `../../frontend/scripts/${fileName}`),
    path.resolve(__dirname, `../../docs-site/scripts/${fileName}`),
  ];
  for (const other of candidates) {
    if (path.resolve(other) === mine) continue;
    if (!fs.existsSync(other)) continue;
    const theirs = fs.readFileSync(other, "utf8");
    if (text !== theirs) {
      throw new Error(`minimatch compat file drifted:\n${mine}\n${other}`);
    }
  }
}

function assertScriptsMatch() {
  assertCopiesMatch(SCRIPT_NAME);
  assertCopiesMatch("ensure-minimatch-callable.test.js");
}

const YARN_MINIMATCH_URL = /registry\.(?:npmjs\.org|yarnpkg\.com)\/minimatch\/-\/minimatch-(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\.tgz/g;

function yarnMinimatchVersions(text) {
  return [...String(text).matchAll(YARN_MINIMATCH_URL)].map((match) => match[1]);
}

function assertLockfile(lockPath) {
  if (!fs.existsSync(lockPath)) return;
  if (lockPath.endsWith("yarn.lock")) {
    const text = fs.readFileSync(lockPath, "utf8");
    const versions = yarnMinimatchVersions(text);
    if (versions.length === 0) {
      throw new Error(`${lockPath} does not resolve minimatch`);
    }
    for (const version of versions) {
      if (!versionAtLeast(version, FLOOR)) {
        throw new Error(`${lockPath} resolves minimatch ${version}`);
      }
    }
    return;
  }
  const lock = JSON.parse(fs.readFileSync(lockPath, "utf8"));
  const versions = [];
  for (const [name, meta] of Object.entries(lock.packages || {})) {
    if (name === "node_modules/minimatch" || name.endsWith("/node_modules/minimatch")) {
      versions.push(meta.version);
    }
  }
  if (versions.length === 0) {
    throw new Error(`${lockPath} does not resolve minimatch`);
  }
  for (const version of versions) {
    if (!versionAtLeast(version, FLOOR)) {
      throw new Error(`${lockPath} resolves minimatch ${version}`);
    }
  }
}

function findMinimatchDirs(nodeModules) {
  const found = [];
  if (!fs.existsSync(nodeModules)) return found;
  const stack = [nodeModules];
  while (stack.length > 0) {
    const dir = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const full = path.join(dir, entry.name);
      if (entry.name === "minimatch") {
        const manifest = path.join(full, "package.json");
        if (!fs.existsSync(manifest)) continue;
        let meta;
        try {
          meta = JSON.parse(fs.readFileSync(manifest, "utf8"));
        } catch {
          continue;
        }
        if (meta.name === "minimatch") found.push(full);
        continue;
      }
      if (entry.name === "node_modules" || entry.name.startsWith("@")) {
        stack.push(full);
        continue;
      }
      const nested = path.join(full, "node_modules");
      if (fs.existsSync(nested)) stack.push(nested);
    }
  }
  return found;
}

function patchCjs(pkgDir) {
  const file = path.join(pkgDir, "dist", "commonjs", "index.js");
  if (!fs.existsSync(file)) {
    throw new Error(`${pkgDir} has no CJS build to patch`);
  }
  const source = fs.readFileSync(file, "utf8");
  if (source.includes(MARKER)) return;
  const footer = `
// ${MARKER}
// v3 callers use require("minimatch")(path, pattern) or Babel's default
// interop. v11 exports a namespace. Point both at the patched function.
module.exports = exports.minimatch;
module.exports.minimatch = exports.minimatch;
module.exports.default = exports.minimatch;
for (const key of ["Minimatch", "escape", "unescape", "filter", "match", "defaults", "braceExpand", "GLOBSTAR", "sep"]) {
  if (exports[key] !== undefined) module.exports[key] = exports[key];
}
Object.defineProperty(module.exports, "__esModule", { value: true });
`;
  const mapMarker = "//# sourceMappingURL=index.js.map";
  const next = source.includes(mapMarker)
    ? source.replace(mapMarker, `${footer}\n${mapMarker}`)
    : `${source}\n${footer}`;
  fs.writeFileSync(file, next);
}

function patchEsm(pkgDir) {
  const file = path.join(pkgDir, "dist", "esm", "index.js");
  if (!fs.existsSync(file)) {
    throw new Error(`${pkgDir} has no ESM build to patch`);
  }
  const source = fs.readFileSync(file, "utf8");
  if (source.includes(MARKER)) return;
  const footer = `
// ${MARKER}
// Native ESM callers use import minimatch from "minimatch". v11 has no default export.
export { minimatch as default };
`;
  const mapMarker = "//# sourceMappingURL=index.js.map";
  const next = source.includes(mapMarker)
    ? source.replace(mapMarker, `${footer}\n${mapMarker}`)
    : `${source}\n${footer}`;
  fs.writeFileSync(file, next);
}

function loadMinimatch(pkgDir) {
  const requireFrom = Module.createRequire(path.join(pkgDir, "package.json"));
  const resolved = requireFrom.resolve("./dist/commonjs/index.js");
  delete require.cache[resolved];
  return requireFrom(resolved);
}

function assertCallable(pkgDir, version) {
  const loaded = loadMinimatch(pkgDir);
  if (typeof loaded !== "function") {
    throw new Error(`${pkgDir} require('minimatch') is ${typeof loaded}, want function`);
  }
  if (typeof loaded.default !== "function") {
    throw new Error(`${pkgDir} default export is not callable`);
  }
  if (typeof loaded.minimatch !== "function") {
    throw new Error(`${pkgDir} named minimatch export is not callable`);
  }
  if (typeof loaded.Minimatch !== "function") {
    throw new Error(`${pkgDir} Minimatch export is missing`);
  }
  if (loaded("foo.js", "*.js") !== true) {
    throw new Error(`${pkgDir} callable match failed`);
  }
  if (loaded.default("foo.js", "*.js", { nocomment: true }) !== true) {
    throw new Error(`${pkgDir} default interop match failed`);
  }
  if (loaded.minimatch("Foo", "F*", { noglobstar: true }) !== true) {
    throw new Error(`${pkgDir} named match failed`);
  }
  if (new loaded.Minimatch("*.js", { dot: true, matchBase: true }).match("foo.js") !== true) {
    throw new Error(`${pkgDir} Minimatch match failed`);
  }
  assertNotAmplified(loaded.Minimatch, pkgDir, version);
}

// A pattern that would split past braceExpandMax is refused with the
// "too many patterns" RangeError. A build that expands it instead is not
// the patched one. Any other error is not that refusal and is rethrown.
function assertNotAmplified(Minimatch, pkgDir, version) {
  const pattern = Array(6).fill("**/../a/b").join("/");
  let amplified;
  try {
    amplified = new Minimatch(pattern, { optimizationLevel: 2, braceExpandMax: 8 });
  } catch (error) {
    if (!(error instanceof RangeError) || !/too many patterns/.test(error.message)) throw error;
    return;
  }
  throw new Error(
    `${pkgDir} minimatch ${version} does not refuse the '**/..' split (${amplified.set && amplified.set.length} patterns)`,
  );
}

function assertEsmDefault(pkgDir) {
  const script = [
    'import minimatch from "minimatch";',
    'if (typeof minimatch !== "function") throw new Error("esm default is " + typeof minimatch);',
    'if (typeof minimatch.Minimatch !== "function") throw new Error("esm Minimatch missing");',
    'if (minimatch("foo.js", "*.js") !== true) throw new Error("esm match failed");',
    'if (new minimatch.Minimatch("*.js", { dot: true, matchBase: true }).match("foo.js") !== true) {',
    '  throw new Error("esm Minimatch match failed");',
    "}",
  ].join("\n");
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: path.resolve(pkgDir, "../.."),
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(`${pkgDir} ESM default import failed: ${result.stderr || result.stdout}`);
  }
}

function main() {
  assertScriptsMatch();
  const root = path.resolve(__dirname, "..");
  assertLockfile(path.join(root, "package-lock.json"));
  assertLockfile(path.join(root, "yarn.lock"));
  const repo = path.resolve(__dirname, "../..");
  assertLockfile(path.join(repo, "frontend/package-lock.json"));
  assertLockfile(path.join(repo, "docs-site/package-lock.json"));
  assertLockfile(path.join(repo, "docs-site/yarn.lock"));

  const dirs = findMinimatchDirs(path.join(root, "node_modules"));
  if (dirs.length === 0) {
    process.stdout.write(`minimatch not installed under ${root}; skip\n`);
    return;
  }
  for (const pkgDir of dirs) {
    const meta = JSON.parse(fs.readFileSync(path.join(pkgDir, "package.json"), "utf8"));
    if (!versionAtLeast(meta.version, FLOOR)) {
      throw new Error(`${pkgDir} is minimatch ${meta.version}, want >= ${FLOOR_TEXT}`);
    }
    patchCjs(pkgDir);
    patchEsm(pkgDir);
    assertCallable(pkgDir, meta.version);
    assertEsmDefault(pkgDir);
  }
  process.stdout.write(`minimatch >= ${FLOOR_TEXT} callable in ${dirs.length} install(s)\n`);
}

module.exports = {
  yarnMinimatchVersions,
  versionAtLeast,
  assertLockfile,
  patchCjs,
  patchEsm,
  findMinimatchDirs,
  assertNotAmplified,
  FLOOR,
};

if (require.main === module) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  }
}
