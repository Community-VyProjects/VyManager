import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// The numeric range field and its range check are shared. These checks catch a
// screen growing its own copy again (a Label over a numeric Input, a local
// NumberField, a private range type, a private inRange).

const FRONTEND = fileURLToPath(new URL("../../..", import.meta.url));
const read = (file: string) => readFileSync(join(FRONTEND, file), "utf8");

const SAVE_OPS = [
  "src/lib/api/dhcpv6-server-save-ops.ts",
  "src/lib/api/dns-forwarding-save-ops.ts",
  "src/lib/api/mpls-save-ops.ts",
];

/** Every .tsx file under `dir`. */
const screens = (dir: string): string[] =>
  readdirSync(join(FRONTEND, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return screens(path);
    return entry.name.endsWith(".tsx") ? [path] : [];
  });

const isTag = (node: ts.Node, name: RegExp): node is ts.JsxSelfClosingElement | ts.JsxOpeningElement =>
  (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) && name.test(node.tagName.getText());

/** The source text of a tag's attribute, "" for one written without a value, null when it is absent. */
function attribute(tag: ts.JsxSelfClosingElement | ts.JsxOpeningElement, name: string): string | null {
  const found = tag.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText() === name);
  return found && ts.isJsxAttribute(found) ? (found.initializer?.getText() ?? "") : null;
}

/** The elements a parent draws side by side, those of a condition or a fragment among them included. */
function siblings(parent: ts.JsxElement | ts.JsxFragment): ts.Node[] {
  const drawn = (node: ts.Node): ts.Node[] => {
    if (ts.isJsxFragment(node)) return siblings(node);
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) return [node];
    if (ts.isConditionalExpression(node)) return [...drawn(node.whenTrue), ...drawn(node.whenFalse)];
    if (ts.isBinaryExpression(node)) return drawn(node.right);
    if (ts.isJsxExpression(node) || ts.isParenthesizedExpression(node)) return node.expression ? drawn(node.expression) : [];
    return [];
  };
  return parent.children.flatMap(drawn);
}

/**
 * The inputs of a screen that ask for a number keypad outside the shared field: one beside a `Label` in the
 * same parent, and one with no `aria-label`, whose label is written somewhere else. An input with an
 * `aria-label` and no `Label` beside it passes: a cell of a row, or the number under a keyword pick whose
 * title is no `Label`. A numeric input that asks for no keypad is not seen.
 */
function handBuilt(source: string): string[] {
  const file = ts.createSourceFile("screen.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const visit = (node: ts.Node, labelled: Set<ts.Node>): void => {
    let below = labelled;
    if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
      const drawn = siblings(node);
      const tags = drawn.map((child) => (ts.isJsxElement(child) ? child.openingElement : child));
      if (tags.some((tag) => isTag(tag, /^[Ll]abel$/))) below = new Set([...labelled, ...tags]);
    }
    if (isTag(node, /^[Ii]nput$/)) {
      const keypad = attribute(node, "inputMode");
      // A plain literal of another keypad is no number; an expression may be one.
      const number = keypad !== null && (keypad.startsWith("{") ? !/^\{["'](?!numeric|decimal)\w+["']\}$/.test(keypad) : /numeric|decimal/.test(keypad));
      if (number && (labelled.has(node) || attribute(node, "aria-label") === null)) {
        found.push(attribute(node, "id") ?? attribute(node, "value") ?? "");
      }
    }
    ts.forEachChild(node, (child) => visit(child, below));
  };
  visit(file, new Set());
  return found;
}

/** Inputs the shared field cannot draw, by id (or value), each with the reason. */
const OWN_INPUTS: Record<string, Record<string, string>> = {
  "src/app/firewall/global-options/page.tsx": { "{id}": "the page's setting row draws the label, beside the control" },
  "src/components/auth/TwoFactorChallenge.tsx": { '"two-factor-code"': "one input for a number code and a backup code, which is text" },
  "src/components/firewall/BridgeRuleModal.tsx": { '"bridge-limit_rate"': "a number and its unit under one label" },
  "src/components/firewall/FirewallRuleForm.tsx": { "{id(node)}": "a number and its unit under one label" },
  "src/components/policies/RouteRuleModal.tsx": { '"rr-limit-rate"': "a number and its unit under one label" },
  "src/components/monitoring/FilterBuilderModal.tsx": { "{cond.value}": "a filter row whose value is a port, an address or a name" },
  "src/components/interfaces/KeywordValueField.tsx": { "{`${id}Value`}": "the custom value under a keyword pick, which has the label" },
  "src/components/babel/BabelInterfaceModal.tsx": { '"babel-iface-channel-number"': "the number under a keyword pick, which has the label" },
  "src/components/policies/RouteMapRuleFields.tsx": { '{id("set_extcommunity_bandwidth")}': "the number under a keyword pick, which has the label" },
  "src/components/ui/multi-value-input.tsx": { "{inputId}": "the shared chip list's add box" },
  "src/components/ui/number-field.tsx": { "{id}": "the shared field" },
};

describe("shared NumberField", () => {
  const files = screens("src");

  it("draws every labelled input of the project that asks for a number keypad", () => {
    assert.ok(files.length > 400, `read ${files.length} files`);
    const found = Object.fromEntries(
      files.map((file) => [file, handBuilt(read(file))] as const).filter(([, inputs]) => inputs.length > 0),
    );
    assert.deepEqual(found, Object.fromEntries(Object.entries(OWN_INPUTS).map(([file, inputs]) => [file, Object.keys(inputs)])));
  });

  it("is told apart from a row's own cells and from text", () => {
    const hand = [
      '<div><Label htmlFor="a">A</Label><Input id="a" inputMode="numeric" /></div>',
      "<div><Label htmlFor={id}>{label}</Label>\n<Input id={id} onChange={(e) => set(e.target.value)} inputMode='numeric' /></div>",
      '<div><Label htmlFor="a">A</Label><Input id="a" inputMode={numeric ? "numeric" : undefined} /></div>',
      '<div><Label htmlFor="a">A</Label><Input id="a" inputMode={mode} /></div>',
      '<div><Label htmlFor="a">A</Label>{editing ? <Input id="a" inputMode="decimal" /> : <p>1</p>}</div>',
      '<div><Label htmlFor="a">A</Label>{shown && (<><Input id="a" inputMode="numeric" /></>)}</div>',
      '<div><Label htmlFor="a">A</Label><Input id="a" aria-label="A" inputMode="numeric" /></div>',
      '<div><label htmlFor="a">A</label><input id="a" inputMode="numeric"></input></div>',
      'const box = (id: string) => <Input id={id} inputMode="numeric" />;',
    ];
    for (const copy of hand) assert.equal(handBuilt(copy).length, 1, copy);
    const fine = [
      '<TableCell><Input aria-label="A" inputMode="numeric" /></TableCell>',
      '<div><Label>Rows</Label><div><Input aria-label="A" inputMode="numeric" /></div></div>',
      '<div><Label htmlFor="a">A</Label><Input id="a" /></div>',
      '<div><Label htmlFor="a">A</Label><Input id="a" inputMode="email" /></div>',
      '<div><Label htmlFor="a">A</Label><Input id="a" inputMode={"text"} /></div>',
      '<NumberField id="a" label="A" range={range} />',
    ];
    for (const copy of fine) assert.deepEqual(handBuilt(copy), [], copy);
  });

  it("has one home: no feature declares its own or renames it", () => {
    for (const file of files) {
      const source = read(file);
      if (file !== "src/components/ui/number-field.tsx") assert.doesNotMatch(source, /(function|const) NumberField\b/, file);
      assert.doesNotMatch(source, /NumberField as /, file);
      if (/<NumberField\b/.test(source) && file !== "src/components/ui/number-field.tsx") {
        assert.match(source, /import \{ NumberField \} from "@\/components\/ui\/number-field";/, file);
      }
    }
  });

  it("passes the browser's fill hint on to a sign-in code", () => {
    assert.match(read("src/components/ui/number-field.tsx"), /\n\s*autoComplete=\{autoComplete\}\n/);
    for (const file of ["TwoFactorEnrollForm", "TwoFactorSettings"]) {
      assert.match(read(`src/components/auth/${file}.tsx`), /<NumberField\b(?:(?!\/>)[\s\S])*autoComplete="one-time-code"/, file);
    }
  });

  it("holds the Zabbix timeout", () => {
    assert.match(read("src/components/service/monitoring/ZabbixModal.tsx"), /<NumberField\s+id="z-timeout"/);
  });

  it("keeps the decimal keypad for the HA GARP interval", () => {
    assert.match(read("src/components/ui/number-field.tsx"), /inputMode=\{signed \? "text" : decimal \? "decimal" : "numeric"\}/);
    assert.match(read("src/components/high-availability/HaSectionFields.tsx"), /range=\{ranges\.garp_interval\}\s+decimal/);
  });
});

describe("number inputs", () => {
  /** An element that renders `type="number"`, written out or picked by an expression. */
  const NUMBER_TYPE = /\btype=(?:["']number["']|\{[^{}]*["']number["'][^{}]*\})/g;
  /** An input that takes its type from a field definition, which may say "number". A comparison with it picks a literal. */
  const DEFINED_TYPE = /<[Ii]nput\b(?:(?!\/>)[\s\S])*?\btype=\{[^{}]*\w\??\.type\b(?!\s*[!=]==)[^{}]*\}/g;
  /** Not an input: the scale of a chart axis. */
  const EXEMPT: Record<string, number> = { "src/components/dashboard/NetworkSpeedCard.tsx": 1 };

  it("are gone from every screen: one reports \"\" for text it cannot parse, and the save clears the leaf", () => {
    const files = screens("src");
    assert.ok(files.length > 400, `read ${files.length} files`);
    const found = files.flatMap((file) => {
      const count = read(file).match(NUMBER_TYPE)?.length ?? 0;
      return count === (EXEMPT[file] ?? 0) ? [] : [`${file}: ${count}`];
    });
    assert.deepEqual(found, []);
    assert.deepEqual(files.filter((file) => read(file).match(DEFINED_TYPE)), []);
    assert.match(read("src/components/dashboard/NetworkSpeedCard.tsx"), /<XAxis\b(?:(?!\/>)[\s\S])*?type="number"/);
  });

  it("are caught in each spelling", () => {
    for (const copy of ['<Input type="number" />', "<input type='number' />", '<Input type={"number"} />', '<Input type={port ? "number" : "text"} />']) {
      assert.equal(copy.match(NUMBER_TYPE)?.length, 1, copy);
    }
    for (const fine of ['<Input inputMode="numeric" />', '<Input type="text" />', '<Row type={kind} label="number" />', 'if (typeof type === "number") return;']) {
      assert.equal(fine.match(NUMBER_TYPE), null, fine);
    }
    for (const copy of [
      "<Input type={f.type} />", "<input type={field.type} />", '<Input\n  onChange={(e) => set(e.target.value)}\n  type={field?.type ?? "text"}\n/>',
    ]) {
      assert.equal(copy.match(DEFINED_TYPE)?.length, 1, copy);
    }
    for (const fine of [
      "<input type={type} />", '<Input type={show ? "text" : "password"} />', '<Input type={f.type === "password" ? "password" : "text"} />',
      '<Input type="text" /><TypePill type={iface.type} />',
    ]) {
      assert.equal(fine.match(DEFINED_TYPE), null, fine);
    }
  });
});

describe("shared range check", () => {
  // A private range type: the inline shape, or a declared type that holds only min and max.
  const privateRange = /\{ min: number; max: number \}|(interface|type) \w+ (= )?\{\s*min: number;\s*max: number;?\s*\}/;

  it("is the only range check in these save-ops files", () => {
    for (const file of SAVE_OPS) {
      const source = read(file);
      assert.match(source, /import \{[^}]*\brangeIssue\b[^}]*\} from "\.\.\/save-issue";/, file);
      assert.doesNotMatch(source, /function inRange\b|outOfRange|ndp-proxy-save-ops/, file);
    }
    assert.doesNotMatch(read("src/components/mpls/MplsContent.tsx"), /outOfRange|ndp-proxy-save-ops/);
  });

  it("is the only range check in the RIP and RIPng save-ops", () => {
    const rip = read("src/lib/api/rip-save-ops.ts");
    assert.match(rip, /import \{ firstFreeId, wholeText, type NumberRange \} from "\.\.\/validators\/number-range";/);
    assert.match(rip, /rangeIssue\("md5KeyIdRange", wholeText\(row\.key_id\), ranges\.md5_key_id, \{ id: row\.key_id \}\)/);
    const ripng = read("src/lib/api/ripng-save-ops.ts");
    assert.match(ripng, /import \{ wholeOrNull, type NumberRange \} from "\.\.\/validators\/number-range";/);
    assert.match(ripng, /return rangeIssue\(problem, wholeOrNull\(value\), ripngRange\(caps, key\)\);/);
    for (const [file, source] of [["rip-save-ops.ts", rip], ["ripng-save-ops.ts", ripng]]) {
      assert.doesNotMatch(source, /\\d\{|n < range\.min|\{ min: number; max: number \}/, file);
    }
    assert.doesNotMatch(read("src/lib/api/ripng.ts"), /\{ min: number; max: number \}/);
  });

  it("is the only range check in the save-ops moved onto it since", () => {
    const features = [
      "ndp-proxy", "dhcp-relay", "dhcpv6-relay", "router-advert", "sla", "ssh", "tftp-server", "mdns",
      "pim", "pim6", "openfabric", "nhrp", "igmp-proxy",
      "high-availability", "nat64", "qos", "ospf", "ospfv3", "isis",
    ];
    for (const name of features) {
      const source = read(`src/lib/api/${name}-save-ops.ts`);
      assert.doesNotMatch(source, /from "\.\/ndp-proxy-save-ops"/, name);
      assert.doesNotMatch(source, /function (inRange|outOfRange|wholeIn|parsePort|integer|ospfv3Int)\b/, name);
      // No file compares a value with a bound itself. These patterns catch a bound read through a path (`range.min`, `range?.max`,
      // `caps.ranges.mtu.max`) on either side of the operator, and a destructured `min` on either side;
      // a bare `> max` is left alone, because QoS and router-advert compare a leaf with a local `max`.
      assert.doesNotMatch(source, /(?<![=<>])[<>]=?\s*(\w+\??\.)+(min|max)\b(?!\s*\()/, name);
      assert.doesNotMatch(source, /(\w+\??\.)+(min|max)\s*[<>]=?/, name);
      assert.doesNotMatch(source, /<=?\s*min\b(?!\s*\()/, name);
      assert.doesNotMatch(source, /\bmin\s*<=?\s/, name);
      // Nor checks digits itself before a compare: the whole-number test is the shared helper's.
      if (name === "nhrp") assert.doesNotMatch(source, /\\d\+\$\/\.test\(/, name);
      assert.doesNotMatch(source, privateRange, name);
      assert.doesNotMatch(read(`src/lib/api/${name}.ts`), privateRange, name);
    }
    assert.doesNotMatch(read("src/lib/api/ndp-proxy-save-ops.ts"), /export \{ parseWhole \}|outOfRange\(/);
  });

  it("leaves no private range type in these clients", () => {
    for (const file of ["src/lib/api/snmp-save-ops.ts", "src/lib/api/dns-dynamic-save-ops.ts"]) {
      assert.doesNotMatch(read(file), /NumericRange\b/, file);
      assert.doesNotMatch(read(file), privateRange, file);
    }
    assert.doesNotMatch(read("src/lib/api/dhcpv6-server.ts"), /DHCPv6Range\b/);
    assert.doesNotMatch(read("src/lib/api/dns-forwarding.ts"), /DNSForwardingRange\b/);
    for (const file of [
      "src/lib/api/mpls.ts", "src/lib/api/snmp.ts", "src/lib/api/dns-dynamic.ts", "src/lib/api/isis.ts",
    ]) {
      const source = read(file);
      assert.doesNotMatch(source, /NumericRange\b/, file);
      assert.doesNotMatch(source, privateRange, file);
      assert.match(source, /NumberRange\b/, file);
    }
  });

  it("checks a BGP route distinguisher or target with the shared range check", () => {
    const source = read("src/lib/api/bgp-save-ops.ts");
    assert.doesNotMatch(source, /function u32\b/);
    // The function reads no number itself (no Number, parseInt, parseWhole, unary plus or digit cap):
    // the whole-number test and both bounds of each part are the shared helper's.
    const body = /export function isRdOrRouteTarget\([\s\S]*?\n}\n/.exec(source)?.[0] ?? "";
    assert.ok(body.length > 0);
    const own = /\b(Number|parseInt|parseWhole|parseFloat)\(|[(=,?:]\s*\+\w|(\\d|\[0-9\])\{\d/;
    assert.doesNotMatch(body, own);
    assert.equal(body.match(/\binRange\(/g)?.length, 4);
    for (const copy of ["Number(v) <= max", "const n = Number(v);", "max >= parseInt(v, 10)", "parseWhole(x) <= max", "(+v <= max)", "/^[0-9]{1,10}$/", "/^\\d{1,10}$/"]) {
      assert.match(copy, own, copy);
    }
  });
});

describe("shared whole-number normalizer", () => {
  // The save-ops (and the BGP ranges module) that read a typed whole number through the shared
  // `wholeText`, its blank-is-null form `wholeOrNull`, or pim-save-ops' `wholeLeaf` over it. The
  // dialogs that pass it as a chip compare key are locked in multi-value-input.test.ts.
  const CALLERS = [
    "router-advert", "openfabric", "high-availability", "tftp-server", "ssh",
    "pim", "pim6", "nhrp", "vrf", "rpki", "failover", "nat64", "ospf", "ospfv3", "isis", "qos",
    "access-list", "babel", "conntrack-sync", "local-route", "console-server", "dhcpv6-server", "dns-forwarding", "mpls",
    "prefix-list", "snmp", "traffic-engineering", "vpp", "bgp", "mdns",
  ].map((name) => `src/lib/api/${name}-save-ops.ts`).concat("src/lib/api/bgp-ranges.ts");

  // The shapes of a private copy:
  const COPIES = [
    // a number turned back into text behind a digit test (a ternary or an `if`, any argument);
    /\.test\([^;]*?\)\)? (\? |return )String\((Number|parseInt)\(/,
    // `parseWhole(x)` turned back into text when it is a number;
    /Number\.isNaN\((\w+)\) \? [^:]+ : String\(\1\)/,
    // a regex that removes leading zeros;
    /replace\(\/\^\(?0[+*]/,
    // a function whose whole body renames the shared helper (with a trim, `String()` or `?? ""` at most);
    /\{\s*return whole(Text|OrNull)\((\w+\()?\w+(\.trim\(\)| \?\? "")?\)?\)( \|\| null)?;\s*\}/,
    // the same rename as an arrow or an alias;
    /const \w+ = (\([^)]*\)[^=]*=> whole(Text|OrNull)\((\w+\()?\w+(\.trim\(\))?\)?\)( \|\| null)?|whole(Text|OrNull));/,
    // the helpers declared again, as a function or an arrow.
    /(function|const) (wholeText|wholeOrNull|wholeLeaf)\b/,
  ];
  // The one home of each helper.
  const HOMES = ["src/lib/validators/number-range.ts", "src/lib/save-ops.ts"];

  /** Every source file under `dir`, tests left out. */
  function sources(dir: string): string[] {
    return readdirSync(join(FRONTEND, dir), { withFileTypes: true }).flatMap((entry) => {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) return sources(path);
      return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
    });
  }

  it("is what these files call", () => {
    for (const file of CALLERS) assert.match(read(file), /\b(wholeText|wholeOrNull|wholeLeaf)\(/, file);
  });

  it("is declared once, with none of the known copy shapes anywhere in lib or components", () => {
    const files = [...sources("src/lib"), ...sources("src/components")];
    assert.ok(files.length > 500);
    for (const file of files) {
      if (HOMES.includes(file)) continue;
      const source = read(file);
      for (const copy of COPIES) {
        assert.doesNotMatch(source, copy, file);
      }
    }
    // The homes hold exactly their own declarations.
    const shared = read("src/lib/validators/number-range.ts");
    assert.equal(shared.match(/(function|const) (wholeText|wholeOrNull|wholeLeaf)\b/g)?.join(), "function wholeText,function wholeOrNull");
    const saveOps = read("src/lib/save-ops.ts");
    assert.equal(saveOps.match(/(function|const) (wholeText|wholeOrNull|wholeLeaf)\b/g)?.join(), "function wholeLeaf");
    for (const copy of COPIES.slice(0, -1)) assert.doesNotMatch(saveOps, copy);
  });

  it("the copy shapes catch the copies this replaced", () => {
    const copies = [
      'return /^\\d+$/.test(trimmed) ? String(Number(trimmed)) : trimmed;',
      'return /^\\d{1,10}$/.test(text) ? String(Number(text)) : text;',
      'return port === null || Number.isNaN(port) ? trimmed || null : String(port);',
      'return n === null || Number.isNaN(n) ? t : String(n);',
      'return /^\\d+$/.test(text) ? text.replace(/^0+(?=\\d)/, "") : text;',
      'return text.replace(/^0*(\\d)/, "$1");',
      'function ospfWhole(value: Scalar): string {\n  return wholeText(ospfText(value));\n}',
      'function whole(value: string): string | null {\n  return wholeText(value) || null;\n}',
      'function vlanId(value: string): string {\n  return wholeText(value);\n}',
      'function wholeLeaf(ops: Op[]): void {',
      'const wholeText = (value: string) => value;',
      'function teNumber(value: string): string {\n  return wholeText(value.trim());\n}',
      'const ospfWhole = (v: Scalar) => wholeText(v);',
      'const whole = (v: string): string | null => wholeOrNull(v.trim());',
      'return /^\\d+$/.test(t) ? String(parseInt(t, 10)) : t;',
      'if (/^\\d+$/.test(t)) return String(Number(t));',
      'return /^\\d+$/.test(v.trim()) ? String(Number(v.trim())) : v.trim();',
      'return text.replace(/^(0+)(?=\\d)/, "");',
      'function whole(value: Scalar): string {\n  return wholeText(String(value ?? ""));\n}',
      'export const ospfWhole = wholeText;',
    ];
    for (const copy of copies) assert.ok(COPIES.some((shape) => shape.test(copy)), copy);
    // A call inside a larger body is not a copy.
    for (const fine of [
      'return { port: wholeOrNull(draft.port) };',
      'return wholeText(text(value)) === wholeText(stored) ? null : value;',
      'if (x) { return leaf(ops, wholeText(a), wholeText(b)); }',
      'const bit = wholeText(fields.bitPosition);',
      'const number = wholeText(name);',
      'const port = wholeOrNull(draft.port);',
      'const ids = rows.map((row) => wholeText(row.id));',
      'const taken = used.map(wholeText);',
    ]) {
      assert.ok(!COPIES.some((shape) => shape.test(fine)), fine);
    }
  });

  it("says on the label that an optional field may stay empty", () => {
    assert.ok(read("src/components/ui/number-field.tsx").includes("{optional ? <OptionalText label={label} /> : label}"));
  });
});
