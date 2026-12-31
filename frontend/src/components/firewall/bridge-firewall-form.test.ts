import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { joinLimitRate, splitLimitRate, toggleWeekday } from "./bridge-firewall-form";

describe("bridge rule form", () => {
  it("splits a limit rate on a served unit and keeps other text in the box", () => {
    assert.deepEqual(splitLimitRate("5/minute", ["second", "minute"]), { amount: "5", unit: "minute" });
    assert.deepEqual(splitLimitRate("5/minute", ["second"]), { amount: "5/minute", unit: null });
    assert.deepEqual(splitLimitRate("5", ["second"]), { amount: "5", unit: null });
    assert.deepEqual(splitLimitRate("", ["second"]), { amount: "", unit: null });
    assert.equal(joinLimitRate("5", "minute"), "5/minute");
  });

  it("keeps the served week order when a day is toggled", () => {
    const week = ["Monday", "Tuesday", "Wednesday"];
    assert.equal(toggleWeekday("Wednesday", "Monday", week), "Monday,Wednesday");
    assert.equal(toggleWeekday("Monday,Wednesday", "Monday", week), "Wednesday");
  });
});
