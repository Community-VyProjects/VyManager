import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { parse, isArgumentElement, isNumberElement, isPluralElement, isPoundElement, isSelectElement, isTagElement } from "@formatjs/icu-messageformat-parser";
import { locales } from "./config";
import { messageCatalog, messageTexts } from "@/lib/test-messages";
import { withoutComments } from "@/lib/test-source";

const messagesRoot = join(dirname(fileURLToPath(import.meta.url)), "../../messages");

// A lookup table keeps its own words: the screen reads the key by a computed
// name (`labels.${id}`), so the table must hold one entry per id. A string that
// is read by a written-out key does not belong here, it moves to common.json.
const LOOKUP_TABLES = [
  "appsCatalog.apps.", // apps-catalog-i18n.ts, by app and field id
  "authentication.features.", // by feature group
  "dhcpv6Server.problems.", // by save-check problem
  "dnsForwarding.problems.", // by save-check problem
  "ethernet.errors.", // by save-check problem
  "firewallGroups.typesShort.", // by group type
  "monitoring.log.severities.", // by syslog severity
  "search.columns.", // by result column
  "searchIndex.labels.", // lib/search/i18n.ts, by config path word
  "vrfProtocols.schema.", // useSchemaText.ts, by schema path
];

// One key each, with why it is not the common string.
const OWN_WORDS: Record<string, string> = {
  "configChanges.banner.saveFailedTitle": "one of three toast titles in title case",
  "firewallGlobalOptions.timeouts.close": "the TCP state",
  "interfaces.types.input": "the Input (IFB) interface type, not the traffic direction",
  "webproxy.period.days.all": "every day of the week",
  // The unified view registry names these keys in data.
  "sharedUi.unifiedView.notSet": "registry text",
  "sharedUi.unifiedView.enabled": "registry text",
  "sharedUi.unifiedView.disabled": "registry text",
  "sharedUi.unifiedView.client.description": "registry text",
};

// A catalog holds the bare name of a field. What is put around it comes from one place: the colon from
// common.inlineLabel, "(optional)" from common.optionalField, and the red star is markup.
const DECORATED_LABEL = /[(（][^()（）]*(?:\boptional\b|\bopt\.|可选)[^()（）]*[)）]|\s\*$|\S[:：]\s*$|^\s*[—–]|[—–]\s*$/i;
const OWN_DECORATIONS: Record<string, string> = {
  "common.inlineLabel": "the shared colon",
  "common.optionalField": "the shared note",
  "backupBugReport.bugReport.step1": "a step that leads to the code under it",
  "backupBugReport.bugReport.step2": "a step that leads to the button under it",
  "configChanges.pending.leftOnRouter": "a sentence that leads to a list",
  "monitoring.sshKey.runCommands": "a sentence that leads to the commands",
  "routerSetup.reasons.cutOff": "a sentence that leads to an address",
  "routerSetup.reasons.lanOverlap": "a sentence that leads to a network",
  "routerSetup.reasons.outsideZones": "a sentence that leads to interfaces",
  "routerSetup.reasons.routeUnsafe": "a sentence that leads to an address",
  "routerSetup.reasons.sourceLan": "a sentence that leads to an address",
  "routerSetup.reasons.uiElsewhere": "a sentence that leads to a port",
  "routerSetup.reasons.unzoned": "a sentence that leads to an interface",
  "sites.routerAccess.reasons.wanCutOff": "a sentence that leads to an address",
  "monitoring.page.filterHint": "a hint that also names the syntax",
};

// "Default: {value}" is the one wording for a default, in a placeholder, an
// unset select item and a shown value alike.
const DEFAULT_VALUE = /^\(?default(?::| \()|\(default\)$/i;
const OWN_DEFAULTS: Record<string, string> = {
  "dhcpServer.subnetForm.leaseTimeHelp": "help text that also gives the value in hours",
};

// A number outside its range has one wording: common.rangeError with the label of
// the field, inside common.rowError for a field of one row or section. A sentence
// that also names the row or the value keeps its key and the same words.
const BOUNDS = String.raw`(?:\{\w+\}|\d+) ?(?:to|and|-|–|到|和|至) ?(?:\{\w+\}|\d+(?!\d))`;
/** The shared sentence typed out: a fixed subject, or one the caller passes as {field} or {label}. */
const RANGE_COPY = new RegExp(
  String.raw`^[^{}]*\bmust be a whole number from ${BOUNDS}(?: (?!or\b)[^{},]+)?\.?$|\{(?:field|label)\} must be a whole number from ${BOUNDS}|^[^{}]*必须[是为] ?${BOUNDS} ?之间的整数。?$|\{(?:field|label)\} ?必须[是为] ?${BOUNDS} ?之间的整数`,
  "i",
);
/** Another way to say it, whatever the sentence names. A length, or a choice beside the number, is another sentence. */
const RANGE_WORDING = new RegExp(
  [
    String.raw`\bbetween ${BOUNDS}`,
    String.raw`must be (?:from )?${BOUNDS}(?!.* (?:characters|digits|hex|or)\b)`,
    String.raw`(?:must be|is not) an? (?:integer|number) from ${BOUNDS}(?! (?:or|with)\b)`,
    String.raw`is not a whole number from ${BOUNDS}(?! per\b)`,
    String.raw`\benter an? [\w ]*number[\w ]* from ${BOUNDS}`,
    String.raw`介于 ?${BOUNDS}`,
    String.raw`必须在 ?${BOUNDS}`,
    String.raw`必须[是为] ?${BOUNDS} ?之间(?:的(?:数字|数值))?。?$`,
    String.raw`不是 ?${BOUNDS} ?之间的(?:整数|数字)。?$`,
    String.raw`请输入 ?${BOUNDS} ?之间的整数`,
  ].join("|"),
  "i",
);
const OWN_RANGES: Record<string, string> = {
  "common.rangeError": "the shared wording",
  "common.decimalRangeError": "the shared wording for a field that takes decimals",
  "dhcpServer.validation.ipOctets": "the parts of an address, not a field",
  "dhcpServer.validation.startIpOctets": "the parts of an address, not a field",
  "dhcpServer.validation.stopIpOctets": "the parts of an address, not a field",
};

/** A call of a translator, or a name that holds a translated label (`label`, `MATCH_LABELS[key]`). */
const TRANSLATED = /\bt[a-zA-Z]*(?:\.\w+)?\(|\b\w*labels?\b/i;

const OPTIONAL_NOTE = /[(（](?:optional|可选)[)）]/i;

/** Places in a screen that type a colon, brackets or a star beside a text, which keeps the English glyphs in every language. */
function typedDecorations(source: string): string[] {
  const file = ts.createSourceFile("screen.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const add = (node: ts.Node | undefined, glyph: string) => found.push((node?.getText(file) ?? "").replace(/\s+/g, " ").slice(0, 80) + glyph);
  const visit = (node: ts.Node) => {
    if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
      const drawn = node.children.filter((child) => !ts.isJsxText(child) || child.text.trim());
      const red = ts.isJsxElement(node) && /text-destructive/.test(node.openingElement.getText(file));
      drawn.forEach((child, index) => {
        if (!ts.isJsxText(child)) return;
        // `:{port}` alone in an element is an address, not a label.
        if (/^\s*[:：]\s/.test(child.text) || (/^\s*[:：]/.test(child.text) && (index > 0 || drawn.length === 1))) add(drawn[index - 1], ":");
        if (/[(（]\s*$/.test(child.text) && drawn[index + 1] && TRANSLATED.test(drawn[index + 1].getText(file))) add(drawn[index + 1], "()");
        if (!red && /^\s*\*\s*$/.test(child.text)) add(drawn[index - 1], "*");
        if (OPTIONAL_NOTE.test(child.text)) add(drawn[index - 1], "(optional)");
      });
    }
    if (ts.isTemplateExpression(node)) {
      let before = node.head.text;
      for (const span of node.templateSpans) {
        if (TRANSLATED.test(span.expression.getText(file))) {
          if (/^\s*[:：]/.test(span.literal.text)) add(span.expression, ":");
          if (/^\s*\*\s*$/.test(span.literal.text)) add(span.expression, "*");
          if (OPTIONAL_NOTE.test(span.literal.text)) add(span.expression, "(optional)");
          if (/[(（]$/.test(before)) add(span.expression, "()");
        }
        before = span.literal.text;
      }
    }
    if (ts.isStringLiteral(node)) {
      const joined = ts.isJsxExpression(node.parent) || ts.isConditionalExpression(node.parent) || (ts.isBinaryExpression(node.parent) && node.parent.right === node);
      const shownWhen = ts.isBinaryExpression(node.parent) && node.parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken;
      if (joined && (ts.isJsxExpression(node.parent) || TRANSLATED.test(node.parent.getText(file)) ? /^\s*[:：]\s*$/ : /^\s*[:：]\s+$/).test(node.text)) add(node.parent, ":");
      if (joined && OPTIONAL_NOTE.test(node.text)) add(node.parent, "(optional)");
      if (joined && (shownWhen || (ts.isConditionalExpression(node.parent) && [node.parent.whenTrue, node.parent.whenFalse].some((other) => ts.isStringLiteral(other) && other.text === "")) ? /^\s*\*$/ : /^\s+\*$/).test(node.text)) add(node.parent, "*");
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

function loadLocale(locale: string): Map<string, Record<string, string>> {
  const files = readdirSync(join(messagesRoot, locale)).filter((name) => name.endsWith(".json"));
  return new Map(files.map((name) => [name, Object.fromEntries(messageTexts(messageCatalog(locale, name.replace(/\.json$/, ""))))]));
}

// Config text never names a VyOS release. Capability flags decide what is
// shown; only the instance version selector prints a version, and it is not
// a catalog string.
const VERSION_LABELS = [
  /VyOS\s*v?\d+\.\d+/i,
  /(?<![\d.])1\.\d+\s*\+/,
  /(?<![\d.])1\.\d+(?:\s+|-)only/i,
  /\b(?:on|in|requires?|since|from|before|after|until)\s+v?1\.\d+(?![\d.])/i,
  /(?:equuleus|sagitta|circinus)\b/i,
];

function versionLabels(value: string): string[] {
  return VERSION_LABELS.flatMap((pattern) => value.match(pattern)?.[0] ?? []);
}

/** `{name}` and `{name, plural, ...}` without the name. The braces right inside an argument hold a branch, whose words are text. */
function withoutArgumentNames(value: string): string {
  const open: ("argument" | "branch")[] = [];
  return value.replace(/\{(\w+(?=[,}]))?|\}/g, (part, name?: string) => {
    if (part === "}") {
      open.pop();
      return part;
    }
    const branch = open.at(-1) === "argument";
    open.push(branch ? "branch" : "argument");
    return branch || !name ? part : "{";
  });
}

/** One text however it is typed: ellipsis glyph, argument names, the full stop, capitals after the first letter. */
function sameText(value: string): string {
  const text = withoutArgumentNames(value)
    .replaceAll("…", "...")
    .replace(/(?<!\.)\.$/, "");
  return text.slice(0, 1) + text.slice(1).toLowerCase();
}

/** A text without the brackets, dashes, star or colon around it. */
const undecorated = (value: string) => value.replace(/^[\s(（\[—–•·-]+|[\s)）\]—–•·*:：-]+$/g, "");

/** The common.json key a feature string copies. `{a}: {b}` (`rowError`) is a format many rows share, not a copy. */
function commonCopy(common: Record<string, string>, value: string): string | undefined {
  const bare = undecorated(value).toLowerCase();
  return Object.keys(common).filter((key) => key !== "rowError").find((key) =>
    // A grouped word (`shown.up` is "UP") is spelled for its place.
    (key.includes(".") ? common[key] === value : sameText(common[key]) === sameText(value)) ||
    (bare !== value.toLowerCase() && bare === common[key].toLowerCase()),
  );
}

// Inside one catalog a text has one key, unless a translation tells the keys apart.
// A table read by a computed name holds one entry per id, so its rows may repeat
// each other. A key outside the tables does not repeat a row: its caller reads the row.
const REPEATING_TABLES = [
  "policyList.errors.", // by save-check problem
];
const REPEATS: Record<string, string> = {
  "common.shown.name": "NAME, spelled for its place",
  "configChanges.commitNotice.restoredTitle": "a toast title, read by what the commit did",
  "configChanges.commitNotice.restoredBy": "a sentence of the page bar, with its full stop",
  "configChanges.commitNotice.discardedBy": "a sentence of the page bar, with its full stop",
  "dashboard.wireGuard.connected": "read by the peer's status, stream.status by the stream's",
  "monitoring.traffic.info": "the packet summary column, not the severity",
  "serviceMonitoring.networkEvent.events.addr": "the event named addr, not the address of the Zabbix server",
};

/** The groups of keys of one catalog that hold the same text in every locale, without the ones `tables` and `own` allow. */
function repeatedTexts(catalog: string, texts: Record<string, string>[], tables: readonly string[], own: readonly string[]): string[][] {
  const groups = new Map<string, string[]>();
  for (const key of Object.keys(texts[0])) {
    const text = JSON.stringify(texts.map((keys) => sameText(keys[key].replace(/。$/, ""))));
    groups.set(text, [...(groups.get(text) ?? []), `${catalog}.${key}`]);
  }
  return [...groups.values()]
    .map((keys) => keys.filter((key) => !own.includes(key)))
    .filter((keys) => keys.length > 1 && !keys.every((key) => tables.some((prefix) => key.startsWith(prefix))));
}

/** The common.json key a string holds in brackets after its own text: `common.noted` puts the two together. */
function commonNote(common: Record<string, string>, value: string): string | undefined {
  const note = value.match(/\S\s*[(（]([^()（）{}]+)[)）]$/)?.[1];
  return note && commonCopy(common, `(${note})`);
}
const OWN_NOTES: Record<string, string> = {
  "dashboard.interfaceStatistics.types.vpnTunnel": "an entry of the interface type table",
  "macsec.modal.security.replayWindowPlaceholder": "says what the number does",
  "searchIndex.system.registryDisabled": "the search index is built from searchIndex.json alone",
};

// One plural shape: `{name, plural, one {# noun} other {# nouns}}`.
// A counted noun outside a plural block still fails when another plural sits
// in the same string. Bolting "s" onto a placeholder is not a plural.
// "Timeout (s)" and "{seconds}s" are units, not this.
const RAW_PLACEHOLDER = /\{([A-Za-z0-9_]+)\}(?!,)/g;
const PAREN_PLURAL = /[A-Za-z]{2,}\((?:s|es)\)/;
const UNIT_NAMES = new Set(["seconds", "timeout", "value"]);
const REPEATED = /\{([A-Za-z][A-Za-z0-9_]*)\}\s+((?:[A-Za-z]+\s+){0,2}[A-Za-z]+)/g;
const COUNT_NOUN = /\{(count|total)\}\s+(?:[A-Za-z]+\s+){0,2}[a-z]{4,}s\b/;
const BOLT_S = /\{([A-Za-z0-9_]+)\}s\b/g;

function stripPluralBlocks(value: string): string {
  let result = "";
  let index = 0;
  while (index < value.length) {
    const marker = value.indexOf(", plural", index);
    if (marker === -1) {
      result += value.slice(index);
      break;
    }
    const open = value.lastIndexOf("{", marker);
    result += value.slice(index, open);
    let depth = 0;
    let cursor = open;
    for (; cursor < value.length; cursor++) {
      if (value[cursor] === "{") depth++;
      else if (value[cursor] === "}") {
        depth--;
        if (depth === 0) {
          cursor++;
          break;
        }
      }
    }
    index = cursor;
  }
  return result;
}

export function pluralProblems(value: string): string[] {
  const problems: string[] = [];
  if (PAREN_PLURAL.test(value)) problems.push("paren");
  const raw = [...value.matchAll(RAW_PLACEHOLDER)].map((match) => match[1]);
  for (const name of new Set(raw)) {
    if (value.includes(`{${name}, plural`) || value.includes(`{${name},plural`)) {
      problems.push(`split:${name}`);
    }
  }
  if (value.includes("plural") && value.includes("=1")) problems.push("exact-one");
  if (value.includes("plural") && value.includes("{n}")) problems.push("n-slot");
  for (const match of value.matchAll(BOLT_S)) {
    if (!UNIT_NAMES.has(match[1])) problems.push(`bolt:${match[1]}`);
  }
  const outside = stripPluralBlocks(value);
  for (const match of outside.matchAll(REPEATED)) {
    const name = match[1].toLowerCase();
    const words = match[2].trim().split(/\s+/);
    for (const rawWord of words) {
      if (!/^[A-Za-z]{3,}s$/i.test(rawWord) && rawWord.toLowerCase() !== "pkts") continue;
      const word = rawWord.toLowerCase();
      const stem = word.endsWith("s") ? word.slice(0, -1) : word;
      const related =
        word === name ||
        word === `${name}s` ||
        name === `${word}s` ||
        word === "pkts" ||
        (stem.length >= 3 && name.startsWith(stem.slice(0, 3)) && word.length < name.length);
      if (related) problems.push(`repeated:${match[1]}`);
    }
  }
  if (COUNT_NOUN.test(outside)) problems.push("count-noun");
  return problems;
}

// Chinese (and any locale whose plural rules never select `one`) always shows
// `other`, even when the count is 1. A different `one` branch is dead text.
export function pluralBranches(value: string): Array<Record<string, string>> {
  const found: Array<Record<string, string>> = [];
  let index = 0;
  while (index < value.length) {
    const marker = value.slice(index).search(/,\s*plural/);
    if (marker === -1) break;
    const at = index + marker;
    const open = value.lastIndexOf("{", at);
    let depth = 0;
    let end = open;
    for (let cursor = open; cursor < value.length; cursor++) {
      if (value[cursor] === "{") depth++;
      else if (value[cursor] === "}") {
        depth--;
        if (depth === 0) {
          end = cursor;
          break;
        }
      }
    }
    const body = value.slice(open + 1, end).split("plural,")[1] ?? "";
    const selectors: Record<string, string> = {};
    const selector = /\s*(=\d+|one|other|zero|two|few|many)\s*\{/g;
    for (const match of body.matchAll(selector)) {
      const name = match[1];
      let depth = 1;
      let cursor = match.index + match[0].length;
      const start = cursor;
      for (; cursor < body.length && depth > 0; cursor++) {
        if (body[cursor] === "{") depth++;
        else if (body[cursor] === "}") depth--;
      }
      selectors[name] = body.slice(start, cursor - 1);
    }
    if (Object.keys(selectors).length > 0) found.push(selectors);
    index = end + 1;
  }
  return found;
}

// Values the user actually sees. A plural selector with no # is only choosing
// words, so a number-neutral translation may omit it. A name or a printed
// count may not disappear.
export function shownValues(value: string): { names: string[]; counts: string[] } {
  const names = new Set<string>();
  const counts = new Set<string>();
  const walk = (nodes: ReturnType<typeof parse>, pluralName?: string) => {
    for (const node of nodes) {
      if (isPoundElement(node) && pluralName) counts.add(pluralName);
      else if (isArgumentElement(node) || isNumberElement(node)) names.add(node.value);
      else if (isTagElement(node)) walk(node.children, pluralName);
      else if (isPluralElement(node)) {
        for (const option of Object.values(node.options)) walk(option.value, node.value);
      } else if (isSelectElement(node)) {
        for (const option of Object.values(node.options)) walk(option.value, pluralName);
      }
    }
  };
  walk(parse(value));
  return { names: [...names].sort(), counts: [...counts].sort() };
}

export function missingShown(source: string, translated: string): string[] {
  const from = shownValues(source);
  const to = shownValues(translated);
  const missing = from.names.filter((name) => !to.names.includes(name));
  for (const count of from.counts) {
    if (!to.counts.includes(count) && !to.names.includes(count)) missing.push(`#${count}`);
  }
  return missing;
}

// appsCatalog is plain text read with t.raw. "<user>" is not an ICU tag there.
const RAW_MESSAGE_FILES = new Set(["appsCatalog.json"]);

export function proseParenPlurals(source: string): string[] {
  const pattern = /(?<![A-Za-z])((?:[A-Z]{2,}|[A-Z]?[a-z]{2,})\((?:s|es)\))(?!\.[A-Za-z])/g;
  const hits: string[] = [];
  const lines = source.split("\n");
  for (const line of lines) {
    const quoted = [...line.matchAll(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g)].map((match) => match[0]);
    const templates = [...line.matchAll(/`(?:[^`\\]|\\.)*`/g)].map((match) => match[0]);
    for (const chunk of [...quoted, ...templates]) {
      for (const match of chunk.matchAll(pattern)) hits.push(match[0]);
    }
  }
  const pieces: string[] = [];
  let elementDepth = 0;
  let expressionDepth = 0;
  const expressionStack: number[] = [];
  const elementStack: number[] = [];
  for (const line of lines) {
    let index = 0;
    let text = "";
    while (index < line.length) {
      const rest = line.slice(index);
      if (expressionDepth > 0) {
        if (rest.startsWith("{")) expressionDepth++;
        else if (rest.startsWith("}")) {
          expressionDepth = Math.max(0, expressionDepth - 1);
          if (expressionDepth === 0 && elementStack.length > 0) elementDepth = elementStack.pop() ?? 0;
        }
        else if (rest.startsWith("<") && /[A-Za-z/]/.test(rest[1] ?? "") && /\s|[=({\[]/.test(line[index - 1] ?? " ")) {
          expressionStack.push(expressionDepth);
          expressionDepth = 0;
          elementDepth = 1;
          const name = /^[A-Za-z][A-Za-z0-9.-]*/.exec(rest.slice(1));
          index += 1 + (name ? name[0].length : 0);
          continue;
        }
        index++;
        continue;
      }
      if (elementDepth === 0 && /(?:^|[\s=({\[])<[A-Za-z]/.test(index === 0 ? ` ${rest}` : rest)) {
        const start = rest.search(/<[A-Za-z]/);
        if (start >= 0 && (index + start === 0 || /\s|[=({\[]/.test(line[index + start - 1]))) {
          const name = /^[A-Za-z][A-Za-z0-9.-]*/.exec(rest.slice(start + 1));
          index += start + 1 + (name ? name[0].length : 0);
          elementDepth = 1;
          continue;
        }
      }
      if (elementDepth > 0 && rest.startsWith("/>")) {
        elementDepth = Math.max(0, elementDepth - 1);
        index += 2;
        text += " ";
        if (elementDepth === 0 && expressionStack.length > 0) expressionDepth = expressionStack.pop() ?? 0;
        continue;
      }
      if (elementDepth > 0 && rest.startsWith("</")) {
        elementDepth = Math.max(0, elementDepth - 1);
        const close = /^<\/[A-Za-z][A-Za-z0-9.-]*>/.exec(rest);
        index += close ? close[0].length : 2;
        text += " ";
        if (elementDepth === 0 && expressionStack.length > 0) expressionDepth = expressionStack.pop() ?? 0;
        continue;
      }
      if (elementDepth > 0 && /^<[A-Za-z]/.test(rest)) {
        elementDepth++;
        index++;
        continue;
      }
      if (elementDepth > 0 && rest.startsWith(">")) {
        const before = line[index - 1] ?? "";
        if (before === "=") {
          elementDepth = 0;
          index++;
          continue;
        }
        index++;
        text += " ";
        continue;
      }
      if (elementDepth > 0 && rest.startsWith("{")) {
        expressionDepth = 1;
        elementStack.push(elementDepth);
        index++;
        text += " ";
        continue;
      }
      if (elementDepth > 0) text += line[index];
      index++;
    }
    if (text.trim()) pieces.push(text);
  }
  for (const piece of pieces) {
    for (const match of piece.matchAll(pattern)) hits.push(match[0]);
  }
  return hits;
}

function walkFiles(dir: string, suffix: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(path, suffix, out);
    else if (entry.name.endsWith(suffix)) out.push(path);
  }
  return out;
}

describe("message catalogs", () => {
  const catalogs = new Map(locales.map((locale) => [locale, loadLocale(locale)]));

  it("has a message directory for every locale and no extra directory", () => {
    const dirs = readdirSync(messagesRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    assert.deepEqual(dirs, [...locales].sort());
  });

  it("gives every locale the same files and keys as English", () => {
    const english = catalogs.get("en");
    assert.ok(english);
    for (const locale of locales) {
      if (locale === "en") continue;
      const other = catalogs.get(locale);
      assert.ok(other);
      assert.deepEqual([...other.keys()].sort(), [...english.keys()].sort(), locale);
      for (const [file, keys] of english) {
        const translated = other.get(file);
        assert.ok(translated, `${locale}/${file}`);
        assert.deepEqual(Object.keys(translated).sort(), Object.keys(keys).sort(), `${locale}/${file}`);
      }
    }
  });

  it("keeps a string common.json holds out of the feature catalogs", () => {
    const common = catalogs.get("en")?.get("common.json") ?? {};
    const copies: string[] = [];
    const exempt = new Set<string>();
    for (const [file, keys] of catalogs.get("en") ?? []) {
      if (file === "common.json") continue;
      for (const [path, value] of Object.entries(keys)) {
        const key = commonCopy(common, value);
        if (!key) continue;
        const name = file.replace(/json$/, "") + path;
        const row = name in OWN_WORDS ? name : LOOKUP_TABLES.find((prefix) => name.startsWith(prefix));
        if (row) exempt.add(row);
        else copies.push(`${name} copies common.${key}`);
      }
    }
    assert.deepEqual(copies, []);
    // A row that exempts nothing any more goes.
    assert.deepEqual([...exempt].sort(), [...LOOKUP_TABLES, ...Object.keys(OWN_WORDS)].sort());
  });

  it("holds a text once in a catalog", () => {
    const own = Object.keys(REPEATS);
    const copies = (repeating: readonly string[], single: readonly string[]) =>
      [...(catalogs.get("en")?.keys() ?? [])].flatMap((file) => {
        const texts = locales.map((locale) => catalogs.get(locale)?.get(file) ?? {});
        return repeatedTexts(file.replace(/\.json$/, ""), texts, [...LOOKUP_TABLES, ...repeating], single).map((keys) => keys.join(" = "));
      });
    assert.deepEqual(copies(REPEATING_TABLES, own), []);
    // A row that exempts nothing any more goes.
    const without = (rows: readonly string[], row: string) => rows.filter((other) => other !== row);
    for (const row of REPEATING_TABLES) assert.notDeepEqual(copies(without(REPEATING_TABLES, row), own), [], row);
    for (const row of own) assert.notDeepEqual(copies(REPEATING_TABLES, without(own, row)), [], row);
  });

  it("tells a repeated text from a translated difference and a table row", () => {
    const found = (en: Record<string, string>, zh: Record<string, string>) =>
      repeatedTexts("a", [en, zh], ["a.errors.", "a.problems."], ["a.own"]);
    assert.deepEqual(found({ x: "No servers", y: "No Servers." }, { x: "无", y: "无。" }), [["a.x", "a.y"]]);
    assert.deepEqual(found({ x: "{name} saved", y: "{facility} saved" }, { x: "{name} 已保存", y: "{facility} 已保存" }), [["a.x", "a.y"]]);
    const routes = (name: string, one: string, other: string) => `{${name}, plural, one {# ${one}} other {# ${other}}}`;
    assert.deepEqual(found({ x: routes("count", "route", "routes"), y: routes("total", "route", "routes") }, { x: "{count} 条", y: "{total} 条" }), [["a.x", "a.y"]]);
    for (const [x, y] of [
      ["{count, plural, one {rule} other {rules}}", "{count, plural, one {zone} other {zones}}"],
      ["{count, plural, =0 {none} other {# rules}}", "{count, plural, =0 {all} other {# rules}}"],
      ["{type, select, source {Source} other {Rule}}", "{type, select, source {Origin} other {Rule}}"],
    ]) {
      assert.deepEqual(found({ x, y }, { x: "项", y: "项" }), [], x);
    }
    const nested = (count: string, name: string) => `{${count}, plural, one {# rule of {${name}}} other {# rules of {${name}}}}`;
    assert.deepEqual(found({ x: nested("count", "zone"), y: nested("total", "name") }, { x: "项", y: "项" }), [["a.x", "a.y"]]);
    assert.deepEqual(found({ x: "Shutdown", y: "Shutdown" }, { x: "关闭", y: "已关闭" }), []);
    assert.deepEqual(found({ "errors.x": "Bad", "problems.x": "Bad" }, { "errors.x": "错", "problems.x": "错" }), []);
    assert.deepEqual(found({ "errors.x": "Bad", y: "Bad" }, { "errors.x": "错", y: "错" }), [["a.errors.x", "a.y"]]);
    assert.deepEqual(found({ own: "Bad", y: "Bad" }, { own: "错", y: "错" }), []);
  });

  it("finds a copy however it is typed", () => {
    const common = { port: "Port", loading: "Loading...", addInterface: "Add Interface", removeValue: "Remove {value}", rangePlaceholder: "{min}–{max}", rowError: "{name}: {error}", "shown.up": "UP" };
    for (const [copy, key] of [
      ["Port", "port"], ["Loading…", "loading"], ["Add interface.", "addInterface"], ["Remove {country}", "removeValue"], ["{from}–{to}", "rangePlaceholder"], ["UP", "shown.up"],
      ["Port:", "port"], ["Port *", "port"], ["— Port —", "port"], [" (port)", "port"], ["Port: ", "port"], ["(up)", "shown.up"], ["Up:", "shown.up"],
    ]) {
      assert.equal(commonCopy(common, copy), key, copy);
    }
    for (const fine of ["port", "Up", "Ports", "Remove", "{label}: {value}"]) assert.equal(commonCopy(common, fine), undefined, fine);
  });

  it("gives the loading spinner the shared text when a caller names none", () => {
    const source = readFileSync(join(messagesRoot, "../src/components/ui/loading-spinner.tsx"), "utf8");
    assert.match(source, /\{message \?\? tc\("loading"\)\}/);
    assert.doesNotMatch(source, /message = /);
  });

  it("puts the colon, the star and the optional note on a label from one place", () => {
    for (const [locale, catalog] of catalogs) {
      const decorated: string[] = [];
      for (const [file, keys] of catalog) {
        for (const [path, value] of Object.entries(keys)) {
          if (DECORATED_LABEL.test(value)) decorated.push(file.replace(/json$/, "") + path);
        }
      }
      assert.deepEqual(decorated.sort(), Object.keys(OWN_DECORATIONS).sort(), locale);
    }
    for (const copy of [
      "Server:", "VRF: ", "Name *", "MTU (optional)", "Interface (opt.)", "(Optional)", "(optional, {min}–{max})", "— Select —",
      "端口：", "VLAN（可选）", "（可选，{min}–{max}）", "— 请选择 —",
    ]) {
      assert.match(copy, DECORATED_LABEL, copy);
    }
    for (const fine of ["Server", "Optional description", "{name}: {error}", "Rule number (auto-assigned)", "{min}–{max}", "separated by . or :"]) {
      assert.doesNotMatch(fine, DECORATED_LABEL, fine);
    }
  });

  it("puts a common word in brackets after a text with common.noted", () => {
    const common = catalogs.get("en")?.get("common.json") ?? {};
    const noted: string[] = [];
    for (const [file, keys] of catalogs.get("en") ?? []) {
      for (const [path, value] of Object.entries(keys)) {
        if (file !== "common.json" && commonNote(common, value)) noted.push(file.replace(/json$/, "") + path);
      }
    }
    assert.deepEqual(noted.sort(), Object.keys(OWN_NOTES).sort());
    for (const copy of ["{name} (disabled)", "Not Set (Default)"]) assert.ok(commonNote(common, copy), copy);
    for (const fine of ["Life ({min}–{max})", "Rule number (auto-assigned)", "Disabled"]) assert.equal(commonNote(common, fine), undefined, fine);
  });

  it("types no colon, bracket or star beside a translated text", () => {
    const srcRoot = join(messagesRoot, "../src");
    const typed: string[] = [];
    for (const file of walkFiles(srcRoot, ".tsx")) {
      const name = file.slice(srcRoot.length + 1);
      for (const text of typedDecorations(readFileSync(file, "utf8"))) typed.push(`${name} ${text}`);
    }
    // Names and values of the router's own config, not translated.
    assert.deepEqual(typed.sort(), [
      "components/config/config-diff-commands.tsx {key}:",
      "components/load-balancing/HAProxyFields.tsx {name}:",
    ]);
    for (const copy of [
      '<p>{t("a")}: <b>x</b></p>', "<p>{label}: {name}</p>", "<p>{LABELS[key] ?? key}:</p>", "<p>{t(`types.${x}`)}：</p>", '<p>{t.rich("a", { b })}:</p>',
      '<p><span>{t("a")}</span>:</p>', '<p>{t("a")}{": "}{x}</p>', '<p>{t("a") + ": "}</p>', "<p>{label}<i>: {x}</i></p>", '<p title={`${t("a")}: ${x}`} />',
      '<p>({t("a")})</p>', '<p>{x} ({t("a")})</p>', '<p>{x && ` (${t("a")})`}</p>', '<p>{t("a")}{x && " *"}</p>', "<p>{label} *</p>",
      "<p>{`${label}: ${x}`}</p>", "<p>{`${LABELS[k]}: ${x}`}</p>", "<p>{label}<b>:</b> {x}</p>", '<p>{r ? " *" : ""}</p>', '<p>{r && "*"}</p>', '<p title={`${t("a")} *`} />',
      "<p>{x} ({label})</p>", '<p>{t("a")} (optional)</p>',
      '<p>{o && " (optional)"}</p>', '<p>{o ? "(optional)" : ""}</p>', '<p title={`${t("a")} (optional)`} />', '<p>{t("a") + ":"}</p>', '<p>{t("a")}{":"}</p>', '<p>{r ? "*" : ""}</p>',
    ]) {
      assert.equal(typedDecorations(copy).length, 1, copy);
    }
    for (const fine of [
      '<p>{tc("inlineLabel", { label })} {x}</p>', '<p>{t("a")} <span className="text-destructive">*</span></p>', "<p>({x})</p>", "<p>{address}<span>:{port}</span></p>", "<p>{`${host}:${port}`}</p>",
      '<p>{x ?? "*"}</p>', '<p>{required && <span className="text-destructive"> *</span>}</p>',
    ]) {
      assert.deepEqual(typedDecorations(fine), [], fine);
    }
  });

  it("words a default value one way", () => {
    const worded: string[] = [];
    for (const [file, keys] of catalogs.get("en") ?? []) {
      for (const [path, value] of Object.entries(keys)) {
        if (DEFAULT_VALUE.test(value)) worded.push(file.replace(/json$/, "") + path);
      }
    }
    assert.deepEqual(worded.sort(), ["common.defaultPlaceholder", ...Object.keys(OWN_DEFAULTS)].sort());
    for (const copy of [
      "{value} (default)", "{value} MB (default)", "Default ({value})", "Default: {action}", "(default: {value}s)",
      "1 (default)", "Default (100 Mbps)", "Default: 1", "Hostname (default)",
    ]) {
      assert.match(copy, DEFAULT_VALUE);
    }
    for (const fine of ["{min}–{max} (default {value})", "Default route", "Set the default action of the {chain} chain to {action}?"]) {
      assert.doesNotMatch(fine, DEFAULT_VALUE);
    }
  });

  it("words a number outside its range one way", () => {
    const worded = new Set<string>();
    for (const catalog of catalogs.values()) {
      for (const [file, keys] of catalog) {
        for (const [path, value] of Object.entries(keys)) {
          if (RANGE_COPY.test(value) || RANGE_WORDING.test(value)) worded.add(file.replace(/json$/, "") + path);
        }
      }
    }
    assert.deepEqual([...worded].sort(), Object.keys(OWN_RANGES).sort());
  });

  it("finds a range error however it is typed", () => {
    for (const copy of [
      "Port must be a whole number from {min} to {max}.", "Hold time must be a whole number from {min} to {max} seconds",
      "{label} must be a whole number from {min} to {max}", "{where}: {field} must be a whole number from {min} to {max}",
      "Port must be a whole number from 1 to 65535", "端口必须是 {min} 到 {max} 之间的整数", "{label} 必须为 {min} 到 {max} 之间的整数",
    ]) {
      assert.match(copy, RANGE_COPY, copy);
    }
    for (const copy of [
      "MTU must be between {min} and {max}", "Port must be between 1 and 65535", "Peer {name}: port must be between {low} and {high}",
      "TTL must be {min}-{max}", "The mask of {prefix} must be {min} to {max}", "Distance must be an integer between {min} and {max}",
      "{name}: hold time must be a number from {min} to {max} seconds", "{field}: {value} is not a number from {min} to {max}",
      "GE {value} is not a whole number from {min} to {max}.", "Enter a rule number from {min} to {max}",
      "Enter a whole number of minutes from {min} to {max}", "{value} is not a rule number: enter a whole number from {min} to {max}.",
      "端口必须介于 {min} 和 {max} 之间", "端口必须在 {min} 到 {max} 之间", "端口必须是 {min} 到 {max} 之间的数字",
      "{value} 不是有效的规则编号：请输入 {min} 到 {max} 之间的整数。", "{field}：{value} 不是 {min} 到 {max} 之间的数字",
    ]) {
      assert.match(copy, RANGE_WORDING, copy);
    }
    for (const fine of [
      "Peer {name}: port must be a whole number from {min} to {max}", "{field}: {value} must be a whole number from {min} to {max}",
      "Table must be main or a number from {min} to {max}", "The key must be 1 to {max} ASCII characters", "IGMP version must be {min} or {max}",
      "Mark must be a number or range from {min} to {max}", "Area ID must be a number from {min} to {max} or an IPv4 address",
      "The SID must be {keywords} or a whole number from {min} to {max}.", "对等体 {name}：端口必须是 {min} 到 {max} 之间的整数",
      "区域 ID 必须是 {min} 到 {max} 之间的数字或 IPv4 地址", "{min}–{max}",
    ]) {
      assert.doesNotMatch(fine, RANGE_COPY, fine);
      assert.doesNotMatch(fine, RANGE_WORDING, fine);
    }
  });

  it("keeps VyOS version labels out of config text", () => {
    const labelled: string[] = [];
    for (const [locale, catalog] of catalogs) {
      for (const [file, keys] of catalog) {
        for (const [path, value] of Object.entries(keys)) {
          const hits = versionLabels(value);
          if (hits.length > 0) labelled.push(`${locale}/${file}:${path} [${hits.join(",")}] ${value}`);
        }
      }
    }
    assert.deepEqual(labelled, []);
  });

  it("recognizes the version labels config text used to carry", () => {
    for (const value of [
      "VyOS 1.5+ only",
      "仅限 VyOS 1.5+",
      "GRE Matching (1.5+)",
      "GRE 匹配（1.5+）",
      "Supported (1.5 +)",
      "vyos 1.4",
      "1.4 Only",
      "1.4-only",
      "Only on 1.4",
      "Requires 1.5",
      "require 1.5",
      "Added in 1.4",
      "Since 1.5",
      "From 1.5",
      "Before 1.4",
      "After 1.4",
      "Until 1.4",
      "Removed on v1.5",
      "VyOS v1.5",
      "VyOS1.4",
      "Sagitta only",
      "Circinus",
      "equuleus",
    ]) {
      assert.notDeepEqual(versionLabels(value), [], value);
    }
    for (const value of [
      "e.g. 1.3.6.1.4.1.3317.1.2.2",
      "Walk the tree in 1.3.6.1.2.1",
      "Kernel 6.1.4+",
      "MIB 2.1.4 only",
      "Initial block duration; subsequent blocks grow ×1.5 (default {value}).",
      "首次封禁时长；之后每次封禁时长增加至 1.5 倍（默认 {value}）。",
      "Graph over a 2-minute rolling window",
      "GRE Matching",
      "VyOS",
      "Retry within 1.5 seconds",
      "Sagittal plane",
    ]) {
      assert.deepEqual(versionLabels(value), [], value);
    }
  });

  it("uses one plural shape for counted nouns", () => {
    const hacks: string[] = [];
    for (const [locale, catalog] of catalogs) {
      for (const [file, keys] of catalog) {
        for (const [path, value] of Object.entries(keys)) {
          const problems = pluralProblems(value);
          if (problems.length > 0) hacks.push(`${locale}/${file}:${path} [${problems.join(",")}] ${value}`);
        }
      }
    }
    const srcRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
    for (const suffix of [".tsx", ".ts"]) {
      for (const file of walkFiles(srcRoot, suffix)) {
        if (file.endsWith(".test.ts") || file.endsWith(".test.tsx")) continue;
        const hits = proseParenPlurals(withoutComments(readFileSync(file, "utf8"), file));
        for (const hit of hits) hacks.push(`${file} ${hit}`);
      }
    }
    assert.deepEqual(hacks, []);
  });

  it("rejects the plural shapes a catalog scan used to miss", () => {
    assert.ok(
      pluralProblems(
        "Warning: This interface has {count} VLAN-to-VNI {count, plural, one {mapping} other {mappings}} configured.",
      ).includes("split:count"),
    );
    assert.ok(pluralProblems("{packets} pkts").some((item) => item.startsWith("repeated")));
    assert.ok(
      pluralProblems(
        "{bytes} · {packets} packets · {drops, plural, one {# drop} other {# drops}}",
      ).some((item) => item.startsWith("repeated")),
    );
    assert.ok(pluralProblems("{count, plural, one {Showing # {label}} other {Showing # {label}s}}").includes("bolt:label"));
    assert.ok(
      pluralProblems("{count, plural, =1 {{n} flowtable} other {{n} flowtables}}").includes("exact-one"),
    );
    assert.ok(pluralProblems("{count, plural, one {{n} member} other {{n} members}}").includes("n-slot"));
    assert.equal(pluralProblems("Timeout (s)").length, 0);
    assert.ok(pluralProblems("{routes} active routes").some((item) => item.startsWith("repeated")));
    assert.ok(pluralProblems("{routes} routes via peers").some((item) => item.startsWith("repeated")));
    assert.ok(pluralProblems("{vrfs} VRFs").some((item) => item.startsWith("repeated")));
    assert.equal(pluralProblems("{ips} ips").length, 0);
    assert.ok(pluralProblems("{hours}s").includes("bolt:hours"));
    assert.equal(pluralProblems("{seconds}s").length, 0);
    assert.deepEqual(proseParenPlurals("<span>Route(s)</span>"), ["Route(s)"]);
    assert.deepEqual(proseParenPlurals("<span>\nRoute(s)\n</span>"), ["Route(s)"]);
    assert.deepEqual(proseParenPlurals("<p>\nDelete the selected\nroute(s) now\n</p>"), ["route(s)"]);
    assert.deepEqual(proseParenPlurals("`${n} rule(s)`"), ["rule(s)"]);
    assert.deepEqual(proseParenPlurals('"Delete route(s)."'), ["route(s)"]);
    assert.deepEqual(proseParenPlurals("<span>VLAN(s)</span>"), ["VLAN(s)"]);
    assert.deepEqual(proseParenPlurals("<span>IP(s)</span>"), ["IP(s)"]);
    assert.deepEqual(proseParenPlurals("<p>\n<strong>{n}</strong> route(s)\n</p>"), ["route(s)"]);
    assert.deepEqual(proseParenPlurals("<p>\n<strong>{n}</strong>\nroute(s)\n</p>"), ["route(s)"]);
    assert.deepEqual(
      proseParenPlurals("  <Button\n    variant=\"ghost\"\n  >\n    Delete route(s)\n  </Button>"),
      ["route(s)"],
    );
    assert.deepEqual(proseParenPlurals("{items.map((r) => <span>route(s)</span>)}"), ["route(s)"]);
    assert.deepEqual(proseParenPlurals("<Row onChange={(s) => pick(s)} />"), []);
    assert.deepEqual(proseParenPlurals("if (count > 0 && sources.includes(s)) {"), []);
    assert.deepEqual(proseParenPlurals("items.length >\n  selected.includes(s)"), []);
    assert.deepEqual(
      proseParenPlurals("async getConfig(): Promise<ContainerConfig> {\n  return sources.includes(s);\n}"),
      [],
    );
    assert.deepEqual(proseParenPlurals("<p>\n<br />\nroute(s)\n</p>"), ["route(s)"]);
    assert.deepEqual(proseParenPlurals("<ul>{items.map((r) => <li>route(s)</li>)}</ul>"), ["route(s)"]);
    assert.deepEqual(proseParenPlurals("<div>{ready && (\n<p>Delete route(s)</p>\n)}</div>"), ["route(s)"]);
    assert.deepEqual(proseParenPlurals("const f = <T>(x: T) => x;\nreturn sources.includes(s);"), []);
    assert.deepEqual(proseParenPlurals("<span>{x < y ? fmt(s) : b}</span>"), []);
    assert.deepEqual(proseParenPlurals("<span>{ok ? <Icon /> : format(s)}</span>"), []);
    assert.deepEqual(proseParenPlurals("<span>{format(s)}</span>"), []);
    assert.deepEqual(proseParenPlurals("<Button>{saving ? <Loader2 /> : <Save />} Delete route(s)</Button>"), ["route(s)"]);
    assert.deepEqual(proseParenPlurals("<p>{a && <b>{x}</b>} route(s)</p>"), ["route(s)"]);
    assert.deepEqual(proseParenPlurals("<p>{ok ? <Icon /> : b} route(s)</p>"), ["route(s)"]);
    assert.deepEqual(proseParenPlurals("<Row onChange={handle(s)} />\nif (sources.includes(s)) {"), []);
    assert.deepEqual(proseParenPlurals("<Row onChange={(s) => pick(s)} />\nif (sources.includes(s)) {"), []);
    assert.deepEqual(proseParenPlurals("`${m}:${String(s).padStart(2, \"0\")}`"), []);
  });

  it("does not use a singular branch a language never selects", () => {
    const mismatches: string[] = [];
    for (const [locale, catalog] of catalogs) {
      const language = locale.split("-")[0];
      if (new Intl.PluralRules(language).select(1) === "one") continue;
      for (const [file, keys] of catalog) {
        for (const [path, value] of Object.entries(keys)) {
          for (const selectors of pluralBranches(value)) {
            if (selectors.one !== undefined && selectors.one !== selectors.other) {
              mismatches.push(`${locale}/${file}:${path}`);
            }
          }
        }
      }
    }
    assert.deepEqual(mismatches, []);
    const description = catalogs.get("zh-CN")?.get("twoFactor.json")?.["activeSession.description"];
    assert.equal(description, "你已在其他设备上登录。要退出其他会话并在此继续吗？");
    assert.deepEqual(
      pluralBranches("{count,plural,one {另一台设备} other {其他设备}}").map((item) => item.one),
      ["另一台设备"],
    );
    assert.deepEqual(shownValues("Delete {name}").names, ["name"]);
    assert.deepEqual(missingShown("{count, plural, other {# items}}", "items"), ["#count"]);
    assert.deepEqual(missingShown("{count, plural, other {# items}}", "{count} 条"), []);
    assert.deepEqual(missingShown("Delete {name}", "Delete"), ["name"]);
    assert.deepEqual(missingShown("{count, number} pkts", "pkts"), ["count"]);
    assert.deepEqual(missingShown("{count, number} pkts", "{count} pkts"), []);
    assert.throws(() => parse("create --user <user>"));
  });

  it("parses every rendered message and keeps the values English shows", () => {
    const parseErrors: string[] = [];
    const dropped: string[] = [];
    const english = catalogs.get("en");
    assert.ok(english);
    for (const [locale, catalog] of catalogs) {
      for (const [file, keys] of catalog) {
        for (const [path, value] of Object.entries(keys)) {
          if (RAW_MESSAGE_FILES.has(file)) continue;
          try {
            parse(value);
          } catch (err) {
            parseErrors.push(`${locale}/${file}:${path} ${err instanceof Error ? err.message : err}`);
            continue;
          }
          if (locale === "en") continue;
          const source = english.get(file)?.[path];
          if (source === undefined) continue;
          const missing = missingShown(source, value);
          if (missing.length > 0) dropped.push(`${locale}/${file}:${path} ${missing.join(",")}`);
        }
      }
    }
    assert.deepEqual(parseErrors, []);
    assert.deepEqual(dropped, []);
  });
});
