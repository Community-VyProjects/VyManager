import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  addedValues, byKey, changedValue, deletesFirst, firstDuplicate, flag, hasLoadedKey, invertibleText, isSecretMask, leaf, MASKED_SECRET, multi, op, rawLeaf,
  rawList, rawText, requiredLeaf, requiredSecretLeaf, rowMaskProblem, secretLeaf, secretMaskProblem, secretText, text, textList, textOrNull, texts, wholeLeaf,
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

  it("loads a stored value with its outer spaces", () => {
    assert.deepEqual([rawText(" a "), rawText(null), rawText(undefined)], [" a ", "", ""]);
    assert.deepEqual([rawList([" a ", ""]), rawList(null)], [[" a ", ""], []]);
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

  it("gives a save check only a value the edit changes", () => {
    assert.deepEqual([changedValue("a", " b "), changedValue("a", "a "), changedValue("a", " "), changedValue(null, 5)], ["b", null, null, "5"]);
  });

  it("finds the first repeat, blanks aside", () => {
    assert.equal(firstDuplicate(["a", " ", "b", "", " a"]), "a");
    assert.equal(firstDuplicate(["2001:db8::1", "2001:DB8:0::1"], canonicalPrefix), "2001:DB8:0::1");
    assert.equal(firstDuplicate(["2001:db8::1", "2001:DB8:0::1"]), null);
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

  it("secretText keeps outer spaces and reads a blank as nothing typed", () => {
    assert.deepEqual([secretText(" a "), secretText("  "), secretText(null)], [" a ", "", ""]);
    assert.deepEqual([" *** ", "***x", "", null].map(isSecretMask), [true, false, false, false]);
  });

  it("secretLeaf keeps the stored secret for the mask, sets new text as typed and deletes a cleared one", () => {
    const sent = (stored: string | null, typed: string) => ops((o) => secretLeaf(o, "set", "del", stored, typed, "t", "|"));
    assert.deepEqual(sent(MASKED_SECRET, MASKED_SECRET), []);
    assert.deepEqual(sent(MASKED_SECRET, ` ${MASKED_SECRET} `), []);
    assert.deepEqual(sent(null, MASKED_SECRET), []);
    assert.deepEqual(sent(MASKED_SECRET, " new "), [{ op: "set", value: "t| new " }]);
    assert.deepEqual(sent(MASKED_SECRET, ""), [{ op: "del", value: "t" }]);
    assert.deepEqual(sent(null, ""), []);
  });

  it("requiredSecretLeaf never deletes and never sends the mask", () => {
    const sent = (typed: string | null) => ops((o) => requiredSecretLeaf(o, "set", typed, ["t", "u"]));
    assert.deepEqual([...sent(""), ...sent(null), ...sent(MASKED_SECRET)], []);
    assert.deepEqual(sent("new"), [{ op: "set", value: "t,u,new" }]);
  });

  it("secretMaskProblem refuses a mask that stands for nothing, and text around the loaded one", () => {
    for (const typed of [MASKED_SECRET, ` ${MASKED_SECRET} `]) assert.equal(secretMaskProblem(null, typed), "secretIsMask", typed);
    for (const typed of ["***x", "x***", "a***b", "******", "*** "]) {
      assert.equal(secretMaskProblem(MASKED_SECRET, typed), "secretContainsMask", typed);
    }
    for (const typed of [MASKED_SECRET, "new", "", null]) assert.equal(secretMaskProblem(MASKED_SECRET, typed), null);
    // With nothing stored the mask was never loaded, so a secret may hold its characters.
    assert.equal(secretMaskProblem("", "a***b"), null);
  });

  it("a row's mask stands only for the secret of the key it was loaded under", () => {
    assert.deepEqual([hasLoadedKey("1", "1"), hasLoadedKey("2", "1"), hasLoadedKey("1", null)], [true, false, false]);
    assert.equal(rowMaskProblem(MASKED_SECRET, MASKED_SECRET, "1", "1"), null);
    // Renamed onto another stored entry, the row would keep that entry's secret.
    assert.equal(rowMaskProblem(MASKED_SECRET, MASKED_SECRET, "2", "1"), "secretIsMask");
    assert.equal(rowMaskProblem(MASKED_SECRET, "***x", "2", "1"), "secretContainsMask");
    // A new row never showed a mask.
    assert.equal(rowMaskProblem(MASKED_SECRET, MASKED_SECRET, "1", null), "secretIsMask");
    assert.equal(rowMaskProblem(MASKED_SECRET, "a***b", "1", null), null);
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

// The scan reads every file under src and fails on one that writes a helper out again. It sees a copy by
// its text, so one built another way (an object of closures, a check split over two functions) passes.
const SRC = fileURLToPath(new URL("..", import.meta.url));
const HOME = "lib/save-ops.ts";

interface Shape {
  pattern: RegExp;
  /** Private copies this module replaced. */
  copies: string[];
  /** Text that looks alike and is something else. */
  others: string[];
  /** The part of `src` it holds for; all of it when unset. */
  only?: string;
  /** Files that hold the shape for a reason the module does not cover. */
  exempt: Record<string, string>;
}

// Regex parts shared by the shapes below.
const OBJECT = "(?:\\{\\s*op: |op\\()";
const ENTRY = `(?:\\[\\w+, \\w+\\]|\\w+)`;
const HAS = `[\\w.?]+\\.(?:includes|has)\\((?:\\w+\\()?(?:\\w+, )?\\w+\\)?\\)`;

const NAMES =
  "rawText|rawList|leaf|rawLeaf|wholeLeaf|requiredLeaf|flag|multi|op|text|texts|textList|textOrNull|invertibleText|addedValues|changedValue|firstDuplicate|byKey|withTarget|deletesFirst|secretText|isSecretMask|secretMaskProblem|secretLeaf|requiredSecretLeaf|hasLoadedKey|rowMaskProblem";

const SHAPES: Record<string, Shape> = {
  "a helper under its own name": {
    pattern: new RegExp(
      `(?:^|\\n)(?:export )?(?:async )?(?:function (?:${NAMES})\\b|const (?:${NAMES}) = \\([^)]*\\)[^=\\n]*=>)`,
    ),
    copies: [
      "\nfunction leaf(ops: Op[], setOp: string): void {",
      "\nexport function text(value: string): string {",
      "\nfunction byKey<T>(rows: T[]) {",
      "\nconst text = (value: string | null | undefined): string => (value ?? \"\").trim();",
      "\nconst deletesFirst = (ops: Ops): Ops => [];",
      "\nconst requiredLeaf = (ops: Op[], setOp: string): void => {",
      "\nfunction firstDuplicate(values: string[]): string | null {",
    ],
    others: ["\n  const flag = (name: string) => flagPart(name);", "\nfunction textLeafLabel() {", "\nconst text = value.trim();"],
    exempt: {},
  },
  "the mask of a stored secret": {
    pattern: /^(?!\s*\*)(?:(?!\/\/|\/\*)[^\n])*?(["'`])\*\*\*\1|\bMASKED_SECRET(?:: string)? = |export \{[^}]*\bMASKED_SECRET\b[^}]*\} from|[!=]== MASKED_SECRET|\bMASKED_SECRET [!=]==|\.(?:includes|startsWith|endsWith|indexOf)\(MASKED_SECRET\)/m,
    copies: [
      "export const MASKED_SECRET = \"***\";",
      "const MASK: string = \"***\";",
      "const row = { mask: \"***\" };",
      "return key ? \"***\" : null;",
      "if (\"***\" === key) return null;",
      "if (typed.includes('***')) return \"retype\";",
      "export { MASKED_SECRET } from \"./authentication-save-ops\";",
      "const MASKED_SECRET = maskText;",
      "if (password !== MASKED_SECRET) ops.push(op(\"set_password\", password));",
      "if (MASKED_SECRET === password) return;",
      "return typed.includes(MASKED_SECRET) ? \"retype\" : null;",
    ],
    others: ["import { MASKED_SECRET } from \"../save-ops\";", "<InfoRow value={secret ? MASKED_SECRET : null} />", "  /** Loads as \"***\" when stored. */\n  key: string;"],
    exempt: {
      "components/system/settings/ConfigManagementCard.tsx": "an archive URL shown with its login masked inside it",
    },
  },
  "the refusal of a typed mask, or the text of a secret": {
    pattern: /isSecretMask\([^()\n]*\) (?:\?|&&) \(?["'`{]|if \(isSecretMask\([^()\n]*\)\) (?:\{\s*)?(?:return|yield) (?!null|;)[^\n]*["'`]|(\w+)\??\.trim\(\) \? \1 : (?:""|null)/,
    copies: [
      "return isSecretMask(typed) ? \"keyIsMask\" : null;",
      "if (isSecretMask(value)) return \"Masked\";",
      "if (isSecretMask(form.password)) yield problem(\"secretIsMask\");",
      "const secret = (v: string) => (v.trim() ? v : \"\");",
    ],
    others: ["if (key && !isSecretMask(key)) return checkKey(key);", "if (value === null || isSecretMask(value)) return;"],
    exempt: {
      "lib/api/client.ts": "the error text of a response, not a leaf",
    },
  },
  "a required secret set by hand": {
    pattern: /if \((?:\w+ && )?[\w.?]+\) (?:\{\s*)?\w+\.push\((?:\{ op: |op\()["'`]set_[\w${}]*(?:key|password|secret|psk|passphrase|token|community)["'`]/,
    copies: [
      "if (key) inner.push({ op: \"set_radius_server_key\", value: key });",
      "if (after.key) {\n    ops.push({ op: \"set_tacacs_server_key\", value: after.key });\n  }",
      "if (updated.password) ops.push(op(\"set_authentication_password\", updated.password));",
    ],
    others: ["if (enabled) ops.push({ op: \"set_radius_server_disable\" });"],
    exempt: {},
  },
  "a value read as text, whatever the helper is called": {
    pattern:
      /(?:return|=>)\s*\(?\w+ (?:[!=]==? (?:null|undefined)(?: (?:\|\||&&) \w+ [!=]== undefined)?) \? (?:(?:""|null) : String\(\w+\)|String\(\w+\)(?:\.trim\(\))? : (?:""|null))|(?:return|=>)\s*\(?\(?\w+ \?\? ""\)?(?:\.trim\(\))?;|(?:return|=>) \w+\.trim\(\) \|\| (?:null|"");/,
    copies: [
      "return value == null ? \"\" : String(value).trim();",
      "return value === null || value === undefined ? \"\" : String(value);",
      "const str = (value: string | number | null): string => (value == null ? \"\" : String(value));",
      "return value != null ? String(value) : \"\";",
      "return value === null ? null : String(value);",
      "return (value ?? \"\").trim();",
      "const emptyToNull = (value: string): string | null => value.trim() || null;",
      "const s = (value: string | null | undefined): string => value ?? \"\";",
    ],
    others: ["return value == null ? tc(\"notSet\") : String(value);", "return row === undefined ? null : row.name;"],
    exempt: {},
  },
  "a value read as text in place": {
    // The save-ops and clients only: a screen may print a stored number its own way.
    only: "lib/",
    pattern: /[\w.?]+\.\w+ !==? (?:null|undefined) \? String\([\w.]+\) : (?:""|null)|\([\w.?]+ \?\? ""\)\.trim\(\)|(?:\btext\([^\n]*\)|\.trim\(\)) \|\| null/,
    copies: ["port: config.port !== null ? String(config.port) : \"\",", "const prev = (row.stored ?? \"\").trim();", "vrf: text(draft.vrf) || null,", "vrf: draft.vrf.trim() || null,"],
    others: ["const label = row.port != null ? String(row.port) : tc(\"none\");"],
    exempt: {
      "lib/optic-status.ts": "a value the device reports, not a form value",
      "lib/validators/number-range.ts": "`wholeText`, which save-ops.ts itself imports",
    },
  },
  "a repeat found by hand": {
    pattern: /\.find\(\((\w+), (\w+)\) => (\w+)\.indexOf\(\1\) !== \2\)|new Set\((\w+)\)\.size (?:!==|<) \4\.length|if \(\w+\.has\((?:\w+\()?(\w+)\)?\)\) return \5;|for \(const \w+ of \w+\) \{\s*const (\w+) = \w+\(\w+\);\s*if \((\w+)\.has\(\6\)\)[^;]*;\s*(?:\}\s*)?\7\.add\(\6\);\s*\}\s*return null;/,
    copies: [
      "return values.find((value, index) => values.indexOf(value) !== index) ?? null;",
      "if (new Set(ids).size !== ids.length) return \"duplicateName\";",
      "if (seen.has(v)) return v;\n    seen.add(v);",
      "for (const value of values) {\n    const k = key(value);\n    if (seen.has(k)) {\n      return problem(label, { value });\n    }\n    seen.add(k);\n  }\n  return null;",
    ],
    others: ["const only = values.filter((value, index) => values.indexOf(value) === index);"],
    exempt: {
      "lib/api/suricata-save-ops.ts": "the walk that finds a cycle of groups",
    },
  },
  "a changed value picked by hand": {
    pattern: /return (\w+) && \1 !== [^\n?]+ \? \1 : null;/,
    copies: ["return value && value !== text(before) ? value : null;"],
    others: ["return value && value !== before ? issue(value) : null;"],
    exempt: {},
  },
  "an op built from optional arguments": {
    pattern: /(?:===?|!==?) (?:undefined|null) \? \{ op(?:: \w+)?(?:, value[^}]*)? \} : \{ op(?:: \w+)?(?:, value[^}]*)? \}/,
    copies: [
      "return value === undefined ? { op: name } : { op: name, value };",
      "const del = (op: string, target?: string) => (target === undefined ? { op } : { op, value: target });",
      "return value != null ? { op: name, value } : { op: name };",
    ],
    others: ["return ops.map(({ op, value }) => (value == null ? { op } : { op, item_name: value }));"],
    exempt: {},
  },
  "a leaf that picks its set or delete op": {
    pattern:
      /\.push\(\s*[\w.]+\s*\?\s*(?:\{ op: |op\()(?:set\b|setOp|`set_|"set_)[^;]*?:\s*(?:\{ op: |op\()(?:remove\b|deleteOp|delOp|`delete_|"delete_)|\.push\(\{ op: [\w.]+ \? (?:setOp|"set_\w+"|`set_[^`]*`) : (?:deleteOp|"delete_\w+"|`delete_[^`]*`)/,
    copies: [
      "ops.push(now ? { op: setOp, value: now } : { op: deleteOp });",
      "ops.push(a ? { op: setOp, value: `${number}|${a}` } : { op: deleteOp, value: number });",
      "ops.push(a ? { op: set, value: `${number}|${a}` } : { op: remove, value: number });",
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
    pattern: new RegExp(
      [["(?:(?:\\w+\\.)?setOp|\"set_|`set_)", "(?:(?:\\w+\\.)?deleteOp|\"delete_|`delete_)"], ["(?:(?:\\w+\\.)?deleteOp|\"delete_|`delete_)", "(?:(?:\\w+\\.)?setOp|\"set_|`set_)"]]
        .map(([first, second]) => `if \\([^\\n]*\\)\\s*(?:\\{\\s*)?\\w+\\.push\\(${OBJECT}${first}[^;]*;\\s*(?:\\} )?else\\s*(?:if \\([^\\n]*\\)\\s*)?(?:\\{\\s*)?\\w+\\.push\\(${OBJECT}${second}`)
        .join("|"),
    ),
    copies: [
      "if (after) ops.push({ op: setOp, value: after });\n  else ops.push({ op: deleteOp });",
      "if (data.port) ops.push({ op: \"set_port\", value: data.port });\n      else if (orig?.port) ops.push({ op: \"delete_port\" });",
      "if (vrf) {\n    ops.push({ op: \"set_vrf\", value: vrf });\n  } else if (was) {\n    ops.push({ op: \"delete_vrf\" });\n  }",
      "if (next)\n      ops.push({ op: \"set_vrf\", value: next });\n    else\n      ops.push({ op: \"delete_vrf\" });",
      "if (next) {\n  ops.push({ op: field.setOp, value: next });\n} else if (field.was) {\n  ops.push({ op: field.deleteOp });",
      "if (a) ops.push(op(`set_${name}`, a));\n  else ops.push(op(`delete_${name}`));",
      "if (!next) ops.push({ op: `delete_${name}` });\n    else ops.push({ op: `set_${name}`, value: next });",
      "if (gone) {\n      ops.push({\n        op: \"delete_mac\",\n        value: name,\n      });\n    } else if (mac) {\n      ops.push({\n        op: \"set_mac\",",
    ],
    others: ["if (!row) ops.push({ op: \"set_row\", value: id });\n  leaf(ops, \"set_a\", \"delete_a\", row?.a, next.a, id);"],
    exempt: {
      "lib/api/dhcp-server.ts": "updateSubnet and updateStaticMapping take a patch of set and delete fields",
      "lib/api/ipoe-server-save-ops.ts": "a pool prefix that is created bare or with its mask",
      "lib/api/isis-save-ops.ts": "an ldp-sync node that is created bare or with its value",
      "lib/api/nat-save-ops.ts": "a redirect that is created bare or with its port",
      "lib/api/nhrp-save-ops.ts": "a tunnel keeps one multicast value, so a list of several is replaced whole",
      "lib/api/openvpn-save-ops.ts": "the value comes before its row in the packed argument",
      "lib/api/ospf-save-ops.ts": "a passive mode with three states",
      "lib/api/pppoe-server-save-ops.ts": "a tag that is created bare or with its value",
      "lib/api/webproxy-save-ops.ts": "a day that is created bare or with its time",
    },
  },
  "a required leaf set by hand": {
    pattern:
      /if \((?:(\w[\w.]*)(?: !== null)? && \1 !== [^\n]*|(?:!\w+ \|\| )?[\w.()?]+ !== (?!undefined\)|null\))[^\n&|]*)\) (?:\{\s*)?(?:\w+\.push\((?:\{\s*op: |op\()|return \[\{ op: )(?:setOp|"set_|`set_)[^\n]*\n(?!\s*(?:\} )?else)|return [^\n?]+ [!=]== [^\n?]+ \? (?:\[\] : )?\[\{ op: "set_/,
    copies: [
      "if (after && after !== before) ops.push({ op: setOp, value: after });\n",
      "if (d.name && d.name !== before.name) {\n    ops.push({ op: \"set_name\", value: `${target},${d.name}` });\n",
      "if (id !== null && id !== original.id) {\n    ops.push({ op: \"set_id\", value: id });\n",
      "if (a.mode && a.mode !== b.mode) ops.push(op(\"set_mode\", a.mode));\n",
      "return value === text(original.net) ? [] : [{ op: \"set_net\", value }];",
      "if (was?.distance !== row.distance) ops.push({ op: setOp, value: at(row.distance) });\n",
      "if (!was || was.group !== row.group) {\n      added.push({ op: \"set_group\", value: row.group });\n    }",
      "if (mac !== text(original?.mac)) ops.push({ op: \"set_mac\", value: mac });\n",
      "if (text(draft.server) !== text(dae.server)) {\n      ops.push({ op: \"set_server\", value: text(draft.server) });\n    }",
    ],
    others: ["if (key !== undefined) ops.push({ op: \"set_key\", value: key });\n"],
    exempt: {
      "lib/api/service-monitoring.ts": "a global tag whose value may be blank",
    },
  },
  "a list diffed value by value": {
    pattern: new RegExp(
      [
        `for \\(const ${ENTRY} of [^\\n]*\\) ?\\{?\\s*if \\(!${HAS}\\)[^\\n]*\\n(?:\\s*\\}\\s*)?\\s*for \\(const ${ENTRY} of [^\\n]*\\) ?\\{?\\s*if \\(!${HAS}\\)[^\\n]*(?:\\.push|\\.set|set)\\(`,
        "for \\(const \\w+ of [\\w.?]+\\.filter\\(\\((?<c>\\w+)\\) => ![\\w.?]+\\.(?:includes|has)\\(\\k<c>\\)\\)\\) ?\\{?\\s*\\w+\\.push\\((?:\\{ op: |op\\()",
        "const \\w+ = [\\w.?]+\\.filter\\(\\((?<d>\\w+)\\) => ![\\w.?]+\\.(?:includes|has)\\(\\k<d>\\)\\);\\n\\s*const \\w+ = [\\w.?]+\\.filter\\(\\((?<e>\\w+)\\) => ![\\w.?]+\\.(?:includes|has)\\(\\k<e>\\)\\);",
      ].join("|"),
    ),
    copies: [
      "for (const v of before) if (!after.includes(v)) ops.push(op(deleteOp, v));\n  for (const v of after) if (!before.includes(v)) ops.push(op(setOp, v));",
      "for (const v of before) {\n    if (!after.has(key(v))) ops.push({ op: deleteOp, value: v });\n  }\n  for (const v of after) {\n    if (!before.has(key(v))) ops.push({ op: setOp, value: v });\n  }",
      "for (const [k, value] of stored) if (!wanted.has(k)) ops.push(op(deleteOp, value));\n  for (const [k, value] of wanted) if (!stored.has(k)) ops.push(op(setOp, value));",
      "for (const v of before) if (!now.has(listKey(field, v))) ops.push(op(deleteOp, v));\n  for (const v of after) if (!was.has(listKey(field, v))) ops.push(op(setOp, v));",
      "for (const a of current.addresses.filter((x) => !addresses.includes(x))) {\n        ops.push({ op: \"delete_address\", value: a });",
      "const removed = stored.filter((s) => !sources.includes(s));\n    const added = sources.filter((s) => !stored.includes(s));",
      "for (const name of before) if (!after.includes(name)) del(name);\n  for (const name of after) if (!before.includes(name)) set(name);",
    ],
    others: ["for (const name of before.keys()) if (!after.has(name)) ops.push(op(\"delete_row\", name));\n  for (const [name, row] of after) rowOps(name, row);"],
    exempt: {
      "lib/api/config-sync-save-ops.ts": "a child of a section has one of two op names, picked per value",
    },
  },
  "a list of trimmed values": {
    pattern:
      /\.map\((?:text|wholeText|invertibleText|\((\w+)\) => (?:\1\.trim\(\)|text\(\1(?:\.\w+)?\)))\)\s*\.filter\((?:Boolean|\((\w+)\) => (?:!!\2|\2 !== ""|\2))\)|if \((\w+) && !(\w+)\.(?:includes|has)\((?:\w+\()?\3\)?\)\) \4\.(?:push\(\3\)|add\(\3\)|set\((?:\w+\()?\3\)?, \3\))/,
    copies: [
      "return values.map(text).filter(Boolean);",
      "return [...new Set((values ?? []).map(wholeText).filter(Boolean))];",
      "return values.map((v) => v.trim()).filter(Boolean);",
      "return values.map(text).filter((v) => v !== \"\");",
      "const all = rows.map((row) => text(row.address)).filter(Boolean);",
      "const v = text(value);\n    if (v && !out.includes(v)) out.push(v);",
      "if (v && !seen.has(key(v))) seen.set(key(v), v);",
    ],
    others: ["return values.map((row) => row.name).filter(Boolean);"],
    exempt: {
      "lib/search/labels.ts": "search words, not a leaf",
      "lib/two-factor.ts": "policy methods, not a leaf",
    },
  },
  "rows indexed by the text of their key": {
    pattern: /new Map\([^\n]*\.map\(\((\w+)\) => \[text\(\1\.\w+\), \1\]\)\)/,
    copies: ["const was = new Map((before ?? []).map((row) => [text(row.id), row]));"],
    others: ["const was = new Map(rows.map((row) => [text(row.id), text(row.seq)]));", "const was = new Map(rows.map((row) => [row.id, row]));"],
    exempt: {},
  },
  // `multi` compares a form's list by key itself. Read by key before that, a second stored spelling is
  // lost: taking it off sends nothing, or an untouched save deletes it.
  "a list read by its compare key": {
    pattern: /\btextList\((?:[^(),]|\((?:[^()]|\([^()]*\))*\))*,\s*[A-Za-z_]\w*(?:\([^()]*\))?\s*\)/,
    copies: ["textList(f.addresses, canonicalPrefix)", "textList(withDraftValue(v, draft, key), key)", "textList(draft.nameServer, keyOf(\"nameServer\"))"],
    others: ["textList(f.addresses)", "textList(withDraftValue(values, draft, key))", "[textList(a), textList(b)]", "textList([...a, ...b])"],
    exempt: {
      "lib/api/load-balancing-save-ops.ts": "One accept-proxy flag per address, after `multi` has read the whole list.",
      "lib/api/router-advert-save-ops.ts": "Counts the different name servers against the limit.",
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
  const files = sources(".").map((file) => file.slice(2)).filter((file) => file !== HOME);
  const source = new Map(files.map((file) => [file, readFileSync(join(SRC, file), "utf8")]));

  for (const [name, shape] of Object.entries(SHAPES)) {
    it(`no file writes out ${name}`, () => {
      assert.ok(files.length > 300);
      const hits = files.filter((file) => file.startsWith(shape.only ?? "") && shape.pattern.test(source.get(file) ?? ""));
      // An exemption goes with its last hit.
      assert.deepEqual(hits.sort(), Object.keys(shape.exempt).sort());
    });

    it(`the scan tells ${name} from its lookalikes`, () => {
      for (const copy of shape.copies) assert.match(copy, shape.pattern);
      for (const other of shape.others) assert.doesNotMatch(other, shape.pattern);
    });
  }
});
