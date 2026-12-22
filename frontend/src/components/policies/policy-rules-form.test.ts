import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  LocalRouteService,
  type LocalRouteBatchRequest,
  type LocalRouteRule,
} from "@/lib/api/local-route";
import type { AccessListCapabilitiesResponse, AccessListRule } from "@/lib/api/access-list";
import type { VyOSResponse } from "@/lib/types/api";
import type { PrefixListCapabilitiesResponse, PrefixListRule } from "@/lib/api/prefix-list";
import { familyLabel, sectionListType, startingRuleForm } from "./prefix-list-rule-form";
import {
  emptyLocalRouteDraft,
  localRouteDraftFrom,
  submitLocalRouteCreate,
  submitLocalRouteUpdate,
  validateLocalRoute,
} from "./local-route-form";
import { endpointParts, startingRuleForm as startingAccessRuleForm } from "./access-list-rule-form";
import { policyFamilyLabel, sectionPolicyType } from "./route-rule-form";

class RecordingLocal extends LocalRouteService {
  calls: LocalRouteBatchRequest[] = [];
  async batchConfigure(request: LocalRouteBatchRequest): Promise<VyOSResponse> {
    this.calls.push(request);
    return { success: true };
  }
}

const storedLocal: LocalRouteRule = {
  rule_number: 10,
  source: "10.0.0.0/8",
  destination: null,
  inbound_interface: "eth0",
  fwmark: null,
  protocol: null,
  source_port: null,
  destination_port: null,
  table: "main",
  vrf: null,
};

describe("local route create", () => {
  it("rejects a table route with no match", () => {
    const draft = emptyLocalRouteDraft();
    draft.table = "main";
    assert.deepEqual(validateLocalRoute(draft, "ipv4"), { key: "matchRequired" });
  });

  it("treats a blank source or destination as no match", () => {
    const draft = emptyLocalRouteDraft();
    draft.table = "main";
    draft.source = "  ";
    draft.destination = " ";
    assert.deepEqual(validateLocalRoute(draft, "ipv4"), { key: "matchRequired" });
    draft.protocol = " ";
    draft.fwmark = " ";
    draft.sourcePort = "  ";
    assert.deepEqual(validateLocalRoute(draft, "ipv4"), { key: "matchRequired" });
  });

  it("refuses numbers with trailing text", () => {
    const draft = emptyLocalRouteDraft();
    draft.table = "main";
    draft.sourcePort = "80x";
    assert.deepEqual(validateLocalRoute(draft, "ipv4"), { key: "sourcePortRange" });
    draft.sourcePort = " 80 ";
    assert.equal(validateLocalRoute(draft, "ipv4"), null);
    draft.table = "12abc";
    assert.deepEqual(validateLocalRoute(draft, "ipv4"), { key: "tableRange" });
  });

  it("takes an address or a prefix without host bits of the rule's family", () => {
    const draft = { ...emptyLocalRouteDraft(), table: "main" };
    for (const source of ["10.0.0.0/8", "192.0.2.1", " 192.0.2.1 "]) {
      assert.equal(validateLocalRoute({ ...draft, source }, "ipv4"), null, source);
    }
    for (const source of ["010.0.0.1", "10.0.0.1/8", "10.0.0.0/33", "256.0.0.1", "2001:db8::1"]) {
      assert.deepEqual(validateLocalRoute({ ...draft, source }, "ipv4"), { key: "invalidSource", values: { type: "IPV4" } }, source);
    }
    for (const destination of ["2001:db8::/32", "2001:db8::1"]) {
      assert.equal(validateLocalRoute({ ...draft, destination }, "ipv6"), null, destination);
    }
    for (const destination of ["2001:db8::1/32", "fe80::1%eth0", "::ffff:1.2.3.4", ":::", "10.0.0.1"]) {
      assert.deepEqual(
        validateLocalRoute({ ...draft, destination }, "ipv6"),
        { key: "invalidDestination", values: { type: "IPV6" } },
        destination,
      );
    }
  });

  it("maps __none__ to an omitted interface", async () => {
    const service = new RecordingLocal();
    const draft = emptyLocalRouteDraft();
    draft.ruleNumber = 10;
    draft.source = "10.0.0.0/8";
    draft.table = "main";
    draft.inboundInterface = "__none__";
    await submitLocalRouteCreate(draft, "ipv4", service);
    assert.equal(service.calls.length, 1);
    assert.deepEqual(service.calls[0].operations, [
      { op: "set_local_route_rule" },
      { op: "set_local_route_rule_source", value: "10.0.0.0/8" },
      { op: "set_local_route_rule_set_table", value: "main" },
    ]);
  });
});

describe("local route update", () => {
  it("sends nothing when the operator changed nothing", async () => {
    const service = new RecordingLocal();
    const result = await submitLocalRouteUpdate(
      storedLocal,
      localRouteDraftFrom(storedLocal),
      "ipv4",
      service,
    );
    assert.equal(result, null);
    assert.equal(service.calls.length, 0);
  });

  it("deletes a cleared source", async () => {
    const service = new RecordingLocal();
    const draft = localRouteDraftFrom(storedLocal);
    draft.source = "";
    await submitLocalRouteUpdate(storedLocal, draft, "ipv4", service);
    assert.ok(service.calls[0].operations.some((op) => op.op === "delete_local_route_rule_source"));
  });
});

describe("prefix-list form helpers", () => {
  const caps = {
    values: { rule_actions: ["permit", "deny"] },
    ranges: {
      rule: { min: 1, max: 65535 },
      prefix_length_ipv4: { min: 0, max: 32 },
      prefix_length_ipv6: { min: 0, max: 128 },
    },
  } as PrefixListCapabilitiesResponse;
  const rule = (n: number): PrefixListRule => ({
    rule_number: n, action: "permit", description: null, prefix: "10.0.0.0/8", ge: null, le: null,
  });

  it("a ?section= query names a list type, or nothing", () => {
    assert.equal(sectionListType("ipv6"), "ipv6");
    assert.equal(sectionListType("ipv4"), "ipv4");
    assert.equal(sectionListType(null), null);
    assert.equal(sectionListType("route"), null);
    assert.equal(sectionPolicyType("route6"), "route6");
    assert.equal(sectionPolicyType("route"), "route");
    assert.equal(sectionPolicyType("ipv6"), null);
    assert.equal(sectionPolicyType(null), null);
    assert.equal(policyFamilyLabel("route"), "IPv4");
    assert.equal(policyFamilyLabel("route6"), "IPv6");
  });

  it("family label", () => {
    assert.equal(familyLabel("ipv4"), "IPv4");
    assert.equal(familyLabel("ipv6"), "IPv6");
  });

  it("a new rule starts with a free number of the served range and the first served action", () => {
    assert.equal(startingRuleForm([], caps).rule_number, "100");
    assert.equal(startingRuleForm([rule(10), rule(20)], caps).rule_number, "21");
    assert.equal(startingRuleForm([rule(65535)], caps).rule_number, "1");
    assert.equal(startingRuleForm([], caps).action, "permit");
    assert.equal(startingRuleForm([], { ...caps, values: { rule_actions: [] } }).action, "");
  });
});

describe("access-list form helpers", () => {
  const caps = {
    values: { rule_actions: ["permit", "deny"] },
    ranges: { rule: { min: 1, max: 65535 }, ipv4_list: { min: 0, max: 4294967295 } },
  } as AccessListCapabilitiesResponse;
  const rule = (over: Partial<AccessListRule> = {}): AccessListRule => ({
    rule_number: 10,
    action: "permit",
    description: null,
    source_any: false,
    source_host: null,
    source_network: null,
    source_inverse_mask: null,
    source_exact_match: false,
    destination_any: false,
    destination_host: null,
    destination_network: null,
    destination_inverse_mask: null,
    ...over,
  });

  it("a new rule starts with a free number of the served range and the first served action", () => {
    assert.equal(startingAccessRuleForm([], caps).rule_number, "100");
    assert.equal(startingAccessRuleForm([rule({ rule_number: 10 }), rule({ rule_number: 20 })], caps).rule_number, "21");
    assert.equal(startingAccessRuleForm([rule({ rule_number: 65535 })], caps).rule_number, "1");
    assert.equal(startingAccessRuleForm([], caps).action, "permit");
  });

  it("shows every endpoint leaf the device holds", () => {
    assert.deepEqual(endpointParts(rule({ source_any: true, source_network: "10.0.0.0", source_inverse_mask: "0.0.0.255" }), "source"), [
      { key: "any" },
      { key: "networkMask", address: "10.0.0.0", mask: "0.0.0.255" },
    ]);
    assert.deepEqual(endpointParts(rule({ source_network: "2001:db8::/32", source_exact_match: true }), "source"), [
      { key: "network", address: "2001:db8::/32" },
      { key: "exactMatch" },
    ]);
    assert.deepEqual(endpointParts(rule({ destination_host: "10.0.0.1" }), "destination"), [
      { key: "host", address: "10.0.0.1" },
    ]);
    assert.deepEqual(endpointParts(rule(), "destination"), []);
  });
});
