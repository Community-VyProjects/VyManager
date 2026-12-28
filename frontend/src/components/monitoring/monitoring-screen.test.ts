import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const page = readFileSync("src/app/monitoring/page.tsx", "utf8");

describe("the monitoring screen", () => {
  it("shows why a run failed once it is no longer running", () => {
    // On a row of its own, after the live status that only a running command has.
    assert.match(page, /\{isRunning && \(\n(?:(?! {18}\)\}\n)[\s\S])*? {18}\)\}\n {16}<\/div>\n\n *\{\/\* Why a run failed \*\/\}\n {16}<FormErrorLine message=\{error\} \/>\n/);
  });

  it("starts a run without the last one's output", () => {
    const start = page.slice(page.indexOf("const startSession ="), page.indexOf("const handleStartClick ="));
    assert.ok(start.indexOf("clear();") > 0 && start.indexOf("clear();") < start.indexOf("start(command, params);"));
  });
});
