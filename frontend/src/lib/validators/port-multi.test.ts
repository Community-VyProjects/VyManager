import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PORT_RANGE, isPortMulti, isPortOrRange, isServiceName } from "./port-multi.ts";

describe("isPortOrRange", () => {
  it("accepts a port number and an ascending range inside the lab bounds", () => {
    assert.deepEqual(PORT_RANGE, { min: 1, max: 65535 });
    for (const ok of ["1", "8080", "65535", "1024-65535", "80-80"]) assert.equal(isPortOrRange(ok), true, ok);
  });

  it("rejects names, an inversion, leading zeros, out-of-range numbers and a descending or triple range", () => {
    for (const bad of ["", "http", "!80", "0", "080", "65536", "5-4", "1-2-3", "80-", " 80"]) {
      assert.equal(isPortOrRange(bad), false, bad);
    }
  });
});

describe("isServiceName", () => {
  it("takes one name, not a number, a list or an inversion", () => {
    for (const ok of ["http", "ftp-data", "X11"]) assert.equal(isServiceName(ok), true, ok);
    for (const bad of ["", "80", "http,https", "!http", "-http", "http ", "a b"]) assert.equal(isServiceName(bad), false, bad);
  });
});

describe("isPortMulti", () => {
  it("reads port-multi lists as the lab does", () => {
    for (const ok of ["22", "!22", "22,80", "http", "!22,telnet,http,123,1001-1005", "1-65535"]) {
      assert.equal(isPortMulti(ok), true, ok);
    }
  });

  it("rejects an empty list or entry, a space, a second inversion and a bad port or range", () => {
    for (const bad of ["", "!", "0", "65536", "22, 80", "2-1", "22,", "!!22", "1-2-3"]) {
      assert.equal(isPortMulti(bad), false, bad);
    }
  });
});
