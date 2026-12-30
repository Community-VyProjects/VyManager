import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createTranslator } from "next-intl";
import type { HAField } from "@/lib/api/high-availability-save-ops";
import { haRangeText } from "./ha-field-labels";
import { messageCatalog } from "@/lib/test-messages";

const text = ({ field, ...params }: { field: HAField; min: number; max: number; name?: string; address?: string }) => {
  const messages = { highAvailability: messageCatalog("en", "highAvailability"), common: messageCatalog("en", "common") };
  const t = createTranslator({ locale: "en", messages, namespace: "highAvailability" });
  const tc = createTranslator({ locale: "en", messages, namespace: "common" });
  const [t2, tc2] = [t, tc] as unknown as Parameters<typeof haRangeText>;
  return haRangeText(t2, tc2, { problem: "outOfRange", params, field });
};

describe("haRangeText", () => {
  it("names the field, and the section or real server its label does not name", () => {
    assert.equal(text({ field: "vrid", min: 1, max: 255 }), "VRID must be a whole number from 1 to 255.");
    assert.equal(
      text({ field: "health_check_interval", min: 1, max: 300 }),
      "Health Check: Interval (s) must be a whole number from 1 to 300.",
    );
    assert.equal(
      text({ field: "port", min: 1, max: 65535, address: "192.0.2.10" }),
      "192.0.2.10: Port must be a whole number from 1 to 65535.",
    );
  });

  it("does not ask for a whole number of the decimal field", () => {
    assert.equal(text({ field: "garp_interval", min: 0, max: 1000 }), "Gratuitous ARP: Interval (s) must be a number from 0 to 1000.");
  });
});
