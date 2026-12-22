// The cases below hold only when a timestamp without a zone is read as UTC. In a UTC process the
// plain `new Date(text)` reads it the same way, so the tests run in a zone that is not UTC. Node
// re-reads TZ when it is assigned; nothing above this line touches a Date.
process.env.TZ = "America/Chicago";

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { utcDate, utcTime } from "./utc-timestamp";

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
