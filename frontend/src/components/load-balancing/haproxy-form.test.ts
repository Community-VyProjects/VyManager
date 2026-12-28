import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, describe, it, mock } from "node:test";
import { apiClient } from "@/lib/api/client";
import { lbService, type BatchOperation, type LBBackend, type LBRanges } from "@/lib/api/load-balancing";
import {
  backendRangeProblem,
  backendToForm,
  emptyBackendForm,
  emptyBackendServer,
  emptyQuickSetupForm,
  emptyServiceForm,
  formToBackend,
  formToService,
  quickSetupObjects,
  servicePortProblem,
  serviceToForm,
  unnamedServerRow,
  type BackendForm,
  type BackendServerForm,
} from "./haproxy-form";

/** As the backend serves them on 1.4. */
const RANGES_1_4: LBRanges = {
  rp_server_port: { min: 1, max: 65535 },
  rp_expect_status: { min: 200, max: 399 },
  rp_service_port: { min: 1, max: 65535 },
  wan_failure_count: { min: 1, max: 10 },
  wan_success_count: { min: 1, max: 10 },
  wan_test_id: { min: 0, max: 4294967295 },
  wan_rule_id: { min: 1, max: 9999 },
  wan_weight: { min: 1, max: 255 },
  wan_burst: { min: 0, max: 4294967295 },
  wan_rate: { min: 0, max: 4294967295 },
};
/** 1.5 adds the bounds of its own leaves. */
const RANGES = {
  ...RANGES_1_4,
  rp_server_check_port: { min: 1, max: 65535 },
} satisfies LBRanges;

const NOT_WHOLE = ["64e", "1e3", "2.5", "-1", "50abc"];
const BAD_PORTS = [...NOT_WHOLE, "0", "65536"];

const form = (over: Partial<BackendForm> = {}): BackendForm => ({ ...emptyBackendForm(), name: "web", ...over });
const server = (over: Partial<BackendServerForm> = {}): BackendServerForm => ({ ...emptyBackendServer(), name: "web1", ...over });
const backend = (over: Partial<BackendForm> = {}, checkPort = true): LBBackend => formToBackend(form(over), [], checkPort);

let posts: BatchOperation[][] = [];
mock.method(apiClient, "post", async (_url: string, body: { operations: BatchOperation[] }) => {
  posts.push(body.operations);
  return { success: true };
});
beforeEach(() => {
  posts = [];
});

describe("HAProxy backend dialog", () => {
  it("sends an expected status or text that has no method or URI", () => {
    assert.deepEqual(backend({ http_check_expect_status: "0200" }).http_check, {
      method: null, uri: null, expect: { status: "200", string: null },
    });
    assert.deepEqual(backend({ http_check_expect_string: "OK" }).http_check, {
      method: null, uri: null, expect: { status: null, string: "OK" },
    });
    assert.equal(backend().http_check, null);
  });

  it("reads an HTTP check of only spaces as unset, and sends no delete for it", async () => {
    const blank = backend({ http_check_uri: " ", http_check_expect_status: "  ", http_check_expect_string: " " });
    assert.equal(blank.http_check, null);
    await lbService.updateBackend(backend(), blank);
    assert.deepEqual(posts[0].filter((op) => op.op.includes("http_check")), []);
    // Clearing a stored one is a delete.
    await lbService.updateBackend(backend({ http_check_expect_status: "200" }), blank);
    assert.deepEqual(posts[1].filter((op) => op.op.includes("http_check")), [{ op: "delete_rp_backend_http_check" }]);
  });

  it("keeps the outer spaces of a stored expected text", async () => {
    const stored = backend({ http_check_expect_string: "status: OK " });
    const edited = formToBackend({ ...backendToForm(stored), description: "new" }, stored.rules, true);
    assert.equal(edited.http_check?.expect.string, "status: OK ");
    await lbService.updateBackend(stored, edited);
    assert.deepEqual(posts[0].filter((op) => op.op.includes("http_check")), []);
  });

  it("neither checks nor sends a check port whose field is hidden", async () => {
    for (const [check, supported] of [[false, true], [true, false], [false, false]] as const) {
      const data = backend({ servers: [server({ check, check_port: "64e" })] }, supported);
      assert.equal(data.servers[0].check_port, null);
      assert.equal(backendRangeProblem(data, supported ? RANGES : RANGES_1_4), null);
      await lbService.createBackend(data);
    }
    assert.deepEqual(posts.flat().filter((op) => op.op.includes("check_port")), []);
    const shown = backend({ servers: [server({ check: true, check_port: "081" })] });
    assert.equal(shown.servers[0].check_port, "81");
  });

  it("refuses a port or an expected status that is not a whole number in range", () => {
    for (const bad of BAD_PORTS) {
      assert.deepEqual(backendRangeProblem(backend({ servers: [server(), server({ name: "web2", port: bad })] }), RANGES),
        { server: "web2", problem: "rangeError", params: RANGES.rp_server_port, field: "port" }, bad);
      assert.deepEqual(backendRangeProblem(backend({ servers: [server({ check: true, check_port: bad })] }), RANGES),
        { server: "web1", problem: "rangeError", params: RANGES.rp_server_check_port, field: "check_port" }, bad);
    }
    for (const bad of [...NOT_WHOLE, "199", "400"]) {
      assert.deepEqual(backendRangeProblem(backend({ http_check_expect_status: bad }), RANGES),
        { problem: "rangeError", params: RANGES.rp_expect_status, field: "expect_status" }, bad);
    }
    assert.equal(backendRangeProblem(backend({ http_check_expect_status: "399", servers: [server({ port: "065535" })] }), RANGES), null);
  });

  it("follows the served bounds and refuses without them", () => {
    const data = backend({ http_check_expect_status: "300" });
    assert.equal(backendRangeProblem(data, RANGES), null);
    assert.deepEqual(backendRangeProblem(data, { ...RANGES, rp_expect_status: { min: 200, max: 299 } }),
      { problem: "rangeError", params: { min: 200, max: 299 }, field: "expect_status" });
    assert.deepEqual(servicePortProblem("80", { ...RANGES, rp_service_port: { min: 443, max: 443 } })?.params, { min: 443, max: 443 });
    assert.deepEqual(backendRangeProblem(data, null), { problem: "capabilitiesMissing", params: {} });
    assert.deepEqual(servicePortProblem("80", undefined), { problem: "capabilitiesMissing", params: {} });
  });

  it("gives back a loaded backend unchanged", () => {
    const stored = backend({
      description: "d", health_check: "http", http_check_method: "GET", http_check_uri: "/h", http_check_expect_status: "200",
      ssl_ca_certificate: "CA", servers: [server({ address: "192.0.2.1", port: "80", check: true, check_port: "81", send_proxy: true })],
    });
    assert.deepEqual(formToBackend(backendToForm(stored), stored.rules, true), stored);
  });
});

describe("HAProxy service dialog", () => {
  it("refuses a port that is not a whole number in range and sends a padded one plain", () => {
    for (const bad of BAD_PORTS) assert.deepEqual(servicePortProblem(bad, RANGES), { problem: "rangeError", params: RANGES.rp_service_port, field: "port" }, bad);
    assert.equal(servicePortProblem("0443", RANGES), null);
    assert.equal(formToService({ ...emptyServiceForm(), name: "s", port: "0443" }, []).port, "443");
  });

  it("gives back a loaded service unchanged", () => {
    const stored = formToService({
      ...emptyServiceForm(), name: "s", port: "443", listen_addresses: ["192.0.2.1"], backends: ["web"],
      ssl_certificates: ["cert"], http_compression_algorithm: "gzip", http_compression_mime_types: ["text/html"],
    }, []);
    assert.deepEqual(formToService(serviceToForm(stored), stored.rules), stored);
  });
});

describe("HAProxy quick setup dialog", () => {
  it("builds the backend and the service that routes to it", () => {
    const { backend: built, service } = quickSetupObjects({
      ...emptyQuickSetupForm(), backendName: " b1 ", serviceName: " f1 ", servicePort: "080", listenAddress: " 192.0.2.1 ", sslCert: " ",
      servers: [{ name: "web1", address: "192.0.2.2", port: "08080", check: true }, { name: " ", address: "", port: "", check: false }],
    });
    assert.equal(built.name, "b1");
    assert.deepEqual(built.servers, [{
      name: "web1", address: "192.0.2.2", port: "8080", backup: false, check: true, check_port: null, send_proxy: false, send_proxy_v2: false,
    }]);
    assert.deepEqual(
      [service.name, service.port, service.backends, service.listen_addresses, service.ssl],
      ["f1", "80", ["b1"], [{ address: "192.0.2.1", accept_proxy: false }], null],
    );
  });

  it("refuses a bad server port", () => {
    for (const port of BAD_PORTS) {
      const { backend: built } = quickSetupObjects({ ...emptyQuickSetupForm(), servers: [{ name: "web1", address: "", port, check: false }] });
      assert.deepEqual(backendRangeProblem(built, RANGES), { server: "web1", problem: "rangeError", params: RANGES.rp_server_port, field: "port" }, port);
    }
  });
});

describe("HAProxy server rows with no name", () => {
  it("are refused by position when they hold data, and skipped when blank", () => {
    for (const data of [{ address: "192.0.2.1" }, { port: "64e" }, { check: true, check_port: "81" }, { check: true }, { backup: true }, { send_proxy: true }]) {
      assert.equal(unnamedServerRow([server(), server({ name: " ", ...data })]), 2, JSON.stringify(data));
    }
    assert.equal(unnamedServerRow([server({ port: "80" }), emptyBackendServer(), server({ name: "", address: " " })]), null);
    // A port typed before the health check was turned off again is neither shown nor sent.
    assert.equal(unnamedServerRow([server({ name: "", check: false, check_port: "81" })]), null);
    assert.equal(unnamedServerRow(emptyQuickSetupForm().servers), null);
  });

  it("stop both dialogs before the backend is built", () => {
    for (const [name, build] of [["HAProxyBackendModal", "formToBackend(form,"], ["HAProxyQuickSetupModal", "quickSetupObjects(form)"]]) {
      const modal = readFileSync(new URL(`./${name}.tsx`, import.meta.url), "utf8");
      const check = modal.search(/unnamedServerRow\(form\.servers\);\n\s*if \(unnamed\) \{\n\s*setError\([^;]*;\n\s*return;/);
      assert.ok(check > 0 && check < modal.indexOf(build), name);
    }
  });
});
