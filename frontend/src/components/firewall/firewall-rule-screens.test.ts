import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { RuleNodes } from "@/lib/api/firewall-family";
import { buildRuleOps } from "@/lib/api/firewall-rule-save-ops";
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
  // The backend's node tables: a leaf both sides name, or the rule modal cannot set it.
  const backend = ["family.py", "family_versions/v1_4.py", "family_versions/v1_5.py"]
    .map((name) => read(`../backend/vyos_mappers/firewall/${name}`))
    .join("\n");
  const nodes = RULE_TABS.flatMap(tabNodes);

  it("places every leaf once, with a label in both languages", () => {
    assert.equal(new Set(nodes).size, nodes.length);
    const keys = new Set(nodes.map((node) => `nodes.${node.replace(/^(source|destination) /, "side ").replace(/ /g, "_")}`));
    for (const locale of ["en", "zh-CN"]) {
      const listed = [...catalog(locale, "firewallRuleModal").keys()].filter((key) => key.startsWith("nodes."));
      assert.deepEqual(new Set(listed), keys, locale);
    }
    for (const node of nodes) assert.ok(tabNodes(tabOfNode(node)).includes(node), node);
  });

  it("names only leaves the backend knows", () => {
    for (const node of nodes) {
      const leaf = node.split(" ").at(-1)!;
      assert.ok(backend.includes(leaf), node);
    }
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

  it("open every write for a writer only", () => {
    const policies = read(POLICIES);
    for (const name of ["openRuleEditor", "openChainEditor", "openSeparatorEditor", "openConfirm"]) {
      assert.match(policies, new RegExp(`const ${name} = \\([^\\n]*\\) => \\{\\n\\s*if \\(!hasWrite\\) return;`), name);
    }
    assert.match(policies, /if \(!hasWrite \|\| renumbered === 0\) return;/);
    for (const tag of ["FirewallRuleModal", "FirewallChainModal", "SeparatorModal", "PageConfirmDialog"]) {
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
    for (const path of [POLICIES, ZONES]) assert.match(read(path), /accessibility=\{ruleDragAccessibility\(tc\)\}/, path);
    for (const path of [ZONES, `${FIREWALL}/FirewallRuleRow.tsx`, `${FIREWALL}/SeparatorBar.tsx`]) {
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
      descriptionQuote: ["character"],
      descriptionTooLong: ["max"],
      descriptionMultiline: [],
    };
    for (const locale of ["en", "zh-CN"]) {
      for (const [key, text] of catalog(locale, "firewallRuleModal")) {
        if (!key.startsWith("problems.")) continue;
        const name = key.slice("problems.".length);
        assert.ok(source.includes(`"${name}"`) || name.startsWith("description"), key);
        const used = [...new Set([...text.matchAll(/\{(\w+)[,}]/g)].map((match) => match[1]))].sort();
        const allowed = PARAMS[name] ?? (name.endsWith("Format") ? ["field", "value"] : used.length > 0 ? ["field"] : []);
        assert.deepEqual(used, allowed, `${locale} ${key}`);
      }
    }
  });

  it("hold no key the screens stopped reading", () => {
    const checks = ["src/lib/api/firewall-rule-save-ops.ts", "src/lib/validators/description.ts"];
    const sources: Record<string, string[]> = {
      firewallPolicies: [...FILES, ...checks],
      firewallRuleModal: [...FILES, `${FIREWALL}/firewall-rule-form.ts`, ...checks],
      firewallCommon: [...FILES, ...["FirewallReorderBanner", "SeparatorInsertZone", "CountrySelect", "CountryMultiSelect"].map((name) => `${FIREWALL}/${name}.tsx`)],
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
