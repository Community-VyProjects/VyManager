import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import ts from "typescript";

// A page behind one read permission mounts its screen through ReadGate and decides nothing about
// access itself: no page keeps a copy of the spinner, the failed-read line or the refusal.
const PAGES = [
  { dir: "firewall/groups", gate: "FirewallGroupsPage", screen: "FirewallGroupsScreen", feature: "FIREWALL_GROUPS", catalog: "firewallGroups", key: "page.noPermission" },
  { dir: "network/nat", gate: "NATPageInner", screen: "NATScreen", feature: "NAT", catalog: "nat", key: "page.noPermission", groups: true },
  { dir: "network/nat64", gate: "NAT64Page", screen: "NAT64Screen", feature: "NAT64", catalog: "nat64", key: "page.noPermission" },
  { dir: "network/nat66", gate: "NAT66Page", screen: "NAT66Screen", feature: "NAT66", catalog: "nat66", key: "page.noPermission", groups: true },
  { dir: "network/vrf", gate: "VRFPage", screen: "VRFScreen", feature: "VRF", catalog: "vrf", key: "page.noPermission" },
  { dir: "pki", gate: "PKIPageInner", screen: "PKIScreen", feature: "PKI", catalog: "pki", key: "page.noPermission" },
  { dir: "service/ipoe-server", gate: "IPoEPageInner", screen: "IPoEServerScreen", feature: "IPOE_SERVER", catalog: "ipoeServer", key: "noPermission" },
  { dir: "service/pppoe-server", gate: "PPPoEPageInner", screen: "PPPoEServerScreen", feature: "PPPOE", catalog: "pppoeServer", key: "noPermission" },
  { dir: "vpn/ipsec", gate: "IPSecPageInner", screen: "IPSecScreen", feature: "IPSEC", catalog: "ipsec", key: "page.noPermission" },
  { dir: "vpn/l2tp", gate: "L2TPPageInner", screen: "L2TPScreen", feature: "L2TP", catalog: "l2tp", key: "page.noPermission" },
  { dir: "vpn/openvpn", gate: "OpenvpnPage", screen: "OpenvpnScreen", feature: "OPENVPN", catalog: "openvpn", key: "page.noPermission" },
  { dir: "vpn/wireguard", gate: "WireGuardPage", screen: "WireGuardScreen", feature: "WIREGUARD", catalog: "wireguard", key: "page.noPermission" },
];

type Jsx = ts.JsxElement | ts.JsxSelfClosingElement;

const parse = (text: string) => ts.createSourceFile("page.tsx", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

/** The JSX elements under `node`, outermost first. */
function jsxElements(node: ts.Node): Jsx[] {
  const found: Jsx[] = [];
  const walk = (child: ts.Node) => {
    if (ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child)) found.push(child);
    ts.forEachChild(child, walk);
  };
  walk(node);
  return found;
}

const opening = (element: Jsx) => (ts.isJsxElement(element) ? element.openingElement : element);
const tagOf = (element: Jsx) => opening(element).tagName.getText();

/** The attributes of a JSX element as source text, by name. */
function attributesOf(element: Jsx): Record<string, string> {
  const attributes: Record<string, string> = {};
  for (const attribute of opening(element).attributes.properties) {
    assert.ok(ts.isJsxAttribute(attribute), "no spread attributes");
    const value = attribute.initializer;
    attributes[attribute.name.getText()] =
      value && ts.isJsxExpression(value) ? (value.expression?.getText() ?? "") : (value?.getText() ?? "");
  }
  return attributes;
}

/** The names a function calls, its nested functions included. */
function callsOf(node: ts.Node): string[] {
  const names: string[] = [];
  const walk = (child: ts.Node) => {
    if (ts.isCallExpression(child)) names.push(child.expression.getText());
    ts.forEachChild(child, walk);
  };
  walk(node);
  return names;
}

/** Every page file under the app directory. */
function pageFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return pageFiles(path);
    return entry.name === "page.tsx" ? [path] : [];
  });
}

const messageAt = (catalog: unknown, key: string) =>
  key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], catalog);

/** Why this page text does not mount its screen through the gate; empty when it does. */
function gateProblems(text: string, page: (typeof PAGES)[number]): string[] {
  const problems: string[] = [];
  const source = parse(text);
  const functions = source.statements.filter(ts.isFunctionDeclaration);
  const gate = functions.find((declaration) => declaration.name?.text === page.gate);
  if (!gate?.body) return ["no gate function"];

  // The gate function decides nothing itself: declarations, then one return of the gate.
  const statements = gate.body.statements;
  const last = statements[statements.length - 1];
  if (!statements.slice(0, -1).every(ts.isVariableStatement)) problems.push("the gate function branches");
  if (!last || !ts.isReturnStatement(last) || !last.expression) return [...problems, "no return"];
  const outer = jsxElements(last.expression)[0];
  if (!outer || tagOf(outer) !== "ReadGate" || !ts.isJsxElement(outer)) return [...problems, "does not return ReadGate"];
  const wanted = { feature: `FeatureGroup.${page.feature}`, deniedText: `t("${page.key}")` };
  if (JSON.stringify(attributesOf(outer)) !== JSON.stringify(wanted)) problems.push("gate attributes");

  // Its one child renders the screen, and hands it only grants the gate answered with.
  const children = outer.children.filter((child) => !ts.isJsxText(child) || child.getText().trim() !== "");
  const render = children.length === 1 && ts.isJsxExpression(children[0]) ? children[0].expression : undefined;
  if (!render || !ts.isArrowFunction(render) || ts.isBlock(render.body)) return [...problems, "no render function"];
  const rendered = jsxElements(render.body);
  if (rendered.length !== 1 || tagOf(rendered[0]) !== page.screen) return [...problems, "does not render the screen alone"];
  const grants: Record<string, string> = { hasWrite: `canWrite(FeatureGroup.${page.feature})` };
  if (page.groups) grants.canReadGroups = "canRead(FeatureGroup.FIREWALL_GROUPS)";
  if (JSON.stringify(attributesOf(rendered[0])) !== JSON.stringify(grants)) problems.push("screen grants");

  // Nothing else mounts the screen or the gate, and the default export reaches the gate.
  const all = jsxElements(source);
  if (all.filter((element) => tagOf(element) === page.screen).length !== 1) problems.push("screen mounted elsewhere");
  if (all.filter((element) => tagOf(element) === "ReadGate").length !== 1) problems.push("more than one gate");
  const exported = functions.find((declaration) =>
    declaration.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword),
  );
  const reached =
    exported === gate || (!!exported?.body && jsxElements(exported.body).some((element) => tagOf(element) === page.gate));
  if (!reached) problems.push("the default export skips the gate");

  // The page asks for no permissions of its own.
  if (callsOf(source).some((call) => call === "usePermissions" || call === "readAccess")) problems.push("own permission read");
  if (/\busePermissions\b|\breadAccess\b/.test(text)) problems.push("permission import");
  return problems;
}

describe("a page behind one read permission", () => {
  for (const page of PAGES) {
    const path = `src/app/${page.dir}/page.tsx`;
    const text = readFileSync(path, "utf8");

    it(`mounts its screen through the read gate: ${page.dir}`, () => {
      assert.deepEqual(gateProblems(text, page), []);
    });

    it(`fails this check for each way around the gate: ${page.dir}`, () => {
      const grant = `hasWrite={canWrite(FeatureGroup.${page.feature})}`;
      const mutants: [string, string, string][] = [
        ["screen always writable", grant, "hasWrite={true}"],
        ["another feature's read", `feature={FeatureGroup.${page.feature}}`, "feature={FeatureGroup.DASHBOARD}"],
        ["another text", `deniedText={t("${page.key}")}`, 'deniedText=""'],
        ["screen beside the gate", "</ReadGate>", `</ReadGate>\n      <${page.screen} hasWrite={false} />`],
        ["screen instead of the gate", `<ReadGate feature={FeatureGroup.${page.feature}}`, `<${page.screen} hasWrite />\n    <ReadGate feature={FeatureGroup.${page.feature}}`],
        ["own permission read", `function ${page.screen}(`, `function Own() {\n  return usePermissions().isLoading;\n}\n\nfunction ${page.screen}(`],
      ];
      for (const [name, old, mutant] of mutants) {
        assert.equal(text.split(old).length, 2, `${name}: one place to change`);
        assert.notDeepEqual(gateProblems(text.replace(old, mutant), page), [], name);
      }
    });

    it(`names a refusal text both catalogs have, under the shared title: ${page.dir}`, () => {
      for (const locale of ["en", "zh-CN"]) {
        const catalog = JSON.parse(readFileSync(`messages/${locale}/${page.catalog}.json`, "utf8"));
        const message = messageAt(catalog, page.key);
        assert.ok(typeof message === "string" && message.trim() !== "", `${locale} ${page.key}`);
        // The title is the gate's; a catalog that kept its own would be a second one.
        assert.doesNotMatch(JSON.stringify(catalog), /"accessDenied(Message)?":/, locale);
      }
    });
  }

  it("is every page that refuses a reader: no page keeps a gate of its own", () => {
    const gated = new Set(PAGES.map((page) => join("src/app", page.dir, "page.tsx")));
    const pages = pageFiles("src/app");
    assert.ok(pages.length > gated.size);
    for (const path of pages) {
      const text = readFileSync(path, "utf8");
      assert.equal(text.includes("<ReadGate"), gated.has(path), path);
      assert.doesNotMatch(text, /accessDenied|permissionsLoading|\busePermissions\(\)\.isLoading/, path);
    }
  });
});

describe("the read gate", () => {
  const text = readFileSync("src/components/layout/ReadGate.tsx", "utf8");
  const source = parse(text);
  const gate = source.statements.filter(ts.isFunctionDeclaration).find((declaration) => declaration.name?.text === "ReadGate");
  assert.ok(gate?.body);
  const elements = jsxElements(gate.body);
  /** The condition a JSX node is rendered under, as source text. */
  const conditionOf = (wanted: (element: Jsx) => boolean) => {
    const element = elements.find(wanted);
    assert.ok(element);
    let node: ts.Node = element;
    while (node.parent && !ts.isBinaryExpression(node.parent) && !ts.isConditionalExpression(node.parent)) node = node.parent;
    assert.ok(node.parent && ts.isBinaryExpression(node.parent), "rendered under a condition");
    return node.parent.left.getText();
  };

  it("asks the permissions once and decides with readAccess", () => {
    const calls = callsOf(gate);
    assert.equal(calls.filter((call) => call === "usePermissions").length, 1);
    assert.match(gate.body.getText(), /const access = readAccess\(isLoading, canRead\(feature\), error\);/);
  });

  it("mounts the page only for a grant, inside the layout every other answer is shown in", () => {
    assert.equal(tagOf(elements[0]), "AppLayout");
    const mounts = callsOf(gate).filter((call) => call === "children");
    assert.equal(mounts.length, 1);
    // No way out before the layout: declarations, then the one return.
    const statements = gate.body.statements;
    assert.ok(statements.slice(0, -1).every(ts.isVariableStatement));
    assert.ok(ts.isReturnStatement(statements[statements.length - 1]));
    const choice = (elements[0] as ts.JsxElement).children.find(ts.isJsxExpression)?.expression;
    assert.ok(choice && ts.isConditionalExpression(choice));
    assert.equal(choice.condition.getText(), 'access === "granted"');
    assert.match(choice.whenTrue.getText(), /^\(?\s*children\(\{ canRead, canWrite \}\)\s*\)?$/);
    assert.equal(callsOf(choice.whenFalse).includes("children"), false);
  });

  it("shows one view per other answer: a spinner, the failed read's own message, the refusal", () => {
    assert.equal(conditionOf((element) => tagOf(element) === "LoadingSpinner"), 'access === "loading"');
    assert.equal(conditionOf((element) => tagOf(element) === "FormErrorLine"), 'access === "failed"');
    assert.equal(conditionOf((element) => tagOf(element) === "Lock"), 'access === "denied"');
    const failed = elements.find((element) => tagOf(element) === "FormErrorLine");
    assert.deepEqual(attributesOf(failed!), { message: "error" });
    const refusal = elements.find((element) => jsxElements(element).some((inner) => tagOf(inner) === "Lock"))!;
    const shown = refusal.getText();
    assert.match(shown, /\{tc\("accessDenied"\)\}/);
    assert.match(shown, /\{deniedText\}/);
    for (const locale of ["en", "zh-CN"]) {
      const common = JSON.parse(readFileSync(`messages/${locale}/common.json`, "utf8"));
      for (const key of ["accessDenied", "loading"]) assert.ok(typeof common[key] === "string" && common[key].trim() !== "", `${locale} ${key}`);
    }
  });
});
