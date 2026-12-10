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

  it("stores OSPF instance ids without leading zeros and keeps other text for the range check", () => {
    assert.equal(normalizeOspfInstance(" 007 "), "7");
    assert.equal(normalizeOspfInstance("65535"), "65535");
    assert.equal(normalizeOspfInstance("-3"), "-3");
    assert.equal(normalizeOspfInstance("1e3"), "1e3");
  });

  it("checks every numeric field of the monitoring dialogs with the shared helper before saving", () => {
    const cases: [string, string[]][] = [
      ["ZabbixModal", [
        "port: MONITORING_PORT_RANGE",
        "timeout: timeoutRange",
        "bufferFlushInterval: flushRange",
        "bufferSize: bufferSizeRange",
        "logSize: ZABBIX_LOG_SIZE_RANGE",
        "{ activePort: MONITORING_PORT_RANGE }",
      ]],
      ["PrometheusExporterModal", ["{ port: MONITORING_PORT_RANGE }", "inRange(id, OSPF_INSTANCE_RANGE)"]],
      ["TelegrafPrometheusClientModal", ["{ port: MONITORING_PORT_RANGE }"]],
      ["TelegrafInfluxDBModal", ["{ port: MONITORING_PORT_RANGE }"]],
      ["TelegrafLokiModal", ["{ port: MONITORING_PORT_RANGE }"]],
      ["BlackboxModuleModal", ["{ timeout: BLACKBOX_TIMEOUT_RANGE }"]],
      ["NetworkEventModal", ["{ queueSize: queueSizeRange }", "caps.features.network_event.queue_size"]],
    ];
    for (const [name, needles] of cases) {
      const src = modal(name);
      assert.ok(src.includes('from "@/lib/validators/number-range"'), name);
      assert.ok(src.includes("firstRangeProblem("), name);
      assert.ok(src.includes('"common.fieldRange"'), name);
      for (const needle of needles) assert.ok(src.includes(needle), `${name} ${needle}`);
      // Inputs carry the same bounds instead of hand-copied numbers.
      assert.doesNotMatch(src, /min=\{\d|max=\{\d/, name);
    }
  });

  it("saves a Zabbix active server typed but not added, and labels its row controls", () => {
    const src = modal("ZabbixModal");
    assert.ok(src.includes("servers_active: withActiveServer(serversActive, activeAddrInput, activePortInput)"));
    assert.ok(src.includes('aria-label={tc("addValue", { label: t("zabbix.activeServers") })}'));
    assert.ok(src.includes('aria-label={tc("removeValue", { value: s.address })}'));
  });

  it("labels VRF pickers with the common key", () => {
    for (const name of ["ZabbixModal", "PrometheusExporterModal", "TelegrafSourcesModal"]) {
      const src = modal(name);
      assert.ok(src.includes('{tc("vrf")}</Label>'), name);
      assert.ok(!src.includes(">VRF</Label>"), name);
    }
  });
});
