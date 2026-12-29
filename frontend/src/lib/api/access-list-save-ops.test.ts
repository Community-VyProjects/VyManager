import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  accessListProblem,
  accessListRuleProblem,
  emptyRuleForm,
  isExtendedList,
  listCreateOps,
  listDeleteOps,
  listUpdateOps,
  normalizeListForm,
  normalizeRuleForm,
  ruleDeleteOps,
  ruleFormFrom,
  ruleSaveOps,
  type AccessListRuleForm,
} from "./access-list-save-ops";
import {
  accessListService,
  type AccessList,
  type AccessListBatchRequest,
  type AccessListCapabilitiesResponse,
  type AccessListRule,
} from "./access-list";
import { apiClient } from "./client";
import { isDescriptionProblem } from "../validators/description";

const CAPS: AccessListCapabilitiesResponse = {
  version: "1.5",
  features: { ipv4_access_lists: { supported: true }, ipv6_access_lists: { supported: true } },
  values: { rule_actions: ["permit", "deny"] },
  ranges: { rule: { min: 1, max: 65535 }, ipv4_list: { min: 0, max: 4294967295 } },
  extended_ranges: [
    { min: 100, max: 199 },
    { min: 2000, max: 2699 },
  ],
  description_max_length: 255,
};

function rule(over: Partial<AccessListRule> = {}): AccessListRule {
  return {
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
  };
}

const V4 = rule({ description: "corp", source_host: "10.0.0.1", destination_any: true });
const V6 = rule({ source_network: "2001:db8::/32", source_exact_match: true });
const LIST: AccessList = { number: "1", list_type: "ipv4", description: "corp lists", rules: [V4] };

function form(over: Partial<AccessListRuleForm> = {}): AccessListRuleForm {
  return { ...emptyRuleForm("20", "permit"), ...over };
}

const ops = (list: { op: string }[]) => list.map((o) => o.op);

// ----------------------------------------------------------------------------
// Emits
// ----------------------------------------------------------------------------

describe("list ops", () => {
  it("create sends the list and a set description", () => {
    assert.deepEqual(listCreateOps({ name: " 100 ", description: " d " }), [
      { op: "create_access_list" },
      { op: "set_access_list_description", value: "d" },
    ]);
    assert.deepEqual(listCreateOps({ name: "ACL6", description: "" }), [{ op: "create_access_list" }]);
  });

  it("an unchanged edit sends nothing", () => {
    assert.deepEqual(listUpdateOps(LIST, { name: "1", description: "corp lists " }), []);
  });

  it("a changed description is one set; a cleared one is its leaf delete", () => {
    assert.deepEqual(listUpdateOps(LIST, { name: "1", description: "new" }), [
      { op: "set_access_list_description", value: "new" },
    ]);
    assert.deepEqual(listUpdateOps(LIST, { name: "1", description: "  " }), [{ op: "delete_access_list_description" }]);
  });

  it("delete is the list delete; rule delete is the rule delete", () => {
    assert.deepEqual(listDeleteOps(), [{ op: "delete_access_list" }]);
    assert.deepEqual(ruleDeleteOps(), [{ op: "delete_rule" }]);
  });
});

describe("ipv4 rule ops", () => {
  it("create sends every chosen leaf after the rule node, trimmed", () => {
    const f = form({
      description: " web ",
      source: "network",
      source_network: " 10.0.0.0 ",
      source_inverse_mask: "0.0.0.255 ",
      destination: "host",
      destination_host: " 192.0.2.1",
    });
    assert.deepEqual(ruleSaveOps("ipv4", null, f), [
      { op: "create_rule" },
      { op: "set_rule_action", value: "permit" },
      { op: "set_rule_description", value: "web" },
      { op: "set_rule_source_network", value: "10.0.0.0" },
      { op: "set_rule_source_inverse_mask", value: "0.0.0.255" },
      { op: "set_rule_destination_host", value: "192.0.2.1" },
    ]);
  });

  it("create sends only the chosen leaves: hidden text of other choices is dropped", () => {
    const f = form({ source: "any", source_host: "10.0.0.1", destination: "none", destination_host: "10.0.0.2" });
    assert.deepEqual(ruleSaveOps("ipv4", null, f), [
      { op: "create_rule" },
      { op: "set_rule_action", value: "permit" },
      { op: "set_rule_source_any" },
    ]);
  });

  it("an unchanged edit sends nothing, even padded", () => {
    const f = ruleFormFrom(V4);
    assert.deepEqual(ruleSaveOps("ipv4", V4, f), []);
    assert.deepEqual(ruleSaveOps("ipv4", V4, { ...f, source_host: ` ${f.source_host} `, description: "corp " }), []);
  });

  it("an edit never deletes and recreates the rule; action is replaced with a set", () => {
    assert.deepEqual(ruleSaveOps("ipv4", V4, { ...ruleFormFrom(V4), action: "deny", source_host: "10.0.0.9" }), [
      { op: "set_rule_action", value: "deny" },
      { op: "set_rule_source_host", value: "10.0.0.9" },
    ]);
  });

  it("a cleared description is its leaf delete", () => {
    assert.deepEqual(ruleSaveOps("ipv4", V4, { ...ruleFormFrom(V4), description: " " }), [
      { op: "delete_rule_description" },
    ]);
  });

  it("a source switch sets the new leaf and deletes the old in one batch", () => {
    assert.deepEqual(ops(ruleSaveOps("ipv4", V4, { ...ruleFormFrom(V4), source: "any" })), [
      "set_rule_source_any",
      "delete_rule_source_host",
    ]);
    assert.deepEqual(
      ruleSaveOps("ipv4", V4, { ...ruleFormFrom(V4), source: "network", source_network: "10.0.0.0", source_inverse_mask: "0.0.0.255" }),
      [
        { op: "delete_rule_source_host" },
        { op: "set_rule_source_network", value: "10.0.0.0" },
        { op: "set_rule_source_inverse_mask", value: "0.0.0.255" },
      ],
    );
    const net = rule({ source_network: "10.0.0.0", source_inverse_mask: "0.0.0.255", destination_any: true });
    assert.deepEqual(ops(ruleSaveOps("ipv4", net, { ...ruleFormFrom(net), source: "host", source_host: "10.0.0.1" })), [
      "set_rule_source_host",
      "delete_rule_source_network",
      "delete_rule_source_inverse_mask",
    ]);
  });

  it("a rule holding any beside a network or host: an unswitched choice keeps the hidden leaves", () => {
    const both = rule({ source_any: true, source_network: "10.0.0.0", source_inverse_mask: "0.0.0.255" });
    const f = ruleFormFrom(both);
    assert.equal(f.source, "any");
    assert.deepEqual(ruleSaveOps("ipv4", both, f), []);
    assert.deepEqual(ruleSaveOps("ipv4", both, { ...f, description: "x" }), [{ op: "set_rule_description", value: "x" }]);
    const anyHost = rule({ source_any: true, source_host: "10.0.0.1" });
    assert.deepEqual(ruleSaveOps("ipv4", anyHost, ruleFormFrom(anyHost)), []);
    const hostNet = rule({ source_host: "10.0.0.1", source_network: "10.0.0.0", source_inverse_mask: "0.0.0.255" });
    assert.deepEqual(ruleSaveOps("ipv4", hostNet, ruleFormFrom(hostNet)), []);
    // Switching the choice deletes every other leaf the endpoint held.
    assert.deepEqual(ops(ruleSaveOps("ipv4", both, { ...f, source: "host", source_host: "10.0.0.9" })), [
      "delete_rule_source_any",
      "set_rule_source_host",
      "delete_rule_source_network",
      "delete_rule_source_inverse_mask",
    ]);
  });

  it("a destination holding any beside a host: an unrelated edit keeps the host", () => {
    const both = rule({ destination_any: true, destination_host: "192.0.2.1" });
    assert.deepEqual(ruleSaveOps("ipv4", both, { ...ruleFormFrom(both), description: "d" }), [
      { op: "set_rule_description", value: "d" },
    ]);
    assert.deepEqual(ops(ruleSaveOps("ipv4", both, { ...ruleFormFrom(both), destination: "network", destination_network: "192.0.2.0", destination_inverse_mask: "0.0.0.255" })), [
      "delete_rule_destination_any",
      "delete_rule_destination_host",
      "set_rule_destination_network",
      "set_rule_destination_inverse_mask",
    ]);
  });

  it("a changed inverse mask is one set", () => {
    const net = rule({ source_network: "10.0.0.0", source_inverse_mask: "0.0.0.255" });
    assert.deepEqual(ruleSaveOps("ipv4", net, { ...ruleFormFrom(net), source_inverse_mask: "0.0.255.255" }), [
      { op: "set_rule_source_inverse_mask", value: "0.0.255.255" },
    ]);
  });

  it("destination: every choice to every other", () => {
    const anyDst = V4;
    const hostDst = rule({ source_any: true, destination_host: "10.0.0.2" });
    const netDst = rule({ source_any: true, destination_network: "10.1.0.0", destination_inverse_mask: "0.0.255.255" });
    const noDst = rule({ source_any: true });
    const to = (r: AccessListRule, over: Partial<AccessListRuleForm>) => ops(ruleSaveOps("ipv4", r, { ...ruleFormFrom(r), ...over }));

    assert.deepEqual(to(anyDst, { destination: "host", destination_host: "10.0.0.2" }), [
      "delete_rule_destination_any",
      "set_rule_destination_host",
    ]);
    assert.deepEqual(to(anyDst, { destination: "network", destination_network: "10.1.0.0", destination_inverse_mask: "0.0.255.255" }), [
      "delete_rule_destination_any",
      "set_rule_destination_network",
      "set_rule_destination_inverse_mask",
    ]);
    assert.deepEqual(to(hostDst, { destination: "any" }), ["set_rule_destination_any", "delete_rule_destination_host"]);
    assert.deepEqual(to(netDst, { destination: "host", destination_host: "10.0.0.3" }), [
      "set_rule_destination_host",
      "delete_rule_destination_network",
      "delete_rule_destination_inverse_mask",
    ]);
    assert.deepEqual(to(netDst, { destination_inverse_mask: "0.0.0.255" }), ["set_rule_destination_inverse_mask"]);
    for (const r of [anyDst, hostDst, netDst]) {
      assert.deepEqual(to(r, { destination: "none" }), ["delete_rule_destination"], JSON.stringify(r));
    }
    assert.deepEqual(to(noDst, { destination: "any" }), ["set_rule_destination_any"]);
    assert.deepEqual(to(noDst, { destination: "none" }), []);
    assert.equal(ruleFormFrom(noDst).destination, "none");
  });
});

describe("ipv6 rule ops", () => {
  it("create offers only the IPv6 leaves: never host, inverse-mask or destination (#1079)", () => {
    const f = form({
      source: "network",
      source_network: "2001:db8::/32",
      source_exact_match: true,
      source_host: "10.0.0.1",
      source_inverse_mask: "0.0.0.255",
      destination: "host",
      destination_host: "10.0.0.2",
    });
    assert.deepEqual(ruleSaveOps("ipv6", null, f), [
      { op: "create_rule" },
      { op: "set_rule_action", value: "permit" },
      { op: "set_rule_source_network", value: "2001:db8::/32" },
      { op: "set_rule_source_exact_match" },
    ]);
    assert.deepEqual(ops(ruleSaveOps("ipv6", null, form({ source: "host", source_host: "10.0.0.1" }))), [
      "create_rule",
      "set_rule_action",
    ]);
  });

  it("exact-match goes only with a network: leaving network deletes it", () => {
    assert.deepEqual(ops(ruleSaveOps("ipv6", null, form({ source: "any", source_exact_match: true }))), [
      "create_rule",
      "set_rule_action",
      "set_rule_source_any",
    ]);
    assert.deepEqual(ops(ruleSaveOps("ipv6", V6, { ...ruleFormFrom(V6), source: "any" })), [
      "set_rule_source_any",
      "delete_rule_source_network",
      "delete_rule_source_exact_match",
    ]);
    assert.deepEqual(ops(ruleSaveOps("ipv6", V6, { ...ruleFormFrom(V6), source_exact_match: false })), [
      "delete_rule_source_exact_match",
    ]);
  });

  it("any to network sets the network and deletes any", () => {
    const anyRule = rule({ source_any: true });
    assert.deepEqual(
      ruleSaveOps("ipv6", anyRule, { ...ruleFormFrom(anyRule), source: "network", source_network: "2001:db8::/48" }),
      [{ op: "delete_rule_source_any" }, { op: "set_rule_source_network", value: "2001:db8::/48" }],
    );
  });

  it("an unchanged edit sends nothing; IPv6 text is compared on its canonical (expanded, lowercased) key", () => {
    assert.deepEqual(ruleSaveOps("ipv6", V6, ruleFormFrom(V6)), []);
    assert.deepEqual(ruleSaveOps("ipv6", V6, { ...ruleFormFrom(V6), source_network: "2001:DB8:0::/32 " }), []);
    assert.deepEqual(ruleSaveOps("ipv6", V6, { ...ruleFormFrom(V6), source_network: "2001:db9::/32" }), [
      { op: "set_rule_source_network", value: "2001:db9::/32" },
    ]);
  });

  it("any beside a network (and exact-match): an unswitched choice keeps them; switching to network keeps the network", () => {
    const both = rule({ source_any: true, source_network: "2001:db8::/32", source_exact_match: true });
    assert.deepEqual(ruleSaveOps("ipv6", both, ruleFormFrom(both)), []);
    assert.deepEqual(ruleSaveOps("ipv6", both, { ...ruleFormFrom(both), source: "network" }), [{ op: "delete_rule_source_any" }]);
    assert.deepEqual(
      ruleSaveOps("ipv6", both, { ...ruleFormFrom(both), source: "network", source_exact_match: false }),
      [{ op: "delete_rule_source_any" }, { op: "delete_rule_source_exact_match" }],
    );
  });

  it("the normalizer forces IPv6 forms onto IPv6 leaves", () => {
    const n = normalizeRuleForm("ipv6", form({ destination: "host", destination_host: "1.1.1.1", source_inverse_mask: "x" }));
    assert.equal(n.destination, "none");
    assert.equal(n.destination_host, "");
    assert.equal(n.source_inverse_mask, "");
  });
});

// ----------------------------------------------------------------------------
// Save checks
// ----------------------------------------------------------------------------

describe("rule save checks", () => {
  const check = (
    f: AccessListRuleForm,
    listType: "ipv4" | "ipv6" = "ipv4",
    extended = false,
    original: AccessListRule | null = null,
  ) => accessListRuleProblem(listType, extended, original, f, CAPS, [V4]);

  it("accepts a valid rule of each family", () => {
    assert.equal(check(form()), null);
    assert.equal(check(form({ destination: "none" })), null);
    assert.equal(check(form({ source: "network", source_network: "2001:db8::/32", source_exact_match: true }), "ipv6"), null);
  });

  it("rule number: required, strict digits, served range, free", () => {
    assert.deepEqual(check(form({ rule_number: "" })), { problem: "ruleNumberRequired", params: {} });
    for (const n of ["0", "65536", "1.5", "+5", "1e2", "\u0663", "-1"]) {
      assert.deepEqual(check(form({ rule_number: n })), { problem: "ruleNumberRange", params: { value: n, min: 1, max: 65535 } }, n);
    }
    assert.deepEqual(check(form({ rule_number: "10" })), { problem: "ruleNumberTaken", params: { rule: 10 } });
    assert.equal(check(form({ rule_number: "65535" })), null);
  });

  it("rule number range is the served one", () => {
    const caps = { ...CAPS, ranges: { ...CAPS.ranges, rule: { min: 5, max: 9 } } };
    assert.deepEqual(accessListRuleProblem("ipv4", false, null, form({ rule_number: "10" }), caps, []), {
      problem: "ruleNumberRange",
      params: { value: "10", min: 5, max: 9 },
    });
    assert.equal(accessListRuleProblem("ipv4", false, null, form({ rule_number: "9" }), caps, []), null);
  });

  it("edit does not recheck the locked rule number", () => {
    assert.equal(check(ruleFormFrom(V4), "ipv4", false, V4), null);
  });

  it("action is required and from the served list", () => {
    assert.deepEqual(check(form({ action: "" })), { problem: "actionRequired", params: {} });
    assert.deepEqual(check(form({ action: "accept" })), { problem: "actionInvalid", params: { value: "accept" } });
  });

  it("description is one line within the served bytes, without a quote", () => {
    assert.deepEqual(check(form({ description: "x".repeat(256) })), { problem: "descriptionTooLong", params: { max: 255 } });
    assert.equal(check(form({ description: "x".repeat(255) })), null);
    assert.deepEqual(check(form({ description: "中".repeat(86) })), { problem: "descriptionTooLong", params: { max: 255 } });
    assert.equal(check(form({ description: "中".repeat(85) })), null);
    assert.deepEqual(check(form({ description: "a\nb" })), { problem: "descriptionMultiline", params: {} });
    assert.deepEqual(check(form({ description: "it's" })), { problem: "descriptionQuote", params: { character: "'" } });
    assert.deepEqual(check(form({ description: 'a "b"' })), { problem: "descriptionQuote", params: { character: '"' } });
    // An edit checks it too.
    assert.deepEqual(check({ ...ruleFormFrom(V4), description: "it's" }, "ipv4", false, V4), { problem: "descriptionQuote", params: { character: "'" } });
  });

  it("source is required and from the family's choices", () => {
    assert.deepEqual(check(form({ source: "" })), { problem: "sourceRequired", params: {} });
    assert.deepEqual(check(form({ source: "host", source_host: "10.0.0.1" }), "ipv6"), { problem: "sourceRequired", params: {} });
  });

  it("IPv4 host, network and inverse-mask are strict IPv4 addresses (no CIDR, no leading zeros)", () => {
    // A blank part is asked for by name.
    assert.deepEqual(check(form({ source: "host", source_host: " " })), { problem: "sourceHostRequired", params: {} });
    assert.deepEqual(check(form({ source: "network", source_network: "" })), { problem: "sourceNetworkRequired", params: {} });
    assert.deepEqual(check(form({ source: "network", source_network: "10.0.0.0", source_inverse_mask: "" })), { problem: "sourceInverseMaskRequired", params: {} });
    assert.deepEqual(check(form({ destination: "host", destination_host: "" })), { problem: "destinationHostRequired", params: {} });
    assert.deepEqual(check(form({ destination: "network", destination_network: "" })), { problem: "destinationNetworkRequired", params: {} });
    assert.deepEqual(
      check(form({ destination: "network", destination_network: "10.0.0.0", destination_inverse_mask: "" })),
      { problem: "destinationInverseMaskRequired", params: {} },
    );
    assert.deepEqual(check(form({ source: "network", source_network: "" }), "ipv6"), { problem: "sourceNetworkRequired", params: {} });
    for (const bad of ["10.0.0", "010.0.0.1", "10.0.0.256", "10.0.0.0/24"]) {
      assert.deepEqual(check(form({ source: "host", source_host: bad })), { problem: "sourceHostInvalid", params: { value: bad } }, bad);
      assert.deepEqual(
        check(form({ source: "network", source_network: bad, source_inverse_mask: "0.0.0.255" })),
        { problem: "sourceNetworkInvalid", params: { value: bad } },
        bad,
      );
      assert.deepEqual(
        check(form({ source: "network", source_network: "10.0.0.0", source_inverse_mask: bad })),
        { problem: "sourceInverseMaskInvalid", params: { value: bad } },
        bad,
      );
      assert.deepEqual(check(form({ destination: "host", destination_host: bad })), { problem: "destinationHostInvalid", params: { value: bad } }, bad);
      assert.deepEqual(
        check(form({ destination: "network", destination_network: bad, destination_inverse_mask: "0.0.0.255" })),
        { problem: "destinationNetworkInvalid", params: { value: bad } },
        bad,
      );
      assert.deepEqual(
        check(form({ destination: "network", destination_network: "10.0.0.0", destination_inverse_mask: bad })),
        { problem: "destinationInverseMaskInvalid", params: { value: bad } },
        bad,
      );
    }
  });

  it("IPv6 network: no host bits, zone index, dotted tail or leading-zero length", () => {
    for (const bad of ["2001:db8::1/32", "fe80::%eth0/64", "2001:db8::/129", "::ffff:10.0.0.0/104", "2001:db8::/032", "10.0.0.0/8", "2001:db8::"]) {
      assert.deepEqual(
        check(form({ source: "network", source_network: bad }), "ipv6"),
        { problem: "sourceNetworkInvalidIpv6", params: { value: bad } },
        bad,
      );
    }
    assert.equal(check(form({ source: "network", source_network: "::ffff:a00:0/104" }), "ipv6"), null);
  });

  it("an extended list requires a destination; a standard one does not", () => {
    assert.deepEqual(check(form({ destination: "none" }), "ipv4", true), { problem: "destinationRequired", params: {} });
    assert.equal(check(form({ destination: "none" }), "ipv4", false), null);
    assert.equal(check(form({ destination: "any" }), "ipv4", true), null);
  });

  it("extended lists come from the served ranges", () => {
    for (const n of ["100", "199", "2000", "2699"]) assert.equal(isExtendedList(CAPS, "ipv4", n), true, n);
    for (const n of ["0", "99", "200", "1999", "2700", "abc"]) assert.equal(isExtendedList(CAPS, "ipv4", n), false, n);
    assert.equal(isExtendedList({ ...CAPS, extended_ranges: [] }, "ipv4", "150"), false);
    assert.equal(isExtendedList(CAPS, "ipv6", "150"), false);
    assert.equal(isExtendedList({ ...CAPS, extended_ranges: [{ min: 5, max: 6 }] }, "ipv4", "5"), true);
  });
});

describe("whole-number list and rule numbers (#2208)", () => {
  const listCheck = (name: string, existing: string[] = []) => accessListProblem("ipv4", { name, description: "" }, existing, CAPS);
  const ruleCheck = (rule_number: string) => accessListRuleProblem("ipv4", false, null, form({ rule_number }), CAPS, [V4]);

  it("a new IPv4 list number loses its leading zeros in the normalizer; an IPv6 name never does", () => {
    assert.deepEqual(normalizeListForm({ name: " 0100 ", description: " d " }, "ipv4"), { name: "100", description: "d" });
    assert.equal(normalizeListForm({ name: "000", description: "" }, "ipv4").name, "0");
    assert.equal(normalizeListForm({ name: "0100", description: "" }, "ipv6").name, "0100");
    assert.equal(normalizeListForm({ name: " 1e2 ", description: "" }, "ipv4").name, "1e2");
  });

  it("the list check and the normalizer read one text: padded in range passes, padded out of range is refused", () => {
    assert.equal(listCheck("00000000005"), null);
    assert.equal(normalizeListForm({ name: "00000000005", description: "" }, "ipv4").name, "5");
    assert.equal(listCheck("04294967295"), null);
    assert.deepEqual(listCheck("04294967296"), { problem: "numberInvalid", params: { name: "4294967296", min: 0, max: 4294967295 } });
  });

  it("a number that pads a configured one is taken, on either side; an IPv6 name is compared as typed", () => {
    assert.deepEqual(listCheck("0100", ["100"]), { problem: "nameTaken", params: { name: "100" } });
    assert.deepEqual(listCheck("100", ["0100"]), { problem: "nameTaken", params: { name: "100" } });
    assert.deepEqual(listCheck("00000000100", ["100"]), { problem: "nameTaken", params: { name: "100" } });
    assert.equal(accessListProblem("ipv6", { name: "01", description: "" }, ["1"], CAPS), null);
  });

  it("an edit of a loaded list addresses it by its stored number", async () => {
    const stored: AccessList = { number: "0100", list_type: "ipv4", description: "d", rules: [] };
    assert.deepEqual(listUpdateOps(stored, { name: "100", description: "d" }), []);
    const stub = stubPost({ success: true });
    try {
      await accessListService.updateAccessList(stored, { name: "100", description: "new" });
      assert.deepEqual(stub.calls[0][1], {
        list_type: "ipv4",
        name: "0100",
        operations: [{ op: "set_access_list_description", value: "new" }],
      });
    } finally {
      stub.restore();
    }
  });

  it("a padded list number is extended like the number it is", () => {
    for (const n of ["0100", " 0199 ", "00000002000"]) assert.equal(isExtendedList(CAPS, "ipv4", n), true, n);
    for (const n of ["099", "0200", "00000000099"]) assert.equal(isExtendedList(CAPS, "ipv4", n), false, n);
    assert.equal(isExtendedList(CAPS, "ipv6", "0100"), false);
  });

  it("a new rule number loses its leading zeros; the check reads that text", () => {
    assert.equal(normalizeRuleForm("ipv4", form({ rule_number: " 020 " })).rule_number, "20");
    assert.equal(normalizeRuleForm("ipv6", form({ rule_number: "00000000005" })).rule_number, "5");
    assert.equal(ruleCheck("00000000005"), null);
    assert.equal(ruleCheck("065535"), null);
    assert.deepEqual(ruleCheck("065536"), { problem: "ruleNumberRange", params: { value: "65536", min: 1, max: 65535 } });
    assert.deepEqual(ruleCheck("000"), { problem: "ruleNumberRange", params: { value: "0", min: 1, max: 65535 } });
    assert.deepEqual(ruleCheck("010"), { problem: "ruleNumberTaken", params: { rule: 10 } });
    assert.deepEqual(ruleCheck("00000000010"), { problem: "ruleNumberTaken", params: { rule: 10 } });
  });

  it("an address with a leading zero is text: sent as typed, refused by its own check", () => {
    const f = form({ source: "host", source_host: "010.0.0.1" });
    assert.deepEqual(ruleSaveOps("ipv4", null, f).at(-2), { op: "set_rule_source_host", value: "010.0.0.1" });
    assert.deepEqual(accessListRuleProblem("ipv4", false, null, f, CAPS, []), { problem: "sourceHostInvalid", params: { value: "010.0.0.1" } });
  });
});

describe("list save checks", () => {
  it("IPv4 number: ASCII digits within the served u32 range", () => {
    assert.deepEqual(accessListProblem("ipv4", { name: " ", description: "" }, [], CAPS), { problem: "nameRequired", params: {} });
    for (const name of ["ACL", "1.5", "-1", "4294967296", "\u0661", "1 2", "12345678901"]) {
      assert.deepEqual(
        accessListProblem("ipv4", { name, description: "" }, [], CAPS),
        { problem: "numberInvalid", params: { name, min: 0, max: 4294967295 } },
        name,
      );
    }
    for (const name of ["0", "1", "99", "300", "1999", "2699", "4294967295"]) {
      assert.equal(accessListProblem("ipv4", { name, description: "" }, [], CAPS), null, name);
    }
  });

  it("a configured list number or name is taken", () => {
    assert.deepEqual(accessListProblem("ipv4", { name: " 1 ", description: "" }, ["1"], CAPS), { problem: "nameTaken", params: { name: "1" } });
    // The number is read as a whole number: the problem names the list as it would be sent.
    assert.deepEqual(accessListProblem("ipv4", { name: "01", description: "" }, ["1"], CAPS), { problem: "nameTaken", params: { name: "1" } });
    assert.deepEqual(accessListProblem("ipv6", { name: "ACL6", description: "" }, ["ACL6"], CAPS), { problem: "nameTaken", params: { name: "ACL6" } });
    assert.equal(accessListProblem("ipv6", { name: "acl6", description: "" }, ["ACL6"], CAPS), null);
  });

  it("IPv6 name: free text without whitespace or a quote", () => {
    assert.deepEqual(accessListProblem("ipv6", { name: "MY ACL", description: "" }, [], CAPS), { problem: "nameInvalid", params: { name: "MY ACL" } });
    assert.deepEqual(accessListProblem("ipv6", { name: "MY\u0001ACL", description: "" }, [], CAPS), { problem: "nameInvalid", params: { name: "MY\u0001ACL" } });
    assert.deepEqual(accessListProblem("ipv6", { name: "it's", description: "" }, [], CAPS), { problem: "nameQuote", params: { name: "it's", character: "'" } });
    assert.deepEqual(accessListProblem("ipv6", { name: 'a"b', description: "" }, [], CAPS), { problem: "nameQuote", params: { name: 'a"b', character: '"' } });
    assert.deepEqual(accessListProblem("ipv6", { name: "", description: "" }, [], CAPS), { problem: "nameRequired", params: {} });
    for (const name of ["ACL.6", "a:b", "访问", "x_y-z"]) {
      assert.equal(accessListProblem("ipv6", { name, description: "" }, [], CAPS), null, name);
    }
  });

  it("edit skips the name and checks the description", () => {
    assert.equal(accessListProblem("ipv4", { name: "1", description: "d" }, null, CAPS), null);
    assert.deepEqual(accessListProblem("ipv4", { name: "1", description: "x".repeat(256) }, null, CAPS), {
      problem: "descriptionTooLong",
      params: { max: 255 },
    });
    assert.equal(accessListProblem("ipv4", { name: "1", description: "x".repeat(255) }, null, CAPS), null);
    assert.deepEqual(accessListProblem("ipv6", { name: "A", description: "中".repeat(86) }, [], CAPS), { problem: "descriptionTooLong", params: { max: 255 } });
    assert.equal(accessListProblem("ipv6", { name: "A", description: "中".repeat(85) }, [], CAPS), null);
    for (const quote of ["'", '"']) {
      assert.deepEqual(accessListProblem("ipv4", { name: "1", description: `a${quote}b` }, null, CAPS), {
        problem: "descriptionQuote",
        params: { character: quote },
      });
    }
  });
});

// ----------------------------------------------------------------------------
// Client
// ----------------------------------------------------------------------------

type Post = (path: string, body?: unknown) => Promise<unknown>;

function stubPost(result: unknown): { calls: [string, unknown][]; restore: () => void } {
  const calls: [string, unknown][] = [];
  const client = apiClient as unknown as { post: Post };
  const original = client.post;
  client.post = async (path: string, body?: unknown) => {
    calls.push([path, body]);
    return result;
  };
  return { calls, restore: () => (client.post = original) };
}

describe("client", () => {
  it("only posts the batch: no config refresh after a commit (#1600)", async () => {
    const stub = stubPost({ success: true });
    try {
      await accessListService.saveRule("ipv6", "ACL6", 5, null, form({ source: "network", source_network: "2001:db8::/32" }));
      assert.equal(stub.calls.length, 1);
      const [path, body] = stub.calls[0];
      assert.equal(path, "/vyos/access-list/batch");
      assert.equal((body as AccessListBatchRequest).rule_number, 5);
      assert.equal((body as AccessListBatchRequest).list_type, "ipv6");
      assert.equal((body as AccessListBatchRequest).name, "ACL6");
    } finally {
      stub.restore();
    }
  });

  it("an unchanged edit makes no request", async () => {
    const stub = stubPost({ success: true });
    try {
      const result = await accessListService.saveRule("ipv4", "1", 10, V4, ruleFormFrom(V4));
      assert.deepEqual(result, { success: true });
      assert.equal(stub.calls.length, 0);
    } finally {
      stub.restore();
    }
  });

  it("a failed commit throws the device error", async () => {
    const stub = stubPost({ success: false, error: "access-list 1 still in use" });
    try {
      await assert.rejects(accessListService.deleteAccessList(LIST.list_type, LIST.number), { message: "access-list 1 still in use" });
      assert.deepEqual(stub.calls[0][1], { list_type: "ipv4", name: "1", operations: [{ op: "delete_access_list" }] });
    } finally {
      stub.restore();
    }
  });

  it("a failed commit with no error throws an empty message", async () => {
    const stub = stubPost({ success: false });
    try {
      await assert.rejects(accessListService.deleteRule("ipv4", "1", 10), { message: "" });
      assert.deepEqual(stub.calls[0][1], { list_type: "ipv4", name: "1", rule_number: 10, operations: [{ op: "delete_rule" }] });
    } finally {
      stub.restore();
    }
  });

  it("a failed reorder throws the device error, and sends every rule number", async () => {
    const stub = stubPost({ success: false, error: "Commit failed" });
    try {
      await assert.rejects(accessListService.reorderRules("ipv4", "1", [20, 10]), { message: "Commit failed" });
      assert.deepEqual(stub.calls, [["/vyos/access-list/reorder", { list_type: "ipv4", name: "1", rule_numbers: [20, 10] }]]);
    } finally {
      stub.restore();
    }
  });

  it("list create and update post the trimmed name and the diff, with no rule number", async () => {
    const stub = stubPost({ success: true });
    try {
      await accessListService.createAccessList("ipv4", { name: " 100 ", description: "" });
      await accessListService.updateAccessList(LIST, { name: "1", description: "" });
      // A new IPv4 list is created under its number; an IPv6 list is a name and keeps its zeros.
      await accessListService.createAccessList("ipv4", { name: " 0100 ", description: "" });
      await accessListService.createAccessList("ipv6", { name: " 0100 ", description: "" });
      assert.deepEqual(stub.calls.map(([, body]) => body), [
        { list_type: "ipv4", name: "100", operations: [{ op: "create_access_list" }] },
        { list_type: "ipv4", name: "1", operations: [{ op: "delete_access_list_description" }] },
        { list_type: "ipv4", name: "100", operations: [{ op: "create_access_list" }] },
        { list_type: "ipv6", name: "0100", operations: [{ op: "create_access_list" }] },
      ]);
    } finally {
      stub.restore();
    }
  });

  it("a padded edit through the service emits the exact ops", async () => {
    const stub = stubPost({ success: true });
    try {
      await accessListService.saveRule("ipv4", "1", 10, V4, {
        ...ruleFormFrom(V4),
        description: "  ",
        source: "network",
        source_network: " 10.0.0.0 ",
        source_inverse_mask: " 0.0.0.255",
        destination: "none",
      });
      assert.deepEqual((stub.calls[0][1] as AccessListBatchRequest).operations, [
        { op: "delete_rule_description" },
        { op: "delete_rule_source_host" },
        { op: "set_rule_source_network", value: "10.0.0.0" },
        { op: "set_rule_source_inverse_mask", value: "0.0.0.255" },
        { op: "delete_rule_destination" },
      ]);
    } finally {
      stub.restore();
    }
  });
});

// ----------------------------------------------------------------------------
// Op coverage: the client can emit every builder op
// ----------------------------------------------------------------------------

describe("op coverage", () => {
  const full = rule({
    description: "d",
    source_network: "10.0.0.0",
    source_inverse_mask: "0.0.0.255",
    destination_network: "10.1.0.0",
    destination_inverse_mask: "0.0.0.255",
  });
  const hosts = rule({ source_host: "10.0.0.1", destination_host: "10.0.0.2" });
  const any = rule({ source_any: true, destination_any: true });
  const none: AccessListRuleForm = { ...emptyRuleForm("10", "permit"), source: "any", destination: "none" };
  const emitted = () => [
    ...listCreateOps({ name: "100", description: "d" }),
    ...listUpdateOps(LIST, { name: "1", description: "" }),
    ...listDeleteOps(),
    // Every leaf set on create, then swapped for the other choice, then cleared.
    ...ruleSaveOps("ipv4", null, ruleFormFrom(full)),
    ...ruleSaveOps("ipv4", null, ruleFormFrom(hosts)),
    ...ruleSaveOps("ipv4", null, ruleFormFrom(any)),
    ...ruleSaveOps("ipv4", full, ruleFormFrom(hosts)),
    ...ruleSaveOps("ipv4", hosts, ruleFormFrom(any)),
    ...ruleSaveOps("ipv4", any, ruleFormFrom(full)),
    ...ruleSaveOps("ipv4", full, none),
    ...ruleSaveOps("ipv4", hosts, none),
    ...ruleSaveOps("ipv6", null, ruleFormFrom(V6)),
    ...ruleSaveOps("ipv6", V6, { ...ruleFormFrom(V6), source_exact_match: false }),
    ...ruleSaveOps("ipv6", V6, { ...ruleFormFrom(V6), source: "any" }),
    ...ruleDeleteOps(),
  ];

  const BUILDER = fileURLToPath(new URL("../../../../backend/vyos_builders/access_list/access_list_batch_builder.py", import.meta.url));
  const builder = [...readFileSync(BUILDER, "utf8").matchAll(/^\s+def ((?:set|delete|create)_\w+)\(/gm)].map((m) => m[1]);

  it("reads the builder file", () => {
    assert.ok(builder.length >= 15, String(builder.length));
  });

  it("every builder op is emitted, and nothing else", () => {
    const client = new Set(emitted().map((op) => op.op));
    assert.deepEqual(builder.filter((op) => !client.has(op)), []);
    assert.deepEqual([...client].filter((op) => !builder.includes(op)), []);
  });
});

/** The values a catalog text reads (`{name}`, `{count, plural, ...}`); the `{# rule}` inside a plural is not one. */
const textValues = (text: unknown) => [...new Set([...String(text).matchAll(/\{(\w+)(?=[,}])/g)].map((m) => m[1]))].sort();
/** The values an issue carries. */
const carried = ({ params }: { params: object }) => Object.keys(params).sort();
const catalog = (locale: string, name: string) => JSON.parse(readFileSync(`messages/${locale}/${name}.json`, "utf8"));

describe("save check texts", () => {
  const rule = (over: Partial<AccessListRuleForm>, listType: "ipv4" | "ipv6" = "ipv4", extended = false) =>
    accessListRuleProblem(listType, extended, null, form(over), CAPS, [V4]);
  const list = (listType: "ipv4" | "ipv6", name: string, description = "") =>
    accessListProblem(listType, { name, description }, ["1", "ACL6"], CAPS);
  // One problem of every key the two checks return.
  const PROBLEMS = {
    nameRequired: list("ipv4", ""),
    numberInvalid: list("ipv4", "ACL"),
    nameInvalid: list("ipv6", "MY ACL"),
    nameQuote: list("ipv6", "it's"),
    nameTaken: list("ipv4", "1"),
    descriptionQuote: list("ipv4", "2", "it's"),
    descriptionTooLong: list("ipv4", "2", "x".repeat(256)),
    descriptionMultiline: list("ipv4", "2", "a\nb"),
    ruleNumberRequired: rule({ rule_number: "" }),
    ruleNumberRange: rule({ rule_number: "0" }),
    ruleNumberTaken: rule({ rule_number: "10" }),
    actionRequired: rule({ action: "" }),
    actionInvalid: rule({ action: "accept" }),
    sourceRequired: rule({ source: "" }),
    sourceHostRequired: rule({ source: "host" }),
    sourceHostInvalid: rule({ source: "host", source_host: "10.0.0" }),
    sourceNetworkRequired: rule({ source: "network" }),
    sourceNetworkInvalid: rule({ source: "network", source_network: "10.0.0", source_inverse_mask: "0.0.0.255" }),
    sourceNetworkInvalidIpv6: rule({ source: "network", source_network: "2001:db8::1/32" }, "ipv6"),
    sourceInverseMaskRequired: rule({ source: "network", source_network: "10.0.0.0" }),
    sourceInverseMaskInvalid: rule({ source: "network", source_network: "10.0.0.0", source_inverse_mask: "24" }),
    destinationRequired: rule({ source: "any", destination: "none" }, "ipv4", true),
    destinationHostRequired: rule({ source: "any", destination: "host" }),
    destinationHostInvalid: rule({ source: "any", destination: "host", destination_host: "10.0.0" }),
    destinationNetworkRequired: rule({ source: "any", destination: "network" }),
    destinationNetworkInvalid: rule({ source: "any", destination: "network", destination_network: "10.0.0", destination_inverse_mask: "0.0.0.255" }),
    destinationInverseMaskRequired: rule({ source: "any", destination: "network", destination_network: "10.0.0.0" }),
    destinationInverseMaskInvalid: rule({ source: "any", destination: "network", destination_network: "10.0.0.0", destination_inverse_mask: "24" }),
  };

  it("has one problem of every key, and the catalog no other error", () => {
    for (const [key, problem] of Object.entries(PROBLEMS)) assert.equal(problem?.problem, key, key);
    for (const locale of ["en", "zh-CN"]) {
      const own = Object.keys(PROBLEMS).filter((key) => !isDescriptionProblem(key));
      assert.deepEqual(Object.keys(catalog(locale, "accessList").errors).sort(), own.sort(), locale);
    }
  });

  it("each text of both locales reads exactly the values its problem carries", () => {
    for (const locale of ["en", "zh-CN"]) {
      const errors = { ...catalog(locale, "common"), ...catalog(locale, "accessList").errors };
      for (const [key, problem] of Object.entries(PROBLEMS)) {
        assert.ok(problem, key);
        assert.deepEqual(textValues(errors[key]), carried(problem), `${locale} ${key}`);
      }
    }
  });
});
