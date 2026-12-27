import assert from "node:assert/strict";
import { it } from "node:test";
import { isAddressMatch, isClockTime, isDate, isLimitRate, isNumberIn, isNumberOrSpanIn } from "./firewall-values";

const BYTE = { min: 0, max: 255 };

it("numbers and spans follow the lab bounds", () => {
  for (const value of ["0", "255"]) assert.ok(isNumberIn(value, BYTE), value);
  for (const value of ["", " 5", "05", "256", "-1", "1-2"]) assert.ok(!isNumberIn(value, BYTE), value);
  for (const value of ["7", "1-5", "5-5"]) assert.ok(isNumberOrSpanIn(value, BYTE), value);
  for (const value of ["", "5-1", "1-", "1-2-3", "1-256"]) assert.ok(!isNumberOrSpanIn(value, BYTE), value);
});

it("addresses match one family", () => {
  for (const value of ["10.0.0.1", "!10.0.0.0/8", "10.0.0.1-10.0.0.9"]) {
    assert.ok(isAddressMatch(value, "ipv4") && !isAddressMatch(value, "ipv6"), value);
  }
  for (const value of ["2001:db8::1", "!2001:db8::1/64", "2001:db8::1-2001:db8::9"]) {
    assert.ok(isAddressMatch(value, "ipv6") && !isAddressMatch(value, "ipv4"), value);
  }
  assert.ok(!isAddressMatch("10.0.0.1/8", "ipv4"));
});

it("clock times stop at 23:59:59", () => {
  for (const value of ["00:00", "23:59:59"]) assert.ok(isClockTime(value), value);
  for (const value of ["24:00", "8:30", "08:60"]) assert.ok(!isClockTime(value), value);
});

it("dates are days that exist", () => {
  assert.ok(isDate("2028-02-29"));
  for (const value of ["2026-02-30", "2026-13-01", "26-01-01", ""]) assert.ok(!isDate(value), value);
});

it("a limit rate is a count from 1 per known unit", () => {
  const check = (value: string) => isLimitRate(value, { min: 1, max: 4294967295 }, ["second", "minute"]);
  assert.ok(check("5/minute"));
  for (const value of ["0/second", "05/second", "5", "5/week", "5/second/2", ""]) assert.ok(!check(value), value);
});
