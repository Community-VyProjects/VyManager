import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { generalOps, type GeneralValues } from "./system-save-ops";
import { systemSettingsService } from "./system-settings";

const loaded = (over: Partial<GeneralValues> = {}): GeneralValues => ({
  hostname: "vyos",
  domainName: "",
  timeZone: "",
  nameServers: [],
  domainSearch: [],
  performance: [],
  ...over,
});

describe("general card ops", () => {
  it("1.4 single profile: a change is one set, clearing deletes the leaf", () => {
    assert.deepEqual(generalOps(loaded(), loaded({ performance: ["throughput"] }), false), [
      { op: "set_performance", value: "throughput" },
    ]);
    assert.deepEqual(generalOps(loaded({ performance: ["throughput"] }), loaded({ performance: ["latency"] }), false), [
      { op: "set_performance", value: "latency" },
    ]);
    assert.deepEqual(generalOps(loaded({ performance: ["throughput"] }), loaded(), false), [{ op: "delete_performance" }]);
    assert.deepEqual(generalOps(loaded({ performance: ["latency"] }), loaded({ performance: ["latency"] }), false), []);
  });

  it("1.5 multi profile: add per new profile, delete per removed one, delete the leaf when all go", () => {
    const before = loaded({ performance: ["network-throughput", "virtual-guest"] });
    assert.deepEqual(generalOps(before, loaded({ performance: ["virtual-guest", "power-save"] }), true), [
      { op: "delete_performance_profile", value: "network-throughput" },
      { op: "set_performance", value: "power-save" },
    ]);
    assert.deepEqual(generalOps(before, loaded(), true), [{ op: "delete_performance" }]);
    assert.deepEqual(generalOps(loaded(), loaded({ performance: ["power-save", "virtual-host"] }), true), [
      { op: "set_performance", value: "power-save" },
      { op: "set_performance", value: "virtual-host" },
    ]);
  });

  it("saves every changed general leaf, performance included, in one global batch", async () => {
    const sent: { item: string; ops: unknown[] }[] = [];
    const service = Object.create(systemSettingsService) as typeof systemSettingsService;
    (service as unknown as { batch: (item: string, ops: unknown[]) => Promise<{ success: boolean }> }).batch = async (
      item,
      ops,
    ) => {
      sent.push({ item, ops });
      return { success: true };
    };
    const after = loaded({ hostname: "edge", nameServers: ["192.0.2.53"], performance: ["latency"] });
    assert.deepEqual(await service.saveGeneral(loaded({ performance: ["throughput"] }), after, false), { success: true });
    assert.deepEqual(await service.saveGeneral(after, after, false), { success: true });
    assert.deepEqual(sent, [
      {
        item: "_",
        ops: [
          { op: "set_hostname", value: "edge" },
          { op: "add_name_server", value: "192.0.2.53" },
          { op: "set_performance", value: "latency" },
        ],
      },
    ]);
  });
});
