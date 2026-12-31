import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PORT_RANGE, isPortMulti, isPortOrRange, isPortRangeValue, isServiceName } from "./port-multi.ts";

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
    for (const ok of ["http", "ftp-data", "X11", "krb_prop"]) assert.equal(isServiceName(ok), true, ok);
    for (const bad of ["", "80", "http,https", "!http", "-http", "http ", "a b", "x11+tcp"]) assert.equal(isServiceName(bad), false, bad);
  });
});

// Each row run through the lab validator on 1.4 and 1.5.
describe("isPortRangeValue", () => {
  it("takes a padded port, a range of five digits a side and a service name", () => {
    for (const ok of ["80", "080", "0000000000080", "065535", "80-90", "00080-00090", "1-080", "90-90", "http", "http-alt"]) {
      assert.equal(isPortRangeValue(ok), true, ok);
    }
    const bad = ["", "0", "00", "65536", "0065536", "90-80", "0-10", "10-65536", "1-100000", "000080-90", "80-000090",
      "80-", "-80", "1-2-3", "80 ", "80 -90", "HTTP", "krb_prop", "Clearcase", "+80", "80,443", "!80"];
    for (const value of bad) assert.equal(isPortRangeValue(value), false, value);
  });
});

describe("isPortMulti", () => {
  it("reads port-multi lists as the lab does", () => {
    for (const ok of ["22", "!22", "22,80", "http", "!22,telnet,http,123,1001-1005", "1-65535", "krb_prop", "Clearcase", "!krb_prop,80"]) {
      assert.equal(isPortMulti(ok), true, ok);
    }
  });

  it("rejects an empty list or entry, a space, a second inversion and a bad port or range", () => {
    for (const bad of ["", "!", "0", "65536", "22, 80", "2-1", "22,", "!!22", "1-2-3"]) {
      assert.equal(isPortMulti(bad), false, bad);
    }
  });
});
