import { test } from "node:test";
import assert from "node:assert/strict";
import { descriptionIssue } from "./description";

test("a description is counted in UTF-8 bytes", () => {
  assert.equal(descriptionIssue("x".repeat(255), 255), null);
  assert.deepEqual(descriptionIssue("x".repeat(256), 255), { problem: "descriptionTooLong", params: { max: 255 } });
  assert.equal(descriptionIssue("中".repeat(85), 255), null);
  assert.deepEqual(descriptionIssue("中".repeat(86), 255), { problem: "descriptionTooLong", params: { max: 255 } });
});

test("a description takes no quote character and no line break", () => {
  assert.deepEqual(descriptionIssue("it's", 255), { problem: "descriptionQuote", params: { character: "'" } });
  assert.deepEqual(descriptionIssue('a "b"', 255), { problem: "descriptionQuote", params: { character: '"' } });
  assert.deepEqual(descriptionIssue("a\nb", 255), { problem: "descriptionMultiline", params: {} });
  assert.equal(descriptionIssue("", 255), null);
});
