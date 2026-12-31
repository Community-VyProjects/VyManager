import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  destinationRuleOps,
  natRuleProblem,
  nextNATRuleNumber,
  ruleFields,
  sideMatch,
  sourceRuleOps,
  staticRuleFields,
  staticRuleOps,
  staticRuleProblem,
  withGroupType,
  withInvert,
  withMatchType,
  backendsWithDraft,
  matchGroupTypes,
  plain,
  type NATRuleFields,
  type NATRuleKind,
} from "./nat-save-ops";
import { buildNatReorderItems } from "./nat-reorder";
import { natService, type DestinationNATRule, type NATBatchRequest, type SourceNATRule, type StaticNATRule } from "./nat";
import { caughtMessage } from "../api-error";

/** As the capabilities serve them. */
const RANGES = {
  rule_number: { min: 1, max: 999999 },
  backend_weight: { min: 1, max: 100 },
};
const FQDN = { fqdnSupported: true };
const NO_FQDN = { fqdnSupported: false };

const SOURCE: SourceNATRule = {
  rule_number: "100",
  description: "lan out",
  source: { address: "!192.0.2.0/24", port: "80,443", group: { "mac-group": "T-MAC", "port-group": "T-WEB" } },
  destination: { address: null, fqdn: "example.com", group: null },
  outbound_interface: { name: "eth0" },
  protocol: "tcp",
  packet_type: "host",
  translation: { address: "masquerade", port: "1024-2048", options: { address_mapping: "persistent", port_mapping: "random" } },
  load_balance: { hash: ["source-address", "random"], backends: [{ name: "192.0.2.10", weight: "40" }, { name: "192.0.2.11", weight: "20" }] },
  disable: false,
  exclude: false,
  log: true,
};

const DESTINATION: DestinationNATRule = {
  rule_number: "7",
  description: null,
  source: null,
  destination: { address: "203.0.113.1", port: "22", group: null },
  inbound_interface: { group: "!T-WAN" },
  protocol: "tcp",
  translation: { address: "192.168.1.10", port: "2222", redirect: { port: "8022" } },
  load_balance: null,
  disable: true,
  exclude: false,
  log: false,
};

const STATIC: StaticNATRule = {
  rule_number: "5",
  description: "web",
  destination: { address: "203.0.113.10" },
  inbound_interface: "eth0",
  translation: { address: "192.168.1.10" },
  log: true,
};

function ops(kind: NATRuleKind, original: SourceNATRule | DestinationNATRule | null, fields: NATRuleFields) {
  return kind === "source"
    ? sourceRuleOps(original as SourceNATRule | null, fields, FQDN)
    : destinationRuleOps(original as DestinationNATRule | null, fields, FQDN);
}

/** A form with every leaf of a source rule filled. */
function fullSource(): NATRuleFields {
  return {
    ...ruleFields("source", null),
    description: "out",
    disable: true,
    exclude: true,
    log: true,
    packetType: "broadcast",
    protocol: "tcp",
    interfaceKind: "group",
    interfaceGroup: "T-IF",
    source: { address: "192.0.2.0/24", port: "!22,ssh,1000-2000", fqdn: "", groups: { "port-group": "T-P" } },
    destination: { address: "", port: "53", fqdn: "dns.example.com", groups: { "network-group": "T-NET" } },
    translationAddress: "203.0.113.1-203.0.113.9",
    translationPort: "1024-65535",
    addressMapping: "persistent",
    portMapping: "random",
    hashes: ["source-address", "destination-port"],
    backends: [{ name: "192.0.2.20", weight: "60" }, { name: "192.0.2.21", weight: "1" }],
  };
}

describe("value checks", () => {
  it("picks the first free rule number from 100 up to the served maximum", () => {
    assert.equal(nextNATRuleNumber([], RANGES.rule_number), "100");
    assert.equal(nextNATRuleNumber([{ rule_number: "100" }, { rule_number: "102" }], RANGES.rule_number), "101");
    assert.equal(nextNATRuleNumber([{ rule_number: "5" }], RANGES.rule_number), "100");
    const full = Array.from({ length: RANGES.rule_number.max - 99 }, (_, i) => ({ rule_number: String(100 + i) }));
    assert.equal(nextNATRuleNumber(full, RANGES.rule_number), null);
  });
});

describe("natRuleProblem", () => {
  it("passes a stored rule untouched and a filled new rule", () => {
    assert.equal(natRuleProblem("source", SOURCE, ruleFields("source", SOURCE), FQDN, RANGES), null);
    assert.equal(natRuleProblem("destination", DESTINATION, ruleFields("destination", DESTINATION), FQDN, RANGES), null);
    assert.equal(natRuleProblem("source", null, fullSource(), FQDN, RANGES), null);
  });

  it("names the value a check refuses", () => {
    const base = ruleFields("source", SOURCE);
    const check = (patch: Partial<NATRuleFields>) => natRuleProblem("source", SOURCE, { ...base, ...patch }, FQDN, RANGES);
    assert.deepEqual(check({ description: "字".repeat(86) }), { problem: "descriptionTooLong", params: { max: 255 } });
    assert.equal(check({ description: "字".repeat(85) }), null);
    assert.deepEqual(check({ description: "it's" }), { problem: "descriptionQuote", params: { character: "'" } });
    assert.deepEqual(check({ description: "a\nb" }), { problem: "descriptionMultiline", params: {} });
    assert.deepEqual(check({ source: { ...base.source, address: "10.0.0.1/8" } }), {
      problem: "addressInvalid",
      params: { value: "10.0.0.1/8" },
    });
    assert.deepEqual(check({ source: { ...base.source, port: "80 443" } }), { problem: "portListInvalid", params: { value: "80 443" } });
    assert.deepEqual(check({ destination: { ...base.destination, fqdn: "-bad" } }), { problem: "fqdnInvalid", params: { value: "-bad" } });
    assert.deepEqual(check({ translationAddress: "300.1.1.1" }), {
      problem: "translationAddressInvalid",
      params: { value: "300.1.1.1" },
    });
    assert.deepEqual(check({ translationPort: "http" }), { problem: "portInvalid", params: { value: "http" } });
    assert.deepEqual(check({ backends: [...base.backends, { name: "host.example", weight: "" }] }), {
      problem: "backendInvalid",
      params: { value: "host.example" },
    });
    assert.deepEqual(check({ backends: [...base.backends, { name: " 192.0.2.10 ", weight: "" }] }), {
      problem: "backendDuplicate",
      params: { value: "192.0.2.10" },
    });
    assert.deepEqual(check({ backends: [{ name: "192.0.2.10", weight: "101" }] }), {
      problem: "weightRange",
      params: { name: "192.0.2.10", min: 1, max: 100 },
    });
  });

  it("checks only values the save adds or changes", () => {
    const stored: SourceNATRule = { ...SOURCE, description: "x".repeat(300), source: { address: "10.0.0.1/8" } };
    assert.equal(natRuleProblem("source", stored, ruleFields("source", stored), FQDN, RANGES), null);
    // The redirect port of a destination rule.
    const fields = ruleFields("destination", DESTINATION);
    assert.deepEqual(natRuleProblem("destination", DESTINATION, { ...fields, redirectPort: "x" }, FQDN, RANGES), {
      problem: "portInvalid",
      params: { value: "x" },
    });
  });

  it("needs a translation unless the rule excludes or balances", () => {
    const fields = { ...ruleFields("source", SOURCE), translationAddress: "", translationPort: "", backends: [] };
    assert.deepEqual(natRuleProblem("source", SOURCE, fields, FQDN, RANGES), { problem: "translationRequired", params: {} });
    assert.equal(natRuleProblem("source", SOURCE, { ...fields, exclude: true }, FQDN, RANGES), null);
    assert.equal(natRuleProblem("source", SOURCE, { ...fields, translationPort: "80" }, FQDN, RANGES), null);
    assert.equal(natRuleProblem("source", SOURCE, { ...fields, backends: [{ name: "192.0.2.10", weight: "5" }] }, FQDN, RANGES), null);
  });

  it("needs a weight on every backend (a backend without one fails the commit)", () => {
    const fields = ruleFields("source", SOURCE);
    const blank = { ...fields, backends: [...fields.backends, { name: "192.0.2.12", weight: " " }] };
    assert.deepEqual(natRuleProblem("source", SOURCE, blank, FQDN, RANGES), {
      problem: "weightRequired",
      params: { name: "192.0.2.12", min: 1, max: 100 },
    });
    const cleared = { ...fields, backends: [{ name: "192.0.2.10", weight: "" }] };
    assert.equal(natRuleProblem("source", SOURCE, cleared, FQDN, RANGES)?.problem, "weightRequired");
    // A hash with no backend commits.
    assert.equal(natRuleProblem("source", SOURCE, { ...fields, backends: [] }, FQDN, RANGES), null);
  });

  it("needs protocol tcp or udp for a port hash", () => {
    const fields = { ...ruleFields("source", SOURCE), hashes: ["source-port"] };
    assert.equal(natRuleProblem("source", SOURCE, fields, FQDN, RANGES), null);
    assert.equal(natRuleProblem("source", SOURCE, { ...fields, protocol: "udp" }, FQDN, RANGES), null);
    for (const protocol of ["tcp_udp", "", "icmp"]) {
      assert.deepEqual(natRuleProblem("source", SOURCE, { ...fields, protocol }, FQDN, RANGES), {
        problem: "hashPortsNeedProtocol",
        params: { value: "source-port" },
      }, protocol);
    }
    const destinationPort = { ...ruleFields("destination", DESTINATION), protocol: "tcp_udp", hashes: ["random", "destination-port"] };
    assert.equal(natRuleProblem("destination", DESTINATION, destinationPort, FQDN, RANGES)?.problem, "hashPortsNeedProtocol");
  });
});

describe("source and destination rule ops", () => {
  it("sends nothing for an untouched or whitespace-only edit", () => {
    assert.deepEqual(ops("source", SOURCE, ruleFields("source", SOURCE)), []);
    assert.deepEqual(ops("destination", DESTINATION, ruleFields("destination", DESTINATION)), []);
    const padded = ruleFields("source", SOURCE);
    padded.description = " lan out ";
    padded.source = { ...padded.source, address: " !192.0.2.0/24 ", groups: { ...padded.source.groups, "mac-group": " T-MAC " } };
    padded.hashes = ["random", " source-address "];
    padded.backends = padded.backends.map((b) => ({ name: ` ${b.name}`, weight: `${b.weight} ` }));
    assert.deepEqual(ops("source", SOURCE, padded), []);
  });

  it("creates a source rule from null with every leaf of a full form", () => {
    assert.deepEqual(ops("source", null, fullSource()), [
      { op: "set_source_rule" },
      { op: "set_source_rule_description", value: "out" },
      { op: "set_source_rule_protocol", value: "tcp" },
      { op: "set_source_rule_packet_type", value: "broadcast" },
      { op: "set_source_rule_outbound_interface_group", value: "T-IF" },
      { op: "set_source_rule_source_address", value: "192.0.2.0/24" },
      { op: "set_source_rule_source_port", value: "!22,ssh,1000-2000" },
      { op: "set_source_rule_source_group", value: "port-group|T-P" },
      { op: "set_source_rule_destination_port", value: "53" },
      { op: "set_source_rule_destination_fqdn", value: "dns.example.com" },
      { op: "set_source_rule_destination_group", value: "network-group|T-NET" },
      { op: "set_source_rule_translation_address", value: "203.0.113.1-203.0.113.9" },
      { op: "set_source_rule_translation_port", value: "1024-65535" },
      { op: "set_source_rule_translation_options_address_mapping", value: "persistent" },
      { op: "set_source_rule_translation_options_port_mapping", value: "random" },
      { op: "set_source_rule_load_balance_hash", value: "source-address" },
      { op: "set_source_rule_load_balance_hash", value: "destination-port" },
      { op: "set_source_rule_load_balance_backend", value: "192.0.2.20" },
      { op: "set_source_rule_load_balance_backend_weight", value: "192.0.2.20|60" },
      { op: "set_source_rule_load_balance_backend", value: "192.0.2.21" },
      { op: "set_source_rule_load_balance_backend_weight", value: "192.0.2.21|1" },
      { op: "set_source_rule_disable" },
      { op: "set_source_rule_exclude" },
      { op: "set_source_rule_log" },
    ]);
  });

  it("deletes every cleared leaf of an emptied source rule in one batch", () => {
    const emptied: NATRuleFields = {
      ...ruleFields("source", null),
      interfaceName: "",
      source: { address: "", port: "", fqdn: "", groups: { "mac-group": "", "port-group": "" } },
      destination: { address: "", port: "", fqdn: "", groups: {} },
      translationAddress: "",
      exclude: true,
    };
    assert.deepEqual(ops("source", SOURCE, emptied), [
      { op: "delete_source_rule_description" },
      { op: "delete_source_rule_protocol" },
      { op: "delete_source_rule_packet_type" },
      { op: "delete_source_rule_outbound_interface" },
      { op: "delete_source_rule_source_address" },
      { op: "delete_source_rule_source_port" },
      { op: "delete_source_rule_source_group", value: "mac-group" },
      { op: "delete_source_rule_source_group", value: "port-group" },
      { op: "delete_source_rule_destination_fqdn" },
      { op: "delete_source_rule_translation_address" },
      { op: "delete_source_rule_translation_port" },
      { op: "delete_source_rule_translation_options_address_mapping" },
      { op: "delete_source_rule_translation_options_port_mapping" },
      { op: "delete_source_rule_load_balance_hash" },
      { op: "delete_source_rule_load_balance_backend", value: "192.0.2.10" },
      { op: "delete_source_rule_load_balance_backend", value: "192.0.2.11" },
      { op: "set_source_rule_exclude" },
      { op: "delete_source_rule_log" },
    ]);
  });

  it("switches the interface name to a group, or clears it, through the parent delete", () => {
    const toGroup = { ...ruleFields("source", SOURCE), interfaceKind: "group" as const, interfaceGroup: "T-IF" };
    assert.deepEqual(ops("source", SOURCE, toGroup), [
      { op: "delete_source_rule_outbound_interface" },
      { op: "set_source_rule_outbound_interface_group", value: "T-IF" },
    ]);
    const renamed = { ...ruleFields("source", SOURCE), interfaceName: "!eth1" };
    assert.deepEqual(ops("source", SOURCE, renamed), [{ op: "set_source_rule_outbound_interface_name", value: "!eth1" }]);
    const toName = { ...ruleFields("destination", DESTINATION), interfaceKind: "name" as const, interfaceName: "eth2" };
    assert.deepEqual(ops("destination", DESTINATION, toName), [
      { op: "delete_destination_rule_inbound_interface" },
      { op: "set_destination_rule_inbound_interface_name", value: "eth2" },
    ]);
    const cleared = { ...ruleFields("destination", DESTINATION), interfaceGroup: "" };
    assert.deepEqual(ops("destination", DESTINATION, cleared), [{ op: "delete_destination_rule_inbound_interface" }]);
  });

  it("adds and removes load-balance hash values one by one, and drops the node when none is left", () => {
    const fields = { ...ruleFields("source", SOURCE), hashes: ["random", "destination-address"] };
    assert.deepEqual(ops("source", SOURCE, fields), [
      { op: "delete_source_rule_load_balance_hash_value", value: "source-address" },
      { op: "set_source_rule_load_balance_hash", value: "destination-address" },
    ]);
    assert.deepEqual(ops("source", SOURCE, { ...ruleFields("source", SOURCE), hashes: [] }), [
      { op: "delete_source_rule_load_balance_hash" },
    ]);
  });

  it("adds, removes and re-weights backends by name", () => {
    const fields = {
      ...ruleFields("source", SOURCE),
      backends: [
        { name: "192.0.2.10", weight: "40" },
        { name: "192.0.2.11", weight: "30" },
        { name: "192.0.2.12", weight: "7" },
      ],
    };
    // A weight change is a set; a weight is never deleted on its own.
    assert.deepEqual(ops("source", SOURCE, fields), [
      { op: "set_source_rule_load_balance_backend_weight", value: "192.0.2.11|30" },
      { op: "set_source_rule_load_balance_backend", value: "192.0.2.12" },
      { op: "set_source_rule_load_balance_backend_weight", value: "192.0.2.12|7" },
    ]);
    const dropped = { ...ruleFields("source", SOURCE), backends: [{ name: "192.0.2.11", weight: "20" }] };
    assert.deepEqual(ops("source", SOURCE, dropped), [
      { op: "delete_source_rule_load_balance_backend", value: "192.0.2.10" },
    ]);
  });

  it("edits every destination leaf, the redirect port included", () => {
    const fields: NATRuleFields = {
      ...ruleFields("destination", DESTINATION),
      description: "ssh",
      source: { address: "198.51.100.0/24", port: "", fqdn: "", groups: { "address-group": "!T-A" } },
      destination: { address: "", port: "2200-2300", fqdn: "", groups: {} },
      translationAddress: "",
      translationPort: "",
      redirectPort: "",
      disable: false,
      log: true,
    };
    assert.deepEqual(ops("destination", DESTINATION, fields), [
      { op: "set_destination_rule_description", value: "ssh" },
      { op: "set_destination_rule_source_address", value: "198.51.100.0/24" },
      { op: "set_destination_rule_source_group", value: "address-group|!T-A" },
      { op: "delete_destination_rule_destination_address" },
      { op: "set_destination_rule_destination_port", value: "2200-2300" },
      { op: "delete_destination_rule_translation_address" },
      { op: "delete_destination_rule_translation_port" },
      { op: "delete_destination_rule_translation_redirect_port" },
      { op: "delete_destination_rule_disable" },
      { op: "set_destination_rule_log" },
    ]);
    const redirect = { ...ruleFields("destination", DESTINATION), redirectPort: "9000" };
    assert.deepEqual(ops("destination", DESTINATION, redirect), [
      { op: "set_destination_rule_translation_redirect_port", value: "9000" },
    ]);
  });

  it("treats the redirect node as the redirect: the port delete keeps it, turning it off deletes the node", () => {
    const loaded = ruleFields("destination", DESTINATION);
    assert.equal(loaded.redirect, true);
    // Port cleared, redirect still on: only the port goes (the bare node keeps redirecting).
    assert.deepEqual(ops("destination", DESTINATION, { ...loaded, redirectPort: " " }), [
      { op: "delete_destination_rule_translation_redirect_port" },
    ]);
    // A protocol without ports blanks the port the same way.
    assert.deepEqual(
      ops("destination", { ...DESTINATION, destination: null, translation: { redirect: { port: "8022" } } }, {
        ...ruleFields("destination", { ...DESTINATION, destination: null, translation: { redirect: { port: "8022" } } }),
        protocol: "icmp",
      }),
      [
        { op: "set_destination_rule_protocol", value: "icmp" },
        { op: "delete_destination_rule_translation_redirect_port" },
      ],
    );
    // Redirect off: the node goes, port and all; the typed port is not sent.
    assert.deepEqual(ops("destination", DESTINATION, { ...loaded, redirect: false, redirectPort: "9000" }), [
      { op: "delete_destination_rule_translation_redirect" },
    ]);
    // A stored redirect without a port loads as on, and an untouched save sends nothing.
    const bare: DestinationNATRule = { ...DESTINATION, translation: { redirect: { port: null } } };
    const bareFields = ruleFields("destination", bare);
    assert.deepEqual([bareFields.redirect, bareFields.redirectPort], [true, ""]);
    assert.deepEqual(ops("destination", bare, bareFields), []);
    assert.equal(natRuleProblem("destination", bare, bareFields, FQDN, RANGES), null);
    assert.deepEqual(ops("destination", bare, { ...bareFields, redirectPort: "8080" }), [
      { op: "set_destination_rule_translation_redirect_port", value: "8080" },
    ]);
    // Turning the only translation off leaves nothing to translate to.
    assert.deepEqual(natRuleProblem("destination", bare, { ...bareFields, redirect: false }, FQDN, RANGES), {
      problem: "translationRequired",
      params: {},
    });
    // No redirect stored: on without a port sets the node, on with a port sets only the port.
    const none: DestinationNATRule = { ...DESTINATION, translation: { address: "192.168.1.10" } };
    const noneFields = ruleFields("destination", none);
    assert.equal(noneFields.redirect, false);
    assert.deepEqual(ops("destination", none, { ...noneFields, redirect: true }), [
      { op: "set_destination_rule_translation_redirect" },
    ]);
    assert.deepEqual(ops("destination", none, { ...noneFields, redirect: true, redirectPort: "8080" }), [
      { op: "set_destination_rule_translation_redirect_port", value: "8080" },
    ]);
    // A port typed while the redirect is off is neither checked nor sent.
    assert.equal(natRuleProblem("destination", none, { ...noneFields, redirectPort: "x" }, FQDN, RANGES), null);
    assert.deepEqual(ops("destination", none, { ...noneFields, redirectPort: "8080" }), []);
    // Source rules have no redirect.
    assert.equal(ruleFields("source", SOURCE).redirect, false);
  });

  it("sets and keeps an inverted port group as the lab commits it", () => {
    const loaded = ruleFields("destination", DESTINATION);
    const inverted = { ...loaded, destination: { ...loaded.destination, port: "", groups: { "port-group": "!T-PG" } } };
    assert.deepEqual(ops("destination", DESTINATION, inverted), [
      { op: "delete_destination_rule_destination_port" },
      { op: "set_destination_rule_destination_group", value: "port-group|!T-PG" },
    ]);
    const stored: DestinationNATRule = { ...DESTINATION, destination: { address: "203.0.113.1", group: { "port-group": "!T-PG" } } };
    assert.deepEqual(ops("destination", stored, ruleFields("destination", stored)), []);
  });

  it("deletes ports and the port group when the protocol has no ports", () => {
    const fields = { ...ruleFields("source", SOURCE), protocol: "icmp" };
    assert.deepEqual(ops("source", SOURCE, fields), [
      { op: "set_source_rule_protocol", value: "icmp" },
      { op: "delete_source_rule_source_port" },
      { op: "delete_source_rule_source_group", value: "port-group" },
      { op: "delete_source_rule_translation_port" },
    ]);
  });

  it("leaves the FQDN leaves alone where the version has none", () => {
    const fields = ruleFields("source", SOURCE);
    fields.destination = { ...fields.destination, fqdn: "" };
    assert.deepEqual(sourceRuleOps(SOURCE, fields, NO_FQDN), []);
    assert.deepEqual(sourceRuleOps(SOURCE, fields, FQDN), [{ op: "delete_source_rule_destination_fqdn" }]);
  });
});

describe("form helpers", () => {
  it("keeps groups the form does not show on a match switch", () => {
    const side = ruleFields("source", SOURCE).source;
    const served = ["address-group", "domain-group", "mac-group", "network-group"];
    assert.deepEqual(sideMatch(side, served), { type: "address", groupType: "mac-group" });
    assert.deepEqual(sideMatch({ ...side, address: "" }, served), { type: "group", groupType: "mac-group" });
    assert.deepEqual(matchGroupTypes([...served, "port-group"]), served);
    assert.deepEqual(matchGroupTypes(null), []);
    const toGroup = withMatchType(side, "group", "address-group");
    assert.equal(toGroup.address, "");
    assert.equal(toGroup.groups["mac-group"], "T-MAC");
    const toFqdn = withMatchType({ ...side, address: "" }, "fqdn", "mac-group");
    assert.equal(toFqdn.groups["mac-group"], "");
    assert.equal(toFqdn.groups["port-group"], "T-WEB");
    assert.deepEqual(withGroupType({ ...side, groups: { "address-group": "A" } }, "address-group", "network-group").groups, {
      "address-group": "",
      "network-group": "",
    });
  });

  it("turns the inversion on and off and merges a typed backend once", () => {
    assert.equal(withInvert("eth0", true), "!eth0");
    assert.equal(withInvert("!eth0", false), "eth0");
    assert.equal(plain(" eth0 "), "eth0");
    assert.equal(plain(" ! eth0 "), "eth0");
    const rows = [{ name: "192.0.2.10", weight: "" }];
    assert.deepEqual(backendsWithDraft(rows, " 192.0.2.11 ", "5"), [...rows, { name: "192.0.2.11", weight: "5" }]);
    assert.equal(backendsWithDraft(rows, "192.0.2.10", "5"), rows);
    assert.equal(backendsWithDraft(rows, " ", ""), rows);
  });
});

describe("static rule", () => {
  it("creates, edits and empties every leaf", () => {
    assert.deepEqual(staticRuleOps(null, staticRuleFields(STATIC)), [
      { op: "set_static_rule" },
      { op: "set_static_rule_description", value: "web" },
      { op: "set_static_rule_destination_address", value: "203.0.113.10" },
      { op: "set_static_rule_inbound_interface", value: "eth0" },
      { op: "set_static_rule_translation_address", value: "192.168.1.10" },
      { op: "set_static_rule_log" },
    ]);
    assert.deepEqual(staticRuleOps(STATIC, staticRuleFields(STATIC)), []);
    // The inbound interface is set-only: a cleared one sends nothing (the save check refuses it first).
    assert.deepEqual(
      staticRuleOps(STATIC, { description: "", destinationAddress: "", inboundInterface: "", translationAddress: "", log: false }),
      [
        { op: "delete_static_rule_description" },
        // The destination address and the inbound interface are set only; the translation goes as its node.
        { op: "delete_static_rule_translation" },
        { op: "delete_static_rule_log" },
      ],
    );
    assert.deepEqual(staticRuleOps(STATIC, { ...staticRuleFields(STATIC), inboundInterface: "any" }), [
      { op: "set_static_rule_inbound_interface", value: "any" },
    ]);
  });

  it("requires an inbound interface (a static rule without one fails the commit)", () => {
    const fields = { ...staticRuleFields(null), destinationAddress: "192.0.2.1", translationAddress: "10.0.0.1" };
    assert.deepEqual(staticRuleProblem(null, fields), { problem: "staticInterfaceRequired", params: {} });
    assert.equal(staticRuleProblem(null, { ...fields, inboundInterface: "any" }), null);
    assert.equal(staticRuleProblem(null, { ...fields, inboundInterface: "eth1" }), null);
  });

  it("checks a changed static rule description as the lab does: UTF-8 bytes, one line, no quote", () => {
    const check = (description: string) => staticRuleProblem(STATIC, { ...staticRuleFields(STATIC), description });
    assert.equal(check("测".repeat(85)), null);
    assert.deepEqual(check("测".repeat(86)), { problem: "descriptionTooLong", params: { max: 255 } });
    assert.deepEqual(check("it's"), { problem: "descriptionQuote", params: { character: "'" } });
    assert.deepEqual(check("a\nb"), { problem: "descriptionMultiline", params: {} });
    const stored = { ...STATIC, description: "it's" };
    assert.equal(staticRuleProblem(stored, staticRuleFields(stored)), null);
  });

  it("requires the destination address and checks only changed addresses", () => {
    assert.deepEqual(staticRuleProblem(null, { ...staticRuleFields(null), translationAddress: "192.0.2.1" }), {
      problem: "staticDestinationRequired",
      params: {},
    });
    // The translation is optional: a rule commits without one, and a stored one may be cleared.
    assert.equal(staticRuleProblem(null, { ...staticRuleFields(null), destinationAddress: "192.0.2.1", inboundInterface: "any" }), null);
    assert.equal(staticRuleProblem(STATIC, { ...staticRuleFields(STATIC), translationAddress: " " }), null);
    assert.deepEqual(staticRuleProblem(STATIC, { ...staticRuleFields(STATIC), destinationAddress: " " }), {
      problem: "staticDestinationRequired",
      params: {},
    });
    assert.deepEqual(staticRuleProblem(STATIC, { ...staticRuleFields(STATIC), translationAddress: "192.168.1.0-192.168.1.9" }), {
      problem: "staticAddressInvalid",
      params: { value: "192.168.1.0-192.168.1.9" },
    });
    assert.equal(staticRuleProblem(STATIC, { ...staticRuleFields(STATIC), destinationAddress: "203.0.113.0/24" }), null);
  });
});

describe("reorder payload", () => {
  it("re-sends each rule exactly as the config returned it, without its number", () => {
    const items = buildNatReorderItems([DESTINATION, SOURCE], ["100", "101"]);
    const { rule_number: _d, ...destination } = DESTINATION;
    const { rule_number: _s, ...source } = SOURCE;
    void _d;
    void _s;
    assert.deepEqual(items, [
      { old_number: "7", new_number: "100", rule_data: destination },
      { old_number: "100", new_number: "101", rule_data: source },
    ]);
  });
});

describe("natService rule saves", () => {
  type Sent = NATBatchRequest[];
  async function capture(call: () => Promise<unknown>, answer: unknown = { success: true }): Promise<Sent> {
    const { apiClient } = await import("./client");
    const original = apiClient.post;
    const sent: Sent = [];
    apiClient.post = (async (_url: string, body: unknown) => {
      sent.push(body as NATBatchRequest);
      return answer;
    }) as typeof apiClient.post;
    try {
      await call();
    } finally {
      apiClient.post = original;
    }
    return sent;
  }

  it("posts one batch per save under the rule's number and skips an empty diff", async () => {
    assert.deepEqual(await capture(() => natService.saveSourceRule(SOURCE, "999", ruleFields("source", SOURCE), FQDN)), []);
    const sent = await capture(() =>
      natService.saveDestinationRule(DESTINATION, "999", { ...ruleFields("destination", DESTINATION), log: true }, FQDN),
    );
    assert.deepEqual(sent, [{ rule_number: "7", nat_type: "destination", operations: [{ op: "set_destination_rule_log" }] }]);
    const created = await capture(() => natService.saveStaticRule(null, "101", staticRuleFields(STATIC)));
    assert.equal(created[0].rule_number, "101");
    assert.equal(created[0].nat_type, "static");
  });

  it("throws a rejected commit where the dialogs' caughtMessage reads it", async () => {
    let failure: unknown = null;
    await capture(async () => {
      try {
        await natService.saveSourceRule(null, "101", fullSource(), FQDN);
      } catch (err) {
        failure = err;
      }
    }, { success: false, data: null, error: "Commit failed" });
    assert.equal(caughtMessage(failure, "fallback"), "Commit failed");
  });

  it("deletes and compacts in one reorder with a null item for the deleted rule", async () => {
    const service = Object.create(natService) as typeof natService;
    service.getConfig = async () => ({
      source_rules: [SOURCE, { ...SOURCE, rule_number: "103" }, { ...SOURCE, rule_number: "105" }],
      destination_rules: [],
      static_rules: [],
      total: 3,
      by_type: {},
    });
    let posted: unknown = null;
    service.reorderRules = async (natType, rules) => {
      posted = { natType, rules };
      return { success: true };
    };
    await service.deleteAndCompactRules("source", "100");
    const { rule_number: _n, ...data } = SOURCE;
    void _n;
    assert.deepEqual(posted, {
      natType: "source",
      rules: [
        { old_number: "100", new_number: null, rule_data: null },
        { old_number: "103", new_number: "100", rule_data: data },
        { old_number: "105", new_number: "101", rule_data: data },
      ],
    });
  });
});
