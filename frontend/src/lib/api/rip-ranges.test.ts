import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inRange } from "../validators/number-range.ts";
import {
  DISTANCE_RANGE,
  METRIC_RANGE,
  TIMER_RANGE,
  overviewProblem,
} from "./rip-ranges.ts";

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

  it("refuses text that is not a whole number in every overview field", () => {
    for (const bad of ["64e", "1e3", "2.5", "-1", "50abc"]) {
      assert.equal(overviewProblem(bad, "", []), "distanceRange", bad);
      assert.equal(overviewProblem("", bad, []), "metricRange", bad);
      for (const timers of [[bad, "", ""], ["", bad, ""], ["", "", bad]]) {
        assert.equal(overviewProblem("", "", timers), "timerRange", bad);
      }
    }
    assert.equal(overviewProblem("0120", "016", ["030"]), null);
  });

  it("names the first overview problem", () => {
    assert.equal(overviewProblem("", "", ["", "", ""]), null);
    assert.equal(overviewProblem("0", "17", ["4"]), "distanceRange");
    assert.equal(overviewProblem("120", "17", ["4"]), "metricRange");
    assert.equal(overviewProblem("120", "1", ["30", "4", "120"]), "timerRange");
  });
});
