import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import ts from "typescript";

// A page behind a read permission mounts its screen through ReadGate and decides nothing about
// access itself: no page keeps its own wait for the permissions, failed-read line or refusal.
interface Gated {
  /** The file under src/app. */
  file: string;
  gate: string;
  screen: string;
  /** The `feature` attribute as written. */
  feature: string;
  /** For a page of several features: the constant `feature` names, and what it is built from. */
  permissions?: string;
  catalog: string;
  key: string;
  /** The render function's parameter as written. */
  parameter: string;
  /** What the screen is handed, by prop. */
  grants: Record<string, string>;
  /** The screen wraps the route's own children (a layout). */
  wraps?: boolean;
  /** The screen has a first-load view of its own. */
  firstLoad?: boolean;
}

const one = (file: string, gate: string, screen: string, feature: string, catalog: string, key: string, firstLoad = true): Gated => ({
  file,
  gate,
  screen,
  feature: `FeatureGroup.${feature}`,
  catalog,
  key,
  parameter: "{ canWrite }",
  grants: { hasWrite: `canWrite(FeatureGroup.${feature})` },
  firstLoad,
});
const withGroups = (page: Gated): Gated => ({
  ...page,
  parameter: "{ canRead, canWrite }",
  grants: { ...page.grants, canReadGroups: "canRead(FeatureGroup.FIREWALL_GROUPS)" },
});
const several = (file: string, gate: string, screen: string, constant: string, permissions: string, catalog: string, key: string): Gated => ({
  file,
  gate,
  screen,
  feature: constant,
  permissions,
  catalog,
  key,
  parameter: "{ canRead }",
  grants: { canRead: "canRead" },
});

const GATED: Gated[] = [
  one("firewall/groups/page.tsx", "FirewallGroupsPage", "FirewallGroupsScreen", "FIREWALL_GROUPS", "firewallGroups", "page.noPermission"),
  withGroups(one("network/nat/page.tsx", "NATPageInner", "NATScreen", "NAT", "nat", "page.noPermission", false)),
  one("network/nat64/page.tsx", "NAT64Page", "NAT64Screen", "NAT64", "nat64", "page.noPermission", false),
  withGroups(one("network/nat66/page.tsx", "NAT66Page", "NAT66Screen", "NAT66", "nat66", "page.noPermission", false)),
  one("network/vrf/page.tsx", "VRFPage", "VRFScreen", "VRF", "vrf", "page.noPermission"),
  one("pki/page.tsx", "PKIPageInner", "PKIScreen", "PKI", "pki", "page.noPermission"),
  several("routing/infrastructure/page.tsx", "InfrastructurePageInner", "InfrastructureScreen", "INFRASTRUCTURE_PERMISSIONS", "allInfrastructure.map((infra) => infra.permission)", "routingPages", "infrastructure.empty"),
  several("routing/multicast/page.tsx", "MulticastPage", "MulticastScreen", "MULTICAST_PERMISSIONS", "allMulticast.map((protocol) => protocol.permission)", "routingPages", "multicast.empty"),
  { ...several("routing/static-failover/layout.tsx", "StaticFailoverLayout", "StaticFailoverScreen", "ROUTE_PERMISSIONS", "allRoutes.map((route) => route.permission)", "staticRoutes", "layout.noPermission"), wraps: true },
  several("routing/unicast-protocols/page.tsx", "UnicastProtocolsPageInner", "UnicastProtocolsScreen", "PROTOCOL_PERMISSIONS", "allProtocols.map((protocol) => protocol.permission)", "routingPages", "unicast.empty"),
  one("service/ipoe-server/page.tsx", "IPoEPageInner", "IPoEServerScreen", "IPOE_SERVER", "ipoeServer", "noPermission"),
  one("service/pppoe-server/page.tsx", "PPPoEPageInner", "PPPoEServerScreen", "PPPOE", "pppoeServer", "noPermission"),
  one("vpn/ipsec/page.tsx", "IPSecPageInner", "IPSecScreen", "IPSEC", "ipsec", "page.noPermission"),
  one("vpn/l2tp/page.tsx", "L2TPPageInner", "L2TPScreen", "L2TP", "l2tp", "page.noPermission"),
  one("vpn/openvpn/page.tsx", "OpenvpnPage", "OpenvpnScreen", "OPENVPN", "openvpn", "page.noPermission"),
  one("vpn/wireguard/page.tsx", "WireGuardPage", "WireGuardScreen", "WIREGUARD", "wireguard", "page.noPermission"),
];

// Components that wait for the permissions for one control of theirs; they gate no page.
const WAITS_FOR_ONE_CONTROL = ["src/components/config/PendingChangesBanner.tsx", "src/components/dashboard/AddCardModal.tsx"];
const GATE = "src/components/layout/ReadGate.tsx";

type Jsx = ts.JsxElement | ts.JsxSelfClosingElement;

/** The parsed file; `diagnostics` is empty for text that is valid TSX. */
function parse(text: string) {
  const source = ts.createSourceFile("file.tsx", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const diagnostics = (source as unknown as { parseDiagnostics: unknown[] }).parseDiagnostics;
  return { source, diagnostics };
}

const isJsx = (node: ts.Node): node is Jsx => ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node);
/** Source text of a node without its comments' and layout's whitespace. */
const textOf = (node: ts.Node) => node.getText().replace(/\s+/g, " ");
const unwrapped = (node: ts.Expression): ts.Expression => (ts.isParenthesizedExpression(node) ? unwrapped(node.expression) : node);

/** The JSX elements under `node`, itself included, outermost first. */
function jsxElements(node: ts.Node): Jsx[] {
  const found: Jsx[] = [];
  const walk = (child: ts.Node) => {
    if (isJsx(child)) found.push(child);
    ts.forEachChild(child, walk);
  };
  walk(node);
  return found;
}

const opening = (element: Jsx) => (ts.isJsxElement(element) ? element.openingElement : element);
const tagOf = (element: Jsx) => opening(element).tagName.getText();

/** The attributes of a JSX element as source text, by name; a spread is `...`. */
function attributesOf(element: Jsx): Record<string, string> {
  const attributes: Record<string, string> = {};
  for (const attribute of opening(element).attributes.properties) {
    if (!ts.isJsxAttribute(attribute)) {
      attributes["..."] = textOf(attribute);
      continue;
    }
    const value = attribute.initializer;
    attributes[attribute.name.getText()] = !value ? "" : ts.isJsxExpression(value) ? (value.expression ? textOf(value.expression) : "") : textOf(value);
  }
  return attributes;
}

/** What a JSX element holds, without whitespace and comments: elements, and expressions as source text. */
function contentOf(element: Jsx): (Jsx | string)[] {
  if (!ts.isJsxElement(element)) return [];
  const content: (Jsx | string)[] = [];
  for (const child of element.children) {
    if (isJsx(child)) content.push(child);
    else if (ts.isJsxExpression(child)) {
      if (child.expression) content.push(textOf(child.expression));
    } else if (child.getText().trim() !== "") content.push(child.getText().trim());
  }
  return content;
}

/** The names called under `node`, nested functions included. */
function callsOf(node: ts.Node): string[] {
  const names: string[] = [];
  const walk = (child: ts.Node) => {
    if (ts.isCallExpression(child)) names.push(child.expression.getText());
    ts.forEachChild(child, walk);
  };
  walk(node);
  return names;
}

const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
const functionsOf = (source: ts.SourceFile) => source.statements.filter(ts.isFunctionDeclaration);
const importsOf = (source: ts.SourceFile) =>
  source.statements.filter(ts.isImportDeclaration).map((declaration) => (declaration.moduleSpecifier as ts.StringLiteral).text);

/** Every .tsx file under a directory, tests aside. */
function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return entry.name.endsWith(".tsx") ? [path] : [];
  });
}

const messageAt = (catalog: unknown, key: string) =>
  key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], catalog);

/** Why this page text does not mount its screen through the gate; empty when it does. */
function gateProblems(text: string, page: Gated): string[] {
  const problems: string[] = [];
  const { source } = parse(text);
  const functions = functionsOf(source);
  const gate = functions.find((declaration) => declaration.name?.text === page.gate);
  if (!gate?.body) return ["no gate function"];

  // The gate function decides nothing itself: its translator, then the gate.
  const statements = gate.body.statements;
  if (statements.length !== 2) return ["gate statements"];
  if (textOf(statements[0]) !== `const t = useTranslations("${page.catalog}");`) problems.push("translator");
  const last = statements[1];
  const returned = ts.isReturnStatement(last) && last.expression ? unwrapped(last.expression) : undefined;
  if (!returned || !ts.isJsxElement(returned) || tagOf(returned) !== "ReadGate") return [...problems, "return"];
  if (!same(attributesOf(returned), { feature: page.feature, deniedText: `t("${page.key}")` })) problems.push("gate attributes");

  // Its one child is a function of the grants the gate answered with, and it renders the screen alone.
  const children = returned.children.filter((child) => !ts.isJsxText(child) || child.getText().trim() !== "");
  const render = children.length === 1 && ts.isJsxExpression(children[0]) ? children[0].expression : undefined;
  if (!render || !ts.isArrowFunction(render)) return [...problems, "render function"];
  if (render.parameters.length !== 1 || textOf(render.parameters[0]) !== page.parameter) problems.push("render parameter");
  const body = ts.isBlock(render.body) ? undefined : unwrapped(render.body);
  if (!body || !isJsx(body) || tagOf(body) !== page.screen) return [...problems, "render body"];
  if (!same(attributesOf(body), page.grants)) problems.push("screen grants");
  if (!same(contentOf(body), page.wraps ? ["children"] : [])) problems.push("screen content");

  // A page of several features names them all, from the list its screen filters.
  if (page.permissions) {
    const declared = source.statements
      .filter(ts.isVariableStatement)
      .flatMap((statement) => [...statement.declarationList.declarations])
      .find((declaration) => declaration.name.getText() === page.feature);
    if (!declared?.initializer || textOf(declared.initializer) !== page.permissions) problems.push("features");
  }

  // Nothing else mounts the screen or a gate, and the default export reaches the gate.
  const all = jsxElements(source);
  if (all.filter((element) => tagOf(element) === page.screen).length !== 1) problems.push("screen mounted elsewhere");
  if (all.filter((element) => tagOf(element) === "ReadGate").length !== 1) problems.push("more than one gate");
  const exported = functions.find((declaration) =>
    declaration.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword),
  );
  const reached =
    exported === gate || (!!exported?.body && jsxElements(exported.body).some((element) => tagOf(element) === page.gate));
  if (!reached) problems.push("the default export skips the gate");

  // The file asks for no permissions of its own, and its screen keeps no read grant to wait on.
  if (importsOf(source).some((from) => from === "@/hooks/usePermissions" || from === "@/hooks/permissions-state")) problems.push("permission import");
  if (callsOf(source).some((call) => call === "usePermissions" || call === "readAccess")) problems.push("own permission read");
  const screen = functions.find((declaration) => declaration.name?.text === page.screen);
  if (!screen) return [...problems, "no screen function"];
  const names = new Set<string>();
  const walk = (node: ts.Node) => {
    if (ts.isIdentifier(node)) names.add(node.text);
    ts.forEachChild(node, walk);
  };
  walk(screen);
  if (["hasRead", "isLoading", "permissionsLoading"].some((name) => names.has(name))) problems.push("screen waits for a grant");
  return problems;
}

describe("a page behind a read permission", () => {
  for (const page of GATED) {
    const text = readFileSync(join("src/app", page.file), "utf8");
    const { source } = parse(text);

    it(`mounts its screen through the read gate: ${page.file}`, () => {
      assert.deepEqual(gateProblems(text, page), []);
    });

    it(`fails this check, for the reason named, on each way around the gate: ${page.file}`, () => {
      const firstGrant = Object.entries(page.grants)[0];
      const translator = `const t = useTranslations("${page.catalog}");\n  return (\n    <ReadGate`;
      const mutants: [string, string, string, string][] = [
        ["screen grants", "a grant the gate did not give", ` ${firstGrant[0]}={${firstGrant[1]}}`, ` ${firstGrant[0]}={undefined as never}`],
        ["gate attributes", "another feature's read", `<ReadGate feature={${page.feature}}`, "<ReadGate feature={FeatureGroup.DASHBOARD}"],
        ["gate attributes", "no refusal text", `deniedText={t("${page.key}")}`, 'deniedText=""'],
        ["translator", "another catalog's sentence", translator, translator.replace(`"${page.catalog}"`, '"common"')],
        ["gate statements", "a grant made up in the gate", translator, `const canWrite = () => true;\n  ${translator}`],
        ["render parameter", "a grant bound to another check", `{(${page.parameter}) =>`, `{(${page.parameter.replace(/(\w+) \}$/, "canRead: $1 }")}) =>`],
        ["render parameter", "a grant from outside the gate", `{(${page.parameter}) =>`, "{() =>"],
        ["render body", "a screen for some of the granted", `=> <${page.screen}`, `=> true && <${page.screen}`],
        ["return", "a way past the gate", "  return (\n    <ReadGate", "  return false ? null : (\n    <ReadGate"],
        ["screen mounted elsewhere", "a second mount", text, `${text}\nfunction Second() {\n  return <${page.screen} hasWrite />;\n}\n`],
        ["own permission read", "its own permission read", text, `${text}\nfunction Own() {\n  return usePermissions().isLoading;\n}\n`],
        ["permission import", "its own permission import", text, `import { usePermissions } from "@/hooks/usePermissions";\n${text}`],
        ["screen waits for a grant", "a load that waits for a grant", `function ${page.screen}(`, `function ${page.screen}(hasRead = true, `],
      ];
      for (const [problem, name, old, mutant] of mutants) {
        assert.equal(text.split(old).length, 2, `${name}: one place to change`);
        const mutated = text.replace(old, mutant);
        assert.deepEqual(parse(mutated).diagnostics, [], `${name}: still valid TSX`);
        assert.ok(gateProblems(mutated, page).includes(problem), `${name}: ${problem}`);
      }
    });

    it(`names a refusal sentence both catalogs have, and no title of its own: ${page.file}`, () => {
      for (const locale of ["en", "zh-CN"]) {
        const catalog = JSON.parse(readFileSync(`messages/${locale}/${page.catalog}.json`, "utf8"));
        const message = messageAt(catalog, page.key);
        assert.ok(typeof message === "string" && message.trim() !== "", `${locale} ${page.key}`);
        // The title is the gate's; a catalog that kept its own would be a second one.
        assert.doesNotMatch(JSON.stringify(catalog), /"accessDenied(Message)?":/, locale);
      }
    });

    if (page.firstLoad) {
      it(`shows the gate's own spinner for its first load, so one runs into the other: ${page.file}`, () => {
        const screen = functionsOf(source).find((declaration) => declaration.name?.text === page.screen);
        assert.ok(screen);
        assert.ok(jsxElements(screen).some((element) => tagOf(element) === "PageLoading"));
      });
    }
  }

  it("is every place that waits for the permissions or refuses a reader", () => {
    const gated = new Set(GATED.map((page) => join("src/app", page.file)));
    const takers: string[] = [];
    for (const path of [...sourceFiles("src/app"), ...sourceFiles("src/components")]) {
      const text = readFileSync(path, "utf8");
      const { source } = parse(text);
      assert.equal(jsxElements(source).some((element) => tagOf(element) === "ReadGate"), gated.has(path), path);
      // What the file takes from usePermissions: a wait, a failure or a retry belongs to the gate.
      const taken = new Set<string>();
      const walk = (node: ts.Node) => {
        if (ts.isCallExpression(node) && node.expression.getText() === "usePermissions") {
          const parent = node.parent;
          if (ts.isVariableDeclaration(parent) && ts.isObjectBindingPattern(parent.name)) {
            for (const element of parent.name.elements) taken.add((element.propertyName ?? element.name).getText());
          } else if (ts.isPropertyAccessExpression(parent)) taken.add(parent.name.text);
          else taken.add("*");
        }
        ts.forEachChild(node, walk);
      };
      walk(source);
      if (["isLoading", "error", "retry", "*"].some((name) => taken.has(name))) takers.push(path);
    }
    assert.deepEqual(takers.sort(), [...WAITS_FOR_ONE_CONTROL, GATE].sort());
  });
});

describe("the read gate", () => {
  const { source } = parse(readFileSync(GATE, "utf8"));
  const gate = functionsOf(source).find((declaration) => declaration.name?.text === "ReadGate");
  assert.ok(gate?.body);
  const statements = gate.body.statements;

  it("reads the permissions once and decides with readAccess, for one feature or any of several", () => {
    assert.deepEqual(statements.slice(0, -1).map(textOf), [
      "const { canRead, canWrite, isLoading, error, retry } = usePermissions();",
      "const hasRead = ([] as FeatureGroup[]).concat(feature).some((one) => canRead(one));",
      "const access = readAccess(isLoading, hasRead, error);",
    ]);
  });

  it("mounts the page only for a grant, and shows one view for each other answer, all inside the layout", () => {
    // No way out before the layout: the declarations above, then the one return.
    const last = statements[statements.length - 1];
    assert.ok(ts.isReturnStatement(last) && last.expression);
    const layout = unwrapped(last.expression);
    assert.ok(ts.isJsxElement(layout) && tagOf(layout) === "AppLayout");
    assert.deepEqual(attributesOf(layout), {});
    const content = layout.children.filter((child) => !ts.isJsxText(child) || child.getText().trim() !== "");
    assert.equal(content.length, 1);
    const first = content[0];
    assert.ok(ts.isJsxExpression(first) && first.expression);
    const answers: [string, string][] = [];
    let choice = unwrapped(first.expression);
    while (ts.isConditionalExpression(choice)) {
      answers.push([textOf(choice.condition), textOf(unwrapped(choice.whenTrue))]);
      choice = unwrapped(choice.whenFalse);
    }
    answers.push(["otherwise", textOf(choice)]);
    assert.deepEqual(answers, [
      ['access === "granted"', "children({ canRead, canWrite })"],
      ['access === "loading"', "<PageLoading />"],
      ['access === "failed"', "<PageLoadFailed message={error} onRetry={retry} />"],
      ["otherwise", "<PageDenied text={deniedText} />"],
    ]);
  });

  it("shows a spinner, a failed read with a retry, and the refusal under the shared title", () => {
    const { source: states } = parse(readFileSync("src/components/layout/PageStates.tsx", "utf8"));
    const view = (name: string) => {
      const declaration = functionsOf(states).find((candidate) => candidate.name?.text === name);
      assert.ok(declaration?.body, name);
      const elements = jsxElements(declaration.body);
      const only = (tag: string) => {
        const found = elements.filter((element) => tagOf(element) === tag);
        assert.equal(found.length, 1, `${name} ${tag}`);
        return found[0];
      };
      return { tags: elements.map(tagOf), only, shown: elements.flatMap((element) => contentOf(element).filter((item) => typeof item === "string")) };
    };
    // Each view holds exactly these elements: nothing rides along beside a failure or a refusal.
    const loading = view("PageLoading");
    assert.deepEqual(loading.tags, ["div", "LoadingSpinner"]);
    assert.deepEqual(attributesOf(loading.only("LoadingSpinner")), { message: 'tc("loading")', size: '"lg"' });
    assert.deepEqual(loading.shown, []);
    const failed = view("PageLoadFailed");
    assert.deepEqual(failed.tags, ["div", "div", "FormErrorLine", "Button", "RefreshCw"]);
    assert.deepEqual(attributesOf(failed.only("FormErrorLine")), { message: "message" });
    assert.deepEqual(attributesOf(failed.only("Button")), { onClick: "onRetry" });
    assert.deepEqual(failed.shown, ['tc("retry")']);
    const denied = view("PageDenied");
    assert.deepEqual(denied.tags, ["div", "div", "Lock", "p", "p"]);
    assert.deepEqual(denied.shown, ['tc("accessDenied")', "text"]);
    for (const locale of ["en", "zh-CN"]) {
      const common = JSON.parse(readFileSync(`messages/${locale}/common.json`, "utf8"));
      for (const key of ["accessDenied", "loading", "retry"]) assert.ok(typeof common[key] === "string" && common[key].trim() !== "", `${locale} ${key}`);
    }
  });

  it("can ask again: a retry drops the failed answer and reads once more", () => {
    const { source: hook } = parse(readFileSync("src/hooks/usePermissions.ts", "utf8"));
    const body = functionsOf(hook).find((declaration) => declaration.name?.text === "usePermissions")?.body;
    assert.ok(body);
    const declarations = body.statements.filter(ts.isVariableStatement).flatMap((statement) => [...statement.declarationList.declarations]);
    const retry = declarations.find((declaration) => declaration.name.getText() === "retry")?.initializer;
    assert.ok(retry && ts.isArrowFunction(retry) && ts.isBlock(retry.body));
    assert.deepEqual(retry.body.statements.map(textOf), ["setState(NO_PERMISSIONS);", "setAttempt((count) => count + 1);"]);
    const effects = body.statements.filter(
      (statement): statement is ts.ExpressionStatement =>
        ts.isExpressionStatement(statement) && ts.isCallExpression(statement.expression) && statement.expression.expression.getText() === "useEffect",
    );
    assert.equal(effects.length, 1);
    assert.equal(textOf((effects[0].expression as ts.CallExpression).arguments[1]), "[instanceKey, attempt]");
    const returned = body.statements.find(ts.isReturnStatement)?.expression;
    assert.ok(returned && ts.isObjectLiteralExpression(returned));
    assert.ok(returned.properties.some((property) => property.name?.getText() === "retry"));
  });
});
