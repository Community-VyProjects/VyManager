import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import * as dhcpEntities from "@/components/vrf/schema/dhcpEntities";
import * as dhcpv6Entities from "@/components/vrf/schema/dhcpv6Entities";
import * as schemas from "@/components/vrf/schema/schemas";
import type { EntityGroupSpec, FieldSpec, SectionSpec } from "@/components/vrf/schema/types";
import {
  buildSchemaOps,
  initialSchemaValue,
  schemaCreateOps,
  schemaFieldKey,
  schemaNumberProblem,
  schemaValuesWithDrafts,
  type SchemaRaw,
  type SchemaValue,
} from "./vrf-schema-save-ops";

function initial(fields: FieldSpec[], raw: SchemaRaw): Record<string, SchemaValue> {
  return Object.fromEntries(fields.map((f) => [schemaFieldKey(f), initialSchemaValue(f, raw)]));
}

function save(fields: FieldSpec[], raw: SchemaRaw, edits: Record<string, SchemaValue>, prefix: string[]) {
  const before = initial(fields, raw);
  return buildSchemaOps(fields, prefix, before, { ...before, ...edits });
}

const CLIENT_CLASS: FieldSpec = { op: "vrf_dhcp_subnet_client_class", label: "Client class", type: "text", path: ["client-class"] };
const PING_CHECK: FieldSpec = { op: "vrf_dhcp_subnet_ping_check", label: "Ping check", type: "toggle", path: ["ping-check"] };
const SUBNET = [CLIENT_CLASS, PING_CHECK];
const SUBNET_ID = ["BLUE", "LAN", "10.0.0.0/24"];

describe("VRF schema number fields", () => {
  const ID: FieldSpec = { op: "vrf_dhcp_subnet_id", label: "Subnet ID", type: "number", path: ["subnet-id"] };
  const options = sectionFields(dhcpEntities.DHCP_SHARED_NETWORK_GROUP.schema);
  const offset = options.find((f) => f.args?.[0] === "time-offset")!;

  it("takes whole numbers, and a minus sign on the time offset only", () => {
    for (const text of ["", "7", " 007 "]) assert.equal(schemaNumberProblem([ID], { [ID.op]: text }), null, text);
    for (const text of ["-7", "1e3", "1.5", "x"]) assert.equal(schemaNumberProblem([ID], { [ID.op]: text }), ID, text);
    const key = schemaFieldKey(offset);
    for (const text of ["-18000", "3600"]) assert.equal(schemaNumberProblem([offset], { [key]: text }), null, text);
    for (const text of ["-", "--1", "-1e3"]) assert.equal(schemaNumberProblem([offset], { [key]: text }), offset, text);
    assert.deepEqual(options.filter((f) => f.signed), [offset]);
  });

  it("compares and sends a padded number without its zeros", () => {
    assert.deepEqual(save([ID], { "subnet-id": "7" }, { [ID.op]: "007" }, SUBNET_ID), []);
    assert.deepEqual(save([ID], { "subnet-id": "7" }, { [ID.op]: " 08" }, SUBNET_ID), [
      { op: "set_vrf_dhcp_subnet_id", value: "BLUE,LAN,10.0.0.0/24,8" },
    ]);
    assert.deepEqual(save([offset], {}, { [schemaFieldKey(offset)]: "-18000" }, ["BLUE", "LAN"]).map((op) => op.value), [
      "BLUE,LAN,time-offset,-18000",
    ]);
    const stored = (value: string) => ({ option: { "time-offset": value } });
    assert.deepEqual(save([offset], stored("-18000"), { [schemaFieldKey(offset)]: "-018000" }, ["BLUE", "LAN"]), []);
    assert.deepEqual(save([offset], stored("0"), { [schemaFieldKey(offset)]: "-00" }, ["BLUE", "LAN"]), []);
  });
});

describe("VRF schema entity create", () => {
  it("creates an entity saved with no field filled, and nothing for a loaded one", () => {
    assert.deepEqual(schemaCreateOps("vrf_dhcp_subnet", SUBNET_ID), [
      { op: "set_vrf_dhcp_subnet", value: "BLUE,LAN,10.0.0.0/24" },
    ]);
    assert.deepEqual(schemaCreateOps(undefined, SUBNET_ID), []);
  });

  it("tells every editor whether its subject is on the device", () => {
    const read = (file: string) => readFileSync(new URL(`../../components/vrf/${file}`, import.meta.url), "utf8");
    // hasOwn: an entity named `constructor` is not on the device just because every object has that key.
    assert.match(
      read("schema/EntityListEditor.tsx"),
      /createOp=\{Object\.hasOwn\(entities, editId\) \? undefined : group\.createOp\}/,
    );
    assert.match(read("VrfDhcpTab.tsx"), /createOp=\{dhcp\?\.configured \? undefined : "vrf_dhcp"\}/);
    assert.match(read("VrfDhcpv6Tab.tsx"), /createOp=\{dhcpv6\?\.configured \? undefined : "vrf_dhcpv6"\}/);
  });
});

describe("VRF schema value fields", () => {
  it("sets a changed value, trimmed, and deletes a cleared one", () => {
    const stored = { "client-class": "A" };
    assert.deepEqual(save(SUBNET, stored, { [CLIENT_CLASS.op]: " B " }, SUBNET_ID), [
      { op: "set_vrf_dhcp_subnet_client_class", value: "BLUE,LAN,10.0.0.0/24,B" },
    ]);
    assert.deepEqual(save(SUBNET, stored, { [CLIENT_CLASS.op]: "  " }, SUBNET_ID), [
      { op: "delete_vrf_dhcp_subnet_client_class", value: "BLUE,LAN,10.0.0.0/24" },
    ]);
  });

  it("treats padding on a stored value as unchanged", () => {
    assert.deepEqual(save(SUBNET, { "client-class": "A" }, { [CLIENT_CLASS.op]: " A " }, SUBNET_ID), []);
  });

  it("sets and deletes a toggle by its own op", () => {
    assert.deepEqual(save(SUBNET, {}, { [PING_CHECK.op]: true }, SUBNET_ID), [
      { op: "set_vrf_dhcp_subnet_ping_check", value: "BLUE,LAN,10.0.0.0/24" },
    ]);
    assert.deepEqual(save(SUBNET, { "ping-check": {} }, { [PING_CHECK.op]: false }, SUBNET_ID), [
      { op: "delete_vrf_dhcp_subnet_ping_check", value: "BLUE,LAN,10.0.0.0/24" },
    ]);
  });

  it("emits nothing for blank input on unset leaves", () => {
    assert.deepEqual(save(SUBNET, {}, { [CLIENT_CLASS.op]: " " }, SUBNET_ID), []);
  });
});

describe("VRF schema op order and list compare", () => {
  const NAME_SERVER: FieldSpec = {
    op: "vrf_dhcp_subnet_option",
    args: ["name-server"],
    label: "name-server",
    type: "list",
    path: ["option", "name-server"],
  };

  it("emits nothing for an equal list in a new array", () => {
    const raw = { option: { "name-server": ["192.0.2.53"] } };
    const before = initial([NAME_SERVER], raw);
    const values = { [schemaFieldKey(NAME_SERVER)]: ["192.0.2.53"] };
    assert.deepEqual(buildSchemaOps([NAME_SERVER], ["BLUE", "LAN", "10.0.0.0/24"], before, values), []);
    assert.deepEqual(buildSchemaOps([NAME_SERVER], ["BLUE"], initial([NAME_SERVER], {}), { [schemaFieldKey(NAME_SERVER)]: [] }), []);
  });

  it("clears and re-adds a changed list, delete first", () => {
    const raw = { option: { "name-server": ["192.0.2.53"] } };
    assert.deepEqual(save([NAME_SERVER], raw, { [schemaFieldKey(NAME_SERVER)]: ["192.0.2.53", "192.0.2.54"] }, ["B", "N", "S"]), [
      { op: "delete_vrf_dhcp_subnet_option", value: "B,N,S,name-server" },
      { op: "set_vrf_dhcp_subnet_option", value: "B,N,S,name-server,192.0.2.53" },
      { op: "set_vrf_dhcp_subnet_option", value: "B,N,S,name-server,192.0.2.54" },
    ]);
  });

  it("deletes a list only where the device holds one", () => {
    const key = schemaFieldKey(NAME_SERVER);
    assert.deepEqual(save([NAME_SERVER], {}, { [key]: ["192.0.2.53"] }, ["B", "N", "S"]), [
      { op: "set_vrf_dhcp_subnet_option", value: "B,N,S,name-server,192.0.2.53" },
    ]);
    assert.deepEqual(save([NAME_SERVER], { option: { "name-server": ["192.0.2.53"] } }, { [key]: [] }, ["B", "N", "S"]), [
      { op: "delete_vrf_dhcp_subnet_option", value: "B,N,S,name-server" },
    ]);
  });
});

function sectionFields(sections: SectionSpec[]): FieldSpec[] {
  return sections.flatMap((s) => s.fields);
}

function groupFields(group: EntityGroupSpec): FieldSpec[] {
  return [...sectionFields(group.schema), ...(group.children ?? []).flatMap(groupFields)];
}

function allFields(): FieldSpec[] {
  const out: FieldSpec[] = [];
  for (const mod of [dhcpEntities, dhcpv6Entities, schemas]) {
    for (const value of Object.values(mod) as unknown[]) {
      if (Array.isArray(value)) out.push(...sectionFields(value as SectionSpec[]));
      else if (value && typeof value === "object" && "schema" in value) out.push(...groupFields(value as EntityGroupSpec));
    }
  }
  return out;
}

// Lab leaf names that hold a secret under `vrf name <vrf>`.
const SECRET_LEAVES = new Set(["password", "plaintext-password", "md5", "md5-key", "secret"]);

describe("VRF schema fields", () => {
  it("hold no secret leaf: the schema editor has no mask handling", () => {
    const fields = allFields();
    assert.ok(fields.length > 0);
    const secret = fields.filter((f) => SECRET_LEAVES.has(f.path[f.path.length - 1]));
    assert.deepEqual(secret.map((f) => f.op), []);
  });

  it("no longer carry VRF OSPF ops: the OSPF tab is the global OSPF screen", () => {
    assert.deepEqual(allFields().filter((f) => f.op.startsWith("vrf_ospf_")).map((f) => f.op), []);
  });

  it("no longer carry VRF OSPFv3 ops: the OSPFv3 tab is the global OSPFv3 screen", () => {
    assert.deepEqual(allFields().filter((f) => f.op.startsWith("vrf_ospfv3_")).map((f) => f.op), []);
  });
});

describe("VRF schema list add boxes", () => {
  const SERVERS: FieldSpec = {
    op: "vrf_dhcp_subnet_option", args: ["name-server"], label: "name-server", type: "list", path: ["option", "name-server"],
  };
  const fields = [CLIENT_CLASS, SERVERS];
  const key = schemaFieldKey(SERVERS);
  const values = { [CLIENT_CLASS.op]: "A", [key]: ["192.0.2.1"] };

  it("merges a list field's typed text once, trimmed", () => {
    assert.deepEqual(schemaValuesWithDrafts(fields, values, { [key]: " 192.0.2.2 " }), { ...values, [key]: ["192.0.2.1", "192.0.2.2"] });
  });

  it("ignores a blank box, a value already listed and text held for a field that is no list", () => {
    assert.deepEqual(schemaValuesWithDrafts(fields, values, {}), values);
    assert.deepEqual(schemaValuesWithDrafts(fields, values, { [key]: "  " }), values);
    assert.deepEqual(schemaValuesWithDrafts(fields, values, { [key]: " 192.0.2.1" }), values);
    assert.deepEqual(schemaValuesWithDrafts(fields, values, { [CLIENT_CLASS.op]: "B" }), values);
  });

  it("emits the typed value with the list", () => {
    const before = { [CLIENT_CLASS.op]: "A", [key]: ["192.0.2.1"] };
    assert.deepEqual(buildSchemaOps(fields, SUBNET_ID, before, schemaValuesWithDrafts(fields, before, { [key]: "192.0.2.2" })), [
      { op: "delete_vrf_dhcp_subnet_option", value: "BLUE,LAN,10.0.0.0/24,name-server" },
      { op: "set_vrf_dhcp_subnet_option", value: "BLUE,LAN,10.0.0.0/24,name-server,192.0.2.1" },
      { op: "set_vrf_dhcp_subnet_option", value: "BLUE,LAN,10.0.0.0/24,name-server,192.0.2.2" },
    ]);
  });
});
