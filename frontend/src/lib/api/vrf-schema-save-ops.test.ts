import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as dhcpEntities from "@/components/vrf/schema/dhcpEntities";
import * as dhcpv6Entities from "@/components/vrf/schema/dhcpv6Entities";
import * as ospfv3Entities from "@/components/vrf/schema/ospfv3Entities";
import * as schemas from "@/components/vrf/schema/schemas";
import type { EntityGroupSpec, FieldSpec, SectionSpec } from "@/components/vrf/schema/types";
import {
  buildSchemaOps,
  initialSchemaValue,
  schemaFieldKey,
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

const AREA: FieldSpec = { op: "vrf_ospfv3_interface_area", label: "Area", type: "text", path: ["area"] };
const PASSIVE: FieldSpec = { op: "vrf_ospfv3_interface_passive", label: "Passive", type: "toggle", path: ["passive"] };
const INTERFACE = [AREA, PASSIVE];
const IFACE = ["BLUE", "eth1"];

describe("VRF schema value fields", () => {
  it("sets a changed value, trimmed, and deletes a cleared one", () => {
    const stored = { area: "0" };
    assert.deepEqual(save(INTERFACE, stored, { [AREA.op]: " 1 " }, IFACE), [
      { op: "set_vrf_ospfv3_interface_area", value: "BLUE,eth1,1" },
    ]);
    assert.deepEqual(save(INTERFACE, stored, { [AREA.op]: "  " }, IFACE), [
      { op: "delete_vrf_ospfv3_interface_area", value: "BLUE,eth1" },
    ]);
  });

  it("treats padding on a stored value as unchanged", () => {
    assert.deepEqual(save(INTERFACE, { area: "0" }, { [AREA.op]: " 0 " }, IFACE), []);
  });

  it("sets and deletes a toggle by its own op", () => {
    assert.deepEqual(save(INTERFACE, {}, { [PASSIVE.op]: true }, IFACE), [
      { op: "set_vrf_ospfv3_interface_passive", value: "BLUE,eth1" },
    ]);
    assert.deepEqual(save(INTERFACE, { passive: {} }, { [PASSIVE.op]: false }, IFACE), [
      { op: "delete_vrf_ospfv3_interface_passive", value: "BLUE,eth1" },
    ]);
  });

  it("emits nothing for blank input on unset leaves", () => {
    assert.deepEqual(save(INTERFACE, {}, { [AREA.op]: " " }, IFACE), []);
  });
});

describe("VRF schema op order and list compare", () => {
  const NAME_SERVER: FieldSpec = {
    op: "vrf_dhcp_subnet_option",
    args: ["name-server"],
    label: "name-server",
    type: "list",
    listClearAll: true,
    path: ["option", "name-server"],
  };

  it("emits nothing for an equal list in a new array", () => {
    const raw = { option: { "name-server": ["192.0.2.53"] } };
    const before = initial([NAME_SERVER], raw);
    const values = { [schemaFieldKey(NAME_SERVER)]: ["192.0.2.53"] };
    assert.deepEqual(buildSchemaOps([NAME_SERVER], ["BLUE", "LAN", "10.0.0.0/24"], before, values), []);
    assert.deepEqual(buildSchemaOps([NAME_SERVER], ["BLUE"], initial([NAME_SERVER], {}), { [schemaFieldKey(NAME_SERVER)]: [] }), []);
  });

  it("clears and re-adds a changed clear-all list, delete first", () => {
    const raw = { option: { "name-server": ["192.0.2.53"] } };
    assert.deepEqual(save([NAME_SERVER], raw, { [schemaFieldKey(NAME_SERVER)]: ["192.0.2.53", "192.0.2.54"] }, ["B", "N", "S"]), [
      { op: "delete_vrf_dhcp_subnet_option", value: "B,N,S,name-server" },
      { op: "set_vrf_dhcp_subnet_option", value: "B,N,S,name-server,192.0.2.53" },
      { op: "set_vrf_dhcp_subnet_option", value: "B,N,S,name-server,192.0.2.54" },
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
  for (const mod of [dhcpEntities, dhcpv6Entities, ospfv3Entities, schemas]) {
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
});
