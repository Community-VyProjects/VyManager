import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createTranslator } from "next-intl";
import { bgpProblemText, type BgpProblem } from "./bgp-problem-text";
import { messageCatalog } from "@/lib/test-messages";

const text = (problem: BgpProblem) => {
  const messages = { bgp: messageCatalog("en", "bgp"), common: messageCatalog("en", "common") };
  const t = createTranslator({ locale: "en", messages, namespace: "bgp" });
  const tc = createTranslator({ locale: "en", messages, namespace: "common" });
  const [t2, tc2] = [t, tc] as unknown as Parameters<typeof bgpProblemText>;
  return bgpProblemText(t2, tc2, problem);
};

describe("bgpProblemText", () => {
  const values = { min: 1, max: 255 };

  it("names the field of a range, and the family or card its label does not name", () => {
    assert.equal(text({ problem: "rangeError", params: values, fieldKey: "port" }), "Port must be a whole number from 1 to 255.");
    assert.match(
      text({ problem: "rangeError", params: { ...values, afi: "ipv4-unicast" }, fieldKey: "neighborModal.weight" }),
      /^ipv4-unicast: Weight\b.* must be a whole number from 1 to 255\.$/,
    );
    const card = text({ problem: "rangeError", params: values, fieldKey: "content.af.ibgp", sectionKey: "content.af.maximumPaths" });
    assert.match(card, /^Maximum Paths: .*iBGP.* must be a whole number from 1 to 255\.$/i);
  });
});
