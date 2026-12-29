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

describe("the shared count buttons", () => {
  const source = flat(readFileSync("src/components/monitoring/CountFilterButtons.tsx", "utf8"));

  it("draw exactly the shared list, press through the shared toggle and show a count of 0", () => {
    assert.ok(source.includes("{quickFilterValues(order, counts, active).map((value) => ( <button"));
    assert.ok(source.includes("onClick={() => onChange(toggledFilter(active, value))}"));
    assert.ok(source.includes("aria-pressed={active === value}"));
    assert.ok(source.includes("{label ? label(value) : value} {counts[value] ?? 0} </button>"));
    assert.equal(source.split(".filter(").length, 1);
    assert.equal(source.split("<button").length, 2);
  });
});

describe("every monitoring table with count buttons", () => {
  const dir = "src/components/monitoring";
  const tables: Record<string, { state: string; setter: string; counts: string }> = {
    "TrafficTable.tsx": { state: "protoFilter", setter: "setProtoFilter", counts: "protoCounts" },
    "LogTable.tsx": { state: "severityFilter", setter: "setSeverityFilter", counts: "severityCounts" },
  };

  for (const [name, { state, setter, counts }] of Object.entries(tables)) {
    const raw = readFileSync(`${dir}/${name}`, "utf8");
    const source = flat(raw);

    it(`${name} hands its counts and its filter to the shared buttons`, () => {
      assert.ok(source.includes('import { CountFilterButtons } from "./CountFilterButtons";'));
      assert.equal(source.split("<CountFilterButtons ").length, 2);
      const tag = source.slice(source.indexOf("<CountFilterButtons "));
      const props = tag.slice(0, tag.indexOf(" />"));
      assert.ok(props.includes(` counts={${counts}} active={${state}} onChange={${setter}} `));
      // The filter is set by those buttons and by Clear, nowhere else.
      assert.equal(source.split(`${setter}(`).length, 2);
      assert.equal(source.split(`${setter}`).length, 4);
    });

    it(`${name} switches the filter off on Clear`, () => {
      const start = raw.indexOf("const handleClear = () => {");
      assert.ok(start > 0);
      const clear = raw.slice(start, raw.indexOf("\n  };", start));
      assert.match(clear, new RegExp(`\\n    ${setter}\\(null\\);\\n`));
    });

    it(`${name} says no row matches when a filter hides every row of a run`, () => {
      assert.match(source, /\{entries\.length > 0 \? t\("\w+\.noMatch"\) : isRunning \? t\("\w+\.waiting"\) : t\("\w+\.empty"\)\}/);
    });
  }
});

describe("a filter that is switched off by pressing its own button", () => {
  // Such a button must stay on screen while its filter is set. The shared buttons see to
  // that; a screen that toggles a filter itself has to say here why it can always be reset.
  const ownReset: Record<string, RegExp> = {
    // Has an "All" button that is always drawn.
    "src/components/search/SearchOverlay.tsx": /onClick=\{\(\) => setFeatureFilter\(null\)\}/,
  };

  const screens = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return screens(path);
      return entry.name.endsWith(".tsx") ? [path] : [];
    });

  // `x === value ? null : value` handed to a setter of a filter, or the same through the shared toggle.
  const toggles = /set\w*Filter\w*\(\s*(?:\(\w+\) =>\s*)?(?:\w+ === (\w+) \? null : \1\b|toggledFilter\()/;

  it("is drawn by the shared buttons everywhere else", () => {
    const own = screens("src").filter((path) => toggles.test(readFileSync(path, "utf8")));
    assert.deepEqual(own.sort(), Object.keys(ownReset).sort());
  });

  for (const [path, reset] of Object.entries(ownReset)) {
    it(`${path} has a reset of its own`, () => {
      assert.match(readFileSync(path, "utf8"), reset);
    });
  }
});
