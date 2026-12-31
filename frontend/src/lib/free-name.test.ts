import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { firstFreeName } from "./free-name";

describe("firstFreeName", () => {
  it("takes the first number no name uses, counting from the start", () => {
    assert.equal(firstFreeName("dum", []), "dum0");
    assert.equal(firstFreeName("dum", ["dum0", "dum2"]), "dum1");
    assert.equal(firstFreeName("dum", new Set(["dum0", "dum1"])), "dum2");
    assert.equal(firstFreeName("vppbr", ["vppbr1"], 1), "vppbr2");
  });

  it("ignores the names of another prefix and a padded number", () => {
    assert.equal(firstFreeName("vti", ["vtun0", "vti00"]), "vti0");
  });
});
