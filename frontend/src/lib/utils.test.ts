import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { formatBytes } from "./utils";

describe("formatBytes", () => {
  it("formats the units up to a terabyte", () => {
    assert.equal(formatBytes(0), "0 B");
    assert.equal(formatBytes(1), "1 B");
    assert.equal(formatBytes(1023), "1023 B");
    assert.equal(formatBytes(1024), "1 KB");
    assert.equal(formatBytes(1536), "1.5 KB");
    assert.equal(formatBytes(1024 ** 2), "1 MB");
    assert.equal(formatBytes(1.25 * 1024 ** 3), "1.25 GB");
    assert.equal(formatBytes(1024 ** 4), "1 TB");
  });

  it("names the units past a terabyte", () => {
    assert.equal(formatBytes(1024 ** 5), "1 PB");
    assert.equal(formatBytes(1024 ** 6), "1 EB");
    assert.equal(formatBytes(1.5 * 1024 ** 7), "1.5 ZB");
    assert.equal(formatBytes(1024 ** 8), "1 YB");
  });

  it("stays on the last unit past a yottabyte", () => {
    assert.equal(formatBytes(1024 ** 9), "1024 YB");
  });

  // The axis of the PPPoE traffic chart puts ticks between whole bytes.
  it("shows a part of a byte in bytes", () => {
    assert.equal(formatBytes(0.5), "0.5 B");
  });

  it("moves to the next unit when rounding reaches it", () => {
    assert.equal(formatBytes(1024 ** 2 - 1), "1 MB");
    assert.equal(formatBytes(1024 ** 3 - 1), "1 GB");
    assert.equal(formatBytes(1023.99 * 1024), "1023.99 KB");
  });

  it("is the only place that turns bytes into a unit", () => {
    const src = join(import.meta.dirname, "..");
    const source = (path: string) => readFileSync(join(src, path), "utf8");
    const files = readdirSync(src, { recursive: true, encoding: "utf8" })
      .filter((path) => /\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path));
    const forms = [
      // `${(size / 1024).toFixed(1)} KB` and (size / 1024).toFixed(1) + " KB"
      /\/ \(?1024\b[^\n]*?(?:\} ?|\+ ?["'`] ?)[KMGTPEZY]i?B\b/,
      // ["B", "KB", "MB"]
      /["'`]Ki?B["'`],\s*["'`]Mi?B["'`]/,
      /(?:function|const) formatBytes\b/,
    ];
    const own = files.filter((path) => forms.some((form) => form.test(source(path))));
    assert.deepEqual(own, [join("lib", "utils.ts")]);
  });
});
