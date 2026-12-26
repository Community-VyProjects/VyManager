import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ANY_WHOLE, decimalInRange, firstFreeNumber, firstRangeProblem, inRange, parseWhole, wholeOrNull, wholeText } from "./number-range.ts";

const RANGE = { min: 1, max: 16 };
const U32 = { min: 0, max: 4294967295 };

describe("parseWhole", () => {
  it("reads blank as unset and anything but digits as NaN", () => {
    assert.equal(parseWhole(""), null);
    assert.equal(parseWhole("  "), null);
    assert.equal(parseWhole(" 0800 "), 800);
    for (const bad of ["800ms", "1e3", "-1", "1.5", "0x10"]) assert.ok(Number.isNaN(parseWhole(bad) as number), bad);
  });
});

describe("wholeText", () => {
  it("trims and drops the leading zeros of a whole number", () => {
    const cases: [string | null | undefined, string][] = [
      ["", ""], ["  ", ""], [null, ""], [undefined, ""],
      ["7", "7"], [" 7 ", "7"], ["007", "7"], ["0", "0"], ["000", "0"], ["0100", "100"],
      ["00000000007", "7"], ["12345678901234567890123", "12345678901234567890123"],
    ];
    for (const [typed, sent] of cases) assert.equal(wholeText(typed), sent, String(typed));
  });

  it("leaves any other text as typed for the check to refuse", () => {
    for (const other of ["-07", "+07", "07.0", "0e1", "0x07", "07ms", "0 7", "infinity", "all"]) {
      assert.equal(wholeText(` ${other} `), other, other);
    }
  });

  it("takes a number as its text", () => {
    assert.equal(wholeText(7), "7");
    assert.equal(wholeText(0), "0");
    assert.equal(wholeText(1.5), "1.5");
  });
});

describe("wholeOrNull", () => {
  it("is wholeText with a blank as null", () => {
    for (const blank of ["", "  ", null, undefined]) assert.equal(wholeOrNull(blank), null);
    assert.equal(wholeOrNull(" 007 "), "7");
    assert.equal(wholeOrNull("000"), "0");
    assert.equal(wholeOrNull(0), "0");
    assert.equal(wholeOrNull(" infinity "), "infinity");
  });
});

describe("inRange", () => {
  it("accepts empty values and plain integers inside the range", () => {
    assert.equal(inRange("", RANGE), true);
    assert.equal(inRange("  ", RANGE), true);
    assert.equal(inRange("1", RANGE), true);
    assert.equal(inRange(" 16 ", RANGE), true);
    assert.equal(inRange("4294967295", U32), true);
  });

  it("rejects out-of-range values and number-input forms parseInt would truncate", () => {
    assert.equal(inRange("0", RANGE), false);
    assert.equal(inRange("17", RANGE), false);
    assert.equal(inRange("1e1", RANGE), false);
    assert.equal(inRange("2.5", RANGE), false);
    assert.equal(inRange("-1", RANGE), false);
    assert.equal(inRange("+1", RANGE), false);
    assert.equal(inRange("4294967296", U32), false);
  });

  it("reads 10 digits, or as many as a wider max has", () => {
    const wide = { min: 1024, max: 26843545600000 };
    assert.equal(inRange("26843545600000", wide), true);
    assert.equal(inRange("26843545600001", wide), false);
    assert.equal(inRange("000000000001024", wide), false);
    assert.equal(inRange("0000001024", U32), true);
    assert.equal(inRange("00000001024", U32), false);
    assert.equal(inRange("12345678901", { min: 0, max: Number.MAX_SAFE_INTEGER }), true);
    assert.equal(inRange("99999999999999999", { min: 0, max: Number.MAX_SAFE_INTEGER }), false);
  });

  it("takes a lower bound alone as a range with no max", () => {
    const atLeast = { min: 1, max: Number.POSITIVE_INFINITY };
    for (const ok of ["", "1", "9999999999"]) assert.equal(inRange(ok, atLeast), true, ok);
    for (const ok of ["12345678901", "99999999999999999999999"]) assert.equal(inRange(ok, atLeast), true, ok);
    for (const bad of ["0", "1.5", "-1", "1e30"]) assert.equal(inRange(bad, atLeast), false, bad);
  });
});

describe("ANY_WHOLE", () => {
  it("takes a blank and any whole number of at most 10 digits", () => {
    for (const ok of ["", "  ", "0", "007", " 42 ", "4294967296", "9999999999"]) assert.equal(inRange(ok, ANY_WHOLE), true, ok);
  });

  it("refuses a sign, exponent, fraction, text or 11 digits", () => {
    for (const bad of ["-1", "+1", "1e3", "1.5", "abc", "1 2", "12345678901"]) assert.equal(inRange(bad, ANY_WHOLE), false, bad);
  });

  it("names bounds a message can show", () => {
    assert.deepEqual(ANY_WHOLE, { min: 0, max: 9999999999 });
  });
});

describe("firstRangeProblem", () => {
  it("names the first field outside its range and lets blank fields pass", () => {
    const ranges = { port: { min: 1, max: 65535 }, size: { min: 0, max: 1024 } };
    assert.equal(firstRangeProblem({ port: "", size: "" }, ranges), null);
    assert.equal(firstRangeProblem({ port: "80", size: "0" }, ranges), null);
    assert.deepEqual(firstRangeProblem({ port: "0", size: "2048" }, ranges), { field: "port", range: ranges.port });
    assert.deepEqual(firstRangeProblem({ port: "80", size: "2048" }, ranges), { field: "size", range: ranges.size });
  });

  it("does not check a field that has no range", () => {
    const ranges: Partial<Record<"port" | "size", { min: number; max: number }>> = { size: { min: 0, max: 1024 } };
    assert.equal(firstRangeProblem({ port: "abc", size: "1" }, ranges), null);
    assert.deepEqual(firstRangeProblem({ port: "abc", size: "2048" }, { port: undefined, ...ranges }), {
      field: "size",
      range: { min: 0, max: 1024 },
    });
  });
});

describe("decimalInRange", () => {
  const MULTIPLIER = { min: 0.001, max: 1000 };

  it("accepts empty values and plain decimals inside the range", () => {
    assert.equal(decimalInRange("", MULTIPLIER), true);
    assert.equal(decimalInRange("  ", MULTIPLIER), true);
    assert.equal(decimalInRange("0.001", MULTIPLIER), true);
    assert.equal(decimalInRange(" 1000 ", MULTIPLIER), true);
    assert.equal(decimalInRange("2.5", MULTIPLIER), true);
    assert.equal(decimalInRange("7", MULTIPLIER), true);
  });

  it("rejects out-of-range values, signs, exponents and bare points", () => {
    assert.equal(decimalInRange("0.0009", MULTIPLIER), false);
    assert.equal(decimalInRange("1000.01", MULTIPLIER), false);
    assert.equal(decimalInRange("0", MULTIPLIER), false);
    assert.equal(decimalInRange(".5", MULTIPLIER), false);
    assert.equal(decimalInRange("5.", MULTIPLIER), false);
    assert.equal(decimalInRange("1e-2", MULTIPLIER), false);
    assert.equal(decimalInRange("+1", MULTIPLIER), false);
    assert.equal(decimalInRange("-1", MULTIPLIER), false);
    assert.equal(decimalInRange("1,5", MULTIPLIER), false);
    assert.equal(decimalInRange("one", MULTIPLIER), false);
  });
});

describe("firstFreeNumber", () => {
  it("returns the first unused number from the start, inside the range", () => {
    assert.equal(firstFreeNumber([], 100, { min: 1, max: 999999 }), 100);
    assert.equal(firstFreeNumber([100, 101, 103], 100, { min: 1, max: 999999 }), 102);
    assert.equal(firstFreeNumber([1, 2, 3], 1, { min: 1, max: 3 }), null);
    assert.equal(firstFreeNumber([], 5, { min: 1, max: 3 }), null);
  });
});
