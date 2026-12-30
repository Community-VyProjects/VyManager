import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { countdownParts, SCHEDULE_MINUTES_RANGE, scheduleRequest } from "./power-schedule";

describe("scheduleRequest", () => {
  it("sends now without a value", () => {
    assert.deepEqual(scheduleRequest({ action: "now", time: "19:30", date: "2030-07-15", minutes: "5" }), { request: { action: "now" } });
  });

  it("sends a trimmed HH:MM for at", () => {
    for (const value of ["19:30", "0:00", "9:5", "23:59"]) {
      assert.deepEqual(scheduleRequest({ action: "at", time: ` ${value} `, date: "", minutes: "" }), {
        request: { action: "at", value },
      });
    }
  });

  it("sends the chosen date with at", () => {
    assert.deepEqual(scheduleRequest({ action: "at", time: "03:00", date: "2030-07-15", minutes: "" }), {
      request: { action: "at", value: "03:00", date: "2030-07-15" },
    });
  });

  it("rejects a date that is not YYYY-MM-DD", () => {
    for (const date of ["15/07/2030", "12030-07-15", "2030-7-15", "2030-07-150", "2030-07-15 date"]) {
      assert.deepEqual(scheduleRequest({ action: "at", time: "03:00", date, minutes: "" }), { problem: "invalidDate" }, date);
    }
  });

  it("asks for a time when at is blank", () => {
    assert.deepEqual(scheduleRequest({ action: "at", time: "  ", date: "2030-07-15", minutes: "" }), { problem: "enterTime" });
  });

  it("rejects an at value the backend returns 400 for", () => {
    for (const value of ["1930", "24:00", "19:60", "1\u0665:30", "19:30 date 01/01/2030", "7pm"]) {
      assert.deepEqual(scheduleRequest({ action: "at", time: value, date: "", minutes: "" }), { problem: "invalidTime" }, value);
    }
  });

  it("sends a trimmed minute count without leading zeros for in", () => {
    for (const [raw, value] of [["5", "5"], ["05", "5"], ["1440", "1440"], ["9999999", "9999999"]]) {
      assert.deepEqual(scheduleRequest({ action: "in", time: "", date: "2030-07-15", minutes: ` ${raw} ` }), {
        request: { action: "in", value },
      });
    }
  });

  it("keeps the backend's bounds, which the message names", () => {
    assert.deepEqual(SCHEDULE_MINUTES_RANGE, { min: 1, max: 9999999 });
  });

  it("asks for minutes when in is blank", () => {
    assert.deepEqual(scheduleRequest({ action: "in", time: "", date: "", minutes: "" }), { problem: "enterMinutes" });
  });

  it("rejects an in value the backend returns 400 for", () => {
    for (const value of ["0", "00", "-5", "1.5", "1e3", "64e", "50abc", "five", "\u0665", "10000000", "1".repeat(5000)]) {
      assert.deepEqual(scheduleRequest({ action: "in", time: "", date: "", minutes: value }), { problem: "invalidMinutes" }, value);
    }
  });
});

describe("countdownParts", () => {
  const SECOND = 1000;
  const HOUR = 3600 * SECOND;
  const DAY = 24 * HOUR;

  it("names the largest unit left and keeps the smaller ones below it", () => {
    const cases: [number, string, [number, number, number, number]][] = [
      [1, "countdownSeconds", [0, 0, 0, 0]],
      [59 * SECOND, "countdownSeconds", [0, 0, 0, 59]],
      [60 * SECOND, "countdownMinutes", [0, 0, 1, 0]],
      [HOUR, "countdownHours", [0, 1, 0, 0]],
      [DAY - SECOND, "countdownHours", [0, 23, 59, 59]],
      [DAY, "countdownDays", [1, 0, 0, 0]],
      [45 * DAY + 5 * HOUR + 61 * SECOND, "countdownDays", [45, 5, 1, 1]],
    ];
    for (const [left, key, [days, hours, minutes, seconds]] of cases) {
      assert.deepEqual(countdownParts(left), { key, values: { days, hours, minutes, seconds } });
    }
  });

  it("is over at zero", () => {
    assert.equal(countdownParts(0), null);
    assert.equal(countdownParts(-1), null);
  });
});
