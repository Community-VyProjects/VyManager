import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PPPoESessionLabelDefinition, PPPoESessionLabelRule } from "@/lib/api/pppoe-server";
import {
  sessionKey,
  sessionLabelMatches,
  sessionMetricValue,
  sessionRecognizedLabels,
  type SessionWithRates,
} from "./sessionLabels";

function session(overrides: Partial<SessionWithRates> = {}): SessionWithRates {
  return {
    interface: "ppp0",
    username: "u1",
    state: "active",
    rx_bytes: 0,
    tx_bytes: 0,
    rx_packets: null,
    tx_packets: null,
    rx_pps: null,
    tx_pps: null,
    ...overrides,
  };
}

function ratioLabel(overrides: Partial<PPPoESessionLabelDefinition> = {}, factor?: number): PPPoESessionLabelDefinition {
  return {
    code: "traffic-skew",
    name: "Traffic skew",
    enabled: true,
    rules: { type: "ratio", numerator: "rx_bytes", denominator: "tx_bytes", operator: ">", factor },
    ...overrides,
  };
}

describe("PPPoE session labels", () => {
  it("reads byte counters and rates by field name", () => {
    const s = session({ rx_bytes: 5, tx_bytes: 7, rxRate: 11, txRate: 13 });
    assert.equal(sessionMetricValue(s, "rx_bytes"), 5);
    assert.equal(sessionMetricValue(s, "tx_bytes"), 7);
    assert.equal(sessionMetricValue(s, "rxRate"), 11);
    assert.equal(sessionMetricValue(s, "txRate"), 13);
    assert.equal(sessionMetricValue(s, "mtu"), 0);
    assert.equal(sessionMetricValue(session(), "rxRate"), 0);
  });

  it("matches a ratio rule against the default factor", () => {
    assert.equal(sessionLabelMatches(session({ rx_bytes: 20, tx_bytes: 100 }), ratioLabel()), true);
    assert.equal(sessionLabelMatches(session({ rx_bytes: 10, tx_bytes: 100 }), ratioLabel()), false);
  });

  it("applies each comparison operator with the rule's factor", () => {
    const s = session({ rx_bytes: 50, tx_bytes: 100 });
    const label = (operator: PPPoESessionLabelRule["operator"]) => ratioLabel({
      rules: { type: "ratio", numerator: "rx_bytes", denominator: "tx_bytes", operator, factor: 0.5 },
    });
    assert.equal(sessionLabelMatches(s, label(">")), false);
    assert.equal(sessionLabelMatches(s, label(">=")), true);
    assert.equal(sessionLabelMatches(s, label("<")), false);
    assert.equal(sessionLabelMatches(s, label("<=")), true);
    assert.equal(sessionLabelMatches(s, label(undefined)), false);
  });

  it("matches nothing for a zero denominator, a non-ratio rule, or a factor the editor rejects", () => {
    assert.equal(sessionLabelMatches(session({ rx_bytes: 20, tx_bytes: 0 }), ratioLabel()), false);
    assert.equal(sessionLabelMatches(session({ rx_bytes: 20, tx_bytes: 100 }), ratioLabel({ rules: null })), false);
    assert.equal(sessionLabelMatches(session({ rx_bytes: 20, tx_bytes: 100 }), ratioLabel({}, -1)), false);
    assert.equal(sessionLabelMatches(session({ rx_bytes: 20, tx_bytes: 100 }), ratioLabel({}, Number.NaN)), false);
  });

  it("keeps only enabled labels that match", () => {
    const s = session({ rx_bytes: 20, tx_bytes: 100 });
    const on = ratioLabel({ code: "on", name: "On" });
    const off = ratioLabel({ code: "off", name: "Off", enabled: false });
    const miss = ratioLabel({ code: "miss", name: "Miss" }, 0.5);
    assert.deepEqual(sessionRecognizedLabels(s, [on, off, miss]), [on]);
  });

  it("keys a session by interface, username and calling station id", () => {
    assert.equal(sessionKey(session({ calling_sid: "aa:bb" })), "ppp0:u1:aa:bb");
    assert.equal(sessionKey(session()), "ppp0:u1:");
  });
});
