import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

// `descriptionIssue` is the one check of a `description` leaf and `common.json` holds its three
// texts. This reads every source file and both catalogs and fails on a second check, a second
// limit constant, a second wording, or a file that sends a description no check has seen.
//
// It sees the text of a check, one statement at a time. These pass unseen: a helper that takes the
// description under another parameter name and counts it there; a check split over two statements;
// a sender whose op name holds no written `description` because a field table supplies it
// (`set_${kind}_${name}`: the ethernet family, BGP peers, firewall rules and chains, QoS leaves,
// dynamic DNS, the VRF schema editor); and one sender of a file that has several, when another of
// them is still checked.

const SRC = fileURLToPath(new URL("../..", import.meta.url));
const MESSAGES = fileURLToPath(new URL("../../../messages", import.meta.url));
const HOME = "lib/validators/description.ts";

/** A length of a description compared with a bound, the lab rule as a regex, or a private limit constant. */
const HAND_CHECK = new RegExp(
  [
    // utf8Length(x.description) > max, utf8Length(text(updated.description)) <= max
    String.raw`utf8Length\([^;{}\n<>]*?description[^;{}\n<>]*?\)\s*(?:>|<=)`,
    // description.length > MAX, [...draft.description].length > MAX, (x.description ?? "").length > MAX,
    // description.trim().length > 255, description.length <= 255, (x.description?.length ?? 0) > 255
    String.raw`description(?:\s*(?:\?\?|\|\|)\s*"")?[\])]*(?:\??\.trim\(\))?\??\.length(?:\s*\?\?\s*0)?\)?\s*(?:>=?|<=?)\s*(?:[A-Za-z_]|25[56]\b)`,
    // new TextEncoder().encode(description).length
    String.raw`\.encode\([^()]*description[^()]*\)\.length`,
    // the node.def rule written as a regex
    String.raw`\/\^?\.\{0,255\}\$?\/`,
    // any comparison with a description limit constant, and the constant itself
    String.raw`[<>]=?\s*\w*(?:DESCRIPTION_MAX|MAX_DESCRIPTION)\w*`,
    String.raw`\b\w*(?:DESCRIPTION_MAX|MAX_DESCRIPTION)\w*\s*(?::\s*number\s*)?=\s*255\b`,
  ].join("|"),
  "i",
);

const COPIES = [
  "if (utf8Length(n.description) > DESCRIPTION_MAX) return problem(\"descriptionTooLong\");",
  "if (utf8Length(text(updated.description)) > max) {",
  "if (touched(\"description\") && utf8Length(n.description) > r.description_bytes.max) {",
  "return utf8Length(description) <= 255;",
  "if (c.description.length > DESCRIPTION_MAX) return problem(\"descriptionTooLong\");",
  "if ([...draft.description].length > max) {",
  "if ((instance.description ?? \"\").length > BROADCAST_RELAY_DESCRIPTION_MAX) {",
  "if ((x.description || \"\").length > 255) {",
  "if (description.length > 255) return false;",
  "if (description.trim().length > 255) return false;",
  "if (draft.description.trim().length > LIMIT) {",
  "return description.length <= 255;",
  "if ((x.description?.length ?? 0) > 255) {",
  "if ((x.description?.trim().length ?? 0) > 255) {",
  "if (new TextEncoder().encode(description).length > max) {",
  "const DESCRIPTION = /^.{0,255}$/;",
  "return utf8Length(value) > DESCRIPTION_MAX_BYTES ? problem(\"tooLong\") : null;",
  "export const NAT_DESCRIPTION_MAX = 255;",
  "const DESCRIPTION_MAX: number = 255;",
  "const MAX_DESCRIPTION = 255;",
  "const MAX_DESCRIPTION_BYTES = 255;",
];

const OTHERS = [
  "if (description.trim().length < 10) return t(\"bugReport.descriptionTooShort\");",
  "if (r.description.length > 24) score += 2;",
  "if (utf8Length(n.ssid) > caps.limits.ssid) {",
  "const described = descriptionIssue(f.description, caps.description_max_length);",
  "maxLength={DESCRIPTION_MAX_BYTES}",
  "description: pool.ranges.length ? pool.ranges.join(\", \") : null,",
  "const TEXT_MAX = 255;",
  "const SERVICE_NAME = /^[a-zA-Z0-9-]{1,100}$/;",
  " * `.{1,255}` / `.{0,255}` on the lab count UTF-8 bytes.",
];

/**
 * The op name of a description set, written out or built around a written `description`.
 * `peer_description` of the FRR exporter is a format keyword picked in a Select, not a text.
 */
const DESCRIPTION_SET = /\bset_(?!prometheus_frr_exporter_bgp_peer_description\b)(?:\w|\$\{[^}]*\})*description\w*/;
const USES_CHECK = /\bdescriptionIssue\(/;

const SENDERS = [
  'leaf(ops, "set_zone_description", "delete_zone_description", before.description, after.description);',
  "leaf(ops, `set_${r}_description`, `delete_${r}_description`, before, after);",
  "ops.push({ op: `set_${kind}_rule_description`, value });",
  '{ op: "set_description", value: description }',
];

const NOT_SENDERS = [
  'leaf(ops, "set_prometheus_frr_exporter_bgp_peer_description", "delete_x", before, after);',
  "setDescription(event.target.value);",
  "const reset_description = true;",
];

/** Files that send a description other files check before the save: those files. */
const CHECKED_ELSEWHERE: Record<string, string[]> = {
  "components/service/dhcp-server/dhcp-network-settings.ts": ["components/service/dhcp-server/DHCPNetworkOptionsModal.tsx"],
  "lib/api/dhcp-server.ts": ["components/service/dhcp-server/dhcp-server-form.ts", "components/service/dhcp-server/dhcp-form.ts"],
  "lib/api/input.ts": ["components/input/InputModal.tsx"],
  "lib/api/load-balancing-wan-ops.ts": ["components/load-balancing/WANRuleModal.tsx"],
  "lib/api/load-balancing.ts": ["components/load-balancing/HAProxyBackendModal.tsx", "components/load-balancing/HAProxyServiceModal.tsx"],
  "lib/api/loopback.ts": ["components/interfaces/LoopbackModal.tsx"],
  "lib/api/sstpc.ts": ["components/interfaces/SstpcModal.tsx"],
  "lib/api/system-save-ops.ts": ["components/system/settings/ConntrackPanel.tsx"],
};

const sources = new Map(
  readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .map((file) => file.split(sep).join("/"))
    .filter((file) => /\.tsx?$/.test(file) && !/(?:\.test|-test-fixtures)\.ts$/.test(file))
    .map((file) => [file, readFileSync(join(SRC, file), "utf8")]),
);

function keysOf(value: unknown, prefix = ""): string[] {
  if (!value || typeof value !== "object") return [prefix];
  return Object.entries(value).flatMap(([key, child]) => keysOf(child, prefix ? `${prefix}.${key}` : key));
}

describe("description check", () => {
  it("is written only in its home", () => {
    const found = [...sources].filter(([, text]) => HAND_CHECK.test(text)).map(([file]) => file);
    assert.deepEqual(found.sort(), [HOME]);
  });

  it("the scan sees a copy and nothing else", () => {
    for (const line of COPIES) assert.match(line, HAND_CHECK);
    for (const line of OTHERS) assert.doesNotMatch(line, HAND_CHECK);
  });

  it("has its texts only in common.json", () => {
    const worded: string[] = [];
    const locales = readdirSync(MESSAGES, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    for (const locale of locales) {
      for (const file of readdirSync(join(MESSAGES, locale)).filter((name) => name.endsWith(".json"))) {
        const keys = keysOf(JSON.parse(readFileSync(join(MESSAGES, locale, file), "utf8")));
        for (const key of keys) {
          if (/description(?:TooLong|Quote|Multiline|OneLine)$/i.test(key)) worded.push(`${locale}/${file}:${key}`);
        }
      }
    }
    const common = ["descriptionMultiline", "descriptionQuote", "descriptionTooLong"];
    assert.deepEqual(worded.sort(), locales.flatMap((locale) => common.map((key) => `${locale}/common.json:${key}`)));
  });

  it("runs before every file that sends a description", () => {
    const unchecked: string[] = [];
    for (const [file, text] of sources) {
      if (!DESCRIPTION_SET.test(text) || USES_CHECK.test(text)) continue;
      if (file in CHECKED_ELSEWHERE) continue;
      unchecked.push(file);
    }
    assert.deepEqual(unchecked.sort(), []);
  });

  it("the sender scan sees a description op and nothing else", () => {
    for (const line of SENDERS) assert.match(line, DESCRIPTION_SET);
    for (const line of NOT_SENDERS) assert.doesNotMatch(line, DESCRIPTION_SET);
  });

  it("keeps no exemption that no longer applies", () => {
    for (const [file, checkers] of Object.entries(CHECKED_ELSEWHERE)) {
      const text = sources.get(file) ?? "";
      assert.ok(DESCRIPTION_SET.test(text) && !USES_CHECK.test(text), file);
      for (const checker of checkers) assert.match(sources.get(checker) ?? "", USES_CHECK, checker);
    }
  });
});
