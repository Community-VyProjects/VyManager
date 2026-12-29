import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

// The value checks several features share have one home each. This reads every source file and
// fails on a file that writes one of them out again. It sees the text of a check, so a copy
// spelled another way (a check split over two statements) passes.

const SRC = fileURLToPath(new URL("../..", import.meta.url));

interface Shape {
  /** The files that hold the check. */
  home: string[];
  pattern: RegExp;
  /** Private copies this scan replaced, or one written the same way. */
  copies: string[];
  /** Lines that look alike and are something else. */
  others: string[];
  /** Files outside the home whose matching text is another job: the exact text, and why it is no copy. */
  exempt?: Record<string, { text: string; reason: string }>;
}

/** The arguments of a call, with calls inside them three deep (`...rows.map((row) => Number(row.id.trim()))`). */
const CALL_ARGS = String.raw`(?:[^()]|\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\))*`;

const SHAPES: Record<string, Shape> = {
  "isTagName / isRulesetName / isPlainName": {
    home: ["lib/validators/tag-name.ts"],
    // A first letter or digit, then a class of `_`, `.` and more; or one class of letters, digits, `-` and `_`.
    pattern:
      /\^\[[-_]*(?:a-zA-Z|A-Za-z)0-9[-_]*\]\[(?=[^\]]*(?:\\w|_))(?=[^\]]*\.)[^\]]*\]\*\$|\^\[(?=[^\]]*-(?:\]|_|\\w|[aA]-))(?=[^\]]*(?:\\w|_))(?:\\w|\\?-|_|(?:a-zA-Z|A-Za-z)0-9)+\]\+\$/,
    copies: [
      String.raw`const POOL_NAME = /^[-_a-zA-Z0-9][\w\-.+]*$/;`,
      String.raw`const NAME = /^[-_a-zA-Z0-9][\w\-\.\+]*$/;`,
      String.raw`const NAME = /^[A-Za-z0-9_-][\w.+-]*$/;`,
      String.raw`const CHAIN_NAME = /^[a-zA-Z0-9][\w\-.]*$/;`,
      "const NAME_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/;",
      "const POLICY_NAME_PATTERN = /^[a-zA-Z0-9][-_a-zA-Z0-9.]*$/;",
      "const PREFIX_LIST_NAME = /^[-_a-zA-Z0-9]+$/;",
      "const MAPPING_NAME_PATTERN = /^[a-zA-Z0-9_-]+$/;",
      String.raw`const NAME = /^[\w-]+$/;`,
    ],
    others: [
      "const NETWORK_NAME_RE = /^[-_a-zA-Z0-9]{1,11}$/;",
      "const GROUP_NAME = /^[a-z0-9-]+$/;",
      "const ALIAS = /^[-_a-zA-Z0-9.]+$/;",
      "const QOS_POLICY_NAME = /^[A-Za-z0-9][-_A-Za-z0-9]*$/;",
      "const SERVICE_NAME_RE = /^[a-zA-Z0-9]+$/;",
      "const FQDN = /^[A-Za-z0-9][-.A-Za-z0-9]*$/;",
      "/^trust-device-[A-Za-z0-9_-]+$/",
    ],
  },
  isHostName: {
    home: ["lib/validators/host-name.ts"],
    pattern: /\[(?:A-Za-z|a-zA-Z)0-9\]\[[-.]*(?:A-Za-z|a-zA-Z)0-9[-.]*\]\*\[(?:A-Za-z|a-zA-Z)0-9\]/,
    copies: [
      "const HOST_NAME_RE = /^[A-Za-z0-9][-.A-Za-z0-9]*[A-Za-z0-9]$/;",
      "const HOST = /^[a-zA-Z0-9][a-zA-Z0-9.-]*[a-zA-Z0-9]$/;",
      "const HOSTNAME_PATTERN = /^(?:[A-Za-z0-9][-.A-Za-z0-9]*[A-Za-z0-9]|[@*][-.A-Za-z0-9]*)$/;",
    ],
    others: ["const LABEL_NAME_RE = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/;"],
  },
  isPortRangeValue: {
    home: ["lib/validators/port-multi.ts"],
    pattern: /(?:\\d|\[0-9\])\{1,5\}\)?-\(?(?:\\d|\[0-9\])\{1,5\}/,
    copies: ["const PORT_SPAN = /^[0-9]{1,5}-[0-9]{1,5}$/;", String.raw`const range = /^(\d{1,5})-(\d{1,5})$/.exec(value);`],
    others: [String.raw`const VLAN_RANGE = /^\d{1,4}-\d{1,4}$/;`],
  },
  "isDhcpOptionText / isDuid": {
    home: ["lib/validators/dhcp-option.ts"],
    pattern: /\{2\}:\)\{(?:2,|0,127)\}|\[-_a-zA-Z0-9\.\\s\]/,
    copies: [
      "const DUID_RE = /^([0-9A-Fa-f]{2}:){0,127}[0-9A-Fa-f]{2}$/;",
      "const DHCP_HEX_RE = /^([a-fA-F0-9]{2}:){2,}[a-fA-F0-9]{2}$/;",
      String.raw`const DHCP_TEXT_RE = /^[-_a-zA-Z0-9.\s]+$/;`,
    ],
    others: ["const FINGERPRINT_RE = /^([0-9A-Fa-f]{2}:){31}[0-9A-Fa-f]{2}$/;"],
  },
  hasWhitespaceOrControl: {
    home: ["lib/validators/config-value.ts"],
    pattern: /\[\\s\\p\{Cc\}\]/,
    copies: [String.raw`const ACCESS_LIST6_BAD = /[\s\p{Cc}]/u;`],
    others: [String.raw`/\s/.test(value)`],
  },
  "isIPv4WithLength / isIPv6WithLength": {
    home: ["lib/validators/ipv4-prefix.ts", "lib/validators/ipv6-prefix.ts"],
    pattern: /\.test\([^;]*?\bNumber\([^)]*\)\s*<=\s*(?:32|128)\b|\|3\[0-2\]\)\$/,
    copies: [
      String.raw`return isIPv4Address(slash[0]) && /^(0|[1-9]\d?)$/.test(slash[1]) && Number(slash[1]) <= 32;`,
      String.raw`.find(([ip, length]) => isIPv4Address(ip) && /^\d+$/.test(length ?? "") && Number(length) <= 32);`,
      String.raw`if (!isIPv4Address(address) || !/^(\d|[12]\d|3[0-2])$/.test(length ?? "")) return null;`,
    ],
    others: ["return isIPv4Address(value) && !isMulticast(value);", "return isIPv6Prefix(value) && Number(length) >= 8;"],
  },
  "isIPAddressOrLinkLocal": {
    home: ["lib/validators/ip-address.ts"],
    pattern: /(?:\|\||&&)\s*!?isIPv6LinkLocal\(|\bisIPv6LinkLocal\([^)]*\)\s*(?:\|\||&&\s*!is)/,
    copies: [
      "return isIPAddress(v) || isIPv6LinkLocal(v);",
      "if (!isIPAddress(address) && !isIPv6LinkLocal(address)) return null;",
      "return parseIp(value) !== null || isIPv6LinkLocal(value);",
      "return isIPv6LinkLocal(v) || isIPAddress(v);",
    ],
    others: ["if (isIPv6LinkLocal(address)) return true;", "isIPv6LinkLocal(fields.address) && !(fields.sourceAddress && x)"],
  },
  PORT_RANGE: {
    home: ["lib/validators/port-multi.ts"],
    pattern: /\b\w*port(?:_range)?\b\s*(?::\s*NumberRange\s*)?[:=]\s*\{\s*min:\s*1,\s*max:\s*65535\s*\}/i,
    copies: [
      "export const PORT_RANGE: NumberRange = { min: 1, max: 65535 };",
      "export const MIRROR_PORT_RANGE: NumberRange = { min: 1, max: 65535 };",
      "  ldapPort: { min: 1, max: 65535 },",
      "  port: { min: 1, max: 65535 },",
    ],
    others: ["  listenPort: { min: 1025, max: 65535 },", "  proposal: { min: 1, max: 65535 },", "  port: { min: 0, max: 65535 },"],
  },
  IPV6_MIN_MTU: {
    home: ["lib/validators/ipv6-min-mtu.ts"],
    pattern: /(?:=|[<>]|min:)\s*1280\b/,
    copies: ["export const IPV6_MIN_MTU = 1280;", "export const MTU_RANGE: NumberRange = { min: 1280, max: 1500 };"],
    others: ["const size = 12800;", " * below 1280 unless IPv6 is off"],
  },
  firstFreeName: {
    home: ["lib/free-name.ts"],
    pattern: /while\s*\([\w.]+\.(?:includes|has)\(`[^`]*\$\{\w+\}`\)\)/,
    copies: ["while (existingNames.includes(`dum${n}`)) n += 1;", "while (used.has(`${prefix}${n}`)) n += 1;"],
    others: ["while (used.has(String(n))) n += 1;"],
  },
  "firstFreeNumber / firstFreeId": {
    home: ["lib/validators/number-range.ts"],
    // The search counting up while the number is used, or a counted loop returning the first unused one.
    pattern:
      /while\s*\([\w.]+\.(?:includes|has)\((?:String\(\w+\)|\w+)\)\)|for\s*\(let [^{}]*?\)\s*\{?\s*if\s*\(![\w.]+\.(?:includes|has)\((?:String\(\w+\)|\w+)\)\)\s*\{?\s*return\b/,
    copies: ["while (used.has(String(n))) n += 1;", "while (used.has(next)) next++;", "while (ids.includes(id)) id += 1;",
      "for (let id = R.min; id <= R.max; id++) {\n    if (!used.has(String(id))) return String(id);\n  }",
      "for (let i = 0; i <= ids.length; i++) {\n    if (!ids.includes(i)) {\n      return i.toString();",
    ],
    others: ["while (used.has(`${prefix}${n}`)) n += 1;", "while (queue.length) queue.pop();", "for (const key of before.keys()) {\n    if (!after.has(key)) ops.push(key);"],
  },
  "numberPastHighest / idPastHighest": {
    home: ["lib/validators/number-range.ts"],
    // One past the highest of a spread list, on the spot, through a floor (`Math.max(0, ...used) + 1`)
    // or behind an empty-list guard (`(ids.length ? Math.max(...ids) : 0) + 1`); the list may be a
    // call with a callback (`...rules.map((rule) => rule.rule_number)`).
    pattern: new RegExp(String.raw`Math\.max\(${CALL_ARGS}?\.\.\.${CALL_ARGS}\)(?:\s*:\s*[\w.]+\s*\))?\s*\+\s*1\b`),
    copies: ["const next = Math.max(...numbers) + 1;", "const next = Math.max(0, ...used) + 1;",
      "return firstFreeNumber(used, Math.max(FIRST_RULE - 1, ...used) + 1, range);",
      "const next = numbers.size === 0 ? bounds.min : Math.max(bounds.min, ...numbers) + 1;",
      "const next = Math.max(...rules.map((rule) => rule.rule_number)) + 1;",
      "const next = Math.max(0, ...rules.map((rule) => rule.rule_number)) + 1;",
      "const next = Math.max(...ids.map(Number)) + 1;",
      "const next = Math.max(0, ...rows.map((row) => Number(row.id.trim()))) + 1;",
      "const next = (ids.length ? Math.max(...ids) : 0) + 1;",
    ],
    others: ["const widest = Math.max(...widths);", "const columns = Math.max(1, count) + 1;", "const last = Math.max(...ids) + 10;",
      "const columns = Math.max(1, cells.map((cell) => cell.span).length) + 1;",
      "const widest = (widths.length ? Math.max(...widths) : 0) + 16;",
    ],
    exempt: {
      "app/firewall/policies/page.tsx": {
        text: "insertZone(Math.max(...shownRules.map(ruleNumberOf)) + 1)",
        reason: "the position of a separator below the last rule: no range and no free-number search",
      },
      "lib/api/firewall-separators.ts": {
        text: "const trailingPosition = (keptNumbers.length ? Math.max(...keptNumbers) : 0) + 1;",
        reason: "the position of a separator kept below the last rule after a reorder: no range and no free-number search",
      },
      "lib/firewall-separator-order.ts": {
        text: "?? Math.max(0, ...rules(entries)) + 1;",
        reason: "the position of a separator dropped below the last rule: no range and no free-number search",
      },
    },
  },
  isAsciiText: {
    home: ["lib/validators/config-value.ts"],
    pattern: /\[\^?\\x00-\\x7f\]|charCodeAt\(\w+\)\s*>\s*(?:127|0x7f)\b/i,
    copies: [String.raw`const RADIUS_SECRET = /^[\x00-\x7f]{1,128}$/;`, String.raw`const ASCII_PATTERN = /^[\x00-\x7F]*$/;`,
      String.raw`return !/[^\x00-\x7f]/.test(value);`, "if (value.charCodeAt(i) > 127) return false;", "if (value.charCodeAt(i) > 0x7f) return false;"],
    others: [String.raw`/^[\x21-\x7e]+$/.test(value)`, String.raw`/^[^\\\x00-\x1f\x7f]+$/.test(value)`],
  },
  isPrintableWord: {
    home: ["lib/validators/config-value.ts"],
    pattern: /\^\[(?:\\x21-\\x7e|!-~)\](?:\+|\{\d+,\d+\})\$/i,
    copies: [String.raw`return value.length >= min && /^[\x21-\x7e]+$/.test(value);`, "const SECRET = /^[!-~]{16,128}$/;"],
    others: [String.raw`const INTERFACE_NAME = /^(?:(?![,'"])[\x21-\x7e])+$/;`],
  },
  isPppInterfaceId: {
    home: ["lib/validators/interface-identifier.ts"],
    pattern: /(?:\\d|\[0-9\])\+\((?:\?:)?:(?:\\d|\[0-9\])\+\)\{3\}|\((?:\?:)?(?:\\d|\[0-9\])\+:\)\{3\}(?:\\d|\[0-9\])\+/,
    copies: [String.raw`const INTERFACE_ID = /^\d+(:\d+){3}$/;`, "const ID = /^[0-9]+(?::[0-9]+){3}$/;", String.raw`/^(\d+:){3}\d+$/.test(value)`],
    others: ["const INTERFACE_IDENTIFIER_RE = /^::[0-9A-Fa-f]{1,4}(:[0-9A-Fa-f]{1,4}){0,3}$/;"],
  },
  "isIPAddressOrPrefix / isFamilyAddressOrPrefix / isIPv4AddressPrefixOrRange": {
    home: ["lib/validators/ip-address.ts"],
    // The address and the prefix check of one value, joined in either order or picked by its slash.
    pattern:
      /\bis(?:IP|IPv4|IPv6|Family)(Address|Prefix)\(([\w.]+)[^()]*\)\s*(?:\|\||&&|:)\s*!?is(?:IP|IPv4|IPv6|Family)(?!\1)(?:Address|Prefix)\(\2\b/,
    copies: [
      "return isIPv4Address(value) || isIPv4Prefix(value);",
      "if (!isIPv4Address(value) && !isIPv4Prefix(value)) return null;",
      'return value.includes("/") ? isIPPrefix(value) : isIPAddress(value);',
      "return isFamilyPrefix(v, family) || isFamilyAddress(v, family);",
    ],
    others: [
      "if (!isIPv4Address(ip) || !isIPv4Prefix(subnet)) return false;",
      "return isIPv4Address(value) || isIPv6Address(value);",
      "return isIPv4Address(value) || isFqdn(value);",
    ],
  },
  "rangeIssue / firstRangeIssue": {
    home: [],
    // A range check that answers with its field and the range itself, as a type or a returned object.
    pattern: /[{;,\n]\s*field:\s*[^;,{}()]+[;,]\s*range:\s*(?:NumberRange\s*[;}]|[A-Z][A-Z_]+\b|(?:\w+\.)*ranges\b)|(?<!\()\{ field, range(?:: [^{}]+)? \}|\{ \.\.\.\w+, range(?:: [^{}]+)? \}/,
    copies: [
      "export type RangeProblem<F extends string> = { field: F; range: NumberRange } | null;",
      'return inRange(port, PORT_RANGE) ? null : { field: "port", range: PORT_RANGE };',
      "if (!inRange(values[field], range)) return { field, range };",
      "return inRange(value, range) ? null : { field, range };",
      "return { field, range: ranges[field] };",
      'return { field: "lease", range: caps.ranges.lease };',
      "if (port) return { ...port, range: PORT_RANGE };",
      "interface WanRangeProblem<F> {\n  field: F;\n  range: NumberRange;\n}",
    ],
    others: [
      '{ field: "rxcost", range: "rxcost", problem: "rxcostRange" },',
      "const numberField = ({ field, range: rangeKey }: Row) => {",
      "function rangeProblem(field: BridgeRangeField, range: NumberRange): BridgeOwnProblem {",
      "(\n  label: string,\n  field: TimerField,\n  range: NumberRange | null,\n) => (",
    ],
  },
  "wholeText as a compare key": {
    home: [],
    pattern: /String\(Number\(|\bNumber\([\w.]+\) [!=]== Number\(|\$\{Number\(/,
    copies: [
      "const key = String(Number(i.sla_id));",
      "taken.some((id) => Number(id) === Number(n.vlan_id))",
      "return `${canonicalAddress(address)} ${Number(port)}`;",
    ],
    others: ["return Number(parts[0]) <= Number(parts[1]);"],
  },
};

const sources = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .map((file) => file.split(sep).join("/"))
  .filter((file) => /\.tsx?$/.test(file) && !/(?:\.test|-test-fixtures)\.ts$/.test(file))
  .map((file) => ({ file, text: readFileSync(join(SRC, file), "utf8") }));

describe("shared value checks", () => {
  for (const [name, { home, pattern, copies, others, exempt }] of Object.entries(SHAPES)) {
    it(`${name}: written only in its home`, () => {
      const found = sources.filter(({ text }) => pattern.test(text)).map(({ file }) => file);
      assert.deepEqual(found.sort(), [...home, ...Object.keys(exempt ?? {})].sort());
    });

    if (exempt) {
      it(`${name}: an exempt file matches only by its exempt text`, () => {
        const every = new RegExp(pattern.source, "g");
        for (const [file, { text, reason }] of Object.entries(exempt)) {
          assert.notEqual(reason, "");
          assert.match(text, pattern);
          const source = sources.find((candidate) => candidate.file === file)?.text ?? "";
          assert.equal(source.includes(text), true, file);
          const matches = source.match(every) ?? [];
          assert.equal(matches.length, 1, file);
          assert.equal(text.includes(matches[0]), true, file);
        }
      });
    }

    it(`${name}: the scan sees a copy and nothing else`, () => {
      for (const line of copies) assert.match(line, pattern);
      for (const line of others) assert.doesNotMatch(line, pattern);
    });
  }
});
