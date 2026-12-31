import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { DHCP_CLIENT_CLASS_GROUP, DHCP_SHARED_NETWORK_GROUP } from "@/components/vrf/schema/dhcpEntities";
import { DHCPV6_SHARED_NETWORK_GROUP } from "@/components/vrf/schema/dhcpv6Entities";
import { DHCP_SCHEMA } from "@/components/vrf/schema/schemas";
import type { EntityGroupSpec, SectionSpec } from "@/components/vrf/schema/types";
import { failoverProblem, failoverValueProblem } from "./dhcp-server";
import {
  buildSchemaOps,
  initialSchemaValue,
  schemaDeleteOps,
  schemaFieldKey,
  schemaLeavesProblem,
  withDrafts,
  type SchemaRaw,
  type SchemaValue,
} from "./vrf-schema-save-ops";

// Every accepted and refused case below was committed on the 1.5 lab under `vrf name <vrf>`.

const child = (group: EntityGroupSpec<string>, label: string) => group.children!.find((g) => g.label === label)!;
const SUBNET = child(DHCP_SHARED_NETWORK_GROUP, "Subnet");
const SUBNET6 = child(DHCPV6_SHARED_NETWORK_GROUP, "Subnet");
const PD = child(SUBNET6, "Delegated Prefix");

/** The dialog's values: what is stored, with `edits` typed over it by config path. */
function form(sections: SectionSpec<string>[], raw: SchemaRaw, edits: Record<string, SchemaValue> = {}) {
  const fields = sections.flatMap((s) => s.fields);
  const before = Object.fromEntries(fields.map((f) => [schemaFieldKey(f), initialSchemaValue(f, raw)]));
  const after = { ...before };
  for (const [path, value] of Object.entries(edits)) {
    const field = fields.find((f) => f.path.join(" ") === path);
    assert.ok(field, path);
    after[schemaFieldKey(field)] = value;
  }
  return { fields, before, after };
}

function problem(sections: SectionSpec<string>[], raw: SchemaRaw, edits: Record<string, SchemaValue> = {}): string | null {
  const issue = schemaLeavesProblem(sections, form(sections, raw, edits).after);
  return issue && [issue.problem, ...(issue.path ?? [])].join(" ");
}

function ops(sections: SectionSpec<string>[], raw: SchemaRaw, edits: Record<string, SchemaValue>) {
  const { fields, before, after } = form(sections, raw, edits);
  return buildSchemaOps(fields, ["B", "N", "S", "E"], before, after).map((o) => `${o.op} ${o.value}`);
}

describe("VRF DHCP leaves the commit needs", () => {
  const range = child(SUBNET, "Range").schema;
  const stored = { start: "10.0.0.10", stop: "10.0.0.20", option: { "default-router": "10.0.0.1" } };

  it("a range keeps its start and stop", () => {
    assert.equal(problem(range, stored), null);
    assert.equal(problem(range, stored, { start: "  " }), "required start");
    assert.equal(problem(range, stored, { stop: "" }), "required stop");
    assert.equal(problem(range, undefined), "required start");
    assert.deepEqual(ops(range, stored, { start: "10.0.0.11" }), ["set_vrf_dhcp_subnet_range_start B,N,S,E,10.0.0.11"]);
  });

  it("no required leaf is ever deleted", () => {
    const required = (group: EntityGroupSpec<string>): string[] => [
      ...group.schema.flatMap((s) => {
        for (const f of s.fields.filter((field) => field.required)) {
          const key = schemaFieldKey(f);
          assert.deepEqual(buildSchemaOps([f], ["B"], { [key]: "1" }, { [key]: "" }), [], f.op);
        }
        return s.fields.filter((f) => f.required).map((f) => f.op);
      }),
      ...(group.children ?? []).flatMap(required),
    ];
    assert.deepEqual([DHCP_SHARED_NETWORK_GROUP, DHCPV6_SHARED_NETWORK_GROUP].flatMap(required), [
      "vrf_dhcp_subnet_id",
      "vrf_dhcp_subnet_range_start",
      "vrf_dhcp_subnet_range_stop",
      "vrf_dhcpv6_subnet_id",
      "vrf_dhcpv6_subnet_pd_prefix_delegated_length",
      "vrf_dhcpv6_subnet_pd_prefix_prefix_length",
    ]);
  });

  it("a static mapping has one identifier at most, and one with an address", () => {
    const mapping = child(SUBNET, "Static Mapping").schema;
    const mac = { mac: "00:11:22:33:44:55" };
    const address = { "ip-address": "10.0.0.50" };
    for (const raw of [{}, mac, { duid: "00:01" }, { ...address, ...mac }]) assert.equal(problem(mapping, raw), null);
    for (const raw of [address, { ...mac, duid: "00:01" }, { ...address, ...mac, duid: "00:01" }]) {
      assert.equal(problem(mapping, raw), "mappingIdentity");
    }
    assert.deepEqual(ops(mapping, { ...address, ...mac }, { mac: "", duid: "00:01" }), [
      "delete_vrf_dhcp_static_mapping_mac_address B,N,S,E",
      "set_vrf_dhcp_static_mapping_duid B,N,S,E,00:01",
    ]);
  });

  it("high availability needs its four leaves, unless only the mode is set", () => {
    const ha = (leaves: Record<string, string>, edits = {}) => problem(DHCP_SCHEMA, { "high-availability": leaves }, edits);
    const full = { name: "a", remote: "10.0.0.2", "source-address": "10.0.0.1", status: "primary" };
    assert.equal(ha({}), null);
    assert.equal(ha({ mode: "active-active" }), null);
    assert.equal(ha(full), null);
    for (const leaf of Object.keys(full)) {
      assert.equal(ha(full, { [`high-availability ${leaf}`]: "" }), `required high-availability ${leaf}`);
    }
    assert.equal(ha(full, Object.fromEntries(Object.keys(full).map((leaf) => [`high-availability ${leaf}`, ""]))), null);
    assert.equal(ha({ certificate: "C", "ca-certificate": "CA" }), "required high-availability name");
    assert.equal(ha({ ...full, certificate: "C" }), "certificatePair");
    assert.equal(ha({ ...full, "ca-certificate": "CA" }), "certificatePair");
    assert.equal(ha({ ...full, certificate: "C", "ca-certificate": "CA" }), null);
  });
});

describe("VRF DHCP client classes", () => {
  const relay = { "relay-agent-information": { "circuit-id": "ge-0" } };
  const off = { ...relay, disable: {} };

  /** The issue of a save of the class dialog, with `siblings` as the stored classes beside it. */
  const saved = (raw: SchemaRaw, siblings: SchemaRaw[] = [], edits: Record<string, SchemaValue> = {}) => {
    const sections = DHCP_CLIENT_CLASS_GROUP.schema;
    const issue = schemaLeavesProblem(sections, form(sections, raw, edits).after, siblings);
    return issue && [issue.problem, ...(issue.path ?? [])].join(" ");
  };

  it("an enabled class needs a match, and one class stays enabled", () => {
    assert.equal(saved(relay), null);
    assert.equal(saved(undefined), "clientClass.matchRequired");
    assert.equal(saved(relay, [relay], { "relay-agent-information circuit-id": " " }), "clientClass.matchRequired");
    assert.equal(saved(relay, [], { disable: true }), "clientClass.lastEnabled");
    assert.equal(saved(relay, [off], { disable: true }), "clientClass.lastEnabled");
    assert.equal(saved(relay, [off, relay], { disable: true }), null);
    assert.equal(saved(undefined, [relay], { disable: true }), null);
    assert.equal(saved(off, [off], { disable: false }), null);
  });

  it("a relay value has no quote, and hex after 0x", () => {
    for (const leaf of ["circuit-id", "remote-id"]) {
      const path = `relay-agent-information ${leaf}`;
      assert.equal(saved(relay, [], { [path]: "0xZZ" }), `catalog.valueInvalid ${path}`);
      assert.equal(saved(relay, [], { [path]: "a'b" }), `catalog.valueInvalid ${path}`);
      assert.equal(saved(relay, [], { [path]: "0xAB" }), null);
    }
  });

  it("a class in use, or the last enabled one of several, is not deleted", () => {
    const server = (classes: Record<string, SchemaRaw>) => ({
      "client-class": classes,
      "shared-network-name": {
        LAN: { subnet: { "10.0.0.0/24": { "client-class": "C", range: { r1: { "client-class": "D" }, r2: {} } } } },
        EMPTY: {},
      },
    });
    const refused = (id: string, node: SchemaRaw) => DHCP_CLIENT_CLASS_GROUP.deleteCheck!(id, node);
    const all = server({ C: relay, D: relay, E: relay, F: off });
    assert.deepEqual(refused("C", all), { problem: "clientClass.inUse", params: { name: "C", users: "10.0.0.0/24" } });
    assert.deepEqual(refused("D", all), { problem: "clientClass.inUse", params: { name: "D", users: "10.0.0.0/24 (r1)" } });
    assert.equal(refused("E", all), null);
    assert.equal(refused("F", all), null);
    assert.equal(refused("E", { "client-class": { E: relay } }), null);
    assert.deepEqual(refused("E", { "client-class": { E: relay, F: off } }), { problem: "clientClass.lastEnabled", params: {} });
    assert.equal(refused("F", { "client-class": { F: off, G: off } }), null);
  });
});

describe("VRF DHCPv6 leaves the commit needs", () => {
  it("a range has a start and stop, or a prefix", () => {
    const range = child(SUBNET6, "Range").schema;
    const stored = { start: "2001:db8::10", stop: "2001:db8::20" };
    const prefix = "2001:db8::100/120";
    assert.equal(problem(range, stored), null);
    assert.equal(problem(range, stored, { start: "" }), "stopNeedsStart");
    assert.equal(problem(range, stored, { stop: "" }), "startNeedsStop");
    assert.equal(problem(range, stored, { start: "", stop: "" }), "rangeEmpty");
    assert.equal(problem(range, stored, { start: "", prefix }), null);
    assert.equal(problem(range, stored, { start: "", stop: "", prefix }), null);
  });

  it("a static mapping has one identifier and an address or prefix", () => {
    const mapping = child(SUBNET6, "Static Mapping").schema;
    const mac = { mac: "00:11:22:33:44:55" };
    const addresses = { "ipv6-address": ["2001:db8::50", "2001:db8::51"] };
    assert.equal(problem(mapping, { ...mac, ...addresses }), null);
    assert.equal(problem(mapping, { ...mac, "ipv6-prefix": ["2001:db8:1::/64"] }), null);
    assert.equal(problem(mapping, mac), "addressRequired");
    assert.equal(problem(mapping, addresses), "mappingIdentity");
    assert.equal(problem(mapping, { ...mac, ...addresses, duid: "00:01" }), "mappingIdentity");
    assert.deepEqual(ops(mapping, { ...mac, ...addresses }, { "ipv6-address": ["2001:db8::51"] }), [
      "delete_vrf_dhcpv6_subnet_static_mapping_ipv6_address B,N,S,E",
      "set_vrf_dhcpv6_subnet_static_mapping_ipv6_address B,N,S,E,2001:db8::51",
    ]);
  });

  it("a delegated prefix keeps its lengths, and the last one goes with its container", () => {
    const stored = { "prefix-length": "48", "delegated-length": "64" };
    assert.equal(problem(PD.schema, stored), null);
    assert.equal(problem(PD.schema, stored, { "delegated-length": "" }), "required delegated-length");
    assert.equal(problem(PD.schema, stored, { "prefix-length": "" }), "required prefix-length");
    assert.equal(problem(PD.schema, stored, { "excluded-prefix": "2001:db8:1::" }), "excludedPair");
    assert.equal(problem(PD.schema, stored, { "excluded-prefix-length": "72" }), null);
    const parent = ["B", "N", "S"];
    assert.deepEqual(schemaDeleteOps(PD, parent, "P1", ["P1", "P2"]), [
      { op: "delete_vrf_dhcpv6_subnet_pd_prefix", value: "B,N,S,P1" },
    ]);
    assert.deepEqual(schemaDeleteOps(PD, parent, "P1", ["P1"]), [
      { op: "delete_vrf_dhcpv6_subnet_prefix_delegation", value: "B,N,S" },
    ]);
    assert.deepEqual(schemaDeleteOps(SUBNET, ["B", "N"], "S", ["S"]), [{ op: "delete_vrf_dhcp_subnet", value: "B,N,S" }]);
  });

  it("a subnet lists two Cisco TFTP servers at most, a network any number", () => {
    const servers = (count: number) => ({
      "subnet-id": "1",
      option: { "vendor-option": { cisco: { "tftp-server": ["::1", "::2", "::3"].slice(0, count) } } },
    });
    assert.equal(problem(SUBNET6.schema, servers(2)), null);
    assert.equal(problem(SUBNET6.schema, servers(3)), "tftpMax option vendor-option cisco tftp-server");
    assert.equal(problem(DHCPV6_SHARED_NETWORK_GROUP.schema, servers(3)), null);
    // The subnet's last server goes with its container, the network's does not have to.
    const none = { "option vendor-option cisco tftp-server": [] };
    assert.deepEqual(ops(SUBNET6.schema, servers(1), none), ["delete_vrf_dhcpv6_subnet_vendor_option B,N,S,E"]);
    assert.deepEqual(ops(DHCPV6_SHARED_NETWORK_GROUP.schema, servers(1), none), [
      "delete_vrf_dhcpv6_shared_network_option_vendor_cisco_tftp_server B,N,S,E",
    ]);
  });
});

describe("the lists of the VRF DHCP dialogs", () => {
  it("do not take another spelling of a listed value, which Kea refuses as a duplicate", () => {
    const { fields, after } = form(child(SUBNET6, "Static Mapping").schema, { "ipv6-address": "2001:db8::50" });
    const key = "vrf_dhcpv6_subnet_static_mapping_ipv6_address";
    assert.deepEqual(withDrafts(fields, after, { [key]: "2001:DB8:0::50" })[key], ["2001:db8::50"]);
    assert.deepEqual(withDrafts(fields, after, { [key]: "2001:db8::51" })[key], ["2001:db8::50", "2001:db8::51"]);
    const editor = readFileSync(new URL("../../components/vrf/schema/SchemaEditor.tsx", import.meta.url), "utf8");
    assert.match(editor, /<MultiValueInput[^>]*compareKey=\{schemaListKey\}/);
  });
});

describe("the leaves check in the dialogs", () => {
  const read = (file: string) => readFileSync(new URL(`../../components/${file}`, import.meta.url), "utf8");

  it("runs on the values the save sends, before it sends them", () => {
    const editor = read("vrf/schema/SchemaEditor.tsx");
    const check = editor.indexOf("schemaLeavesProblem(sections, edited, siblings)");
    assert.ok(check > 0 && check < editor.indexOf("buildSchemaOps(allFields, prefix, initial, edited)"));
    assert.match(read("vrf/schema/EntityListEditor.tsx"), /batchConfigure\(schemaDeleteOps\(group, prefix, id, ids\)\)/);
    const list = read("vrf/schema/EntityListEditor.tsx");
    const refusal = list.indexOf("if (refused) throw new Error(problemText(refused));");
    assert.ok(refusal > list.indexOf("group.deleteCheck?.(id, rawParent)") && refusal < list.indexOf("batchConfigure("));
    assert.match(list, /siblings=\{ids\.filter\(\(id\) => id !== editId\)\.map\(\(id\) => entities\[id\]\)\}/);
  });

  it("is the global high-availability dialog's too", () => {
    const modal = read("service/dhcp-server/DHCPFailoverModal.tsx");
    const check = modal.indexOf("failoverProblem(form)");
    assert.ok(check > 0 && check < modal.indexOf("saveFailover("));
    const full = { name: "a", remote: "10.0.0.2", source_address: "10.0.0.1", status: "primary" };
    assert.equal(failoverProblem(full), null);
    assert.equal(failoverProblem({ name: " ", certificate: "" }), null);
    assert.deepEqual(failoverProblem({ ...full, source_address: " " }), { problem: "required", params: {}, field: "source_address" });
    assert.deepEqual(failoverProblem({ ...full, certificate: "C" }), { problem: "certificatePair", params: {} });
  });

  it("checks the global high-availability name and addresses with the served families", () => {
    const full = { name: "a", remote: " 10.0.0.2 ", source_address: "10.0.0.1", status: "primary" };
    assert.equal(failoverValueProblem(full, ["ipv4"]), null);
    assert.equal(failoverValueProblem({}, ["ipv4"]), null);
    assert.deepEqual(failoverValueProblem({ ...full, name: "a b" }, ["ipv4"]), { field: "name", value: "a b" });
    assert.deepEqual(failoverValueProblem({ ...full, source_address: "x" }, ["ipv4", "ipv6"]), { field: "source_address", value: "x" });
    assert.deepEqual(failoverValueProblem({ ...full, remote: "2001:db8::2" }, ["ipv4"]), { field: "remote", value: "2001:db8::2" });
    assert.equal(failoverValueProblem({ ...full, remote: "2001:db8::2" }, ["ipv4", "ipv6"]), null);
  });
});
