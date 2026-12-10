import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  BLACKBOX_TIMEOUT_RANGE,
  MONITORING_PORT_RANGE,
  OSPF_INSTANCE_RANGE,
  ZABBIX_LOG_SIZE_RANGE,
  firstOutOfRange,
  normalizeOspfInstance,
} from "./service-monitoring-ranges";

const FRONTEND = fileURLToPath(new URL("../../..", import.meta.url));
const modal = (name: string) =>
  readFileSync(join(FRONTEND, `src/components/service/monitoring/${name}.tsx`), "utf8");

describe("service monitoring ranges", () => {
  it("holds the lab val_help bounds", () => {
    assert.deepEqual(MONITORING_PORT_RANGE, { min: 1, max: 65535 });
    assert.deepEqual(ZABBIX_LOG_SIZE_RANGE, { min: 0, max: 1024 });
    assert.deepEqual(BLACKBOX_TIMEOUT_RANGE, { min: 1, max: 60 });
    assert.deepEqual(OSPF_INSTANCE_RANGE, { min: 1, max: 65535 });
  });

  it("names the first field outside its range and lets blank fields pass", () => {
    assert.equal(firstOutOfRange([["Port", "", MONITORING_PORT_RANGE]]), null);
    assert.equal(firstOutOfRange([["Port", " 9100 ", MONITORING_PORT_RANGE]]), null);
    assert.deepEqual(firstOutOfRange([["Port", "0", MONITORING_PORT_RANGE]]), { label: "Port", min: 1, max: 65535 });
    assert.deepEqual(firstOutOfRange([["Port", "65536", MONITORING_PORT_RANGE]]), { label: "Port", min: 1, max: 65535 });
    assert.deepEqual(firstOutOfRange([["Port", "80.5", MONITORING_PORT_RANGE]]), { label: "Port", min: 1, max: 65535 });
    assert.deepEqual(
      firstOutOfRange([
        ["Port", "80", MONITORING_PORT_RANGE],
        ["Log size", "2048", ZABBIX_LOG_SIZE_RANGE],
        ["Timeout", "99", BLACKBOX_TIMEOUT_RANGE],
      ]),
      { label: "Log size", min: 0, max: 1024 }
    );
    assert.equal(firstOutOfRange([["Log size", "0", ZABBIX_LOG_SIZE_RANGE]]), null);
  });

  it("stores OSPF instance ids without leading zeros and keeps other text for the range check", () => {
    assert.equal(normalizeOspfInstance(" 007 "), "7");
    assert.equal(normalizeOspfInstance("65535"), "65535");
    assert.equal(normalizeOspfInstance("-3"), "-3");
    assert.equal(normalizeOspfInstance("1e3"), "1e3");
  });

  it("checks every numeric field of the monitoring dialogs before saving", () => {
    const cases: [string, string[]][] = [
      ["ZabbixModal", [
        "MONITORING_PORT_RANGE",
        "caps.features.zabbix_agent.timeout",
        "caps.features.zabbix_agent.limits.buffer_flush_interval",
        "caps.features.zabbix_agent.limits.buffer_size",
        "ZABBIX_LOG_SIZE_RANGE",
      ]],
      ["PrometheusExporterModal", ["MONITORING_PORT_RANGE", "OSPF_INSTANCE_RANGE"]],
      ["TelegrafPrometheusClientModal", ["MONITORING_PORT_RANGE"]],
      ["TelegrafInfluxDBModal", ["MONITORING_PORT_RANGE"]],
      ["TelegrafLokiModal", ["MONITORING_PORT_RANGE"]],
      ["BlackboxModuleModal", ["BLACKBOX_TIMEOUT_RANGE"]],
      ["NetworkEventModal", ["caps.features.network_event.queue_size"]],
    ];
    for (const [name, ranges] of cases) {
      const src = modal(name);
      assert.ok(src.includes("firstOutOfRange("), name);
      assert.ok(src.includes('t("common.fieldRange"'), name);
      for (const range of ranges) assert.ok(src.includes(range), `${name} ${range}`);
      // Inputs carry the same bounds instead of hand-copied numbers.
      assert.doesNotMatch(src, /min=\{\d|max=\{\d/, name);
    }
  });
});
