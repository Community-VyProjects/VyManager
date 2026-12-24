import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const read = (path: string) => readFileSync(path, "utf8");

const BRIDGE = "src/app/firewall/bridge/page.tsx";
const FLOWTABLES = "src/app/firewall/flowtables/page.tsx";
const GLOBAL_OPTIONS = "src/app/firewall/global-options/page.tsx";
const MODALS = ["BridgeRuleModal", "BridgeChainModal", "CreateCustomBridgeChainModal", "FlowtableModal"].map(
  (name) => `src/components/firewall/${name}.tsx`,
);
const ROW = "src/components/firewall/BridgeRuleRow.tsx";

type Catalog = { [key: string]: string | Catalog };
const flatten = (value: Catalog, prefix = ""): [string, string][] =>
  Object.entries(value).flatMap(([key, child]) =>
    typeof child === "string" ? [[prefix + key, child] as [string, string]] : flatten(child, `${prefix}${key}.`),
  );
const catalog = (locale: string, name: string) =>
  new Map(flatten(JSON.parse(read(`messages/${locale}/${name}.json`)) as Catalog));

describe("the bridge, flowtables and global options screens", () => {
  it("show failures through caughtMessage in the shared error line", () => {
    for (const path of [BRIDGE, FLOWTABLES, GLOBAL_OPTIONS, ...MODALS]) {
      const source = read(path);
      assert.match(source, /caughtMessage\(err, /, path);
      assert.match(source, /<FormErrorLine message=\{error\} \/>/, path);
      assert.doesNotMatch(source, /\bthrownMessage\(|as ApiError|\binstanceof\s+Error\b|bg-destructive\/10/, path);
    }
  });

  it("keep a dialog open and locked while its save runs", () => {
    for (const path of MODALS) {
      const source = read(path);
      assert.match(source, /if \((?:!next && saving\) return;|!loading\) onOpenChange\(open\);)/, path);
      assert.match(source, /<form noValidate onSubmit=\{handleSubmit\}>/, path);
      assert.match(source, /<fieldset disabled=\{(?:saving|loading)\}/, path);
      // Radix pickers do not read the fieldset.
      for (const [tag] of source.matchAll(/<(?:NamedListSelect|InterfaceSelect|InterfaceMultiSelect|MultiValueInput|Select)\s(?:=>|[^>])*>/g)) {
        assert.match(tag, /disabled=\{(?:saving|loading)\}/, `${path}: ${tag}`);
      }
    }
  });

  it("open every write for a writer only", () => {
    const openers = {
      [BRIDGE]: ["requestChainChange", "openChainEditor", "openConfirm", "openRuleEditor", "openCreateChain"],
      [FLOWTABLES]: ["openCreate", "openEdit", "openConfirm"],
    };
    for (const [path, names] of Object.entries(openers)) {
      const source = read(path);
      for (const name of names) {
        assert.match(source, new RegExp(`const ${name} = \\([^\\n]*\\) => \\{\\n\\s*if \\(!hasWrite\\) return;`), `${path} ${name}`);
      }
      for (const { index } of source.matchAll(/<(?:PageConfirmDialog|BridgeRuleModal|BridgeChainModal|CreateCustomBridgeChainModal|FlowtableModal)\n/g)) {
        assert.match(source.slice(0, index), /\{hasWrite && (?:[^\n]* && )?\(\n\s*$/, path);
      }
    }
    const bridge = read(BRIDGE);
    assert.match(bridge, /if \(!hasWrite \|\| !reorderedRules/);

    const options = read(GLOBAL_OPTIONS);
    assert.match(options, /const formLocked = loading \|\| saving \|\| !hasWrite;/);
    assert.match(options, /if \(!hasWrite \|\| !original \|\| !draft\) return;/);
    assert.match(options, /\{hasWrite && hasChanges && \(\n\s*<Button/);
    assert.match(options, /\{hasWrite && \(\n\s*<Button size="sm" onClick=\{handleSave\}/);
    for (const [tag] of options.matchAll(/<(?:Checkbox|Input|NamedListSelect|VrfSelect|NumberField)\s(?:=>|[^>])*>/g)) {
      assert.match(tag, /disabled=\{formLocked\}/, tag);
    }
  });

  it("speak the rule drag in the user's language", () => {
    assert.match(read(BRIDGE), /accessibility=\{ruleDragAccessibility\(tc\)\}/);
    assert.match(read(ROW), /attributes: \{ roleDescription: tc\("ruleDrag\.roleDescription"\) \}/);
  });

  it("close a delete confirm whose subject a reload dropped", () => {
    for (const path of [BRIDGE, FLOWTABLES]) {
      const source = read(path);
      assert.match(source, /if \(confirmOpen && !subjectPresent\) setConfirmOpen\(false\);/, path);
      assert.equal(source.match(/setConfirmSubject\(/g)?.length, 1, path);
    }
  });
});

describe("their catalogs", () => {
  /** Message key -> the params its problem carries. */
  const PARAMS: Record<string, Record<string, string[]>> = {
    firewallBridge: {
      "problems.macFormat": ["field", "value"],
      "problems.addressFormat": ["field", "value"],
      "problems.addressMaskFormat": ["field", "value"],
      "problems.portFormat": ["field", "value"],
      "problems.descriptionQuote": ["character"],
      "problems.descriptionTooLong": ["max"],
      "problems.descriptionMultiline": [],
      "deleteRule.question": ["chain", "number"],
      "deleteChain.question": ["count", "name"],
    },
    firewallFlowtables: {
      "modal.descriptionQuote": ["character"],
      "modal.descriptionTooLong": ["max"],
      "modal.descriptionMultiline": [],
      "delete.question": ["name"],
    },
    firewallGlobalOptions: {
      "errors.timeoutRange": ["max", "min", "name"],
      "errors.resolverIntervalRange": ["max", "min"],
      "errors.maxmindAccountQuote": ["character"],
      "errors.maxmindKeyQuote": ["character"],
    },
  };

  it("read exactly the values each problem carries, in both languages", () => {
    for (const locale of ["en", "zh-CN"]) {
      for (const [name, keys] of Object.entries(PARAMS)) {
        const texts = catalog(locale, name);
        for (const [key, params] of Object.entries(keys)) {
          const text = texts.get(key) ?? assert.fail(`${locale} ${name}.${key}`);
          const used = [...new Set([...text.matchAll(/\{(\w+)[,}]/g)].map((match) => match[1]))].sort();
          assert.deepEqual(used, params, `${locale} ${name}.${key}`);
        }
      }
    }
  });

  it("hold no key the screens stopped reading", () => {
    const checks = (name: string) => [`src/lib/api/${name}-save-ops.ts`, "src/lib/validators/description.ts"];
    const sources: Record<string, string[]> = {
      firewallBridge: [
        BRIDGE,
        ROW,
        ...MODALS.slice(0, 3),
        "src/components/firewall/bridge-firewall-form.ts",
        ...checks("firewall-bridge"),
      ],
      firewallFlowtables: [FLOWTABLES, MODALS[3], ...checks("firewall-flowtables")],
      firewallGlobalOptions: [GLOBAL_OPTIONS, ...checks("firewall-global-options")],
    };
    for (const [name, paths] of Object.entries(sources)) {
      const source = paths.map(read).join("\n");
      const prefixes = [...source.matchAll(/`([\w.]+\.)\$\{[^}]+\}`/g)].map((match) => match[1]);
      const quoted = (text: string) => source.includes(`"${text}"`);
      for (const key of catalog("en", name).keys()) {
        // A key read through a template is named by a literal: an action, a state, a problem.
        const used = quoted(key) || prefixes.some((prefix) => key.startsWith(prefix) && quoted(key.slice(prefix.length)));
        assert.ok(used, `${name}.${key}`);
      }
    }
  });
});
