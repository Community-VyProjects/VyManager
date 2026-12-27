import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { CUSTOM_ITEM, CUSTOM_UNTYPED, UNSET_ITEM, customValue, itemOfValue, keywordItem, valueOfItem } from "./keyword-value-mode";

const CLAMP = ["clamp-mss-to-pmtu"];

describe("itemOfValue", () => {
  it("reads unset, a keyword, and anything else as a typed value", () => {
    assert.equal(itemOfValue("", ["inherit"]), UNSET_ITEM);
    assert.equal(itemOfValue("  ", ["inherit"]), UNSET_ITEM);
    assert.equal(itemOfValue(" inherit ", ["inherit"]), keywordItem("inherit"));
    assert.equal(itemOfValue("1400", CLAMP), CUSTOM_ITEM);
    assert.equal(itemOfValue("inherit", CLAMP), CUSTOM_ITEM);
    assert.equal(itemOfValue("b", ["a", "b"]), keywordItem("b"));
    assert.equal(itemOfValue("a", []), CUSTOM_ITEM);
  });

  it("keeps a keyword named like another item apart from it", () => {
    for (const keyword of [UNSET_ITEM, CUSTOM_ITEM]) {
      const item = itemOfValue(keyword, [keyword]);
      assert.ok(item !== UNSET_ITEM && item !== CUSTOM_ITEM, item);
      assert.equal(valueOfItem(item, [keyword]), keyword);
    }
  });
});

describe("valueOfItem", () => {
  it("sets the keyword, clears on the unset item, and reports custom as not yet typed", () => {
    assert.equal(valueOfItem(keywordItem("clamp-mss-to-pmtu"), CLAMP), "clamp-mss-to-pmtu");
    assert.equal(valueOfItem(UNSET_ITEM, CLAMP), "");
    assert.equal(valueOfItem(CUSTOM_ITEM, CLAMP), CUSTOM_UNTYPED);
  });
});

describe("custom with nothing typed", () => {
  it("keeps the custom item and is neither unset nor blank after a trim", () => {
    assert.equal(itemOfValue(CUSTOM_UNTYPED, CLAMP), CUSTOM_ITEM);
    assert.notEqual(CUSTOM_UNTYPED.trim(), "");
  });

  it("is what a blank custom input reports; typed text passes as it is", () => {
    assert.equal(customValue(""), CUSTOM_UNTYPED);
    assert.equal(customValue("  "), CUSTOM_UNTYPED);
    assert.equal(customValue("1400"), "1400");
  });
});

describe("the fields", () => {
  const source = (path: string) => readFileSync(new URL(`../components/${path}`, import.meta.url), "utf8");

  it("reports through the helpers and shows the marker as an empty input", () => {
    const field = source("interfaces/KeywordValueField.tsx");
    assert.match(field, /onValueChange=\{\(picked\) => onChange\(valueOfItem\(picked, values\)\)\}/);
    assert.match(field, /value=\{value === CUSTOM_UNTYPED \? "" : value\}/);
    assert.match(field, /onChange=\{\(e\) => onChange\(customValue\(e\.target\.value\)\)\}/);
  });

  it("edits both adjust-mss leaves of the shared IP section with the shared field and the served values", () => {
    const section = source("network/EthernetSubInterfaceFields.tsx");
    const fields = section.match(/<AdjustMssField[\s\S]*?\/>/g) ?? [];
    assert.equal(fields.length, 2);
    for (const field of fields) {
      assert.match(field, /range=\{caps\?\.ranges\.adjust_mss\}/);
      assert.match(field, /keywords=\{caps\?\.values\.adjust_mss_keywords\}/);
      assert.match(field, /disabled=\{disabled\}/);
    }
  });
});
