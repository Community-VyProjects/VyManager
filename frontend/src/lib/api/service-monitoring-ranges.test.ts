import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { activeServersWithDraft } from "./service-monitoring";
import { rangeIssue } from "../save-issue";
import { parseWhole } from "../validators/number-range";

const FRONTEND = fileURLToPath(new URL("../../..", import.meta.url));
const modal = (name: string) =>
  readFileSync(join(FRONTEND, `src/components/service/monitoring/${name}.tsx`), "utf8");

describe("service monitoring ranges", () => {
  it("checks every numeric field of the monitoring dialogs with the shared helper before saving", () => {
    const cases: [string, string[]][] = [
      ["ZabbixModal", [
        "port: caps.ranges.zabbix_port",
        "timeout: caps.ranges.zabbix_timeout",
        "bufferFlushInterval: caps.ranges.zabbix_buffer_flush_interval",
        "bufferSize: caps.ranges.zabbix_buffer_size",
        "logSize: caps.ranges.zabbix_log_size",
        "rangeIssue(\"rangeError\", activePortDraft, caps.ranges.zabbix_server_active_port)",
      ]],
      ["PrometheusExporterModal", [
        "caps.ranges[`${type}_exporter_port`]", "rangeIssue(\"rangeError\", port, portRange)",
        "const ospfRange = caps.ranges.frr_exporter_ospf_instance;", "inRange(id, ospfRange)",
      ]],
      ["TelegrafPrometheusClientModal", ["rangeIssue(\"rangeError\", port, caps.ranges.telegraf_prometheus_client_port)"]],
      ["TelegrafInfluxDBModal", ["rangeIssue(\"rangeError\", port, caps.ranges.telegraf_influxdb_port)"]],
      ["TelegrafLokiModal", ["rangeIssue(\"rangeError\", port, caps.ranges.telegraf_loki_port)"]],
      ["BlackboxModuleModal", ["rangeIssue(\"rangeError\", timeout, caps.ranges.blackbox_module_timeout)"]],
      ["NetworkEventModal", ["rangeIssue(\"rangeError\", queueSize, queueSizeRange)", "caps.ranges.network_event_queue_size"]],
    ];
    for (const [name, needles] of cases) {
      const src = modal(name);
      assert.ok(src.includes('from "@/lib/validators/number-range"'), name);
      assert.match(src, /\b(?:rangeIssue|firstRangeIssue)\(/, name);
      assert.ok(src.includes('"rangeError"'), name);
      for (const needle of needles) assert.ok(src.includes(needle), `${name} ${needle}`);
      // The fields hold text, and the save sends the number of the text the check read.
      assert.doesNotMatch(src, /type="number"|parseInt|Number\(|\bmin=|\bmax=/, name);
      assert.ok(src.includes("parseWhole("), name);
    }
  });

  it("refuses text that is not a whole number in range, and reads the rest as one number", () => {
    for (const range of [{ min: 1, max: 65535 }, { min: 0, max: 1024 }, { min: 1, max: 60 }]) {
      for (const field of ["64e", "1e3", "2.5", "-1", "50abc", String(range.max + 1)]) {
        assert.deepEqual(rangeIssue("rangeError", field, range), { problem: "rangeError", params: range }, field);
      }
      for (const field of ["", " ", String(range.min), String(range.max), " 010 "]) {
        assert.equal(rangeIssue("rangeError", field, range), null, field);
      }
    }
    assert.equal(parseWhole(" "), null);
    assert.equal(parseWhole(" 010 "), 10);
  });

  it("sends every numeric field of the dialogs through parseWhole", () => {
    const cases: [string, string[]][] = [
      ["ZabbixModal", [
        "port: parseWhole(port)", "timeout: parseWhole(timeout)", "buffer_flush_interval: parseWhole(bufferFlushInterval)",
        "buffer_size: parseWhole(bufferSize)", "size: parseWhole(logSize)",
      ]],
      ["PrometheusExporterModal", ["port: parseWhole(port)"]],
      ["TelegrafPrometheusClientModal", ["port: parseWhole(port)", "metric_version: parseWhole(metricVersion)"]],
      ["TelegrafInfluxDBModal", ["port: parseWhole(port)"]],
      ["TelegrafLokiModal", ["port: parseWhole(port)"]],
      ["BlackboxModuleModal", ["timeout: parseWhole(timeout)"]],
      ["NetworkEventModal", ["queue_size: parseWhole(queueSize)"]],
    ];
    for (const [name, needles] of cases) {
      for (const needle of needles) assert.ok(modal(name).includes(needle), `${name} ${needle}`);
    }
  });

  it("adds a typed Zabbix active server once and takes a port typed for a listed one", () => {
    const listed = [{ address: "192.0.2.1", port: 10051 }, { address: "192.0.2.2", port: null }];
    assert.deepEqual(activeServersWithDraft(listed, " ", ""), listed);
    assert.deepEqual(activeServersWithDraft(listed, "192.0.2.3", " 010052 "), [...listed, { address: "192.0.2.3", port: 10052 }]);
    assert.deepEqual(activeServersWithDraft(listed, "192.0.2.1", ""), listed);
    assert.deepEqual(activeServersWithDraft(listed, " 192.0.2.2 ", "10053"), [listed[0], { address: "192.0.2.2", port: 10053 }]);
  });

  it("refuses a Zabbix active server port typed without an address", () => {
    const src = modal("ZabbixModal");
    assert.ok(src.includes("if (activePortDraft.trim() && !activeAddressDraft.trim()) {"));
    assert.ok(src.includes("const badActive = activePortProblem();"));
  });

  it("saves a Zabbix active server typed but not added, and labels its row controls", () => {
    const src = modal("ZabbixModal");
    assert.ok(src.includes("servers_active: activeServersWithDraft(serversActive, activeAddressDraft, activePortDraft)"));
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
