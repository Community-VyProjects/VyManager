import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const page = readFileSync("src/app/monitoring/page.tsx", "utf8");

describe("the monitoring screen", () => {
  it("shows why a run ended once it is no longer running", () => {
    assert.match(page, /\{\(isRunning \|\| statusMessage \|\| error\) && \(/);
    assert.match(page, /\{error && <span className="text-destructive">\{error\}<\/span>\}/);
  });

  it("starts a run without the last one's output", () => {
    const start = page.slice(page.indexOf("const startSession ="), page.indexOf("const handleStartClick ="));
    assert.ok(start.indexOf("clear();") > 0 && start.indexOf("clear();") < start.indexOf("start(command, params);"));
  });
});
