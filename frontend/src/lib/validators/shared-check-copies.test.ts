import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

// The value checks several features share have one home each. This reads every source file and
// fails on a file that writes one of them out again. It sees the text of a check, so a copy
// spelled another way (a hand-written character loop) passes.

const SRC = fileURLToPath(new URL("../..", import.meta.url));

interface Shape {
  /** The files that hold the check. */
  home: string[];
  pattern: RegExp;
  /** Private copies this scan replaced, or one written the same way. */
  copies: string[];
  /** Lines that look alike and are something else. */
  others: string[];
}

const SHAPES: Record<string, Shape> = {
  "isTagName / isPlainName": {
    home: ["lib/validators/tag-name.ts"],
    pattern: /\^\[(?:-_a-zA-Z0-9|a-zA-Z0-9_-)\](?:\[\\w\\-\\?\.\\?\+\]\*|\+)\$/,
    copies: [
      String.raw`const POOL_NAME = /^[-_a-zA-Z0-9][\w\-.+]*$/;`,
      String.raw`const NAME = /^[-_a-zA-Z0-9][\w\-\.\+]*$/;`,
      "const PREFIX_LIST_NAME = /^[-_a-zA-Z0-9]+$/;",
      "const MAPPING_NAME_PATTERN = /^[a-zA-Z0-9_-]+$/;",
    ],
    others: ["const NETWORK_NAME_RE = /^[-_a-zA-Z0-9]{1,11}$/;", "/^trust-device-[A-Za-z0-9_-]+$/"],
  },
  isHostName: {
    home: ["lib/validators/host-name.ts"],
    pattern: /\/\^\[A-Za-z0-9\]\[-\.A-Za-z0-9\]\*\[A-Za-z0-9\]\$\//,
    copies: ["const HOST_NAME_RE = /^[A-Za-z0-9][-.A-Za-z0-9]*[A-Za-z0-9]$/;"],
    others: ["const FQDN = /^[A-Za-z0-9][-.A-Za-z0-9]*$/;"],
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
    pattern: /\.test\([^;]*?\bNumber\([^)]*\)\s*<=\s*(?:32|128)\b/,
    copies: [
      String.raw`return isIPv4Address(slash[0]) && /^(0|[1-9]\d?)$/.test(slash[1]) && Number(slash[1]) <= 32;`,
      String.raw`.find(([ip, length]) => isIPv4Address(ip) && /^\d+$/.test(length ?? "") && Number(length) <= 32);`,
    ],
    others: ["return isIPv4Address(value) && !isMulticast(value);", "return isIPv6Prefix(value) && Number(length) >= 8;"],
  },
  "isIPAddressOrLinkLocal": {
    home: ["lib/validators/ip-address.ts"],
    pattern: /isIPAddress\((\w+)\)\s*(?:\|\||&&)\s*!?isIPv6LinkLocal\(\1\)/,
    copies: [
      "return isIPAddress(v) || isIPv6LinkLocal(v);",
      "if (!isIPAddress(address) && !isIPv6LinkLocal(address)) return null;",
    ],
    others: ["if (isIPv6LinkLocal(address)) return true;"],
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
  for (const [name, { home, pattern, copies, others }] of Object.entries(SHAPES)) {
    it(`${name}: written only in its home`, () => {
      const found = sources.filter(({ text }) => pattern.test(text)).map(({ file }) => file);
      assert.deepEqual(found.sort(), [...home].sort());
    });

    it(`${name}: the scan sees a copy and nothing else`, () => {
      for (const line of copies) assert.match(line, pattern);
      for (const line of others) assert.doesNotMatch(line, pattern);
    });
  }
});
