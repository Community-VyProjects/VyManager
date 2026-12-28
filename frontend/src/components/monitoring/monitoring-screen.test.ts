import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const page = readFileSync("src/app/monitoring/page.tsx", "utf8");

describe("the monitoring screen", () => {
  it("shows why a run failed once it is no longer running", () => {
    // In a row of its own beside the controls, not in the status only a running command has.
    const row = page.indexOf('\n                <FormErrorLine message={error} />\n');
    const status = page.indexOf('\n                  {isRunning && (\n');
    const statusEnd = page.indexOf('\n                  )}\n', status);
    assert.ok(status > 0 && statusEnd > status && row > statusEnd);
  });

  it("starts a run without the last one's output", () => {
    const start = page.slice(page.indexOf("const startSession ="), page.indexOf("const handleStartClick ="));
    assert.ok(start.indexOf("clear();") > 0 && start.indexOf("clear();") < start.indexOf("start(command, params);"));
  });
});
