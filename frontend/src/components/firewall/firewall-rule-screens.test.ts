import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { RuleNodes } from "@/lib/api/firewall-family";
import { buildRuleOps } from "@/lib/api/firewall-rule-save-ops";
import { firewallDragAccessibility } from "./firewall-drag-accessibility";
import { controlOf, RULE_TABS, tabNodes, tabOfNode, withPendingChips } from "./firewall-rule-form";

const read = (path: string) => readFileSync(path, "utf8");
const POLICIES = "src/app/firewall/policies/page.tsx";
const ZONES = "src/app/firewall/zones/page.tsx";
const FIREWALL = "src/components/firewall";
const FILES = [
  POLICIES,
  ...["FirewallRuleModal.tsx", "FirewallChainModal.tsx", "FirewallRuleForm.tsx", "FirewallRuleRow.tsx", "RuleMatchCells.tsx",
    "SeparatorModal.tsx", "SeparatorBar.tsx", "use-firewall-rule-editor.ts", "use-firewall-separators.ts",
    "zones/ZoneRulePanel.tsx"].map((name) => `${FIREWALL}/${name}`),
];

type Catalog = { [key: string]: string | Catalog };
const flatten = (value: Catalog, prefix = ""): [string, string][] =>
  Object.entries(value).flatMap(([key, child]) =>
    typeof child === "string" ? [[prefix + key, child] as [string, string]] : flatten(child, `${prefix}${key}.`),
  );
const catalog = (locale: string, name: string) =>
  new Map(flatten(JSON.parse(read(`messages/${locale}/${name}.json`)) as Catalog));

describe("the rule form", () => {
  // test_firewall_rule_modal_unified.py compares these with the mapper's node tables.
  const nodes = RULE_TABS.flatMap(tabNodes);

  it("places every leaf once, with a label in both languages", () => {
    assert.equal(new Set(nodes).size, nodes.length);
    const keys = new Set(nodes.filter((node) => !/^description$| port$/.test(node)).map((node) => `nodes.${node.replace(/^(source|destination) /, "side ").replace(/ /g, "_")}`));
    for (const locale of ["en", "zh-CN"]) {
      const listed = [...catalog(locale, "firewallRuleModal").keys()].filter((key) => key.startsWith("nodes."));
      assert.deepEqual(new Set(listed), keys, locale);
    }
    for (const node of nodes) assert.ok(tabNodes(tabOfNode(node)).includes(node), node);
  });

  it("reaches every rule op of the builder, and no other", () => {
    const builder = read("../backend/vyos_builders/firewall/family_batch_builder.py");
    const defined = new Set([...builder.matchAll(/def ((?:set|delete)_rule_\w+)\(/g)].map((match) => match[1]));
    // Every leaf alone, then removed; every leaf with its whole parent, then without the leaf.
    const emitted = new Set<string>();
    const values = (node: string) => (node === "state" ? ["established", "new", "related", "invalid"] : ["1"]);
    const run = (before: RuleNodes, after: RuleNodes) =>
      buildRuleOps(before, after, nodes).forEach(({ op }) => emitted.add(op));
    const actions: Record<string, string> = { "jump-target": "jump", "offload-target": "offload", queue: "queue", "queue-options": "queue" };
    for (const node of nodes) {
      const side = node.match(/^(source|destination) geoip/)?.[1];
      const base: RuleNodes = {
        action: [node.startsWith("synproxy") ? "synproxy" : (actions[node] ?? "accept")],
        ...(node.startsWith("log-options") ? { log: [] } : {}),
        ...(side && node.endsWith("inverse-match") ? { [`${side} geoip asn`]: ["2"] } : {}),
      };
      const flag = /^(disable|log|last-used|fragment|ipsec|gre flags)( |$)|inverse-match$/.test(node);
      const full: RuleNodes = { ...base, [node]: flag ? [] : values(node) };
      run(base, full);
      run(full, base);
      for (const sibling of nodes) {
        if (sibling !== node && sibling.split(" ")[0] === node.split(" ")[0]) {
          run({ ...full, [sibling]: /inverse|flags|fragment|ipsec/.test(sibling) && sibling !== "tcp flags" ? [] : ["3"] }, { ...base, [sibling]: ["3"] });
        }
      }
    }
    assert.deepEqual([...emitted].filter((op) => !defined.has(op)), []);
    assert.deepEqual([...defined].filter((op) => !emitted.has(op)), [
      // A rule needs an action, and `nat` is the only leaf of its parent, which goes with it.
      "delete_rule_action",
      "delete_rule_connection_status_nat",
    ]);
  });

  it("offers a picker for every name a rule refers to (#1243)", () => {
    const caps = { values: {}, ranges: {} } as Parameters<typeof controlOf>[1];
    for (const node of ["jump-target", "offload-target", "source group dynamic-address-group", "inbound-interface group",
      "add-address-to-group source-address address-group", "protocol"]) {
      assert.equal(controlOf(node, caps), "pick", node);
    }
  });

  it("lets text typed in a chip box clear what the device refuses beside it", () => {
    assert.deepEqual(withPendingChips({ "source geoip country-code": ["us"] }, { "source geoip asn": "64500" }), {
      "source geoip asn": ["64500"],
    });
  });

  it("saves text typed in a chip box but not added", () => {
    assert.deepEqual(withPendingChips({ dscp: ["1"] }, { dscp: " 2 ", "packet-length": "", "connection-mark": "7" }), {
      dscp: ["1", "2"],
      "connection-mark": ["7"],
    });
  });
});

describe("the policies and zones screens", () => {
  it("show failures through caughtMessage", () => {
    for (const path of [...FILES, ZONES]) {
      assert.doesNotMatch(read(path), /as ApiError|\binstanceof\s+Error\b|thrownMessage|console\.error/, path);
    }
    for (const path of [POLICIES, ZONES, `${FIREWALL}/FirewallChainModal.tsx`, `${FIREWALL}/SeparatorModal.tsx`]) {
      assert.match(read(path), /caughtMessage\(err, /, path);
    }
  });

  it("ask before every delete on the page (#1214)", () => {
    const policies = read(POLICIES);
    assert.match(policies, /<PageConfirmDialog/);
    assert.match(policies, /onDelete=\{\(\) => openConfirm\(\{ kind: "separator"/);
    assert.match(policies, /onDelete=\{\(\) => openConfirm\(\{ kind: "rule"/);
    assert.match(policies, /onClick=\{\(\) => openConfirm\(\{ kind: "chain"/);
    const zones = read(ZONES);
    assert.match(zones, /<PageConfirmDialog/);
    assert.match(zones, /onDelete=\{\(\) => openDeleteSeparator\(/);
    for (const source of [policies, zones]) assert.doesNotMatch(source, /firewallSeparatorsService/);
  });

  it("show a rule read-only to a user who may not write", () => {
    const policies = read(POLICIES);
    assert.match(policies, /if \(!hasWrite && !existing\) return;/);
    assert.match(policies, /readOnly=\{!hasWrite\}/);
    const modal = read(`${FIREWALL}/FirewallRuleModal.tsx`);
    assert.match(modal, /if \(readOnly\) return;/);
    assert.match(modal, /\{!readOnly && \(\s*<Button type="submit">/);
    // A search hides the drag handle, not the row buttons.
    assert.match(policies, /canWrite=\{hasWrite\}\s*canDrag=\{hasWrite && !searching/);
  });

  it("open every write for a writer only", () => {
    const policies = read(POLICIES);
    for (const name of ["openChainEditor", "openSeparatorEditor", "openConfirm"]) {
      assert.match(policies, new RegExp(`const ${name} = \\([^\\n]*\\) => \\{\\n\\s*if \\(!hasWrite\\) return;`), name);
    }
    assert.match(policies, /if \(!hasWrite \|\| renumbered === 0\) return;/);
    for (const tag of ["FirewallChainModal", "SeparatorModal", "PageConfirmDialog"]) {
      const at = policies.indexOf(`<${tag}\n`);
      assert.match(policies.slice(0, at), /\{hasWrite && (?:[^\n]* && )?\(\n\s*$/, tag);
    }
    assert.match(read(ZONES), /if \(!canEditSeparators\) return;/);
    assert.match(read(ZONES), /if \(!canEditRules \|\| !reorderedRows\.length\) return;/);
  });

  it("keep a dialog open while its save runs", () => {
    for (const name of ["FirewallRuleModal", "FirewallChainModal"]) {
      assert.match(read(`${FIREWALL}/${name}.tsx`), /if \(!next && saving\) return;/, name);
    }
    assert.match(read(`${FIREWALL}/SeparatorModal.tsx`), /if \(next \|\| !saving\) onOpenChange\(next\);/);
    assert.match(read(`${FIREWALL}/zones/ZoneRulePanel.tsx`), /if \(!busy\) onOpenChange\(next\);/);
  });

  it("pass plural counts as numbers (#1065)", () => {
    assert.doesNotMatch(read(ZONES), /count: [^\n]*toLocaleString/);
  });

  it("speak the rule drag in the user's language", () => {
    for (const path of [POLICIES, ZONES]) assert.match(read(path), /useSensor\(KeyboardSensor/, path);
    for (const path of [POLICIES, ZONES]) assert.match(read(path), /accessibility=\{firewallDragAccessibility\(ts, dragItem\)\}/, path);
    for (const path of [ZONES, `${FIREWALL}/FirewallRuleRow.tsx`]) {
      assert.match(read(path), /roleDescription: tc\("ruleDrag\.roleDescription"\)/, path);
    }
  });
});

describe("their catalogs", () => {
  it("read exactly the values each problem carries, in both languages", () => {
    const source = read("src/lib/api/firewall-rule-save-ops.ts");
    const PARAMS: Record<string, string[]> = {
      range: ["field", "max", "min", "value"],
      rangeOrSpan: ["field", "max", "min", "value"],
      limitRateFormat: ["field", "max", "min", "value"],
      synproxyProtocol: ["protocols"],
      portNeedsProtocol: ["protocols"],
      tcpFlagsNeedTcp: ["protocols"],
    };
    for (const locale of ["en", "zh-CN"]) {
      for (const [key, text] of catalog(locale, "firewallRuleModal")) {
        if (!key.startsWith("problems.")) continue;
        const name = key.slice("problems.".length);
        assert.ok(source.includes(`"${name}"`), key);
        const used = [...new Set([...text.matchAll(/\{(\w+)[,}]/g)].map((match) => match[1]))].sort();
        const allowed = PARAMS[name] ?? (name.endsWith("Format") ? ["field", "value"] : used.length > 0 ? ["field"] : []);
        assert.deepEqual(used, allowed, `${locale} ${key}`);
      }
    }
  });

  it("hold the same keys in both languages", () => {
    for (const name of ["firewallPolicies", "firewallRuleModal", "firewallCommon", "firewallZones"]) {
      assert.deepEqual([...catalog("zh-CN", name).keys()], [...catalog("en", name).keys()], name);
    }
  });

  it("hold no key the screens stopped reading", () => {
    const checks = ["src/lib/api/firewall-rule-save-ops.ts", "src/lib/validators/description.ts"];
    const sources: Record<string, string[]> = {
      firewallPolicies: [...FILES, ...checks],
      firewallRuleModal: [...FILES, `${FIREWALL}/firewall-rule-form.ts`, ...checks],
      firewallZones: [ZONES, "src/lib/api/firewall-zones-save-ops.ts", ...["ZoneRulePanel", "CreateZoneModal", "EditZoneModal", "ZonePolicyModal"].map((name) => `${FIREWALL}/zones/${name}.tsx`)],
      firewallCommon: [...FILES, `${FIREWALL}/firewall-drag-accessibility.ts`, ZONES, ...checks, ...["FirewallReorderBanner", "SeparatorInsertZone", "CountrySelect", "CountryMultiSelect"].map((name) => `${FIREWALL}/${name}.tsx`)],
    };
    for (const [name, paths] of Object.entries(sources)) {
      const source = paths.map(read).join("\n");
      const prefixes = [...source.matchAll(/`([\w.]+\.)\$\{[^}]+\}`/g)].map((match) => match[1]);
      const quoted = (text: string) => source.includes(`"${text}"`);
      for (const key of catalog("en", name).keys()) {
        if (key.startsWith("nodes.")) continue;
        assert.ok(quoted(key) || prefixes.some((prefix) => key.startsWith(prefix) && quoted(key.slice(prefix.length))), `${name}.${key}`);
      }
    }
  });
});

describe("the drag announcements", () => {
  it("name a rule by its number and a separator by its label", () => {
    const texts = catalog("en", "firewallCommon");
    const t = (key: string, values: Record<string, string> = {}) =>
      texts.get(key)!.replace(/\{(\w+)\}/g, (_, name: string) => values[name]);
    const { announcements } = firewallDragAccessibility(t, (id) => (id === "sep:1" ? { separator: "Web" } : { rule: Number(id) }));
    const event = (active: string | number, over: string | number | null) =>
      ({ active: { id: active }, over: over === null ? null : { id: over } }) as Parameters<typeof announcements.onDragEnd>[0];
    assert.equal(announcements.onDragStart(event("sep:1", null)), "Picked up separator Web.");
    assert.equal(announcements.onDragOver(event(10, "sep:1") as Parameters<typeof announcements.onDragOver>[0]), "Moving rule 10 over separator Web.");
    assert.equal(announcements.onDragEnd(event("sep:1", 20)), "Dropped separator Web at rule 20.");
    assert.equal(announcements.onDragEnd(event(10, null)), "Dropped rule 10.");
  });
});
