import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { sessionFilterProblem, sessionInNumberFilters, type SessionNumberFilters } from "./sessionFilters";
import type { SessionWithRates } from "./sessionLabels";

const NONE: SessionNumberFilters = { minPps: "", maxPps: "", mtu: "", minRxBytes: "", maxRxBytes: "", minTxBytes: "", maxTxBytes: "" };
const FIELDS = Object.keys(NONE) as (keyof SessionNumberFilters)[];
const session = {
  interface: "ppp0", username: "u1", state: "active", mtu: "1492", rx_bytes: 20000000000, tx_bytes: 500, rxPps: 10, txPps: 1000,
} as unknown as SessionWithRates;
const shows = (filters: Partial<SessionNumberFilters>) => sessionInNumberFilters(session, { ...NONE, ...filters });

describe("PPPoE session number filters", () => {
  it("refuse bad text, which shows no session instead of every one", () => {
    for (const field of FIELDS) {
      for (const bad of ["64e", "1e3", "2.5", "-1", "0x10"]) {
        assert.equal(sessionFilterProblem({ ...NONE, [field]: bad }), field, `${field} ${bad}`);
        assert.equal(shows({ [field]: bad }), false, `${field} ${bad}`);
      }
      assert.equal(sessionFilterProblem({ ...NONE, [field]: " 00020000000000 " }), null, field);
    }
    assert.equal(sessionFilterProblem(NONE), null);
  });

  it("keep the sessions inside each bound", () => {
    assert.ok(shows({}));
    assert.ok(shows({ minPps: "1000", maxPps: "01000", mtu: " 01492 ", minRxBytes: "20000000000", maxRxBytes: "20000000000", minTxBytes: "500", maxTxBytes: "500" }));
    for (const out of [
      { minPps: "1001" }, { maxPps: "999" }, { mtu: "1500" }, { minRxBytes: "20000000001" }, { maxRxBytes: "0" }, { minTxBytes: "501" }, { maxTxBytes: "499" },
    ]) assert.equal(shows(out), false, JSON.stringify(out));
  });

  it("are the page's only read of these boxes, with the error under them", () => {
    const page = readFileSync("src/app/service/pppoe-server/page.tsx", "utf8");
    assert.match(page, /if \(!sessionInNumberFilters\(session, numberFilters\)\) return false;/);
    assert.match(page, /<FormErrorLine message=\{filterError\} \/>/);
    assert.doesNotMatch(page, /\bNumber\(/);
  });
});
