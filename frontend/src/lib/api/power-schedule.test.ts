import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SCHEDULE_MINUTES_RANGE, scheduleRequest } from "./power-schedule";

describe("scheduleRequest", () => {
  it("sends now without a value", () => {
    assert.deepEqual(scheduleRequest("now", "19:30", "2030-07-15", "5"), { request: { action: "now" } });
  });

  it("sends a trimmed HH:MM for at", () => {
    for (const value of ["19:30", "0:00", "9:5", "23:59"]) {
      assert.deepEqual(scheduleRequest("at", ` ${value} `, "", ""), {
        request: { action: "at", value },
      });
    }
  });

  it("sends the chosen date with at", () => {
    assert.deepEqual(scheduleRequest("at", "03:00", "2030-07-15", ""), {
      request: { action: "at", value: "03:00", date: "2030-07-15" },
    });
  });

  it("rejects a date that is not YYYY-MM-DD", () => {
    for (const date of ["15/07/2030", "12030-07-15", "2030-7-15"]) {
      assert.deepEqual(scheduleRequest("at", "03:00", date, ""), { problem: "invalidDate" }, date);
    }
  });

  it("asks for a time when at is blank", () => {
    assert.deepEqual(scheduleRequest("at", "  ", "2030-07-15", ""), { problem: "enterTime" });
  });

  it("rejects an at value the backend returns 400 for", () => {
    for (const value of ["1930", "24:00", "19:60", "1\u0665:30", "19:30 date 01/01/2030", "7pm"]) {
      assert.deepEqual(scheduleRequest("at", value, "", ""), { problem: "invalidTime" }, value);
    }
  });

  it("sends a trimmed minute count without leading zeros for in", () => {
    for (const [raw, value] of [["5", "5"], ["05", "5"], ["1440", "1440"], ["9999999", "9999999"]]) {
      assert.deepEqual(scheduleRequest("in", "", "2030-07-15", ` ${raw} `), {
        request: { action: "in", value },
      });
    }
  });

  it("keeps the backend's bounds, which the message names", () => {
    assert.deepEqual(SCHEDULE_MINUTES_RANGE, { min: 1, max: 9999999 });
  });

  it("asks for minutes when in is blank", () => {
    assert.deepEqual(scheduleRequest("in", "", "", ""), { problem: "enterMinutes" });
  });

  it("rejects an in value the backend returns 400 for", () => {
    for (const value of ["0", "00", "-5", "1.5", "1e3", "64e", "50abc", "five", "\u0665", "10000000", "1".repeat(5000)]) {
      assert.deepEqual(scheduleRequest("in", "", "", value), { problem: "invalidMinutes" }, value);
    }
  });
});
