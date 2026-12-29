import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { quickFilterValues } from "./quick-filter";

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
});

describe("every monitoring table with count buttons", () => {
  const dir = "src/components/monitoring";
  const tables: Record<string, { state: string; setter: string; counts: string }> = {
    "TrafficTable.tsx": { state: "protoFilter", setter: "setProtoFilter", counts: "protoCounts" },
    "LogTable.tsx": { state: "severityFilter", setter: "setSeverityFilter", counts: "severityCounts" },
  };

  it("is one of the tables checked here", () => {
    const counting = readdirSync(dir)
      .filter((name) => name.endsWith(".tsx"))
      .filter((name) => /Counts = useMemo\(/.test(readFileSync(`${dir}/${name}`, "utf8")));
    assert.deepEqual(counting.sort(), Object.keys(tables).sort());
  });

  for (const [name, { state, setter, counts }] of Object.entries(tables)) {
    const source = readFileSync(`${dir}/${name}`, "utf8");

    it(`${name} draws its buttons from the shared list, with the active filter`, () => {
      assert.match(source, /import \{ quickFilterValues \} from "@\/lib\/monitoring\/quick-filter";/);
      const start = source.indexOf(" = quickFilterValues(");
      assert.ok(start > 0);
      const call = source.slice(start, source.indexOf(";", start) + 1).replace(/\s+/g, " ");
      assert.match(call, new RegExp(`, ${counts}, ${state},? ?\\);$`));
      // No list of its own that drops a value without rows.
      assert.doesNotMatch(source, new RegExp(`\\.filter\\(\\(\\w+\\) => ${counts}\\[`));
    });

    it(`${name} switches the filter off on Clear`, () => {
      const start = source.indexOf("const handleClear = () => {");
      assert.ok(start > 0);
      const clear = source.slice(start, source.indexOf("\n  };", start));
      assert.match(clear, new RegExp(`\\n    ${setter}\\(null\\);\\n`));
    });

    it(`${name} says no row matches when a filter hides every row of a run`, () => {
      assert.match(source.replace(/\s+/g, " "), /\{entries\.length > 0 \? t\("\w+\.noMatch"\) : isRunning \? t\("\w+\.waiting"\) : t\("\w+\.empty"\)\}/);
    });
  }
});
