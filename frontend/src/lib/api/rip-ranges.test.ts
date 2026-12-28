import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inRange } from "../validators/number-range.ts";
import {
  DISTANCE_RANGE,
  METRIC_RANGE,
  TIMER_RANGE,
  overviewProblem,
  type RipOverviewField,
} from "./rip-ranges.ts";

const FIELDS: [RipOverviewField, typeof TIMER_RANGE][] = [
  ["default_distance", DISTANCE_RANGE],
  ["default_metric", METRIC_RANGE],
  ["update", TIMER_RANGE],
  ["timeout", TIMER_RANGE],
  ["garbage_collection", TIMER_RANGE],
];
const overview = (values: Partial<Record<RipOverviewField, string>>) =>
  overviewProblem({ default_distance: "", default_metric: "", update: "", timeout: "", garbage_collection: "", ...values });

describe("rip ranges", () => {
  it("holds the lab val_help bounds", () => {
    assert.equal(inRange("1", METRIC_RANGE), true);
    assert.equal(inRange("16", METRIC_RANGE), true);
    assert.equal(inRange("0", METRIC_RANGE), false);
    assert.equal(inRange("17", METRIC_RANGE), false);
    assert.equal(inRange("255", DISTANCE_RANGE), true);
    assert.equal(inRange("256", DISTANCE_RANGE), false);
    assert.equal(inRange("4", TIMER_RANGE), false);
    assert.equal(inRange("2147483647", TIMER_RANGE), true);
    assert.equal(inRange("2147483648", TIMER_RANGE), false);
  });

  it("refuses text that is not a whole number in range in every overview field, naming the field", () => {
    for (const [field, range] of FIELDS) {
      for (const bad of ["64e", "1e3", "2.5", "-1", "50abc", String(range.min - 1), String(range.max + 1)]) {
        assert.deepEqual(overview({ [field]: bad }), { problem: "rangeError", params: range, field }, `${field} ${bad}`);
      }
      for (const ok of [String(range.min), `000000000${range.max}`]) assert.equal(overview({ [field]: ok }), null, `${field} ${ok}`);
    }
    assert.equal(overview({}), null);
  });

  it("names the first overview problem", () => {
    assert.equal(overview({ default_distance: "0", default_metric: "17", update: "4" })?.field, "default_distance");
    assert.equal(overview({ default_distance: "120", default_metric: "17", update: "4" })?.field, "default_metric");
    assert.equal(overview({ update: "30", timeout: "4", garbage_collection: "120" })?.field, "timeout");
  });
});
