import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { quickFilterValues, toggledFilter } from "./quick-filter";

describe("the count buttons of a monitoring table", () => {
  it("are drawn for the values that have rows, in the given order", () => {
    assert.deepEqual(quickFilterValues(["TCP", "UDP", "ARP"], { ARP: 2, TCP: 1, UDP: 0 }, null), ["TCP", "ARP"]);
    assert.deepEqual(quickFilterValues(["TCP", "UDP"], {}, null), []);
  });

  it("keep the button of the value being filtered on when its last row is gone", () => {
    assert.deepEqual(quickFilterValues(["TCP", "UDP", "ARP"], { ARP: 2 }, "UDP"), ["UDP", "ARP"]);
    assert.deepEqual(quickFilterValues(["TCP", "UDP"], {}, "TCP"), ["TCP"]);
  });

  it("keep it for a value the order does not list", () => {
    assert.deepEqual(quickFilterValues(["TCP", "UDP"], { TCP: 3 }, "OSPF"), ["TCP", "OSPF"]);
    assert.deepEqual(quickFilterValues(["TCP", "OSPF"], { TCP: 3 }, "OSPF"), ["TCP", "OSPF"]);
  });

  it("filter on the pressed value and stop when it is pressed again", () => {
    assert.equal(toggledFilter(null, "TCP"), "TCP");
    assert.equal(toggledFilter("UDP", "TCP"), "TCP");
    assert.equal(toggledFilter("TCP", "TCP"), null);
  });
});

const flat = (text: string) => text.replace(/\s+/g, " ");

const screens = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return screens(path);
    return entry.name.endsWith(".tsx") ? [path] : [];
  });

describe("the shared count buttons", () => {
  const source = flat(readFileSync("src/components/monitoring/CountFilterButtons.tsx", "utf8"));

  it("draw exactly the shared list, press through the shared toggle and show a count of 0", () => {
    assert.ok(source.includes("{quickFilterValues(order, counts, active).map((value) => ( <button"));
    assert.ok(source.includes("onClick={() => onChange(toggledFilter(active, value))}"));
    assert.ok(source.includes("aria-pressed={active === value}"));
    assert.ok(source.includes("active === value ? activeClassName(value) : \"border-border "));
    assert.ok(source.includes("{label ? label(value) : value} {counts[value] ?? 0} </button>"));
    assert.equal(source.split(".filter(").length, 1);
    assert.equal(source.split("<button").length, 2);
  });
});

describe("every monitoring table with count buttons", () => {
  const dir = "src/components/monitoring";
  interface Table {
    state: string;
    setter: string;
    counts: string;
    order: string;
    label: string | null;
    cleared: string[];
    activeClassName: string;
    kept: string[];
    disabled: string[];
  }
  const tables: Record<string, Table> = {
    "TrafficTable.tsx": {
      state: "protoFilter",
      setter: "setProtoFilter",
      counts: "protoCounts",
      order: "[...new Set([...TOP_PROTOS, ...Object.keys(protoCounts)])]",
      label: null,
      cleared: ["setEntries([]);", "bufferRef.current = [];", "setBufferedCount(0);", "setSelectedEntry(null);", "setProtoFilter(null);", "onClear();"],
      activeClassName: '(proto) => PROTO_STYLES[proto] ?? "border-primary bg-primary/10 text-primary"',
      kept: [
        "if (protoFilter) { result = result.filter((e) => e.proto === protoFilter); }",
        "const data = buildPcap(filteredEntries);",
        "filteredEntries.map((entry) => {",
        "const buffered = bufferRef.current; bufferRef.current = []; if (buffered.length > 0) { setEntries((prev) => { const combined = [...prev, ...buffered];",
      ],
      disabled: [
        "onClick={exportPcap} disabled={filteredEntries.length === 0}",
        "onClick={handleClear} disabled={entries.length === 0 && bufferedCount === 0}",
      ],
    },
    "LogTable.tsx": {
      state: "severityFilter",
      setter: "setSeverityFilter",
      counts: "severityCounts",
      order: "SEVERITY_ORDER",
      label: "(sev) => t(`log.severities.${sev}`)",
      cleared: ["setEntries([]);", "setSelectedEntry(null);", "setSeverityFilter(null);", "onClear();"],
      activeClassName: "(sev) => SEVERITY_STYLES[sev]",
      // The search finds the process as its column shows it.
      kept: [
        "if (severityFilter) result = result.filter((e) => e.severity === severityFilter);",
        "logCsv(filteredEntries)",
        "filteredEntries.map((entry) => {",
        "const haystack = `${e.timestamp} ${e.process}${e.pid && `[${e.pid}]`} ${e.message} ",
      ],
      disabled: [
        "onClick={exportCSV} disabled={filteredEntries.length === 0}",
        "onClick={handleClear} disabled={entries.length === 0}",
      ],
    },
  };

  it("is one of the tables checked here", () => {
    const users = screens("src").filter((path) => readFileSync(path, "utf8").includes("<CountFilterButtons"));
    assert.deepEqual(users.sort(), Object.keys(tables).map((name) => join(dir, name)).sort());
  });

  for (const [name, { state, setter, counts, order, label, cleared, activeClassName, kept, disabled }] of Object.entries(tables)) {
    const raw = readFileSync(`${dir}/${name}`, "utf8");
    const source = flat(raw);

    it(`${name} hands its counts and its filter to the shared buttons`, () => {
      assert.ok(source.includes('import { CountFilterButtons } from "./CountFilterButtons";'));
      assert.equal(source.split("<CountFilterButtons ").length, 2);
      const tag = source.slice(source.indexOf("<CountFilterButtons "));
      const props = tag.slice(0, tag.indexOf(" />"));
      assert.ok(props.includes(`<CountFilterButtons order={${order}} counts={${counts}} active={${state}} onChange={${setter}} `));
      assert.ok(props.includes(` activeClassName={${activeClassName}}`));
      if (label) assert.ok(props.includes(` label={${label}}`));
      // The filter is set by those buttons and by Clear, nowhere else.
      assert.equal(source.split(`${setter}(`).length, 2);
      assert.equal(source.split(`${setter}`).length, 4);
    });

    it(`${name} offers an export only of rows it shows, and Clear while there is something to clear`, () => {
      for (const control of disabled) assert.ok(source.includes(control), control);
    });

    it(`${name} follows new rows again after Clear and keeps what this change repaired`, () => {
      const start = raw.indexOf("const handleClear = () => {");
      assert.match(raw.slice(start, raw.indexOf("\n  };", start)), /\n    autoScrollRef\.current = true;\n/);
      for (const line of kept) assert.ok(source.includes(line), line);
    });

    it(`${name} empties everything it holds on Clear, the filter included`, () => {
      const start = raw.indexOf("const handleClear = () => {");
      assert.ok(start > 0);
      const clear = raw.slice(start, raw.indexOf("\n  };", start));
      for (const line of cleared) assert.ok(`${clear}\n`.includes(`\n    ${line}\n`), line);
    });

    it(`${name} says no row matches when a filter hides every row of a run`, () => {
      assert.match(source, /\{filteredEntries\.length === 0 \? \( <TableRow> <TableCell [^>]*> \{entries\.length > 0 \? t\("\w+\.noMatch"\) : isRunning \? t\("\w+\.waiting"\) : t\("\w+\.empty"\)\}/);
    });
  }
});

describe("the severity buttons of the log table", () => {
  it("have a place for every severity", () => {
    const source = readFileSync("src/components/monitoring/LogTable.tsx", "utf8");
    const styles = source.slice(source.indexOf("const SEVERITY_STYLES"), source.indexOf("};", source.indexOf("const SEVERITY_STYLES")));
    const order = source.slice(source.indexOf("const SEVERITY_ORDER"), source.indexOf("];", source.indexOf("const SEVERITY_ORDER")));
    const styled = [...styles.matchAll(/^  (\w+):/gm)].map((match) => match[1]);
    const ordered = [...order.matchAll(/"(\w+)"/g)].map((match) => match[1]);
    assert.ok(styled.length > 0);
    assert.deepEqual([...ordered].sort(), styled.sort());
  });
});

describe("a filter that is switched off by pressing its own button", () => {
  // Such a button must stay on screen while its filter is set. The shared buttons see to
  // that; a screen that toggles a filter itself has to say here why it can always be reset.
  const ownReset: Record<string, RegExp> = {
    // Has an "All" button that is always drawn.
    "src/components/search/SearchOverlay.tsx": /onClick=\{\(\) => setFeatureFilter\(null\)\}/,
  };

  // A filter setter handed a comparison that ends in "none" (`x === value ? null : value`, either way
  // round, as an updater, with "" or undefined), or the shared toggle used outside the shared buttons.
  const toggles = /set\w*Filter\w*\([^;]{0,60}[!=]==[^;]{0,60}\?[^;]{0,60}(?:\bnull\b|\bundefined\b|"")|toggledFilter\(/;
  const shared = join("src", "components", "monitoring", "CountFilterButtons.tsx");

  it("is drawn by the shared buttons everywhere else", () => {
    const own = screens("src").filter((path) => path !== shared && toggles.test(readFileSync(path, "utf8")));
    assert.deepEqual(own.sort(), Object.keys(ownReset).sort());
  });

  for (const [path, reset] of Object.entries(ownReset)) {
    it(`${path} has a reset of its own`, () => {
      assert.match(readFileSync(path, "utf8"), reset);
    });
  }
});
