import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { DhcpCatalogLeaf } from "@/lib/api/dhcp-server";
import { catalogCreateOps, catalogDraftFrom, catalogOps, catalogProblem, editMultiRow, keptListValues } from "./dhcp-catalog";

const leaves: DhcpCatalogLeaf[] = [
  {
    token: "ignore-client-id",
    kind: "flag",
    choices: [],
    group: "subnet",
    range: null,
  },
  {
    token: "bootfile-size",
    kind: "text",
    choices: [],
    group: "options",
    range: { min: 1, max: 16 },
  },
  {
    token: "pop-server",
    kind: "multi",
    choices: [],
    group: "options",
    range: null,
  },
  {
    token: "static-route",
    kind: "route",
    choices: [],
    group: "options",
    range: null,
  },
];

describe("catalogOps", () => {
  it("sets ignore-client-id when the operator turns it on", () => {
    const original = catalogDraftFrom(leaves, {});
    const draft = { ...original, "ignore-client-id": true };
    assert.deepEqual(
      catalogOps("set_subnet_catalog", "delete_subnet_catalog", leaves, original, draft),
      [{ op: "set_subnet_catalog", value: "ignore-client-id" }],
    );
  });

  it("deletes a cleared text leaf and keeps an unchanged one", () => {
    const original = catalogDraftFrom(leaves, { "bootfile-size": "4" });
    const draft = { ...original, "bootfile-size": "" };
    assert.deepEqual(
      catalogOps("set_subnet_catalog", "delete_subnet_catalog", leaves, original, draft),
      [{ op: "delete_subnet_catalog", value: "bootfile-size" }],
    );
  });

  it("diffs multi values and prefixes a range id", () => {
    const original = catalogDraftFrom(leaves, { "pop-server": ["192.0.2.1"] });
    const draft = { ...original, "pop-server": ["192.0.2.2"] };
    assert.deepEqual(
      catalogOps("set_range_catalog", "delete_range_catalog", leaves, original, draft, "0"),
      [
        { op: "delete_range_catalog", value: "0|pop-server|192.0.2.1" },
        { op: "set_range_catalog", value: "0|pop-server|192.0.2.2" },
      ],
    );
  });

  it("emits a static route as prefix and next hop", () => {
    const draft = catalogDraftFrom(leaves, {});
    draft["static-route"] = [{ prefix: "10.0.0.0/24", next_hop: "192.0.2.1" }];
    assert.deepEqual(catalogCreateOps("set_subnet_catalog", leaves, draft), [
      { op: "set_subnet_catalog", value: "static-route|10.0.0.0/24|192.0.2.1" },
    ]);
  });

  it("keeps a blank multi row through the filter that feeds the field", () => {
    const edited = editMultiRow(["192.0.2.1", "192.0.2.2"], 1, "");
    assert.deepEqual(keptListValues(edited), ["192.0.2.1", ""]);
    assert.deepEqual(keptListValues(["192.0.2.1", ""]), ["192.0.2.1", ""]);
  });
});

describe("catalogProblem", () => {
  const size = (value: string) => ({ ...catalogDraftFrom(leaves, {}), "bootfile-size": value });

  it("names a numeric leaf outside the range it carries", () => {
    for (const bad of ["0", "17", "64e", "1.5", "-1", "abc"]) {
      assert.deepEqual(catalogProblem(leaves, size(bad)), { problem: "rangeError", params: { min: 1, max: 16 }, token: "bootfile-size" }, bad);
    }
    for (const ok of ["", " ", "1", "16", " 04 "]) assert.equal(catalogProblem(leaves, size(ok)), null, ok);
  });

  it("follows the served range and skips a leaf with none", () => {
    const wider = leaves.map((leaf) => (leaf.range ? { ...leaf, range: { min: 1, max: 32 } } : leaf));
    assert.equal(catalogProblem(wider, size("17")), null);
    assert.equal(catalogProblem(leaves.map((leaf) => ({ ...leaf, range: null })), size("abc")), null);
  });

  it("names a value the lab validator of its leaf refuses, and a quote in any text", () => {
    const text = (token: DhcpCatalogLeaf["token"], kind: "text" | "multi" = "text"): DhcpCatalogLeaf => ({
      token, kind, choices: [], group: "options", range: null,
    });
    const cases: [DhcpCatalogLeaf, string[], string[]][] = [
      [text("bootfile-name"), ["pxe/a b.0", "x".repeat(253)], ["é", "x".repeat(254), "a'b"]],
      [text("bootfile-server"), ["192.0.2.1", "boot.lan"], ["a b", "2001:db8::1"]],
      [text("tftp-server-name"), ["192.0.2.1", "tftp.lan"], ["a b"]],
      [text("time-offset"), ["-18000", "0"], ["abc", "+1", "1.5", "-"]],
      [text("server-identifier"), ["192.0.2.1"], ["router", "192.0.2.01"]],
      [text("qualifying-suffix"), ["lan.example"], ["-lan", "a_b"]],
      [text("captive-portal"), ["http://a/b?c=d e"], [`a'b`, `a"b`]],
      [text("hostname-char-set"), ["[^A-Za-z0-9.-]"], [`["]`]],
      [text("pop-server", "multi"), ["192.0.2.1"], ["mail.lan"]],
      [text("domain-search", "multi"), ["lan.example"], ["a b"]],
    ];
    for (const [leaf, good, bad] of cases) {
      const found = (value: string) => catalogProblem([leaf], { [leaf.token]: leaf.kind === "multi" ? [" ", value] : value });
      for (const value of ["", ...good]) assert.equal(found(value), null, `${leaf.token} ${value}`);
      for (const value of bad) assert.deepEqual(found(value), { problem: "catalog.valueInvalid", params: { value }, token: leaf.token });
    }
  });

  it("refuses half a static route instead of dropping or deleting it", () => {
    const routes = (prefix: string, next_hop: string) =>
      catalogProblem(leaves, { ...catalogDraftFrom(leaves, {}), "static-route": [{ prefix, next_hop }] });
    assert.equal(routes("10.0.0.0/24", "192.0.2.1"), null);
    assert.equal(routes(" ", ""), null);
    assert.deepEqual(routes("10.0.0.0/24", ""), { problem: "catalog.routeIncomplete", params: {} });
    assert.deepEqual(routes("", "192.0.2.1"), { problem: "catalog.routeIncomplete", params: {} });
    assert.deepEqual(routes("10.0.0.1/24", "192.0.2.1"), { problem: "catalog.valueInvalid", params: { value: "10.0.0.1/24" }, token: "static-route" });
    assert.deepEqual(routes("10.0.0.0/24", "gw"), { problem: "catalog.valueInvalid", params: { value: "gw" }, token: "static-route" });
  });

  it("refuses a route prefix listed twice instead of keeping the last next hop", () => {
    const rows = [{ prefix: "10.0.0.0/24", next_hop: "192.0.2.1" }, { prefix: " 10.0.0.0/24 ", next_hop: "192.0.2.2" }];
    const draft = { ...catalogDraftFrom(leaves, {}), "static-route": rows };
    assert.deepEqual(catalogProblem(leaves, draft), { problem: "catalog.routeTwice", params: { value: "10.0.0.0/24" } });
  });

  it("sends a padded number plain and reads it equal to the stored one", () => {
    const original = catalogDraftFrom(leaves, { "bootfile-size": "4" });
    const ops = (value: string) => catalogOps("set_range_catalog", "delete_range_catalog", leaves, original, { ...original, "bootfile-size": value }, "0");
    assert.deepEqual(ops("004"), []);
    assert.deepEqual(ops("008"), [{ op: "set_range_catalog", value: "0|bootfile-size|8" }]);
  });

  it("runs in every dialog that saves catalog options, before the save", () => {
    for (const [file, name] of [
      ["DHCPServerModal", "subnetLeaves"], ["RangeModal", "rangeLeaves"], ["StaticMappingModal", "mappingLeaves"],
      ["DHCPNetworkOptionsModal", "leaves"], ["DHCPServerSettingsModal", "globalLeaves"],
    ]) {
      const source = readFileSync(`src/components/service/dhcp-server/${file}.tsx`, "utf8");
      const check = source.indexOf(`catalogProblem(${name}, catalogDraft);`);
      assert.ok(check > 0 && check < source.search(/catalog(?:Create)?Ops\(/), file);
      assert.ok(source.includes("setError(problemText(badOption));\n      return;"), file);
    }
    const fields = readFileSync("src/components/service/dhcp-server/DhcpCatalogFields.tsx", "utf8");
    assert.match(fields, /leaf\.range \|\| signed \? \(\s*<NumberField\b(?:(?!\/>)[\s\S])*signed=\{signed\}/);
    assert.ok(fields.includes('const signed = leaf.token === "time-offset";'));
    const subnet = readFileSync("src/components/service/dhcp-server/DHCPServerModal.tsx", "utf8");
    assert.match(subnet, /<NumberField\b(?:(?!\/>)[\s\S])*id="timeOffset"(?:(?!\/>)[\s\S])*\n\s*signed\n/);
  });

  it("picks a client class from the configured ones, in the subnet and the range dialog", () => {
    const fields = readFileSync("src/components/service/dhcp-server/DhcpCatalogFields.tsx", "utf8");
    assert.ok(fields.includes("const names = picks[leaf.token] ?? (leaf.choices.length > 0 ? leaf.choices : null);"));
    assert.match(fields, /\) : names \? \([\s\S]*?<NamedListSelect[\s\S]*?names=\{names\}/);
    const content = readFileSync("src/components/service/dhcp-server/DHCPServerContent.tsx", "utf8");
    assert.ok(content.includes("const clientClassNames = (config?.client_classes ?? []).map((item) => item.name);"));
    for (const file of ["DHCPServerModal", "RangeModal"]) {
      const source = readFileSync(`src/components/service/dhcp-server/${file}.tsx`, "utf8");
      assert.ok(source.includes('picks={{ "client-class": clientClasses }}'), file);
      assert.match(content, new RegExp(`<${file}\\b(?:(?!\\/>)[\\s\\S])*?clientClasses=\\{clientClassNames\\}`), file);
    }
  });
});
