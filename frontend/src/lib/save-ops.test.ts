import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  addedValues, byKey, deletesFirst, flag, invertibleText, leaf, multi, op, rawLeaf, requiredLeaf, text, textList, textOrNull, texts, wholeLeaf,
  type SaveOp,
} from "./save-ops";
import { canonicalPrefix } from "./validators/ip-address";

const ops = (build: (out: SaveOp[]) => void): SaveOp[] => {
  const out: SaveOp[] = [];
  build(out);
  return out;
};

describe("save-ops values", () => {
  it("reads text trimmed, and an unset value as blank", () => {
    assert.deepEqual([text(" a "), text(null), text(undefined), text(0)], ["a", "", "", "0"]);
    assert.deepEqual([textOrNull(" "), textOrNull(" a")], [null, "a"]);
    assert.deepEqual([invertibleText(" ! "), invertibleText(" !eth0")], ["", "!eth0"]);
  });

  it("keeps repeats for the duplicate checks and drops them for the emits", () => {
    assert.deepEqual(texts([" a", "", "a", null]), ["a", "a"]);
    assert.deepEqual(textList([" a", "", "a", "b"]), ["a", "b"]);
    assert.deepEqual(textList(["2001:DB8::1", "2001:db8:0::1"], canonicalPrefix), ["2001:DB8::1"]);
    assert.deepEqual([texts(null), textList(undefined)], [[], []]);
  });

  it("names the values an edit adds, once each", () => {
    assert.deepEqual(addedValues(["a"], [" a", "b", "b "]), ["b"]);
    assert.deepEqual(addedValues(["2001:db8::1"], ["2001:DB8:0::1", "::2"], canonicalPrefix), ["::2"]);
    assert.deepEqual(addedValues(null, ["a"]), ["a"]);
  });

  it("indexes rows by the trimmed key, the last row of a key winning", () => {
    assert.deepEqual([...byKey([{ id: " 1 ", v: 1 }, { id: "1", v: 2 }], (row) => row.id)], [["1", { id: "1", v: 2 }]]);
  });
});

describe("save-ops ops", () => {
  it("packs the arguments with the separator, and none as no value", () => {
    assert.deepEqual(op("a"), { op: "a" });
    assert.deepEqual(op("a", []), { op: "a" });
    assert.deepEqual(op("a", null), { op: "a" });
    assert.deepEqual(op("a", ["x", "y"]), { op: "a", value: "x,y" });
    assert.deepEqual(op("a", ["x", "y"], "|"), { op: "a", value: "x|y" });
  });

  it("leaf sets a change, deletes a cleared value and skips an equal one", () => {
    assert.deepEqual(ops((o) => leaf(o, "set", "del", "a", " a ")), []);
    assert.deepEqual(ops((o) => leaf(o, "set", "del", null, "  ")), []);
    assert.deepEqual(ops((o) => leaf(o, "set", "del", 1, "2")), [{ op: "set", value: "2" }]);
    assert.deepEqual(ops((o) => leaf(o, "set", "del", "a", "")), [{ op: "del" }]);
    assert.deepEqual(ops((o) => leaf(o, "set", "del", "a", "b", "t")), [{ op: "set", value: "t,b" }]);
    assert.deepEqual(ops((o) => leaf(o, "set", "del", "a", null, ["t", "u"], ":")), [{ op: "del", value: "t:u" }]);
  });

  it("rawLeaf sends outer spaces as typed and reads a blank as cleared", () => {
    assert.deepEqual(ops((o) => rawLeaf(o, "set", "del", "a", " a ", "t")), [{ op: "set", value: "t, a " }]);
    assert.deepEqual(ops((o) => rawLeaf(o, "set", "del", "a", "  ")), [{ op: "del" }]);
    assert.deepEqual(ops((o) => rawLeaf(o, "set", "del", null, "  ")), []);
  });

  it("wholeLeaf compares and sends a number without its padding", () => {
    assert.deepEqual(ops((o) => wholeLeaf(o, "set", "del", "10", "010")), []);
    assert.deepEqual(ops((o) => wholeLeaf(o, "set", "del", "010", "020")), [{ op: "set", value: "20" }]);
  });

  it("requiredLeaf never deletes", () => {
    assert.deepEqual(ops((o) => requiredLeaf(o, "set", "a", " ")), []);
    assert.deepEqual(ops((o) => requiredLeaf(o, "set", "a", "b", "t", "|")), [{ op: "set", value: "t|b" }]);
  });

  it("flag sends only a change, unset being off", () => {
    assert.deepEqual(ops((o) => flag(o, "set", "del", undefined, false)), []);
    assert.deepEqual(ops((o) => flag(o, "set", "del", null, true)), [{ op: "set" }]);
    assert.deepEqual(ops((o) => flag(o, "set", "del", true, false, ["t", "u"], "|")), [{ op: "del", value: "t|u" }]);
  });

  it("multi deletes the removed values, then sets the added ones", () => {
    assert.deepEqual(ops((o) => multi(o, "set", "del", ["a", "b"], [" b", "c", "c"], { target: "t" })), [
      { op: "del", value: "t,a" },
      { op: "set", value: "t,c" },
    ]);
  });

  it("multi clears an emptied list with one op where the leaf has one", () => {
    assert.deepEqual(ops((o) => multi(o, "set", "del", ["a", "b"], [" "], { clearOp: "all", target: "t" })), [{ op: "all", value: "t" }]);
    assert.deepEqual(ops((o) => multi(o, "set", "del", ["a"], [])), [{ op: "del", value: "a" }]);
    assert.deepEqual(ops((o) => multi(o, "set", "del", [], [], { clearOp: "all" })), []);
  });

  it("multi compares by key, deletes the stored spelling and keeps one of two", () => {
    const key = canonicalPrefix;
    const [long, short] = ["2001:DB8:0::1", "2001:db8::1"];
    assert.deepEqual(ops((o) => multi(o, "set", "del", [long], [short], { key })), []);
    assert.deepEqual(ops((o) => multi(o, "set", "del", [long], ["::2"], { key })), [
      { op: "del", value: long },
      { op: "set", value: "::2" },
    ]);
    assert.deepEqual(ops((o) => multi(o, "set", "del", [long, short], [long, short], { key })), []);
    assert.deepEqual(ops((o) => multi(o, "set", "del", [long, short], [short], { key })), [{ op: "del", value: long }]);
    assert.deepEqual(ops((o) => multi(o, "set", "del", [long, short], ["2001:db8:0:0::1"], { key })), [{ op: "del", value: short }]);
  });

  it("deletesFirst keeps each group in order", () => {
    assert.deepEqual(deletesFirst([{ op: "set_a" }, { op: "delete_b" }, { op: "set_c" }, { op: "delete_d" }]).map((o) => o.op), [
      "delete_b", "delete_d", "set_a", "set_c",
    ]);
  });
});

// The scan reads every source file and fails on one that writes a helper out again. It sees a copy by
// its text, so one built another way (an object of closures, a check split over two functions) passes.
const SRC = fileURLToPath(new URL("..", import.meta.url));
const HOME = "lib/save-ops.ts";

interface Shape {
  pattern: RegExp;
  /** Private copies this module replaced. */
  copies: string[];
  /** Text that looks alike and is something else. */
  others: string[];
  /** Files that hold the shape for a reason the module does not cover. */
  exempt: Record<string, string>;
}

const SHAPES: Record<string, Shape> = {
  "a helper under its own name": {
    pattern:
      /(?:^|\n)(?:export )?(?:async )?(?:function (?:leaf|rawLeaf|wholeLeaf|requiredLeaf|flag|multi|text|texts|textList|textOrNull|addedValues|byKey|withTarget|deletesFirst)\b|const (?:leaf|flag|multi|text|texts|textList|textOrNull|deletesFirst) = \([^)]*\)[^=\n]*=>)/,
    copies: [
      "\nfunction leaf(ops: Op[], setOp: string): void {",
      "\nexport function text(value: string): string {",
      "\nfunction byKey<T>(rows: T[]) {",
      "\nconst text = (value: string | null | undefined): string => (value ?? \"\").trim();",
      "\nconst deletesFirst = (ops: Ops): Ops => [];",
    ],
    others: ["\n  const flag = (name: string) => flagPart(name);", "\nfunction textLeafLabel() {", "\nconst text = value.trim();"],
    exempt: {},
  },
  "a leaf that picks its set or delete op": {
    pattern:
      /\.push\(\s*[\w.]+\s*\?\s*(?:\{ op: |op\()(?:setOp|`set_|"set_)[^;]*?:\s*(?:\{ op: |op\()(?:deleteOp|delOp|`delete_|"delete_)|\.push\(\{ op: [\w.]+ \? (?:setOp|"set_\w+"|`set_[^`]*`) : (?:deleteOp|"delete_\w+"|`delete_[^`]*`)/,
    copies: [
      "ops.push(now ? { op: setOp, value: now } : { op: deleteOp });",
      "ops.push(a ? { op: setOp, value: `${number}|${a}` } : { op: deleteOp, value: number });",
      "ops.push(now ? { op: `set_${name}`, value: now } : { op: `delete_${name}` });",
      "ops.push(after ? op(setOp, after) : op(deleteOp));",
      "ops.push(\n      row.port\n        ? { op: \"set_port\", value: `${id},${row.port}` }\n        : { op: \"delete_port\", value: id },\n    );",
      "ops.push({ op: after ? setOp : deleteOp });",
      "ops.push({ op: on ? \"set_disable\" : \"delete_disable\" });",
    ],
    others: ["ops.push({ op: deleteOp, value: target });", "ops.push(first ? op(\"set_a\", first) : op(\"set_b\", second));"],
    exempt: {
      "lib/api/static-routes-save-ops.ts": "two 1.4 / 1.5 leaves whose delete names the stored value",
    },
  },
  "a set and a delete in an if and its else": {
    pattern:
      /if \([^\n]*\)\s*(?:\{\s*)?\w+\.push\((?:\{ op: |op\()(?:(?:\w+\.)?setOp|"set_|`set_)[^\n]*\n\s*(?:\} )?else\s*(?:if \([^\n]*\)\s*)?(?:\{\s*)?\w+\.push\((?:\{ op: |op\()(?:(?:\w+\.)?deleteOp|"delete_|`delete_)/,
    copies: [
      "if (after) ops.push({ op: setOp, value: after });\n  else ops.push({ op: deleteOp });",
      "if (data.port) ops.push({ op: \"set_port\", value: data.port });\n      else if (orig?.port) ops.push({ op: \"delete_port\" });",
      "if (vrf) {\n    ops.push({ op: \"set_vrf\", value: vrf });\n  } else if (was) {\n    ops.push({ op: \"delete_vrf\" });\n  }",
      "if (next)\n      ops.push({ op: \"set_vrf\", value: next });\n    else\n      ops.push({ op: \"delete_vrf\" });",
      "if (next) {\n  ops.push({ op: field.setOp, value: next });\n} else if (field.was) {\n  ops.push({ op: field.deleteOp });",
      "if (a) ops.push(op(`set_${name}`, a));\n  else ops.push(op(`delete_${name}`));",
    ],
    others: ["if (!row) ops.push({ op: \"set_row\", value: id });\n  leaf(ops, \"set_a\", \"delete_a\", row?.a, next.a, id);"],
    exempt: {
      "lib/api/dhcp-server.ts": "updateSubnet takes a patch of set and delete fields, with no stored value to compare",
      "lib/api/dns-dynamic-save-ops.ts": "a masked secret (#2406)",
      "lib/api/ipoe-server-save-ops.ts": "a masked secret (#2406), and a pool prefix that is created bare or with its mask",
      "lib/api/ipsec-save-ops.ts": "a masked secret (#2406)",
      "lib/api/isis-save-ops.ts": "an ldp-sync node that is created bare or with its value",
      "lib/api/l2tp-save-ops.ts": "a masked secret (#2406)",
      "lib/api/load-balancing-wan-ops.ts": "the rule update misses leaves, and is reworked with them (#1338)",
      "lib/api/load-balancing.ts": "the edits miss leaf deletes, and are reworked with them (#1963)",
      "lib/api/macsec-save-ops.ts": "a masked secret (#2406)",
      "lib/api/nat-save-ops.ts": "a redirect that is created bare or with its port",
      "lib/api/openvpn-save-ops.ts": "the value comes before its row in the packed argument",
      "lib/api/ospf-save-ops.ts": "a passive mode with three states",
      "lib/api/pppoe-server-save-ops.ts": "a masked secret (#2406), and a tag that is created bare or with its value",
      "lib/api/webproxy-save-ops.ts": "a day that is created bare or with its time",
    },
  },
  "a list diffed value by value": {
    pattern:
      /for \(const (\w+) of [^\n]*\) ?\{?\s*if \(![\w.?]+\.(?:includes|has)\((?:\w+\()?\1\)?\)\)[^\n]*\n(?:\s*\}\s*)?\s*for \(const (\w+) of [^\n]*\) ?\{?\s*if \(![\w.?]+\.(?:includes|has)\((?:\w+\()?\2\)?\)\)[^\n]*(?:\.push|\.set|set)\(|for \(const (\w+) of [\w.?]+\.filter\(\((\w+)\) => ![\w.?]+\.(?:includes|has)\(\4\)\)\) ?\{?\s*\w+\.push\((?:\{ op: |op\()|const \w+ = [\w.?]+\.filter\(\((\w+)\) => ![\w.?]+\.(?:includes|has)\(\5\)\);\n\s*const \w+ = [\w.?]+\.filter\(\((\w+)\) => ![\w.?]+\.(?:includes|has)\(\6\)\);/,
    copies: [
      "for (const v of before) if (!after.includes(v)) ops.push(op(deleteOp, v));\n  for (const v of after) if (!before.includes(v)) ops.push(op(setOp, v));",
      "for (const v of before) {\n    if (!after.has(key(v))) ops.push({ op: deleteOp, value: v });\n  }\n  for (const v of after) {\n    if (!before.has(key(v))) ops.push({ op: setOp, value: v });\n  }",
      "for (const a of current.addresses.filter((x) => !addresses.includes(x))) {\n        ops.push({ op: \"delete_address\", value: a });",
      "const removed = stored.filter((s) => !sources.includes(s));\n    const added = sources.filter((s) => !stored.includes(s));",
      "for (const name of before) if (!after.includes(name)) del(name);\n  for (const name of after) if (!before.includes(name)) set(name);",
    ],
    others: ["for (const name of before.keys()) if (!after.has(name)) ops.push(op(\"delete_row\", name));\n  for (const [name, row] of after) rowOps(name, row);"],
    exempt: {
      "lib/api/config-sync-save-ops.ts": "a child of a section has one of two op names, picked per value",
      "lib/api/ethernet-save-ops.ts": "the Emitter of the interface screens names ops by VLAN level and sends `args`, not a packed value",
    },
  },
  "a list of trimmed values": {
    pattern: /\.map\((?:text|\((\w+)\) => (?:\1\.trim\(\)|text\(\1\)))\)\s*\.filter\((?:Boolean|\((\w+)\) => (?:!!\2|\2 !== ""|\2))\)/,
    copies: [
      "return values.map(text).filter(Boolean);",
      "return values.map((v) => v.trim()).filter(Boolean);",
      "return values.map(text).filter((v) => v !== \"\");",
    ],
    others: ["return values.map((row) => row.name).filter(Boolean);"],
    exempt: {
      "lib/search/labels.ts": "search words, not a leaf",
      "lib/two-factor.ts": "policy methods, not a leaf",
    },
  },
};

function sources(dir: string): string[] {
  return readdirSync(join(SRC, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/.test(entry.name) && !entry.name.endsWith(".test.ts") ? [path.split(sep).join("/")] : [];
  });
}

describe("save-ops copies", () => {
  const files = [...sources("lib"), ...sources("components")].filter((file) => file !== HOME);
  const source = new Map(files.map((file) => [file, readFileSync(join(SRC, file), "utf8")]));

  for (const [name, shape] of Object.entries(SHAPES)) {
    it(`no file writes out ${name}`, () => {
      assert.ok(files.length > 300);
      const hits = files.filter((file) => shape.pattern.test(source.get(file) ?? ""));
      // An exemption goes with its last hit.
      assert.deepEqual(hits.sort(), Object.keys(shape.exempt).sort());
    });

    it(`the scan tells ${name} from its lookalikes`, () => {
      for (const copy of shape.copies) assert.match(copy, shape.pattern);
      for (const other of shape.others) assert.doesNotMatch(other, shape.pattern);
    });
  }
});
