import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { LocalRouteBatchRequest, LocalRouteCapabilitiesResponse, LocalRouteRule, LocalRouteType } from "./local-route";
import { localRouteService } from "./local-route";
import {
  emptyRuleForm,
  localRouteRuleProblem,
  NO_DRAFTS,
  PROBLEM_FIELD,
  ruleDeleteOps,
  ruleFormFrom,
  ruleSaveOps,
  withDrafts,
  type LocalRouteRuleForm,
} from "./local-route-save-ops";
import { ruleSearchText, startingRuleForm, targetOptionId, targetOptions } from "../../components/policies/local-route-form";
import { rangeLabelKeys } from "@/lib/test-source";
import { issueValues, messageCatalog, textValues } from "@/lib/test-messages";

const FRONTEND = fileURLToPath(new URL("../../..", import.meta.url));

const caps = (vrf: boolean): LocalRouteCapabilitiesResponse => ({
  version: vrf ? "1.5" : "1.4",
  features: {
    ipv4_local_route: { supported: true },
    ipv6_local_route: { supported: true },
    vrf_support: { supported: vrf },
  },
  values: { protocols: ["tcp", "udp"], tables: ["main"] },
  ranges: {
    rule: { min: 1, max: 32765 },
    fwmark: { min: 1, max: 2147483647 },
    protocol: { min: 1, max: 255 },
    port: { min: 1, max: 65535 },
    table: { min: 1, max: 200 },
  },
});

const rule = (patch: Partial<LocalRouteRule> = {}): LocalRouteRule => ({
  rule_number: "10",
  source_addresses: [],
  destination_addresses: [],
  inbound_interface: null,
  fwmark: null,
  protocol: null,
  source_port: null,
  destination_port: null,
  table: "main",
  vrf: null,
  ...patch,
});

const full = rule({
  source_addresses: ["192.0.2.1", "192.0.2.128/25"],
  source_port: "80",
  destination_addresses: ["198.51.100.1"],
  destination_port: "443",
  inbound_interface: "eth0",
  protocol: "tcp",
  fwmark: "5",
});

const edit = (original: LocalRouteRule, patch: Partial<LocalRouteRuleForm>, type: LocalRouteType = "ipv4") =>
  ruleSaveOps(type, original, { ...ruleFormFrom(original), ...patch });

describe("local route rule ops", () => {
  it("creates a rule with every leaf of its family", () => {
    const form: LocalRouteRuleForm = { ...ruleFormFrom(full), target: "tableNumber", table: "0100" };
    for (const [type, ident] of [["ipv4", "local_route_rule"], ["ipv6", "local_route6_rule"]] as const) {
      assert.deepEqual(ruleSaveOps(type, null, form), [
        { op: `set_${ident}` },
        { op: `set_${ident}_source`, value: "192.0.2.1" },
        { op: `set_${ident}_source`, value: "192.0.2.128/25" },
        { op: `set_${ident}_source_port`, value: "80" },
        { op: `set_${ident}_destination`, value: "198.51.100.1" },
        { op: `set_${ident}_destination_port`, value: "443" },
        { op: `set_${ident}_inbound_interface`, value: "eth0" },
        { op: `set_${ident}_protocol`, value: "tcp" },
        { op: `set_${ident}_fwmark`, value: "5" },
        { op: `set_${ident}_set_table`, value: "100" },
      ]);
      assert.deepEqual(ruleDeleteOps(type), [{ op: `delete_${ident}` }]);
    }
  });

  it("sends nothing for an untouched rule, whatever it stores", () => {
    for (const stored of [full, rule({ protocol: "!tcp", table: "250" }), rule({ table: null, vrf: "RED" }), rule({ table: null })]) {
      assert.deepEqual(edit(stored, {}), []);
    }
  });

  it("removes one address and keeps the others", () => {
    assert.deepEqual(edit(full, { source_addresses: ["192.0.2.1"] }), [
      { op: "delete_local_route_rule_source_address", value: "192.0.2.128/25" },
    ]);
  });

  it("keeps a port when its addresses go, and drops the node when both go", () => {
    assert.deepEqual(edit(full, { source_addresses: [] }), [{ op: "delete_local_route_rule_source" }]);
    assert.deepEqual(edit(full, { source_port: "" }), [{ op: "delete_local_route_rule_source_port" }]);
    assert.deepEqual(edit(full, { source_addresses: [], source_port: " " }), [{ op: "delete_local_route_rule_source_node" }]);
    assert.deepEqual(edit(full, { destination_addresses: [" "], destination_port: "" }), [
      { op: "delete_local_route_rule_destination_node" },
    ]);
    assert.deepEqual(edit(rule({ source_port: "80" }), { source_port: "", protocol: "tcp" }), [
      { op: "delete_local_route_rule_source_node" },
      { op: "set_local_route_rule_protocol", value: "tcp" },
    ]);
  });

  it("reads another spelling of a stored address as no change", () => {
    const stored = rule({ source_addresses: ["2001:db8::1"] });
    assert.deepEqual(edit(stored, { source_addresses: ["2001:db8::1", "2001:DB8:0::1"] }, "ipv6"), []);
    assert.deepEqual(edit(stored, { source_addresses: ["2001:DB8::1"] }, "ipv6"), []);
    assert.deepEqual(edit(rule(), { source_addresses: ["2001:db8::1", "2001:DB8::1"] }, "ipv6"), [
      { op: "set_local_route6_rule_source", value: "2001:db8::1" },
    ]);
  });

  it("clears each single leaf with a delete and changes it with one set", () => {
    assert.deepEqual(edit(full, { inbound_interface: "", protocol: "", fwmark: "" }), [
      { op: "delete_local_route_rule_inbound_interface" },
      { op: "delete_local_route_rule_protocol" },
      { op: "delete_local_route_rule_fwmark" },
    ]);
    assert.deepEqual(edit(full, { fwmark: " 007 " }), [{ op: "set_local_route_rule_fwmark", value: "7" }]);
  });

  it("deletes the other target in the same batch", () => {
    assert.deepEqual(edit(full, { target: "vrf", table: "", vrf: "RED" }), [
      { op: "delete_local_route_rule_set_table" },
      { op: "set_local_route_rule_set_vrf", value: "RED" },
    ]);
    assert.deepEqual(edit(rule({ table: null, vrf: "RED" }), { target: "tableName", table: "main", vrf: "" }), [
      { op: "set_local_route_rule_set_table", value: "main" },
      { op: "delete_local_route_rule_set_vrf" },
    ]);
  });

  it("names only ops the backend builder has, and every one of them", () => {
    const builder = readFileSync(`${FRONTEND}/../backend/vyos_builders/local_route/local_route_batch_builder.py`, "utf8");
    const known = [...builder.matchAll(/def ((?:set|delete)_\w+)\(/g)].map((match) => match[1]).sort();
    const vrf = { ...ruleFormFrom(full), target: "vrf", table: "", vrf: "RED" } as const;
    const emitted = new Set<string>();
    for (const type of ["ipv4", "ipv6"] as const) {
      for (const ops of [
        ruleSaveOps(type, null, ruleFormFrom(full)),
        ruleSaveOps(type, full, vrf),
        ruleSaveOps(type, rule({ table: null, vrf: "RED" }), ruleFormFrom(full)),
        ruleSaveOps(type, full, emptyRuleForm()),
        ruleSaveOps(type, full, { ...ruleFormFrom(full), source_addresses: [], destination_addresses: [] }),
        ruleSaveOps(type, full, { ...ruleFormFrom(full), source_port: "", destination_port: "" }),
        ruleSaveOps(type, full, { ...ruleFormFrom(full), source_addresses: ["192.0.2.9"], destination_addresses: ["192.0.2.9"] }),
        ruleDeleteOps(type),
      ]) {
        ops.forEach(({ op }) => emitted.add(op));
      }
    }
    assert.deepEqual([...emitted].sort(), known);
  });
});

describe("local route save check", () => {
  const problem = (
    patch: Partial<LocalRouteRuleForm>,
    { type = "ipv4", original = null }: { type?: LocalRouteType; original?: LocalRouteRule | null } = {},
  ) => {
    const base = original
      ? ruleFormFrom(original)
      : { ...emptyRuleForm("20"), protocol: "tcp", target: "tableName" as const, table: "main" };
    return localRouteRuleProblem(type, original, { ...base, ...patch }, caps(true), ["10", "030"]);
  };

  it("passes a complete rule", () => {
    assert.equal(problem({}), null);
    assert.equal(problem({ source_addresses: [" 10.0.0.0/8 ", "10.0.0.1"], protocol: "1" }), null);
    assert.equal(problem({ source_addresses: ["2001:db8::/32"] }, { type: "ipv6" }), null);
    assert.equal(problem({ target: "tableNumber", table: "200" }), null);
    assert.equal(problem({ target: "vrf", table: "", vrf: "default" }), null);
  });

  it("names what is wrong, under its field", () => {
    const cases: [Partial<LocalRouteRuleForm>, string, string][] = [
      [{ rule_number: " " }, "ruleNumberRequired", "rule_number"],
      [{ rule_number: "32766" }, "ruleNumberRange", "rule_number"],
      [{ rule_number: "010" }, "ruleNumberTaken", "rule_number"],
      [{ rule_number: "30" }, "ruleNumberTaken", "rule_number"],
      [{ source_addresses: ["10.0.0.1/8"] }, "sourceInvalid", "source_addresses"],
      [{ source_addresses: ["2001:db8::1"] }, "sourceInvalid", "source_addresses"],
      [{ source_port: "0" }, "sourcePortRange", "source_port"],
      [{ destination_addresses: ["nope"] }, "destinationInvalid", "destination_addresses"],
      [{ destination_port: "65536" }, "destinationPortRange", "destination_port"],
      [{ protocol: "256" }, "protocolRange", "protocol"],
      [{ protocol: "0" }, "protocolRange", "protocol"],
      [{ protocol: "all" }, "protocolRange", "protocol"],
      [{ fwmark: "0x1" }, "fwmarkRange", "fwmark"],
      [{ protocol: "" }, "matchRequired", "match"],
      [{ target: "", table: "" }, "targetRequired", "target"],
      [{ target: "tableNumber", table: "" }, "tableNumberRequired", "table"],
      [{ target: "tableNumber", table: "201" }, "tableNumberRange", "table"],
      [{ target: "vrf", vrf: "" }, "vrfRequired", "vrf"],
    ];
    const errors = ["en", "zh-CN"].map(
      (locale) => messageCatalog(locale, "localRoute").errors as Record<string, string>,
    );
    const ranged = rangeLabelKeys(readFileSync(`${FRONTEND}/src/components/policies/LocalRouteModal.tsx`, "utf8"));
    for (const [patch, key, field] of cases) {
      const found = problem(patch);
      assert.equal(found?.problem, key, JSON.stringify(patch));
      assert.equal(PROBLEM_FIELD[found!.problem], field);
      // Both texts name every value the check passes.
      const params = issueValues(found!);
      if (ranged.has(key)) {
        assert.deepEqual(params, ["max", "min"], key);
        continue;
      }
      for (const texts of errors) {
        assert.deepEqual(textValues(texts[key]), params, key);
      }
    }
    assert.deepEqual(new Set(cases.map(([, key]) => key)), new Set(Object.keys(PROBLEM_FIELD)));
  });

  it("does not recheck a stored value, but refuses an edit that leaves no match", () => {
    const stored = rule({ protocol: "!tcp", table: "250", source_addresses: ["10.0.0.1/8"] });
    assert.equal(problem({ fwmark: "1" }, { original: stored }), null);
    assert.equal(problem({ table: "251" }, { original: stored })?.problem, "tableNumberRange");
    assert.equal(problem({ protocol: "", source_addresses: [] }, { original: stored })?.problem, "matchRequired");
  });

  it("has a text for every problem in both catalogs, or the label of its range", () => {
    const ranged = rangeLabelKeys(readFileSync(`${FRONTEND}/src/components/policies/LocalRouteModal.tsx`, "utf8"));
    assert.equal(ranged.size, 4);
    for (const locale of ["en", "zh-CN"]) {
      const { errors } = messageCatalog(locale, "localRoute");
      assert.deepEqual([...Object.keys(errors), ...ranged].sort(), Object.keys(PROBLEM_FIELD).sort(), locale);
    }
  });
});

describe("local route form", () => {
  it("merges the text left in an add box, once whatever its spelling", () => {
    const form = { ...emptyRuleForm(), source_addresses: ["2001:db8::1"] };
    const merged = withDrafts(form, { source_addresses: " 2001:DB8::1 ", destination_addresses: " 10.0.0.1 " });
    assert.deepEqual(merged.source_addresses, ["2001:db8::1"]);
    assert.deepEqual(merged.destination_addresses, ["10.0.0.1"]);
    assert.deepEqual(withDrafts(form, NO_DRAFTS), form);
  });

  it("starts a new rule on a free number of the served range", () => {
    assert.equal(startingRuleForm([], caps(false)).rule_number, "100");
    assert.equal(startingRuleForm(["10", "32765"], caps(false)).rule_number, "1");
  });

  it("offers a VRF only where the device has one, and keeps a stored table name", () => {
    const ids = (vrf: boolean, stored: LocalRouteRule | null) => targetOptions(caps(vrf), stored).map(({ id }) => id);
    assert.deepEqual(ids(false, null), ["table-main", "number"]);
    assert.deepEqual(ids(true, null), ["table-main", "number", "vrf"]);
    assert.deepEqual(ids(true, rule({ table: "local" })), ["table-local", "table-main", "number", "vrf"]);
    assert.equal(targetOptionId(ruleFormFrom(rule({ table: "local" }))), "table-local");
    assert.equal(targetOptionId(ruleFormFrom(rule({ table: "100" }))), "number");
    assert.equal(targetOptionId(ruleFormFrom(rule({ table: null, vrf: "RED" }))), "vrf");
    assert.equal(targetOptionId(emptyRuleForm()), "");
  });

  it("searches every value the table shows", () => {
    // One line per value, so a short number cannot pass as part of an address.
    assert.deepEqual(ruleSearchText({ ...full, table: "100", vrf: "RED" }).split("\n").sort(), [
      "10", "100", "192.0.2.1", "192.0.2.128/25", "198.51.100.1", "443", "5", "80", "eth0", "red", "tcp",
    ]);
  });
});

describe("local route client", () => {
  function stub() {
    const sent: LocalRouteBatchRequest[] = [];
    const service = Object.create(localRouteService) as typeof localRouteService;
    service.batchConfigure = async (request) => {
      sent.push(request);
      return { success: true };
    };
    return { service, sent };
  }

  it("commits a save and a delete on the named rule of the family", async () => {
    const { service, sent } = stub();
    await service.saveRule("ipv6", "10", full, { ...ruleFormFrom(full), fwmark: "" });
    await service.deleteRule("ipv4", "20");
    assert.deepEqual(sent, [
      { rule_type: "ipv6", rule_number: "10", operations: [{ op: "delete_local_route6_rule_fwmark" }] },
      { rule_type: "ipv4", rule_number: "20", operations: [{ op: "delete_local_route_rule" }] },
    ]);
  });

  it("posts nothing for an untouched rule", async () => {
    // A POST would reach fetch and fail here.
    assert.deepEqual(await localRouteService.saveRule("ipv4", "10", full, ruleFormFrom(full)), { success: true });
  });
});
