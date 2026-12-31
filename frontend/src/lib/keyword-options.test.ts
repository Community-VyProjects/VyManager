import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { keywordOptions } from "./keyword-options";

describe("keywordOptions", () => {
  it("labels a keyword it knows and shows any other as the CLI word", () => {
    assert.deepEqual(keywordOptions(["default", "other", "constructor"], { default: "Default" }), [
      { value: "default", label: "Default" },
      { value: "other", label: "other" },
      { value: "constructor", label: "constructor" },
    ]);
    assert.deepEqual(keywordOptions([]), []);
  });
});
