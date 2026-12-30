import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { createTranslator } from "next-intl";
import { bgpProblemText, type BgpProblem } from "./bgp-problem-text";

const text = (problem: BgpProblem) => {
  const read = (name: string) => JSON.parse(readFileSync(`messages/en/${name}.json`, "utf8"));
  const messages = { bgp: read("bgp"), common: read("common") };
  const t = createTranslator({ locale: "en", messages, namespace: "bgp" });
  const tc = createTranslator({ locale: "en", messages, namespace: "common" });
  const [t2, tc2] = [t, tc] as unknown as Parameters<typeof bgpProblemText>;
  return bgpProblemText(t2, tc2, problem);
};

describe("bgpProblemText", () => {
  const values = { min: 1, max: 255 };

  it("names the field of a range, and the family or card its label does not name", () => {
    assert.equal(text({ key: "rangeError", values, fieldKey: "port" }), "Port must be a whole number from 1 to 255.");
    assert.match(
      text({ key: "rangeError", values: { ...values, afi: "ipv4-unicast" }, fieldKey: "neighborModal.weight" }),
      /^ipv4-unicast: Weight\b.* must be a whole number from 1 to 255\.$/,
    );
    const card = text({ key: "rangeError", values, fieldKey: "content.af.ibgp", sectionKey: "content.af.maximumPaths" });
    assert.match(card, /^Maximum Paths: .*iBGP.* must be a whole number from 1 to 255\.$/i);
  });
});
