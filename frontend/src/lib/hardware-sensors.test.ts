import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { HardwareSensor } from "./api/show";
import { countByStatus, sensorTiles, temperature, worstStatus } from "./hardware-sensors";

function sensor(name: string, value: string, status: HardwareSensor["status"] = "ok"): HardwareSensor {
  return { name, value, status };
}

describe("hardware sensors card", () => {
  it("reads only a temperature in °C", () => {
    assert.equal(temperature("+54.6°C"), 54.6);
    assert.equal(temperature("-3.0 °C"), -3);
    // lm-sensors without a UTF-8 locale prints no degree sign.
    assert.equal(temperature("+54.6 C"), 54.6);
    for (const value of ["1200 RPM", "1.05 V", "N/A", "FAULT", "", "65.00 W"]) {
      assert.equal(temperature(value), null, value);
    }
  });

  it("averages the CPU temperatures alone and gives the average their worst status", () => {
    const tiles = sensorTiles([
      sensor("coretemp-isa-0000: Core 0", "+40.0°C"),
      sensor("coretemp-isa-0000: Core 1", "+95.0°C", "critical"),
      sensor("coretemp-isa-0000: Core 2", "+60.0°C", "warning"),
      sensor("nct6775: CPU fan", "1200 RPM"),
      sensor("nct6775: CPU vcore", "1.05 V"),
      sensor("coretemp-isa-0000: Core 3", "N/A"),
      sensor("coretemp-isa-0000: Core 4", "FAULT", "critical"),
      sensor("nvme: Composite", "+35.0°C"),
    ]);
    assert.equal(tiles.cpu?.average, 65);
    assert.equal(tiles.cpu?.status, "critical");
    assert.deepEqual(tiles.cpu?.sensors.map((s) => s.value), ["+40.0°C", "+95.0°C", "+60.0°C"]);
    // Everything else keeps a tile of its own, with its own status.
    assert.deepEqual(tiles.single.map((s) => [s.value, s.status]), [
      ["1200 RPM", "ok"], ["1.05 V", "ok"], ["N/A", "ok"], ["FAULT", "critical"], ["+35.0°C", "ok"],
    ]);
  });

  it("shows a lone CPU temperature as itself, with its limits and status", () => {
    const lone = { ...sensor("k10temp-pci-00c3: temp1", "+80.0°C", "warning"), high: "+70.0°C" };
    assert.deepEqual(sensorTiles([lone]), { cpu: null, single: [lone] });
    assert.deepEqual(sensorTiles([]), { cpu: null, single: [] });
  });

  it("counts the statuses and names the worst", () => {
    const sensors = [sensor("a", "1 V", "warning"), sensor("b", "1 V", "critical"), sensor("c", "1 V", "warning"), sensor("d", "1 V")];
    assert.deepEqual(countByStatus(sensors), { critical: 1, warning: 2 });
    assert.equal(worstStatus(sensors), "critical");
    assert.equal(worstStatus([sensors[0], sensors[3]]), "warning");
    assert.equal(worstStatus([sensors[3]]), "ok");
    assert.equal(worstStatus([]), "ok");
  });
});
