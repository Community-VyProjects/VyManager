import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PPPoESessionLabelDefinition, PPPoESessionLabelRule } from "@/lib/api/pppoe-server";
import {
  plainNumber,
  sessionKey,
  sessionLabelDefinitions,
  sessionLabelDraft,
  sessionLabelMatches,
  sessionLabelsProblem,
  sessionMetricValue,
  sessionRecognizedLabels,
  type SessionLabelDraft,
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

describe("the session label editor", () => {
  const draft = (overrides: Partial<SessionLabelDraft> = {}, rules: Partial<SessionLabelDraft["rules"]> = {}): SessionLabelDraft => {
    const base = sessionLabelDraft(ratioLabel({ priority: 5 }, 0.2));
    return { ...base, ...overrides, rules: { ...base.rules, ...rules } };
  };

  it("edits priority and factor as text, with the defaults a stored label uses", () => {
    assert.equal(draft().priority, "5");
    assert.equal(draft().rules.factor, "0.2");
    const bare = sessionLabelDraft({ code: "c", name: "n", rules: null });
    assert.equal(bare.priority, "10");
    assert.equal(bare.rules.factor, "0.1");
  });

  it("writes a stored factor without an exponent, so it round-trips through the save check", () => {
    for (const factor of [0.0000001, 1e22, 1.5e-10, 2.5e21, 0.1, 3, 0]) {
      const text = sessionLabelDraft(ratioLabel({}, factor)).rules.factor;
      assert.doesNotMatch(text, /e/i, text);
      assert.equal(Number(text), factor, text);
      assert.equal(sessionLabelsProblem([{ ...draft(), rules: { ...draft().rules, factor: text } }]), null, text);
      assert.equal(sessionLabelDefinitions([{ ...draft(), rules: { ...draft().rules, factor: text } }])[0].rules?.factor, factor);
    }
    assert.equal(plainNumber(0.0000001), "0.0000001");
    assert.equal(plainNumber(1e22), "10000000000000000000000");
    assert.equal(plainNumber(1.5e-10), "0.00000000015");
    assert.equal(plainNumber(-1.25e21), "-1250000000000000000000");
  });

  it("names the label a check fails on", () => {
    assert.equal(sessionLabelsProblem([draft()]), null);
    assert.deepEqual(sessionLabelsProblem([draft({ name: " " })]), { problem: "labelIncomplete", params: { label: "traffic-skew" } });
    assert.deepEqual(sessionLabelsProblem([draft({ code: "", name: "" })]), { problem: "labelUnnamed", params: {} });
    assert.deepEqual(sessionLabelsProblem([draft(), draft({ code: " traffic-skew " })]),
      { problem: "labelDuplicateCode", params: { code: "traffic-skew" } });
    for (const factor of ["", "-1", "1e3", "abc", ".", "9".repeat(400)]) {
      assert.deepEqual(sessionLabelsProblem([draft({}, { factor })]), { problem: "labelFactor", params: { label: "traffic-skew" } }, factor);
    }
    for (const priority of ["", "1.5", "2147483648", "-2147483649", "x"]) {
      assert.deepEqual(sessionLabelsProblem([draft({ priority })]),
        { problem: "labelPriority", params: { label: "traffic-skew", min: "-2147483648", max: "2147483647" } }, priority);
    }
    assert.equal(sessionLabelsProblem([draft({ priority: "-2147483648" }, { factor: "0" })]), null);
  });

  it("saves trimmed text and the typed numbers", () => {
    const [saved] = sessionLabelDefinitions([draft({ code: " c ", name: " n ", priority: " -3 " }, { factor: "1.25" })]);
    assert.equal(saved.code, "c");
    assert.equal(saved.name, "n");
    assert.equal(saved.priority, -3);
    assert.equal(saved.rules?.factor, 1.25);
    assert.equal(saved.severity, "info");
  });

  it("saves a description trimmed, and none as null: the column is cleared, not set to an empty text", () => {
    const described = (description: string | null | undefined) => sessionLabelDefinitions([draft({ description })])[0].description;
    assert.equal(described("  Upload heavy  "), "Upload heavy");
    for (const none of ["", "   ", null, undefined]) assert.equal(described(none), null);
  });
});
