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
  schemaDescriptionProblem,
  schemaFieldKey,
  schemaNumberProblem,
  schemaValuesWithDrafts,
  type SchemaRaw,
  type SchemaValue,
} from "./vrf-schema-save-ops";
import type { NumberRange } from "@/lib/validators/number-range";
import type { VrfDhcpRanges, VrfDhcpv6Ranges } from "./vrf";

function initial(fields: FieldSpec<string>[], raw: SchemaRaw): Record<string, SchemaValue> {
  return Object.fromEntries(fields.map((f) => [schemaFieldKey(f), initialSchemaValue(f, raw)]));
}

function save(fields: FieldSpec<string>[], raw: SchemaRaw, edits: Record<string, SchemaValue>, prefix: string[]) {
  const before = initial(fields, raw);
  return buildSchemaOps(fields, prefix, before, { ...before, ...edits });
}

const CLIENT_CLASS: FieldSpec<string> = { op: "vrf_dhcp_subnet_client_class", label: "Client class", type: "text", path: ["client-class"] };
const PING_CHECK: FieldSpec<string> = { op: "vrf_dhcp_subnet_ping_check", label: "Ping check", type: "toggle", path: ["ping-check"] };
const SUBNET = [CLIENT_CLASS, PING_CHECK];
const SUBNET_ID = ["BLUE", "LAN", "10.0.0.0/24"];

// Served by `GET /vyos/vrf/capabilities` on 1.5.
const U32 = 4294967295;
const DHCP_RANGES: VrfDhcpRanges = {
  lease: { min: 0, max: U32 },
  subnet_id: { min: 1, max: U32 - 1 },
  client_prefix_length: { min: 0, max: 32 },
  bootfile_size: { min: 1, max: 16 },
  interface_mtu: { min: 576, max: 16000 },
  ipv6_only_preferred: { min: 0, max: U32 },
  ddns_ttl_percent: { min: 1, max: 100 },
  ddns_dns_server_id: { min: 1, max: 999999 },
  ddns_dns_server_port: { min: 1, max: 65535 },
};
const DHCPV6_RANGES: VrfDhcpv6Ranges = {
  preference: { min: 0, max: 255 },
  lease_time: { min: 1, max: U32 },
  info_refresh_time: { min: 1, max: U32 },
  subnet_id: { min: 1, max: U32 - 1 },
  pd_delegated_length: { min: 32, max: 96 },
  pd_prefix_length: { min: 32, max: 64 },
  pd_excluded_prefix_length: { min: 33, max: 128 },
};

describe("VRF schema number fields", () => {
  const ID: FieldSpec<"subnet_id"> = {
    op: "vrf_dhcp_subnet_id", label: "Subnet ID", type: "number", rangeKey: "subnet_id", path: ["subnet-id"],
  };
  const options = sectionFields(dhcpEntities.DHCP_SHARED_NETWORK_GROUP.schema);
  const offset = options.find((f) => f.args?.[0] === "time-offset")!;
  const idProblem = (text: string, ranges = DHCP_RANGES) => schemaNumberProblem([ID], { [ID.op]: text }, ranges);

  const SERVICES: [string, FieldSpec<string>[], Record<string, NumberRange>][] = [
    [
      "dhcp",
      [
        ...sectionFields(schemas.DHCP_SCHEMA),
        ...groupFields(dhcpEntities.DHCP_SHARED_NETWORK_GROUP),
        ...groupFields(dhcpEntities.DHCP_CLIENT_CLASS_GROUP),
      ],
      DHCP_RANGES,
    ],
    [
      "dhcpv6",
      [...sectionFields(schemas.DHCPV6_SCHEMA), ...groupFields(dhcpv6Entities.DHCPV6_SHARED_NETWORK_GROUP)],
      DHCPV6_RANGES,
    ],
  ];
  // The `numeric --range` leaves of the 1.5 lab tree the schemas edit.
  const LAB_NUMBERS: Record<string, string[]> = {
    dhcp: ["bootfile-size", "client-prefix-length", "interface-mtu", "ipv6-only-preferred", "lease", "subnet-id", "ttl-percent"],
    dhcpv6: [
      "default", "delegated-length", "excluded-prefix-length", "info-refresh-time", "maximum", "minimum",
      "preference", "prefix-length", "subnet-id",
    ],
  };

  for (const [service, fields, ranges] of SERVICES) {
    it(`bounds every ${service} number leaf of the lab by a served key`, () => {
      assert.equal(fields.length, allFields().filter((f) => f.op.startsWith(`vrf_${service}_`)).length);
      const numbers = fields.filter((f) => f.type === "number");
      assert.deepEqual([...new Set(numbers.map((f) => f.path[f.path.length - 1]))].sort(), LAB_NUMBERS[service]);
      for (const field of fields) {
        if (field.type !== "number") continue;
        const range = ranges[field.rangeKey];
        assert.ok(range, `${field.op} ${field.rangeKey}`);
        const key = schemaFieldKey(field);
        const problem = (value: number) => schemaNumberProblem([field], { [key]: String(value) }, ranges);
        assert.equal(problem(range.min), null, key);
        assert.equal(problem(range.max), null, key);
        assert.deepEqual(problem(range.min - 1), { problem: "rangeError", params: range, field }, key);
        assert.deepEqual(problem(range.max + 1), { problem: "rangeError", params: range, field }, key);
      }
    });
  }

  it("offers the served values of every leaf with a fixed set", () => {
    const fields = allFields();
    const picks = [...new Set(
      fields.filter((f) => f.valuesKey).map((f) => `${f.args?.[0] ?? f.path.join(" ")} ${f.type} ${f.valuesKey}`),
    )];
    assert.deepEqual(picks, [
      "time-zone select time_zone",
      "high-availability mode select ha_mode",
      "high-availability status select ha_status",
      "send-updates select ddns_toggle",
      "conflict-resolution select ddns_toggle",
      "update-on-renew select ddns_toggle",
      "replace-client-name select ddns_replace_client_name",
      "override-client-update select ddns_toggle",
      "override-no-update select ddns_toggle",
    ]);
    // A select has no list of its own: each one names the served list it offers.
    assert.deepEqual(fields.filter((f) => (f.type === "select") !== Boolean(f.valuesKey)).map((f) => f.op), []);
    // Only the DHCP tab is given the lists; the entity dialogs and the nested lists pass them on.
    assert.deepEqual(fields.filter((f) => f.valuesKey && !f.op.startsWith("vrf_dhcp_")).map((f) => f.op), []);
    const read = (file: string) => readFileSync(new URL(`../../components/vrf/${file}`, import.meta.url), "utf8");
    assert.equal(read("VrfDhcpTab.tsx").match(/valueLists=\{values\}/g)?.length, 2);
    assert.equal(read("schema/EntityListEditor.tsx").match(/valueLists=\{valueLists\}/g)?.length, 2);
  });

  it("takes whole numbers inside the served bounds", () => {
    for (const text of ["", "7", " 007 "]) assert.equal(idProblem(text), null, text);
    for (const text of ["-7", "1e3", "1.5", "x", "0"]) {
      assert.deepEqual(idProblem(text), { problem: "rangeError", params: DHCP_RANGES.subnet_id, field: ID }, text);
    }
    const narrow = { min: 1, max: 5 };
    assert.deepEqual(idProblem("7", { ...DHCP_RANGES, subnet_id: narrow }), { problem: "rangeError", params: narrow, field: ID });
  });

  it("takes a minus sign and any whole number on the time offset only", () => {
    const key = schemaFieldKey(offset);
    const problem = (text: string) => schemaNumberProblem([offset], { [key]: text }, DHCP_RANGES);
    for (const text of ["", "-18000", "3600"]) assert.equal(problem(text), null, text);
    for (const text of ["-", "--1", "-1e3"]) assert.deepEqual(problem(text), { problem: "wholeNumber", params: {}, field: offset }, text);
    const signed = allFields().filter((f) => f.type === "signed");
    assert.deepEqual([...new Set(signed.map((f) => f.path.join(" ")))], ["option time-offset"]);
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

describe("VRF schema editors", () => {
  const read = (file: string) => readFileSync(new URL(`../../components/vrf/${file}`, import.meta.url), "utf8");

  it("check every save and bound every number field with the ranges they are given", () => {
    const editor = read("schema/SchemaEditor.tsx");
    assert.match(editor, /schemaNumberProblem\(allFields, values, ranges\)/);
    assert.match(editor, /tc\(badNumber\.problem, \{ field: st\.field\(scope, badNumber\.field\), \.\.\.badNumber\.params \}\)/);
    assert.match(editor, /range=\{field\.type === "number" \? ranges\[field\.rangeKey\] : null\}/);
    // The entity editor and the nested child list.
    assert.equal(read("schema/EntityListEditor.tsx").match(/ranges=\{ranges\}/g)?.length, 2);
  });

  it("render only with the bounds the capabilities serve", () => {
    const content = read("VrfContent.tsx");
    for (const service of ["dhcp", "dhcpv6"]) {
      assert.ok(content.includes(`{optionalTabs.${service} && capabilities.${service} && (`), service);
      assert.ok(content.includes(`ranges={capabilities.${service}.ranges}`), service);
    }
    for (const tab of ["VrfDhcpTab.tsx", "VrfDhcpv6Tab.tsx"]) {
      assert.equal(read(tab).match(/ranges=\{ranges\}/g)?.length, 2, tab);
    }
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
  const NAME_SERVER: FieldSpec<string> = {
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

function sectionFields<K extends string>(sections: SectionSpec<K>[]): FieldSpec<K>[] {
  return sections.flatMap((s) => s.fields);
}

function groupFields<K extends string>(group: EntityGroupSpec<K>): FieldSpec<K>[] {
  return [...sectionFields(group.schema), ...(group.children ?? []).flatMap(groupFields)];
}

function allFields(): FieldSpec<string>[] {
  const out: FieldSpec<string>[] = [];
  for (const mod of [dhcpEntities, dhcpv6Entities, schemas]) {
    for (const value of Object.values(mod) as unknown[]) {
      if (Array.isArray(value)) out.push(...sectionFields(value as SectionSpec<string>[]));
      else if (value && typeof value === "object" && "schema" in value) out.push(...groupFields(value as EntityGroupSpec<string>));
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
  const SERVERS: FieldSpec<string> = {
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

describe("VRF schema description fields", () => {
  const fields = [
    ...groupFields(dhcpEntities.DHCP_SHARED_NETWORK_GROUP),
    ...groupFields(dhcpv6Entities.DHCPV6_SHARED_NETWORK_GROUP),
  ];
  const descriptions = fields.filter((f) => f.path.at(-1) === "description");

  it("go through the shared description check, each of them", () => {
    assert.equal(descriptions.length, 4);
    for (const field of descriptions) {
      const problem = (value: string) => schemaDescriptionProblem([field], { [schemaFieldKey(field)]: value });
      assert.equal(problem("中".repeat(85)), null, field.op);
      assert.deepEqual(problem("中".repeat(86)), { problem: "descriptionTooLong", params: { max: 255 } }, field.op);
      assert.deepEqual(problem("it's"), { problem: "descriptionQuote", params: { character: "'" } }, field.op);
      assert.deepEqual(problem("a\nb"), { problem: "descriptionMultiline", params: {} }, field.op);
    }
  });

  it("leave every other text field alone", () => {
    const others = fields.filter((f) => f.type === "text" && !descriptions.includes(f));
    assert.ok(others.length > 0);
    const values = Object.fromEntries(others.map((f) => [schemaFieldKey(f), "x".repeat(300)]));
    assert.equal(schemaDescriptionProblem(others, values), null);
  });

  it("are checked by the editor before it saves", () => {
    const editor = readFileSync(new URL("../../components/vrf/schema/SchemaEditor.tsx", import.meta.url), "utf8");
    assert.match(editor, /schemaDescriptionProblem\(allFields, values\)/);
  });
});
