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

  it("refuses a line count the backend does not take instead of running another one", () => {
    const backend = readFileSync("../backend/monitoring_commands.py", "utf8");
    assert.match(backend, /LINES_PATTERN = re\.compile\(r"\^\\d\{1,5\}\$"\)/);
    assert.match(page, /const LOG_LINES_RANGE: NumberRange = \{ min: 1, max: 99999 \};/);
    const start = page.slice(page.indexOf("const handleStartClick ="), page.indexOf("const handleClear ="));
    assert.match(
      start,
      /const lines = wholeText\(logLines\);\n\s*if \(!inRange\(lines, LOG_LINES_RANGE\)\) \{\n\s*setLinesError\([^;]*;\n\s*return;\n\s*\}\n\s*startSession\("show_log_tail", \{ lines: lines \|\| LOG_LINES_DEFAULT \}\);/,
    );
    assert.match(page, /<FormErrorLine message=\{linesError\} \/>/);
    assert.doesNotMatch(page, /type="number"/);
  });

  it("refuses a filter port that is no port, and builds the filter from the text the check read", () => {
    const modal = readFileSync("src/components/monitoring/FilterBuilderModal.tsx", "utf8");
    const apply = modal.slice(modal.indexOf("const handleApply ="), modal.indexOf("const handleClose ="));
    assert.match(apply, /type === "port" && !inRange\(c\.value, PORT_RANGE\)/);
    assert.ok(apply.indexOf("return;") > 0 && apply.indexOf("return;") < apply.indexOf("onApply(bpf);"));
    assert.match(modal, /\.type === "port" \? wholeText\(cond\.value\) : cond\.value\.trim\(\)/);
    assert.match(modal, /<FormErrorLine message=\{error\} \/>/);
  });

  it("starts a run without the last one's output", () => {
    const start = page.slice(page.indexOf("const startSession ="), page.indexOf("const handleStartClick ="));
    assert.ok(start.indexOf("clear();") > 0 && start.indexOf("clear();") < start.indexOf("start(command, params);"));
  });
});
