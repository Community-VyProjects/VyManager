// The cases below hold only when a timestamp without a zone is read as UTC. In a UTC process the
// plain `new Date(text)` reads it the same way, so the tests run in a zone that is not UTC. Node
// re-reads TZ when it is assigned; nothing above this line touches a Date.
process.env.TZ = "America/Chicago";

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { shownDay, utcDate, utcTime } from "./utc-timestamp";

describe("a backend timestamp", () => {
  it("is tested in a zone that is not UTC", () => {
    assert.notEqual(new Date("2026-01-01T12:00:00").getTimezoneOffset(), 0);
    assert.notEqual(new Date("2026-07-01T12:00:00").getTimezoneOffset(), 0);
  });

  it("is read as UTC when it carries no zone", () => {
    assert.equal(utcDate("2026-03-01T12:00:00").toISOString(), "2026-03-01T12:00:00.000Z");
    assert.equal(utcDate("2026-03-01T12:00:00.123456").toISOString(), "2026-03-01T12:00:00.123Z");
    assert.equal(utcTime("2026-03-01T00:00:00"), Date.UTC(2026, 2, 1));
  });

  it("is read as written when it carries its own zone", () => {
    assert.equal(utcDate("2026-03-01T12:00:00Z").toISOString(), "2026-03-01T12:00:00.000Z");
    assert.equal(utcDate("2026-03-01T12:00:00+02:00").toISOString(), "2026-03-01T10:00:00.000Z");
    assert.equal(utcDate("2026-03-01T12:00:00-0500").toISOString(), "2026-03-01T17:00:00.000Z");
  });

  it("is read as UTC when it is a date only", () => {
    assert.equal(utcDate("2026-03-01").toISOString(), "2026-03-01T00:00:00.000Z");
  });
});

describe("the day a backend timestamp is shown as", () => {
  // 03:00 UTC on 1 March is still the evening of 28 February in Chicago.
  const stamp = "2026-03-01T03:00:00";

  it("is the day in the zone it is asked for", () => {
    assert.equal(shownDay(stamp, "en", "UTC"), "Mar 1, 2026");
    assert.equal(shownDay(stamp, "en", "America/Chicago"), "Feb 28, 2026");
    assert.equal(shownDay(stamp, "en", "Asia/Tokyo"), "Mar 1, 2026");
  });

  it("is the viewer's own day when no zone is given, as in the browser", () => {
    // This process runs in America/Chicago (set at the top of the file).
    assert.equal(shownDay(stamp, "en"), "Feb 28, 2026");
    assert.equal(shownDay("2026-03-01T12:00:00", "en"), "Mar 1, 2026");
  });

  it("is written in the app's language", () => {
    assert.equal(shownDay(stamp, "zh-CN", "UTC"), "2026年3月1日");
  });
});
