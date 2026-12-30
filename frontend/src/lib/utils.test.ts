import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { formatBytes } from "./utils";

// Counters on the PPPoE server page go past a terabyte: a 1 PiB session used to
// read "1 undefined" because the unit list stopped at TB.
describe("formatBytes", () => {
  it("keeps the units below a terabyte as they were", () => {
    assert.equal(formatBytes(0), "0 B");
    assert.equal(formatBytes(1023), "1023 B");
    assert.equal(formatBytes(1024), "1 KB");
    assert.equal(formatBytes(1536), "1.5 KB");
    assert.equal(formatBytes(1024 ** 3), "1 GB");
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
});
