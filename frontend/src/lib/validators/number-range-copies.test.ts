import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

// The whole-number range check (`inRange`) and the range type (`NumberRange`) live in
// number-range.ts. This reads every source file of the project and fails on a file that
// grows its own copy of either.

const FRONTEND = fileURLToPath(new URL("../../..", import.meta.url));
const read = (file: string) => readFileSync(join(FRONTEND, file), "utf8");

/** The one home of the check and the type. */
const HOME = "src/lib/validators/number-range.ts";

/** A bound read through any path (`range.min`, `caps?.ranges.mtu.max`) or as a local (`min`); never a call (`Math.max(`). */
const bound = (name: "min" | "max") => String.raw`(?:\w+[?!]?\.)*${name}\b(?!\s*\()`;
/** The rest of one statement. */
const SAME_STATEMENT = String.raw`[^;{}]*?`;

/** The shapes of a private copy, by name. */
const COPIES = {
  // one of the check's names declared again, as a function or a variable;
  check: /\b(?:function|const|let|var)\s+(?:inRange|outOfRange|optionalInRange|minimumIssue|bigRangeIssue)\b/g,
  // the range type written out: an object type (or interface body) of exactly `min` and `max`;
  type: /\{\s*(?:readonly\s+)?(?:min\s*:\s*number\s*[;,]?\s*(?:readonly\s+)?max|max\s*:\s*number\s*[;,]?\s*(?:readonly\s+)?min)\s*:\s*number\s*[;,]?\s*\}/g,
  // a value compared with both bounds in one statement: inside them (`n >= r.min && n <= r.max`),
  inside: new RegExp(String.raw`>=\s*${bound("min")}${SAME_STATEMENT}<=\s*${bound("max")}`, "g"),
  // outside them (`n < r.min || n > r.max`),
  outside: new RegExp(String.raw`(?<![=<>-])<\s*${bound("min")}${SAME_STATEMENT}(?<![=<>-])>\s*${bound("max")}`, "g"),
  // or with the bounds written first (`r.min <= n && n <= r.max`);
  between: new RegExp(String.raw`${bound("min")}\s*<=?\s${SAME_STATEMENT}<=?\s*${bound("max")}`, "g"),
  // the same compare against two bounds written as numbers (`p < 1 || p > 65535`, `n >= 1 && n <= 65535`).
  literalOutside: new RegExp(String.raw`(?<![=<>-])<\s*\d+\s*\|\|${SAME_STATEMENT}(?<![=<>-])>\s*\d+`, "g"),
  literalInside: new RegExp(String.raw`>=\s*\d+\s*&&${SAME_STATEMENT}<=\s*\d+`, "g"),
} as const;

type Shape = keyof typeof COPIES;

/**
 * The matches that are not a copy of the whole-number check, each with its reason. A row names the
 * exact text matched, so a second match in the same file still fails, and the scan fails on a row
 * that no longer matches: the table shrinks when the code goes.
 */
const EXEMPT: { file: string; shape: Shape; text: string; reason: string }[] = [
  {
    file: "src/components/system/settings/advanced-form.ts",
    shape: "inside",
    text: ">= bounds.min && end <= bounds.max",
    reason: "a CPU list: the two ends of a `1-3` part, each against one bound",
  },
  {
    file: "src/lib/api/l2tp-save-ops.ts",
    shape: "inside",
    text: ">= min && value.length <= max",
    reason: "the length of a secret, not a typed number",
  },
  {
    file: "src/lib/api/pppoe-server-save-ops.ts",
    shape: "inside",
    text: ">= min && value.length <= max",
    reason: "the length of a secret, not a typed number",
  },
  {
    file: "src/lib/api/policy-list-save-ops.ts",
    shape: "inside",
    text: ">= min && (max === null || parts <= max",
    reason: "how many colon-separated parts a regex has, with a max that may be absent",
  },
  {
    file: "src/lib/api/wireless-save-ops.ts",
    shape: "outside",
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
  // Known leftovers: screens with no save-ops file, whose checks move with the screen (issue in the reason).
  ...[
    ["src/components/interfaces/SstpcModal.tsx", "< 1 || p > 65535", "#2300"],
    ["src/components/interfaces/SstpcModal.tsx", "< 1 || d > 255", "#2300"],
    ["src/components/interfaces/SstpcModal.tsx", "< 68 || m > 1500", "#2300"],
    ["src/components/vrf/CreateVrfModal.tsx", "< 1 || tableNum > 4294967295", "#2300"],
    ["src/components/vrf/CreateVrfModal.tsx", "< 0 || vniNum > 16777215", "#2300"],
    ["src/components/ospf/OspfInterfaceModal.tsx", "< 1 || config.cost > 65535", "#2210"],
    ["src/components/ospf/OspfInterfaceModal.tsx", "< 0 || config.priority > 255", "#2210"],
    ["src/components/ospf/OspfInterfaceModal.tsx", "< 0 || config.ldp_sync_holddown > 10000", "#2210"],
  ].map(([file, text, issue]) => ({
    file,
    shape: "literalOutside" as const,
    text,
    reason: `a copy still to move onto the shared check: ${issue}`,
  })),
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
    const copies: [Shape, string][] = [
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
      ["inside", "return n >= bounds.min && n <= bounds.max;"],
      ["inside", "return value != null && value >= bounds.min && value <= bounds.max;"],
      ["inside", "if (seconds !== null && seconds >= range.min && seconds <= range.max) return null;"],
      ["inside", "if (/^\\d{1,14}$/.test(v) && Number(v) >= range.min && Number(v) <= range.max) return null;"],
      ["inside", "return n >= caps.ranges.mtu.min &&\n    n <= caps.ranges.mtu.max;"],
      ["inside", "const ok = n >= range?.min && n <= range!.max;"],
      ["inside", "return n >= min && n <= max;"],
      ["outside", "return (range.min != null && value < range.min) || (range.max != null && value > range.max);"],
      ["outside", "if (n < range.min || n > range.max) return false;"],
      ["outside", "if (n < min || n > max) return false;"],
      ["between", "return range.min <= n && n <= range.max;"],
      ["between", "return min < n && n < max;"],
      ["literalOutside", "if (!Number.isInteger(p) || p < 1 || p > 65535) return t(\"validation.portRange\");"],
      ["literalOutside", "if (isNaN(tableNum) || tableNum < 1 || tableNum > 4294967295) {"],
      ["literalInside", "return number >= 1 && number <= 65535 ? number : null;"],
    ];
    for (const [shape, copy] of copies) {
      assert.deepEqual(copiesIn(copy).map((found) => found.shape), [shape], copy);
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
      "if (n.mtu && ipv6Min !== undefined && Number(n.mtu) < ipv6Min) {",
      "if (a >= range.min) count += 1;\nif (b <= range.max) count += 1;",
      "const pick = (list: Array<Row>) => list.filter((row) => row.id < min).map((row) => max);",
      "return n >= BigInt(bounds.min) && n <= bigMax(bounds);",
      "if (arp.targets.length > r.arp_monitor_targets.max) {",
      // One literal bound alone, an arrow, a shift, and bounds in two statements.
      "if (prefix < 0) return false;\nif (prefix > 128) return false;",
      "const big = rows.filter((row) => row.id > 100 || row.id < 5);",
      "return (value << 8) | (other >> 16);",
      "return count >= 2 ? first : null;",
    ]) {
      assert.deepEqual(copiesIn(fine), [], fine);
    }
  });
});
