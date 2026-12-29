import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, describe, it, mock } from "node:test";
import { apiClient } from "./client";
import {
  buildWanGlobalsOps,
  buildWanRuleCreateOps,
  buildWanRuleUpdateOps,
  nextWanTestId,
  wanInterfaceRangeProblem,
  wanRuleIdTaken,
  wanRuleRangeProblem,
  weightWithoutInterface,
} from "./load-balancing-wan-ops";
import {
  lbService,
  rpServerPortProblem,
  type BatchOperation,
  type LBBackend,
  type LBRanges,
  type LBServer,
  type LBService,
  type WANInterfaceHealth,
  type WANRule,
} from "./load-balancing";

/** As the backend serves them on 1.5. */
const RANGES: LBRanges = {
  rp_server_port: { min: 1, max: 65535 },
  rp_server_check_port: { min: 1, max: 65535 },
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

function baseRule(overrides: Partial<WANRule> = {}): WANRule {
  return {
    rule_id: "10",
    description: null,
    inbound_interface: "eth0",
    exclude: false,
    failover: false,
    per_packet_balancing: false,
    protocol: null,
    interfaces: [{ interface: "eth1", weight: "1" }],
    limit: null,
    source: null,
    destination: null,
    ...overrides,
  };
}

describe("buildWanRuleCreateOps", () => {
  it("emits limit and group leaves that createWANRule used to drop", () => {
    const ops = buildWanRuleCreateOps(baseRule({
      limit: { burst: "10", period: "5", rate: "100", threshold: "20" },
      source: {
        address: null,
        port: null,
        group: {
          address_group: "LAN",
          network_group: null,
          domain_group: null,
          port_group: "WEB",
        },
      },
      destination: {
        address: null,
        port: null,
        group: {
          address_group: null,
          network_group: "NETS",
          domain_group: "DOMS",
          port_group: null,
        },
      },
    }));
    assert.deepEqual(
      ops.filter((op) => op.op.includes("limit") || op.op.includes("group")),
      [
        { op: "set_wan_rule_limit_burst", value: "10" },
        { op: "set_wan_rule_limit_period", value: "5" },
        { op: "set_wan_rule_limit_rate", value: "100" },
        { op: "set_wan_rule_limit_threshold", value: "20" },
        { op: "set_wan_rule_source_group_address", value: "LAN" },
        { op: "set_wan_rule_source_group_port", value: "WEB" },
        { op: "set_wan_rule_destination_group_network", value: "NETS" },
        { op: "set_wan_rule_destination_group_domain", value: "DOMS" },
      ],
    );
  });

  it("omits limit and group ops when those fields are empty", () => {
    const ops = buildWanRuleCreateOps(baseRule());
    assert.equal(ops.some((op) => op.op.includes("limit") || op.op.includes("group")), false);
  });
});

describe("buildWanRuleUpdateOps", () => {
  it("replaces limit by deleting the container then setting filled leaves", () => {
    const ops = buildWanRuleUpdateOps(
      baseRule({ limit: { burst: "1", period: null, rate: null, threshold: null } }),
      baseRule({ limit: { burst: "2", period: null, rate: null, threshold: null } }),
    );
    const limitOps = ops.filter((op) => op.op.includes("limit"));
    assert.deepEqual(limitOps, [
      { op: "delete_wan_rule_limit" },
      { op: "set_wan_rule_limit_burst", value: "2" },
    ]);
  });

  it("clears source groups without touching destination groups", () => {
    const original = baseRule({
      source: {
        address: null,
        port: null,
        group: { address_group: "LAN", network_group: null, domain_group: null, port_group: null },
      },
      destination: {
        address: null,
        port: null,
        group: { address_group: "WAN", network_group: null, domain_group: null, port_group: null },
      },
    });
    const updated = baseRule({
      source: null,
      destination: original.destination,
    });
    const ops = buildWanRuleUpdateOps(original, updated);
    assert.deepEqual(ops.filter((op) => op.op.includes("group")), [
      { op: "delete_wan_rule_source_group" },
    ]);
  });
});

describe("buildWanGlobalsOps", () => {
  it("emits set_wan_hook when a hook path is set", () => {
    const ops = buildWanGlobalsOps({
      disable_source_nat: false,
      enable_local_traffic: false,
      flush_connections: false,
      sticky_inbound: false,
      hook: "/config/scripts/wan-lb",
    });
    assert.deepEqual(ops.filter((op) => op.op.includes("hook")), [
      { op: "set_wan_hook", value: "/config/scripts/wan-lb" },
    ]);
  });

  it("emits delete_wan_hook when the hook is cleared", () => {
    const ops = buildWanGlobalsOps({
      disable_source_nat: false,
      enable_local_traffic: false,
      flush_connections: false,
      sticky_inbound: false,
      hook: null,
    });
    assert.deepEqual(ops.filter((op) => op.op.includes("hook")), [
      { op: "delete_wan_hook" },
    ]);
  });
});

describe("load-balancing numbers", () => {
  const NOT_WHOLE = ["64e", "1e3", "2.5", "-1", "50abc"];
  const limit = (burst: string | null, rate: string | null = null) => ({ burst, period: null, rate, threshold: null });
  const health = (over: Partial<WANInterfaceHealth> = {}): WANInterfaceHealth => ({
    interface: "eth1", nexthop: "192.0.2.1", failure_count: null, success_count: null, tests: [], ...over,
  });
  const server = (over: Partial<LBServer> = {}): LBServer => ({
    name: "web1", address: null, port: null, backup: false, check: false, check_port: null,
    send_proxy: false, send_proxy_v2: false, ...over,
  });
  const backend = (over: Partial<LBBackend> = {}): LBBackend => ({
    name: "b", description: null, balance: null, mode: null, health_check: null, http_check: null, ssl: null,
    timeout: { check: null, connect: null, server: null }, servers: [], rules: [], ...over,
  });
  const service = (port: string) => ({
    name: "s", description: null, mode: null, port, listen_addresses: [], backends: [], redirect_http_to_https: false,
    ssl: null, http_compression: null, rules: [],
  }) as unknown as LBService;

  let posts: { item_name: string; operations: BatchOperation[] }[] = [];
  mock.method(apiClient, "post", async (_url: string, body: (typeof posts)[number]) => {
    posts.push(body);
    return { success: true };
  });
  beforeEach(() => {
    posts = [];
  });

  /** The field a range issue names. */
  const problemField = (issue: ReturnType<typeof wanRuleRangeProblem> | ReturnType<typeof wanInterfaceRangeProblem>) =>
    issue?.problem === "rangeError" ? issue.field : issue?.problem;

  it("follows the served bounds and refuses without them", () => {
    const served: LBRanges = { ...RANGES, wan_rule_id: { min: 1, max: 9 }, wan_failure_count: { min: 2, max: 3 }, rp_server_port: { min: 1, max: 79 } };
    assert.equal(wanRuleRangeProblem(null, baseRule(), RANGES), null);
    assert.deepEqual(wanRuleRangeProblem(null, baseRule(), served)?.params, { min: 1, max: 9 });
    assert.deepEqual(wanInterfaceRangeProblem(health({ failure_count: "4" }), served)?.params, { min: 2, max: 3 });
    assert.deepEqual(rpServerPortProblem([server({ port: "80" })], served)?.params, { min: 1, max: 79 });
    assert.deepEqual(wanRuleRangeProblem(null, baseRule(), null), { problem: "capabilitiesMissing", params: {} });
    assert.deepEqual(wanInterfaceRangeProblem(health(), undefined), { problem: "capabilitiesMissing", params: {} });
  });

  it("refuses WAN text that is not a whole number in range", () => {
    for (const bad of [...NOT_WHOLE, "0", "10000"]) {
      assert.equal(problemField(wanRuleRangeProblem(null, baseRule({ rule_id: bad }), RANGES)), "rule_id", bad);
      // An edit names the stored rule, so its number is not checked again.
      assert.equal(wanRuleRangeProblem(baseRule({ rule_id: bad }), baseRule({ rule_id: bad }), RANGES), null, bad);
    }
    for (const bad of [...NOT_WHOLE, "0", "256"]) {
      assert.deepEqual(wanRuleRangeProblem(null, baseRule({ interfaces: [{ interface: "eth2", weight: bad }] }), RANGES), {
        problem: "rangeError", params: RANGES.wan_weight, field: "weight", interface: "eth2",
      }, bad);
    }
    for (const bad of [...NOT_WHOLE, "4294967296"]) {
      assert.equal(problemField(wanRuleRangeProblem(null, baseRule({ limit: limit(bad) }), RANGES)), "burst", bad);
      assert.equal(problemField(wanRuleRangeProblem(null, baseRule({ limit: limit(null, bad) }), RANGES)), "rate", bad);
    }
    for (const bad of [...NOT_WHOLE, "0", "11"]) {
      assert.equal(problemField(wanInterfaceRangeProblem(health({ failure_count: bad }), RANGES)), "failure_count", bad);
      assert.equal(problemField(wanInterfaceRangeProblem(health({ success_count: bad }), RANGES)), "success_count", bad);
    }
    assert.equal(wanRuleRangeProblem(null, baseRule({ rule_id: "09999", limit: limit("0", "") }), RANGES), null);
    assert.equal(wanInterfaceRangeProblem(health({ failure_count: "010", success_count: "" }), RANGES), null);
  });

  it("refuses a new rule number that is already configured, in any padding", () => {
    for (const taken of ["10", "010", " 10 ", "20", "0020"]) assert.equal(wanRuleIdTaken(taken, ["10", "020"]), true, taken);
    for (const free of ["1", "100", "30"]) assert.equal(wanRuleIdTaken(free, ["10", "020"]), false, free);
    // The dialog asks before it creates the rule, and only for a new one.
    const modal = readFileSync(new URL("../../components/load-balancing/WANRuleModal.tsx", import.meta.url), "utf8");
    const check = modal.search(/if \(!rule && wanRuleIdTaken\(data\.rule_id, existingIds\)\) \{\n\s*setError\([^;]*;\n\s*return;/);
    assert.ok(check > 0 && check < modal.indexOf("lbService.createWANRule(data)"));
  });

  it("refuses a weight on an outbound row that has no interface", () => {
    assert.equal(weightWithoutInterface([{ interface: "eth0", weight: "5" }, { interface: " ", weight: " 64e " }]), "64e");
    assert.equal(weightWithoutInterface([{ interface: "eth0", weight: "" }, { interface: "", weight: " " }]), null);
    const modal = readFileSync(new URL("../../components/load-balancing/WANRuleModal.tsx", import.meta.url), "utf8");
    assert.match(modal, /weightWithoutInterface\(form\.interfaces\);\n\s*if \(loose\) \{\n\s*setError\([^;]*;\n\s*return;/);
  });

  it("refuses a server port that is not a whole number in range", () => {
    for (const bad of [...NOT_WHOLE, "0", "65536"]) {
      assert.deepEqual(rpServerPortProblem([server(), server({ name: "web2", port: bad })], RANGES), { problem: "rangeError", params: { min: 1, max: 65535 }, field: "port", server: "web2" }, bad);
      assert.deepEqual(rpServerPortProblem([server({ check_port: bad })], RANGES), { problem: "rangeError", params: { min: 1, max: 65535 }, field: "check_port", server: "web1" }, bad);
    }
    assert.equal(rpServerPortProblem([server({ port: "065535", check_port: "" })], RANGES), null);
  });

  it("numbers a new health test past the highest stored one", () => {
    assert.equal(nextWanTestId([], RANGES.wan_test_id), 1);
    assert.equal(nextWanTestId(["1", "010"], RANGES.wan_test_id), 11);
    // Past the end of the range: its first free number.
    assert.equal(nextWanTestId(["1", "4294967295"], RANGES.wan_test_id), 0);
    assert.equal(nextWanTestId(["0", "1", "4294967295"], RANGES.wan_test_id), 2);
    // A blank or mistyped id is no number.
    assert.equal(nextWanTestId(["", "x", "3"], RANGES.wan_test_id), 4);
    assert.equal(nextWanTestId(["1", "2"], { min: 1, max: 2 }), null);
  });

  it("reads a padded WAN number equal to the stored one as no change and sends a new one plain", async () => {
    assert.deepEqual(
      buildWanRuleUpdateOps(baseRule({ limit: limit("010") }), baseRule({ limit: limit("10") })).filter((op) => op.op.includes("limit")),
      [],
    );
    assert.deepEqual(
      buildWanRuleCreateOps(baseRule({ interfaces: [{ interface: "eth1", weight: "05" }], limit: limit("007", "08") }))
        .filter((op) => /weight|limit/.test(op.op)),
      [
        { op: "set_wan_rule_interface_weight", value: "eth1|5" },
        { op: "set_wan_rule_limit_burst", value: "7" },
        { op: "set_wan_rule_limit_rate", value: "8" },
      ],
    );
    await lbService.updateInterfaceHealth(health({ failure_count: "05", success_count: "3" }), health({ failure_count: "5" }));
    await lbService.updateInterfaceHealth(health(), health({ failure_count: "06" }));
    assert.deepEqual(posts.map((post) => post.operations), [
      [{ op: "delete_wan_interface_health_success_count" }],
      [{ op: "set_wan_interface_health_failure_count", value: "6" }],
    ]);
  });

  it("names a stored rule and test as stored, and a new rule by its number", async () => {
    const test = { test_id: "01", type: "ping", target: null, resp_time: null, ttl_limit: null, test_script: null };
    await lbService.updateInterfaceHealth(health({ tests: [test] }), health({ tests: [test] }));
    assert.deepEqual(posts[0].operations.map((op) => op.value), ["01", "01", "01|ping"]);
    await lbService.updateWANRule(baseRule({ rule_id: "010" }), baseRule({ rule_id: "10" }));
    await lbService.createWANRule(baseRule({ rule_id: "020" }));
    assert.deepEqual(posts.slice(1).map((post) => post.item_name), ["010", "20"]);
  });

  it("sends HAProxy ports and the expected status without padding, and no set for an equal port", async () => {
    const check = (status: string) => ({ method: "GET", uri: null, expect: { status, string: null } });
    await lbService.createBackend(backend({ servers: [server({ port: "080", check_port: "081" })], http_check: check("0200") }));
    await lbService.updateBackend(backend({ http_check: check("0200") }), backend({ http_check: check("200") }));
    await lbService.updateService(service("0443"), service("443"));
    await lbService.updateService(service("443"), service("08443"));
    await lbService.createService(service("08443"));
    assert.deepEqual(posts.map((post) => post.operations.filter((op) => op.value !== undefined && op.value !== "web1")), [
      [
        { op: "set_rp_backend_http_check_method", value: "GET" },
        { op: "set_rp_backend_http_check_expect_status", value: "200" },
        { op: "set_rp_backend_server_port", value: "web1|80" },
        { op: "set_rp_backend_server_check_port", value: "web1|81" },
      ],
      [],
      [],
      [{ op: "set_rp_service_port", value: "8443" }],
      [{ op: "set_rp_service_port", value: "8443" }],
    ]);
  });
});
