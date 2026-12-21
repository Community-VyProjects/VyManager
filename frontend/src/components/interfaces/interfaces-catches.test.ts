import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// The API client throws plain objects and its own English transport texts ("HTTP error! status:
// 502"). These dialogs show a failed save through caughtMessage with a translated fallback, which
// shows the backend's own answer and the device error of a rejected commit only.
const sources = [
  "Vti",
  "Tunnel",
  "Macsec",
  "Vxlan",
  "Geneve",
  "L2TPv3",
  "Pppoe",
  "Dummy",
  "PseudoEthernet",
  "VirtualEthernet",
  "Wireless",
  "Wwan",
].map(
  (type) => `src/components/interfaces/${type}Modal.tsx`,
);

describe("the interface dialogs' catches", () => {
  for (const path of sources) {
    it(`${path} uses caughtMessage with a translated fallback`, () => {
      const source = readFileSync(path, "utf8");
      assert.doesNotMatch(source, /\bthrownMessage\(|\binstanceof\s+Error\b/);
      assert.match(source, /caughtMessage\(err, (isEdit \? )?te?\(/);
    });
  }
});
