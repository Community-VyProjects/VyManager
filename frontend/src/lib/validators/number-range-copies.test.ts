import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

// The whole-number range check (`inRange`) and the range type (`NumberRange`) live in
// number-range.ts. This reads every source file of the project and fails on a file that
// grows its own copy of either.
//
// What the scan does not see: it reads one statement at a time and only the names written there.
// It does not follow
// - a bound under another name (`const { min: lo, max: hi } = range; n >= lo && n <= hi`),
// - a check split over two statements (`if (n < range.min) return false; if (n > range.max) ...`),
// - a helper imported or declared under a name other than the ones in `check`.

const FRONTEND = fileURLToPath(new URL("../../..", import.meta.url));
const read = (file: string) => readFileSync(join(FRONTEND, file), "utf8");

/** The one home of the check and the type. */
const HOME = "src/lib/validators/number-range.ts";

/**
 * A bound's name: `min`, a name that ends in it (`priorityMin`, `mtu_min`, `PORT_MIN`), starts
 * with it (`minPort`, `MIN_PORT`) or holds it as a word (`IPV6_MIN_MTU`), or a bracket key (`range["min"]`).
 */
const boundName = (name: "min" | "max") => {
  const capital = name === "min" ? "Min" : "Max";
  const upper = name.toUpperCase();
  return String.raw`(?:${name}(?:[A-Z]\w*)?|(?:\w+_)?${upper}_\w+|\w+(?:${capital}|_${name}|_${upper})|\w+\[["']${name}["']\])`;
};
/** A bound read through any path (`range.min`, `caps?.ranges.mtu.max`) or as a local (`min`); never a call (`Math.max(`). */
const bound = (name: "min" | "max") => String.raw`\b(?:\w+[?!]?\.)*${boundName(name)}(?![\w(]|\s+\()`;
/** `<` or `<=`, and `>` or `>=`; never an arrow (`=>`) or a shift (`<<`, `>>`). */
const LESS = String.raw`(?<![<=>-])<=?(?![<=])`;
const MORE = String.raw`(?<![<=>-])>=?(?![>=])`;
/** A value compared with a bound, on either side of it (`n >= r.min`, `r.min <= n`, `n < r.min`); the value is read with a bound on its left. */
const against = (name: "min" | "max") => String.raw`(?:(?:${LESS}|${MORE})\s*${bound(name)}|${bound(name)}\s*(?:${LESS}|${MORE})\s*[\w.]+)`;
/** The rest of one statement. */
const SAME_STATEMENT = String.raw`[^;{}]*?`;
/** `first`, then `second` later in the same statement. */
const then = (first: string, second: string) => `${first}${SAME_STATEMENT}${second}`;
/** Either of two orders. */
const either = (a: string, b: string) => `(?:${a}|${b})`;

/** A number written out, compared from either side: the value below it (`n < 5`, `5 > n`) or above it (`n > 5`, `5 < n`). */
const BELOW = String.raw`(?:${LESS}\s*\d+\b|\b\d+\s*${MORE}\s*[\w.]+)`;
const ABOVE = String.raw`(?:${MORE}\s*\d+\b|\b\d+\s*${LESS}\s*[\w.]+)`;
/** Either of them, and a compare with either named bound. */
const WRITTEN = either(BELOW, ABOVE);
const NAMED = either(against("min"), against("max"));
/** `||` or `&&` straight after a compare. */
const JOINED = String.raw`\s*(?:\|\||&&)`;

/** A text parsed into a number on the spot, with one level of brackets in its argument. */
const PARSE = String.raw`\b(?:Number|parseInt|parseFloat|parseWhole)\(`;
const PARSED = String.raw`${PARSE}(?:[^()]|\([^()]*\))*\)`;

/** The members of an object type are split by white space and comments (a line comment read up to its line end, so it is read one way only). */
const GAP = String.raw`(?:\s|\/\/[^\n]*\n|\/\*(?:[^*]|\*(?!\/))*\*\/)*`;
/** One member of the range type, with its own `;` or `,`. */
const member = (name: "min" | "max") => String.raw`(?:readonly\s+)?${name}\s*:\s*number\s*[;,]?`;
/** An object type of exactly the members given, in that order. */
const objectType = (...names: ("min" | "max")[]) => String.raw`\{${GAP}${names.map(member).join(GAP)}${GAP}\}`;
/** A quoted key of a `Record`. */
const key = (name: "min" | "max") => String.raw`["']${name}["']`;

/** The shapes of a private copy, by name. */
const COPIES = {
  // one of the check's names declared again, as a function or a variable;
  check: /\b(?:function|const|let|var)\s+(?:inRange|outOfRange|optionalInRange|minimumIssue|bigRangeIssue)\b/g,
  // the range type written out: an object type (or interface body) of exactly `min` and `max`,
  type: new RegExp(either(objectType("min", "max"), objectType("max", "min")), "g"),
  // the same type as a `Record` of the two keys (`Record<"min" | "max", number>`),
  typeRecord: new RegExp(
    String.raw`\bRecord<\s*${either(String.raw`${key("min")}\s*\|\s*${key("max")}`, String.raw`${key("max")}\s*\|\s*${key("min")}`)}\s*,\s*number\s*>`,
    "g",
  ),
  // or as two object types joined (`{ min: number } & { max: number }`);
  typeJoined: new RegExp(
    either(String.raw`${objectType("min")}\s*&\s*${objectType("max")}`, String.raw`${objectType("max")}\s*&\s*${objectType("min")}`),
    "g",
  ),
  // a value compared with both bounds in one statement, the bounds in either order and on either
  // side (`n >= r.min && n <= r.max`, `n > r.max || n < r.min`, `r.min <= n && n <= r.max`);
  bounds: new RegExp(either(then(against("min"), against("max")), then(against("max"), against("min"))), "g"),
  // the same compare against two bounds written as numbers: outside them (`p < 1 || p > 65535`,
  // `p <= 0 || p > 65535`, `p > 65535 || p < 1`, `p < 1 || 65535 < p`),
  literalOutside: new RegExp(either(then(String.raw`${BELOW}\s*\|\|`, ABOVE), then(String.raw`${ABOVE}\s*\|\|`, BELOW)), "g"),
  // or inside them (`n >= 1 && n <= 65535`, `n >= 1 && n < 65536`, `n <= 65535 && n >= 1`, `1 <= n && n <= 65535`);
  literalInside: new RegExp(either(then(String.raw`${ABOVE}\s*&&`, BELOW), then(String.raw`${BELOW}\s*&&`, ABOVE)), "g"),
  // one bound written as a number and the other named, each on either side of the value
  // (`n < 1 || n > range.max`, `n >= range.min && n <= 65535`, `range.min <= n && n <= 65535`);
  mixed: new RegExp(either(then(`${WRITTEN}${JOINED}`, NAMED), then(`${NAMED}${JOINED}`, WRITTEN)), "g"),
  // a text parsed and compared on the spot, from either side (`Number(v) >= min`, `parseInt(v, 10) < 1`,
  // `1 > Number(v)`), which is how a check of one bound alone is written; two parsed numbers compared
  // with each other are an ordering;
  parsed: new RegExp(
    either(
      String.raw`${PARSED}\s*(?:${LESS}|${MORE})(?!\s*${PARSE})(?:\s*[\w.]+)?`,
      String.raw`\b[\w.]+\s*(?:${LESS}|${MORE})\s*${PARSED}`,
    ),
    "g",
  ),
  // a lower bound alone after a not-a-number test of the same value (`isNaN(n) || n <= 0`); with an
  // upper bound after it (`isNaN(n) || n < 1 || n > 9`) the pair is `literalOutside` and is left to it.
  floor: new RegExp(
    String.raw`(?:\bisNaN|!\s*Number\.is(?:Integer|SafeInteger|Finite))\(\s*([\w.]+)\s*\)\s*\|\|\s*\1\s*${LESS}\s*` +
      String.raw`(?:\d+\b(?!\s*\|\|${SAME_STATEMENT}${ABOVE})|${bound("min")})`,
    "g",
  ),
} as const;

type Shape = keyof typeof COPIES;
type Row = { file: string; shape: Shape; text: string; reason: string };

/** Rows of one shape that share a reason. */
const rows = (shape: Shape, reason: string, places: [file: string, text: string][]): Row[] =>
  places.map(([file, text]) => ({ file, shape, text, reason }));

/**
 * The matches that are not a copy of the whole-number check, each with its reason. A row names the
 * exact text matched, so a second match in the same file still fails, and the scan fails on a row
 * that no longer matches: the table shrinks when the code goes.
 */
const EXEMPT: Row[] = [
  {
    file: "src/components/system/settings/advanced-form.ts",
    shape: "bounds",
    text: ">= bounds.min && end <= bounds.max",
    reason: "a CPU list: the two ends of a `1-3` part, each against one bound",
  },
  {
    file: "src/lib/api/l2tp-save-ops.ts",
    shape: "bounds",
    text: ">= min && value.length <= max",
    reason: "the length of a secret, not a typed number",
  },
  {
    file: "src/lib/api/pppoe-server-save-ops.ts",
    shape: "bounds",
    text: ">= min && value.length <= max",
    reason: "the length of a secret, not a typed number",
  },
  {
    file: "src/lib/api/policy-list-save-ops.ts",
    shape: "bounds",
    text: ">= min && (max === null || parts <= max",
    reason: "how many colon-separated parts a regex has, with a max that may be absent",
  },
  {
    file: "src/lib/api/wireless-save-ops.ts",
    shape: "bounds",
    text: "< bounds.min || length > bounds.max",
    reason: "the length of a passphrase in characters, not a typed number",
  },
  {
    file: "src/components/sites/sites-form.ts",
    shape: "literalInside",
    text: ">= 16 && second <= 31",
    reason: "the second octet of a private IPv4 block, not a typed number",
  },
  {
    file: "src/lib/validators/interface-address.ts",
    shape: "literalInside",
    text: ">= 224 && first <= 239",
    reason: "the first octet of a multicast address, not a typed number",
  },
  {
    file: "src/lib/validators/multicast-address.ts",
    shape: "literalInside",
    text: ">= 224 && octet <= 239",
    reason: "the first octet of a multicast address, not a typed number",
  },
  {
    file: "src/lib/login-rate-limit.ts",
    shape: "literalOutside",
    text: "< 1 || bits > 32",
    reason: "the prefix length of a trusted-proxy block from the environment, already parsed",
  },
  {
    file: "src/lib/search/config-walker.ts",
    shape: "literalOutside",
    text: "< 1 || title.length > 120",
    reason: "the length of a search title, not a typed number",
  },
  {
    file: "src/lib/api/pppoe-server.ts",
    shape: "bounds",
    text: ">= PPPOE_LABEL_LIMITS.priorityMin && priority <= PPPOE_LABEL_LIMITS.priorityMax",
    reason:
      "the signed int32 priority column of the app's own session-label table, already a number: " +
      "the shared check reads digits only and cannot express a negative bound",
  },
  ...rows("literalInside", "the class of an HTTP status, not a typed number", [
    ["src/lib/api-error.ts", "> 0 && res.status < 500"],
    ["src/lib/table-layout.ts", ">= 400 && status < 500"],
  ]),
  ...rows("mixed", "the length of a pass phrase in bytes, not a typed number", [
    ["src/lib/api/nhrp-save-ops.ts", ">= 1 && bytes <= PASS_PHRASE_MAX_BYTES"],
  ]),
  ...rows("mixed", "the age of a two-factor challenge in milliseconds, not a typed number", [
    ["src/lib/two-factor.ts", ">= 0 && nowMs - created <= maxAgeMs"],
  ]),
  ...rows("literalInside", "how many of three linked fields are filled, not a typed number", [
    ["src/lib/api/bgp-save-ops.ts", "> 0 && rest < 3"],
  ]),
  ...rows("parsed", "the prefix length of an address, read after its digits were checked: a part of an address, not a typed number", [
    ["src/lib/api/cgnat-save-ops.ts", "Number(slash[1]) <= 32"],
    ["src/lib/api/nhrp-save-ops.ts", "Number(parts[1]) <= 32"],
    ["src/lib/api/ntp-save-ops.ts", "Number(length) <="],
    ["src/lib/api/openvpn-save-ops.ts", 'Number(subnet.split("/")[1]) > TUN_SUBNET_MAX_PREFIX'],
    ["src/lib/api/pim-save-ops.ts", "Number(length) >= 4"],
    ["src/lib/api/pim6-save-ops.ts", "Number(length) >= 8"],
    ["src/lib/api/pppoe-server-save-ops.ts", "Number(slash[1]) <= 32"],
    ["src/lib/api/wireguard-save-ops.ts", "Number(length) <= 32"],
    ["src/lib/validators/ipv6-prefix.ts", "Number(length) <= 128"],
  ]),
  ...rows("parsed", "an octet of a dotted address, not a typed number", [
    ["src/components/service/dhcp-server/dhcp-form.ts", "Number(octet) > 255"],
    ["src/lib/validators/ipv4-address.ts", "Number(octet) <= 255"],
  ]),
  ...rows("parsed", "one value of the form against another value of it (an ordering), not against a fixed range", [
    ["src/lib/api/ethernet-save-ops.ts", "Number(n.mtu) > limit.mtu"],
    ["src/lib/api/isis-save-ops.ts", "Number(value) > max"],
    ["src/lib/api/pppoe-server-save-ops.ts", "Number(text(row.sessions)) > limit"],
    ["src/lib/api/prefix-list-save-ops.ts", "Number(f.ge) < length"],
    ["src/lib/api/prefix-list-save-ops.ts", "Number(f.le) < length"],
    ["src/lib/api/qos-save-ops.ts", "Number(min) >= max"],
    ["src/lib/api/qos-save-ops.ts", "Number(limit) < max"],
    ["src/lib/api/route-map-save-ops.ts", "Number(f.continue_rule) <= own"],
    ["src/lib/api/route-map-save-ops.ts", "Number(f.on_match_goto) <= own"],
  ]),
  ...rows("parsed", "a threshold that turns a rule about other fields on; the number itself is not refused by it", [
    ["src/lib/api/bonding-save-ops.ts", "Number(arp.interval) > 0"],
    ["src/lib/api/wireguard-save-ops.ts", "Number(n.mtu) < ipv6Min"],
    ["src/lib/api/wireless-save-ops.ts", "Number(he.channel_set_width) >= HE_6GHZ_FIRST_CLASS"],
    ["src/lib/validators/ipv6-min-mtu.ts", "Number(state.mtu) >= IPV6_MIN_MTU"],
  ]),
  // Known leftovers: copies still to move onto the shared check, each under the issue in its reason.
  ...(
    [
      ["src/components/interfaces/SstpcModal.tsx", "literalOutside", "< 1 || p > 65535", "#2300"],
      ["src/components/interfaces/SstpcModal.tsx", "literalOutside", "< 1 || d > 255", "#2300"],
      ["src/components/interfaces/SstpcModal.tsx", "literalOutside", "< 68 || m > 1500", "#2300"],
      ["src/components/vrf/CreateVrfModal.tsx", "literalOutside", "< 1 || tableNum > 4294967295", "#2300"],
      ["src/components/vrf/CreateVrfModal.tsx", "literalOutside", "< 0 || vniNum > 16777215", "#2300"],
      ["src/components/ospf/OspfInterfaceModal.tsx", "literalOutside", "< 1 || config.cost > 65535", "#2210"],
      ["src/components/ospf/OspfInterfaceModal.tsx", "literalOutside", "< 0 || config.priority > 255", "#2210"],
      ["src/components/ospf/OspfInterfaceModal.tsx", "literalOutside", "< 0 || config.ldp_sync_holddown > 10000", "#2210"],
      ["src/components/service/dhcp-server/dhcp-server-form.ts", "floor", "isNaN(leaseNum) || leaseNum <= 0", "#2301"],
      ["src/lib/api/virtual-ethernet-save-ops.ts", "parsed", "Number(n.mtu) < IPV6_MIN_MTU", "#2015"],
    ] satisfies [string, Shape, string, string][]
  ).flatMap(([file, shape, text, issue]) => rows(shape, `a copy still to move onto the shared check: ${issue}`, [[file, text]])),
];

/** Every source file under `dir`, tests left out. */
function sources(dir: string): string[] {
  return readdirSync(join(FRONTEND, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

/** Every copy shape found in `source`, as `shape: matched text` with its whitespace collapsed. */
function copiesIn(source: string): { shape: Shape; text: string }[] {
  return (Object.keys(COPIES) as Shape[]).flatMap((shape) =>
    [...source.matchAll(COPIES[shape])].map((match) => ({ shape, text: match[0].replace(/\s+/g, " ") })),
  );
}

describe("shared whole-number range check and range type", () => {
  it("have no private copy in any source file of the project", () => {
    const files = sources("src");
    assert.ok(files.length > 500, `read ${files.length} files`);
    // Files that held a copy, and the home: the walk reaches each folder they sit in.
    for (const known of [
      HOME,
      "src/lib/api/l2tp-save-ops.ts",
      "src/lib/api/pppoe-server-save-ops.ts",
      "src/lib/api/ipsec-save-ops.ts",
      "src/lib/api/broadcast-relay-save-ops.ts",
      "src/lib/account-rules.ts",
      "src/components/service/https/HTTPSModal.tsx",
      "src/components/system/settings/advanced-form.ts",
      "src/components/vpp/VppModal.tsx",
      "src/app/onboarding/page.tsx",
    ]) {
      assert.ok(files.includes(known), known);
    }

    const found: string[] = [];
    const used = new Set<(typeof EXEMPT)[number]>();
    for (const file of files) {
      if (file === HOME) continue;
      for (const copy of copiesIn(read(file))) {
        const exempt = EXEMPT.find((row) => row.file === file && row.shape === copy.shape && row.text === copy.text);
        if (exempt) used.add(exempt);
        else found.push(`${file}: ${copy.shape}: ${copy.text}`);
      }
    }
    assert.deepEqual(found, []);
    assert.deepEqual(EXEMPT.filter((row) => !used.has(row)).map((row) => `${row.file}: ${row.text}`), []);
  });

  it("are declared in their home", () => {
    const home = read(HOME);
    assert.match(home, /^export type NumberRange = \{\n {2}min: number;\n {2}max: number;\n\};$/m);
    assert.equal(home.match(COPIES.check)?.join(), "function inRange");
    assert.equal(home.match(COPIES.type)?.length, 1);
  });

  it("the copy shapes catch the copies this replaced", () => {
    // Each copy with every shape that reads it, in the order of `COPIES`.
    const copies: [string, string][] = [
      ["check", "export function inRange(text: string, bounds: NumberBounds): boolean {"],
      ["check", "export function optionalInRange(text: string, bounds: NumberBounds): boolean {"],
      ["check", "function outOfRange(raw: string, range: HttpsRange): boolean {"],
      ["check", "function minimumIssue<K extends string>(problem: K, value: string | null | undefined, min: number): SaveIssue<K> | null {"],
      ["check", "function bigRangeIssue<K extends string>(problem: K, value: string, range: NumberRange): SaveIssue<K> | null {"],
      ["check", "const inRange = (value: string, range: Range) => check(value, range);"],
      ["type", "range: { min: number; max: number } | null,"],
      ["type", "export const PASSWORD_BOUNDS: { min: number; max: number } = { min: PASSWORD_MIN, max: PASSWORD_MAX };"],
      ["type", "export interface WireGuardRange {\n  min: number;\n  max: number;\n}"],
      ["type", "export interface FailoverRangeFeature extends FailoverFeatureFlag {\n  min: number;\n  max: number;\n}"],
      ["type", "export interface NumberBounds {\n  min: number;\n  max: number;\n}"],
      ["type", "type Bounds = { readonly min: number, readonly max: number };"],
      ["type", "type Bounds = {min:number;max:number};"],
      ["type", "type Bounds = { max: number; min: number };"],
      ["bounds", "return n >= bounds.min && n <= bounds.max;"],
      ["bounds", "return value != null && value >= bounds.min && value <= bounds.max;"],
      ["bounds", "if (seconds !== null && seconds >= range.min && seconds <= range.max) return null;"],
      ["bounds parsed", "if (/^\\d{1,14}$/.test(v) && Number(v) >= range.min && Number(v) <= range.max) return null;"],
      ["bounds", "return n >= caps.ranges.mtu.min &&\n    n <= caps.ranges.mtu.max;"],
      ["bounds", "const ok = n >= range?.min && n <= range!.max;"],
      ["bounds", "return n >= min && n <= max;"],
      ["bounds", "return (range.min != null && value < range.min) || (range.max != null && value > range.max);"],
      ["bounds", "if (n < range.min || n > range.max) return false;"],
      ["bounds", "if (n < min || n > max) return false;"],
      ["bounds", "return range.min <= n && n <= range.max;"],
      ["bounds", "return min < n && n < max;"],
      // The bounds in the other order, on either side of the value.
      ["bounds", "if (n > range.max || n < range.min) return false;"],
      ["bounds", "return n <= range.max && n >= range.min;"],
      ["bounds", "return range.max < n || n < range.min;"],
      ["bounds", "return range.max >= n && range.min <= n;"],
      // A bound under a longer name or a bracket key.
      ["bounds", "return priority >= PPPOE_LABEL_LIMITS.priorityMin\n    && priority <= PPPOE_LABEL_LIMITS.priorityMax;"],
      ["bounds", "return n >= range['min'] && n <= range[\"max\"];"],
      ["bounds", "if (mtu < caps.mtu_min || mtu > caps.mtu_max) return false;"],
      ["bounds", "return port >= PORT_MIN && port <= PORT_MAX;"],
      ["literalOutside", "if (!Number.isInteger(p) || p < 1 || p > 65535) return t(\"validation.portRange\");"],
      ["literalOutside", "if (isNaN(tableNum) || tableNum < 1 || tableNum > 4294967295) {"],
      ["literalInside", "return number >= 1 && number <= 65535 ? number : null;"],
      // An inclusive bound written as a strict one, and the upper bound first.
      ["literalOutside", "if (p <= 0 || p > 65535) return false;"],
      ["literalOutside", "if (port > 65535 || port < 1) return false;"],
      ["literalOutside", "if (port >= 65536 || port <= 0) return false;"],
      ["literalInside parsed", "return Number(v) >= 1 && Number(v) < 65536;"],
      ["literalInside", "return port <= 65535 && port >= 1;"],
      ["literalInside", "return port > 0 && port < 65536;"],
      // The number written on the left of the value.
      ["literalOutside", "if (n < 1 || 65535 < n) return false;"],
      ["literalOutside", "if (1 > n || n > 65535) return false;"],
      ["literalInside", "return 1 <= n && n <= 65535;"],
      // One bound written as a number, the other named.
      ["mixed", "if (n < 1 || n > range.max) return false;"],
      ["mixed", "return n >= range.min && n <= 65535;"],
      ["mixed", "return n >= 1 && n <= caps.max;"],
      ["mixed", "if (n > limits.portMax || n < 1) return false;"],
      // A bound named with min or max in front.
      ["bounds", "if (port < MIN_PORT || port > MAX_PORT) return false;"],
      ["bounds", "return n >= minPort && n <= maxPort;"],
      ["bounds", "return n >= MIN_MTU && n <= MAX_MTU;"],
      ["mixed", "if (n < 1 || n > MAX_PORT) return false;"],
      // A constant with MIN or MAX as a word inside its name.
      ["mixed", "if (mtu < IPV6_MIN_MTU || mtu > 9000) return false;"],
      ["bounds", "return mtu >= IPV6_MIN_MTU && mtu <= ETH_MAX_MTU;"],
      ["mixed", "return seconds >= 1 && seconds <= ISIS_MAX_LSP_LIFETIME;"],
      ["mixed", "return range.min <= n && n <= 65535;"],
      ["mixed", "return min <= n && n <= 65535;"],
      ["mixed", "if (range.min > n || n > 65535) return false;"],
      ["mixed", "if (min > n || n > 65535) return false;"],
      ["mixed", "return 1 <= n && n <= range.max;"],
      ["mixed", "if (65535 < n || range.min > n) return false;"],
      ["parsed", "if (1 > Number(v)) return false;"],
      ["parsed", "return min <= parseInt(v, 10);"],
      // One bound alone: the removed `minimumIssue` body under any name, and a floor after a parse.
      ["parsed", "if (!v || (/^\\d+$/.test(v) && Number(v) >= min)) return null;"],
      ["parsed", "if (Number(v) < 1) return false;"],
      ["parsed", "return parseInt(draft.lease, 10) > 0;"],
      ["parsed", "if (parseWhole(text.trim()) > limit.max) return false;"],
      ["floor", "if (isNaN(leaseNum) || leaseNum <= 0) {"],
      ["floor", "if (Number.isNaN(n) || n < 1) return false;"],
      ["floor", "if (!Number.isInteger(config.cost) || config.cost < range.min) return false;"],
      // The range type with comments around its members, as a `Record`, and as two joined types.
      ["type", "type Bounds = {\n  /** The lowest value. */\n  min: number;\n  // The highest value.\n  max: number;\n};"],
      ["type", "type Bounds = { /* low */ min: number; /* high */ max: number /* end */ };"],
      ["typeRecord", "type Bounds = Record<'min' | 'max', number>;"],
      ["typeRecord", "const bounds: Record<\"max\" | \"min\", number> = limits;"],
      ["typeJoined", "type Bounds = { min: number } & { max: number };"],
      ["typeJoined", "type Bounds = { readonly max: number; } & { readonly min: number; };"],
    ];
    for (const [shapes, copy] of copies) {
      assert.equal([...new Set(copiesIn(copy).map((found) => found.shape))].join(" "), shapes, copy);
    }
  });

  it("the copy shapes leave the shared calls and other uses of a bound alone", () => {
    for (const fine of [
      'import { inRange, type NumberRange } from "../validators/number-range";',
      "if (!inRange(updated.port, ranges.port)) return { key: \"portRange\", values: ranges.port };",
      "return rangeIssue(\"lifetimeRange\", draft.lifetime, IPSEC_RANGES.espLifetime);",
      "function rangeProblem(field: HAField, value: string, range: NumberRange): HAProblem<never> | null {",
      "const { inRange: ok } = checks;",
      // A type with more members than the two bounds is not the range type.
      "port: { supported: boolean; description: string; min: number; max: number };",
      "timeout: { min: number; max: number; default: number };",
      "| { key: \"range\"; field: BfdNumberKey; min: number; max: number }",
      "ssh_port?: { supported: boolean; min?: number; max?: number };",
      "export function pimProblemArgs(problem: { min?: number; max?: number }): { min: string; max: string } {",
      "export type FailoverRangeFeature = FailoverFeatureFlag & NumberRange;",
      // A value, not a type.
      "lcpEcho: { min: 1, max: Number.POSITIVE_INFINITY },",
      "return typeof min === \"number\" && typeof max === \"number\" ? { min, max } : null;",
      // One bound alone, a walk over a range, a call, and a bound in another statement.
      "if (adminData.password.length < PASSWORD_BOUNDS.min) {\n  return;\n}\nif (adminData.password.length > PASSWORD_BOUNDS.max) {",
      "for (let id = range.min; id <= range.max; id += 1) {",
      "for (let n = Math.max(first, range.min); n <= range.max; n += 1) {",
      "const next = numbers.size === 0 ? bounds.min : Math.max(bounds.min, ...numbers) + 1;",
      "if (n >= Math.min(a, b) && n <= Math.max(a, b)) return true;",
      "if (a >= range.min) count += 1;\nif (b <= range.max) count += 1;",
      "const pick = (list: Array<Row>) => list.filter((row) => row.id < min).map((row) => max);",
      "return n >= BigInt(bounds.min) && n <= bigMax(bounds);",
      "if (arp.targets.length > r.arp_monitor_targets.max) {",
      // One literal bound alone, an arrow, a shift, and bounds in two statements.
      "if (rows.length > 0 && names.length > 0) return rows;",
      "if (n < 1) return false;\nif (n > range.max) return false;",
      "const ok = Number(a) <= Number(b);",
      "const wide = columns.filter((column) => 3 > column.span).length;",
      "if (prefix < 0) return false;\nif (prefix > 128) return false;",
      "const big = rows.filter((row) => row.id > 100);",
      "return left > 0 ? right < 5 : false;",
      "return count > 0 || (other >> 2);",
      "return (value << 8) | (other >> 16);",
      "return count >= 2 ? first : null;",
      // Names that only start with a bound's name, and a bound called.
      "if (n < minimum || n > maximum) return false;",
      "if (n < limits.minimal || n > limits.maxOut()) return false;",
      // A parsed number kept, tested for equality, shifted, or ordered against another parsed number.
      "const leaseNum = parseInt(draft.lease, 10);",
      "if (Number(v) === 0) return null;",
      "return rows.map((row) => Number(row.id) >> 2);",
      "return Number(parts[0]) <= Number(parts[1]);",
      "if (f.ge && f.le && Number(f.ge) > Number(f.le)) return { key: \"geAboveLe\" };",
      "return Number(first) < parseWhole(last);",
      // A not-a-number test with no floor, and a floor of another value.
      "if (isNaN(n) || n === 0) return null;",
      "if (isNaN(a) || b.length < 1) return null;",
      // Types of other members, other value types, and one bound only.
      "type Step = Record<\"min\" | \"max\" | \"step\", number>;",
      "type Labels = Record<\"min\" | \"max\", string>;",
      "type Step = { min: number } & { step: number };",
      "type Step = {\n  /** The lowest value. */\n  min: number;\n  step: number;\n  max: number;\n};",
    ]) {
      assert.deepEqual(copiesIn(fine), [], fine);
    }
  });
});
