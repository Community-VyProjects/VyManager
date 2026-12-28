import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, describe, it, mock } from "node:test";
import { apiClient } from "./client";
import {
  buildWanGlobalsOps,
  buildWanRuleCreateOps,
  buildWanRuleUpdateOps,
  nextWanTestId,
  WAN_RANGES,
  wanInterfaceRangeProblem,
  wanRuleRangeProblem,
} from "./load-balancing-wan-ops";
import {
  lbService,
  RP_EXPECT_STATUS_RANGE,
  rpServerPortProblem,
  type BatchOperation,
  type LBBackend,
  type LBServer,
  type LBService,
  type WANInterfaceHealth,
  type WANRule,
} from "./load-balancing";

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

  it("keeps the lab bounds", () => {
    assert.deepEqual(WAN_RANGES, {
      failure_count: { min: 1, max: 10 },
      success_count: { min: 1, max: 10 },
      test_id: { min: 0, max: 4294967295 },
      rule_id: { min: 1, max: 9999 },
      weight: { min: 1, max: 255 },
      burst: { min: 0, max: 4294967295 },
      rate: { min: 0, max: 4294967295 },
    });
    assert.deepEqual(RP_EXPECT_STATUS_RANGE, { min: 200, max: 399 });
  });

  it("refuses WAN text that is not a whole number in range", () => {
    for (const bad of [...NOT_WHOLE, "0", "10000"]) {
      assert.equal(wanRuleRangeProblem(null, baseRule({ rule_id: bad }))?.field, "rule_id", bad);
      // An edit names the stored rule, so its number is not checked again.
      assert.equal(wanRuleRangeProblem(baseRule({ rule_id: bad }), baseRule({ rule_id: bad })), null, bad);
    }
    for (const bad of [...NOT_WHOLE, "0", "256"]) {
      assert.deepEqual(wanRuleRangeProblem(null, baseRule({ interfaces: [{ interface: "eth2", weight: bad }] })), {
        field: "weight", range: WAN_RANGES.weight, interface: "eth2",
      }, bad);
    }
    for (const bad of [...NOT_WHOLE, "4294967296"]) {
      assert.equal(wanRuleRangeProblem(null, baseRule({ limit: limit(bad) }))?.field, "burst", bad);
      assert.equal(wanRuleRangeProblem(null, baseRule({ limit: limit(null, bad) }))?.field, "rate", bad);
    }
    for (const bad of [...NOT_WHOLE, "0", "11"]) {
      assert.equal(wanInterfaceRangeProblem(health({ failure_count: bad }))?.field, "failure_count", bad);
      assert.equal(wanInterfaceRangeProblem(health({ success_count: bad }))?.field, "success_count", bad);
    }
    assert.equal(wanRuleRangeProblem(null, baseRule({ rule_id: "09999", limit: limit("0", "") })), null);
    assert.equal(wanInterfaceRangeProblem(health({ failure_count: "010", success_count: "" })), null);
  });

  it("refuses a server port that is not a whole number in range", () => {
    for (const bad of [...NOT_WHOLE, "0", "65536"]) {
      assert.deepEqual(rpServerPortProblem([server(), server({ name: "web2", port: bad })]), { server: "web2", field: "port" }, bad);
      assert.deepEqual(rpServerPortProblem([server({ check_port: bad })]), { server: "web1", field: "check_port" }, bad);
    }
    assert.equal(rpServerPortProblem([server({ port: "065535", check_port: "" })]), null);
  });

  it("numbers a new health test past the highest stored one", () => {
    assert.equal(nextWanTestId([]), 1);
    assert.equal(nextWanTestId(["1", "010"]), 11);
    assert.equal(nextWanTestId(["1", "4294967295"]), 2);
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

describe("HAProxy dialog checks", () => {
  const dialog = (name: string) => readFileSync(new URL(`../../components/load-balancing/${name}.tsx`, import.meta.url), "utf8");
  /** The source from the start of a submit handler to its first request. */
  const beforeSave = (name: string) => {
    const source = dialog(name);
    const start = source.indexOf("const handleSubmit =");
    const end = source.indexOf("await lbService.", start);
    assert.ok(start > 0 && end > start, name);
    return source.slice(start, end);
  };

  it("refuse a port or an expected status outside its range before anything is sent", () => {
    assert.match(beforeSave("HAProxyServiceModal"), /if \(!inRange\(wholeText\(form\.port\), PORT_RANGE\)\) \{\n\s*setError\([^;]*;\n\s*return;/);
    const setup = beforeSave("HAProxyQuickSetupModal");
    assert.match(setup, /if \(!inRange\(wholeText\(form\.servicePort\), PORT_RANGE\)\) \{\n\s*setError\([^;]*;\n\s*return;/);
    assert.match(setup, /rpServerPortProblem\(backend\.servers\)/);
    const backendDialog = beforeSave("HAProxyBackendModal");
    assert.match(backendDialog, /rpServerPortProblem\(data\.servers\)/);
    assert.match(backendDialog, /if \(!inRange\(wholeText\(form\.http_check_expect_status\), RP_EXPECT_STATUS_RANGE\)\) \{\n\s*setError\([^;]*;\n\s*return;/);
  });

  it("send an expected status or text that has no method or URI", async () => {
    assert.match(dialog("HAProxyBackendModal"), /f\.http_check_method \|\| f\.http_check_uri \|\| f\.http_check_expect_status \|\| f\.http_check_expect_string/);
  });
});
