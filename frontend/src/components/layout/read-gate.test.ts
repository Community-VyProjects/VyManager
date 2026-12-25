import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import ts from "typescript";

// A page behind one read permission mounts its screen through ReadGate and decides nothing about
// access itself: no page keeps its own wait for the permissions, failed-read line or refusal.
const LOADING = "<AppLayout> <PageLoading /> </AppLayout>";
const LOADING_OR_FAILED = "<AppLayout> {loading ? <PageLoading /> : <PageLoadFailed message={error} onRetry={retry} />} </AppLayout>";

interface Gated {
  /** The directory under src/app. */
  dir: string;
  gate: string;
  screen: string;
  feature: string;
  catalog: string;
  key: string;
  /** The screen also asks whether firewall groups are readable. */
  groups?: boolean;
  /** The statements of the effect that starts the screen's first load: nothing in front of them. */
  mount: string[];
  /** That effect's dependency list: it runs once per mount, not per render or per selection. */
  deps: string;
  /** The screen's helper through which the loader reads the config, when it does not call the service itself. */
  reads?: string;
  /** The condition of the screen's first-load view, and what it returns. */
  firstLoad: [string, string];
}

const GATED: Gated[] = [
  { dir: "firewall/groups", gate: "FirewallGroupsPage", screen: "FirewallGroupsScreen", feature: "FIREWALL_GROUPS", catalog: "firewallGroups", key: "page.noPermission", mount: ["void loadData();"], deps: "[loadData]", reads: "applyConfig", firstLoad: ["loading", LOADING] },
  { dir: "network/nat", gate: "NATPageInner", screen: "NATScreen", feature: "NAT", catalog: "nat", key: "page.noPermission", groups: true, mount: ["void fetchConfig(false);"], deps: "[fetchConfig]", firstLoad: ["loading && !config", LOADING] },
  { dir: "network/nat64", gate: "NAT64Page", screen: "NAT64Screen", feature: "NAT64", catalog: "nat64", key: "page.noPermission", mount: ["void fetchConfig(false);"], deps: "[fetchConfig]", firstLoad: ["loading && !config", LOADING] },
  { dir: "network/nat66", gate: "NAT66Page", screen: "NAT66Screen", feature: "NAT66", catalog: "nat66", key: "page.noPermission", groups: true, mount: ["void fetchConfig(false);"], deps: "[fetchConfig]", firstLoad: ["loading && !config", LOADING] },
  { dir: "network/vrf", gate: "VRFPage", screen: "VRFScreen", feature: "VRF", catalog: "vrf", key: "page.noPermission", mount: ["loadData();"], deps: "[]", firstLoad: ["loading && !config", LOADING] },
  { dir: "pki", gate: "PKIPageInner", screen: "PKIScreen", feature: "PKI", catalog: "pki", key: "page.noPermission", mount: ["void loadData(false);"], deps: "[loadData]", firstLoad: ["loading", LOADING] },
  { dir: "service/ipoe-server", gate: "IPoEPageInner", screen: "IPoEServerScreen", feature: "IPOE_SERVER", catalog: "ipoeServer", key: "noPermission", mount: ["void loadData(false);"], deps: "[loadData]", firstLoad: ["!config", LOADING_OR_FAILED] },
  { dir: "service/pppoe-server", gate: "PPPoEPageInner", screen: "PPPoEServerScreen", feature: "PPPOE", catalog: "pppoeServer", key: "noPermission", mount: ["void loadData(false);", "void loadSessionLabels();"], deps: "[loadData, loadSessionLabels]", firstLoad: ["!config", LOADING_OR_FAILED] },
  { dir: "vpn/ipsec", gate: "IPSecPageInner", screen: "IPSecScreen", feature: "IPSEC", catalog: "ipsec", key: "page.noPermission", mount: ["void loadData(false);", "void loadStatus();"], deps: "[loadData, loadStatus]", firstLoad: ["!config", LOADING_OR_FAILED] },
  { dir: "vpn/l2tp", gate: "L2TPPageInner", screen: "L2TPScreen", feature: "L2TP", catalog: "l2tp", key: "page.noPermission", mount: ["void loadData(false);"], deps: "[loadData]", firstLoad: ["!config", LOADING_OR_FAILED] },
  { dir: "vpn/openvpn", gate: "OpenvpnPage", screen: "OpenvpnScreen", feature: "OPENVPN", catalog: "openvpn", key: "page.noPermission", mount: ["void loadData(false);"], deps: "[]", firstLoad: ["loading && !config", LOADING] },
  { dir: "vpn/wireguard", gate: "WireGuardPage", screen: "WireGuardScreen", feature: "WIREGUARD", catalog: "wireguard", key: "page.noPermission", mount: ["fetchConfig();"], deps: "[fetchConfig]", firstLoad: ["loading && !config", LOADING] },
];

const GATE = "src/components/layout/ReadGate.tsx";
const STATES = "src/components/layout/PageStates.tsx";
const pathOf = (page: Gated) => join("src/app", page.dir, "page.tsx");
// Components that wait for the permissions for one control of theirs (a banner button, a dialog's list).
const WAITS_FOR_ONE_CONTROL = ["src/components/config/PendingChangesBanner.tsx", "src/components/dashboard/AddCardModal.tsx"];
// Pages of several features that still wait on their own; they move once the gate has a form for them (#2278).
const NOT_MOVED_YET = [
  "src/app/routing/infrastructure/page.tsx",
  "src/app/routing/multicast/page.tsx",
  "src/app/routing/static-failover/layout.tsx",
  "src/app/routing/unicast-protocols/page.tsx",
];

type Jsx = ts.JsxElement | ts.JsxSelfClosingElement;

/** The parsed file; `diagnostics` is empty for text that is valid TSX. */
function parse(text: string) {
  const source = ts.createSourceFile("file.tsx", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const diagnostics = (source as unknown as { parseDiagnostics: unknown[] }).parseDiagnostics;
  return { source, diagnostics };
}

const isJsx = (node: ts.Node): node is Jsx => ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node);
/** Source text of a node (never its comments) with its layout's whitespace folded. */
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
/** What a list of statements returns when it ends in a return; undefined otherwise. */
function returnedBy(statements: readonly ts.Statement[]): ts.Expression | undefined {
  const last = statements[statements.length - 1];
  return last && ts.isReturnStatement(last) && last.expression ? unwrapped(last.expression) : undefined;
}

/** Whether a statement can return from the function it sits in (a nested function's return is not its own). */
function returns(node: ts.Node): boolean {
  if (ts.isReturnStatement(node)) return true;
  if (ts.isFunctionLike(node)) return false;
  return !!ts.forEachChild(node, (child) => returns(child) || undefined);
}

/** The names a file imports, each with the module it comes from. */
function importedNames(source: ts.SourceFile): Record<string, string> {
  const names: Record<string, string> = {};
  for (const declaration of source.statements.filter(ts.isImportDeclaration)) {
    const from = (declaration.moduleSpecifier as ts.StringLiteral).text;
    const clause = declaration.importClause;
    if (clause?.name) names[clause.name.text] = from;
    const bindings = clause?.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) names[bindings.name.text] = from;
    if (bindings && ts.isNamedImports(bindings)) for (const element of bindings.elements) names[element.name.text] = from;
  }
  return names;
}

/** The local names under which a file imports `usePermissions`, whatever the path is written as or the alias. */
function permissionHooks(source: ts.SourceFile): string[] {
  const locals: string[] = [];
  for (const declaration of source.statements.filter(ts.isImportDeclaration)) {
    if (!/(^|\/)usePermissions$/.test((declaration.moduleSpecifier as ts.StringLiteral).text)) continue;
    const clause = declaration.importClause;
    if (clause?.name) locals.push(clause.name.text);
    const bindings = clause?.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) locals.push(bindings.name.text);
    if (bindings && ts.isNamedImports(bindings)) for (const element of bindings.elements) locals.push(element.name.text);
  }
  return locals;
}

/** The names a file declares at its top level. */
const declaredBy = (source: ts.SourceFile) =>
  source.statements.flatMap((statement) =>
    ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)
      ? [statement.name?.text ?? ""]
      : ts.isVariableStatement(statement)
        ? statement.declarationList.declarations.map((declaration) => declaration.name.getText())
        : [],
  );

/** Every name a file declares, in any scope: variables, parameters, functions and classes (imports aside). */
function declaredAnywhere(source: ts.SourceFile): Set<string> {
  const names = new Set<string>();
  const walk = (node: ts.Node) => {
    if ((ts.isVariableDeclaration(node) || ts.isBindingElement(node) || ts.isParameter(node)) && ts.isIdentifier(node.name)) names.add(node.name.text);
    if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) || ts.isFunctionExpression(node)) && node.name) names.add(node.name.text);
    ts.forEachChild(node, walk);
  };
  walk(source);
  return names;
}

/** Whether any of these names is used as an identifier under `node`. */
function mentions(node: ts.Node, names: string[]): boolean {
  if (ts.isIdentifier(node) && names.includes(node.text)) return true;
  return !!ts.forEachChild(node, (child) => mentions(child, names) || undefined);
}

/** The statements of the first function under `node` (a loader, wrapped in useCallback or not). */
function bodyOf(node: ts.Node): ts.Statement[] {
  if ((ts.isArrowFunction(node) || ts.isFunctionExpression(node)) && ts.isBlock(node.body)) return [...node.body.statements];
  return ts.forEachChild(node, (child) => {
    const found = bodyOf(child);
    return found.length > 0 ? found : undefined;
  }) ?? [];
}

/** Every source file under a directory, tests aside. */
function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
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
  const returned = returnedBy(statements);
  if (!returned || !ts.isJsxElement(returned) || tagOf(returned) !== "ReadGate") return [...problems, "return"];
  if (!same(attributesOf(returned), { feature: `FeatureGroup.${page.feature}`, deniedText: `t("${page.key}")` })) problems.push("gate attributes");

  // Its one child is a function of what the gate answered with, and it renders the screen alone.
  const children = returned.children.filter((child) => !ts.isJsxText(child) || child.getText().trim() !== "");
  const render = children.length === 1 && ts.isJsxExpression(children[0]) ? children[0].expression : undefined;
  if (!render || !ts.isArrowFunction(render)) return [...problems, "render function"];
  const parameter = page.groups ? "{ hasWrite, canRead }" : "{ hasWrite }";
  if (render.parameters.length !== 1 || textOf(render.parameters[0]) !== parameter) problems.push("render parameter");
  const body = ts.isBlock(render.body) ? undefined : unwrapped(render.body);
  if (!body || !isJsx(body) || tagOf(body) !== page.screen) return [...problems, "render body"];
  const grants: Record<string, string> = { hasWrite: "hasWrite" };
  if (page.groups) grants.canReadGroups = "canRead(FeatureGroup.FIREWALL_GROUPS)";
  if (!same(attributesOf(body), grants)) problems.push("screen grants");
  if (contentOf(body).length !== 0) problems.push("screen content");

  // Nothing else mounts the screen or a gate, and the default export is the gate or only wraps it.
  const all = jsxElements(source);
  if (all.filter((element) => tagOf(element) === page.screen).length !== 1) problems.push("screen mounted elsewhere");
  if (all.filter((element) => tagOf(element) === "ReadGate").length !== 1) problems.push("more than one gate");
  const exported = functions.find((declaration) =>
    declaration.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword),
  );
  if (exported !== gate) {
    const wrapped = exported?.body?.statements.length === 1 ? returnedBy(exported.body.statements) : undefined;
    if (!wrapped || textOf(wrapped) !== `<Suspense> <${page.gate} /> </Suspense>`) problems.push("default export");
  }

  // The gate and the views are the shared ones, not something of the same name made in the file.
  const imported = importedNames(source);
  const views = page.firstLoad[1] === LOADING_OR_FAILED ? ["PageLoading", "PageLoadFailed"] : ["PageLoading"];
  if (imported.ReadGate !== "@/components/layout/ReadGate" || views.some((view) => imported[view] !== "@/components/layout/PageStates")) problems.push("shared gate");
  const declared = declaredAnywhere(source);
  if (["ReadGate", "PageLoading", "PageLoadFailed", "PageDenied"].some((name) => declared.has(name))) problems.push("shared gate");

  // The file asks for no permissions of its own.
  if (permissionHooks(source).length > 0 || importsOf(source).some((from) => /(^|\/)permissions-state$/.test(from))) problems.push("permission import");
  if (callsOf(source).some((call) => call === "usePermissions" || call === "readAccess")) problems.push("own permission read");

  // The screen starts its first load when it mounts, with nothing in front of the load.
  const screen = functions.find((declaration) => declaration.name?.text === page.screen);
  if (!screen?.body) return [...problems, "no screen function"];
  const effects = screen.body.statements.flatMap((statement) => {
    const call = ts.isExpressionStatement(statement) && ts.isCallExpression(statement.expression) ? statement.expression : undefined;
    const run = call && call.expression.getText() === "useEffect" ? call.arguments[0] : undefined;
    const deps = call && call.arguments.length === 2 ? textOf(call.arguments[1]) : "none";
    return run && ts.isArrowFunction(run) && ts.isBlock(run.body) ? [[run.body.statements.map(textOf), deps]] : [];
  });
  if (!effects.some((effect) => same(effect, [page.mount, page.deps]))) problems.push("first load");
  const screenDeclarations = screen.body.statements.filter(ts.isVariableStatement).flatMap((statement) => [...statement.declarationList.declarations]);
  let readsConfig = false;
  for (const call of page.mount) {
    const loader = screenDeclarations.find((declaration) => declaration.name.getText() === /(\w+)\(/.exec(call)?.[1]);
    // A load a reader would be kept out of is no first load: the loader never asks for the write grant.
    if (!loader?.initializer || mentions(loader.initializer, ["hasWrite"])) {
      problems.push("first load");
      continue;
    }
    // Nor can it return before it has asked for the feature's own config: nothing it can leave through comes first.
    const statements = bodyOf(loader.initializer);
    // The config read is the service call itself, or the screen's own helper that makes it.
    const ownConfig = (statement: ts.Statement) =>
      callsOf(statement).some((name) =>
        page.reads ? name === page.reads : /Service\.getConfig$/.test(name) && name !== "firewallGroupsService.getConfig",
      );
    const asked = statements.findIndex(ownConfig);
    const left = statements.findIndex((statement) => returns(statement));
    if (asked === -1) continue;
    readsConfig = true;
    if (left !== -1 && left < asked) problems.push("first load");
  }
  if (!readsConfig) problems.push("first load");
  if (page.reads) {
    // That helper is the config read: the service call, with nothing it can return through in front.
    const helper = screenDeclarations.find((declaration) => declaration.name.getText() === page.reads)?.initializer;
    const statements = helper ? bodyOf(helper) : [];
    const asked = statements.findIndex((statement) => callsOf(statement).some((name) => /Service\.getConfig$/.test(name)));
    const left = statements.findIndex((statement) => returns(statement));
    if (!helper || mentions(helper, ["hasWrite"]) || asked === -1 || (left !== -1 && left < asked)) problems.push("first load");
  }

  // The first thing it can return is its first-load view: the gate's own spinner, before anything else shows.
  const firstReturn = screen.body.statements.find((statement) => returns(statement));
  const then = firstReturn && ts.isIfStatement(firstReturn) && ts.isBlock(firstReturn.thenStatement) ? firstReturn.thenStatement.statements : undefined;
  const shown = then && then.length === 1 ? returnedBy(then) : undefined;
  if (!screen.body.statements.some((statement) => textOf(statement) === "const [loading, setLoading] = useState(true);")) problems.push("first-load view");
  if (!firstReturn || !ts.isIfStatement(firstReturn) || firstReturn.elseStatement || !shown) problems.push("first-load view");
  else if (!same([textOf(firstReturn.expression), textOf(shown)], page.firstLoad)) problems.push("first-load view");

  // The screen takes its grants as handed: its own props, never a value of the same name made inside it.
  const props = page.groups ? "{ hasWrite, canReadGroups }: { hasWrite: boolean; canReadGroups: boolean }" : "{ hasWrite }: { hasWrite: boolean }";
  if (screen.parameters.length !== 1 || textOf(screen.parameters[0]) !== props) problems.push("screen props");
  const redeclared = (node: ts.Node): boolean =>
    ((ts.isVariableDeclaration(node) || ts.isBindingElement(node) || ts.isParameter(node)) && ["hasWrite", "canReadGroups"].includes(node.name.getText())) ||
    !!ts.forEachChild(node, (child) => redeclared(child) || undefined);
  if (redeclared(screen.body)) problems.push("screen props");
  const assigned = (node: ts.Node): boolean =>
    (ts.isBinaryExpression(node) &&
      node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      node.operatorToken.kind <= ts.SyntaxKind.LastAssignment &&
      ["hasWrite", "canReadGroups"].includes(node.left.getText())) ||
    !!ts.forEachChild(node, (child) => assigned(child) || undefined);
  if (assigned(screen.body)) problems.push("screen props");

  // A screen of another feature that reads firewall groups does so only with the grant for them.
  const unguarded = (node: ts.Node): boolean => {
    if (ts.isCallExpression(node) && node.expression.getText() === "firewallGroupsService.getConfig") {
      for (let child: ts.Node = node, parent = node.parent; parent && parent !== screen; child = parent, parent = parent.parent) {
        if (ts.isConditionalExpression(parent) && textOf(parent.condition) === "canReadGroups" && parent.whenTrue === child) return false;
        if (ts.isBlock(parent)) {
          const before = parent.statements.slice(0, parent.statements.indexOf(child as ts.Statement)).map(textOf);
          if (before.includes("if (!canReadGroups) return;")) return false;
        }
      }
      return true;
    }
    return !!ts.forEachChild(node, (child) => unguarded(child) || undefined);
  };
  if (page.feature !== "FIREWALL_GROUPS" && unguarded(screen.body)) problems.push("groups read");
  if (page.groups && !callsOf(screen.body).includes("firewallGroupsService.getConfig")) problems.push("groups read");
  return problems;
}

describe("a page behind one read permission", () => {
  for (const page of GATED) {
    const text = readFileSync(pathOf(page), "utf8");

    it(`mounts its screen through the read gate, and the screen loads at once behind the gate's spinner: ${page.dir}`, () => {
      assert.deepEqual(gateProblems(text, page), []);
    });

    it(`fails this check, for the reason named, on each change of that shape: ${page.dir}`, () => {
      const parameter = page.groups ? "{ hasWrite, canRead }" : "{ hasWrite }";
      const translator = `const t = useTranslations("${page.catalog}");\n  return (\n    <ReadGate`;
      const mount = `  useEffect(() => {\n    ${page.mount[0]}\n`;
      const mutants: [string, string, string, string][] = [
        ["screen grants", "every user may write", `<${page.screen} hasWrite={hasWrite}`, `<${page.screen} hasWrite`],
        ["gate attributes", "another feature opens the page", `<ReadGate feature={FeatureGroup.${page.feature}}`, "<ReadGate feature={FeatureGroup.DASHBOARD}"],
        ["gate attributes", "no refusal sentence", `deniedText={t("${page.key}")}`, 'deniedText=""'],
        ["translator", "another catalog's sentence", translator, translator.replace(`"${page.catalog}"`, '"common"')],
        ["gate statements", "a statement besides the translator", translator, `const hasWrite = true;\n  ${translator}`],
        ["render parameter", "the read check handed on as the write grant", `{(${parameter}) =>`, `{(${parameter.replace("hasWrite", "canRead: hasWrite")}) =>`],
        ["render parameter", "a grant that is not the gate's", `{(${parameter}) =>`, "{() =>"],
        ["render body", "a render body that is more than the screen", `=> <${page.screen}`, `=> Math.random() < 2 && <${page.screen}`],
        ["return", "a return that is more than the gate", "  return (\n    <ReadGate", "  return Math.random() > 2 ? null : (\n    <ReadGate"],
        ["screen mounted elsewhere", "a second mount", text, `${text}\nfunction Second() {\n  return <${page.screen} hasWrite />;\n}\n`],
        ["own permission read", "its own permission read", text, `${text}\nfunction Own() {\n  return usePermissions().isLoading;\n}\n`],
        ["permission import", "its own permission import", text, `import { usePermissions } from "@/hooks/usePermissions";\n${text}`],
        ["first load", "a first load only for a writer", mount, `  useEffect(() => {\n    if (!hasWrite) return;\n    ${page.mount[0]}\n`],
        ["first load", "no first load", mount, "  useEffect(() => {\n"],
        ["first-load view", "a first-load view of its own", "<PageLoading />", "<div />"],
      ];
      for (const [problem, name, old, mutant] of mutants) {
        assert.equal(text.split(old).length, 2, `${name}: one place to change`);
        const mutated = text.replace(old, mutant);
        assert.deepEqual(parse(mutated).diagnostics, [], `${name}: still valid TSX`);
        assert.ok(gateProblems(mutated, page).includes(problem), `${name}: ${problem}`);
      }
    });

    it(`names a refusal sentence both catalogs have, and no title of its own: ${page.dir}`, () => {
      for (const locale of ["en", "zh-CN"]) {
        const catalog = JSON.parse(readFileSync(`messages/${locale}/${page.catalog}.json`, "utf8"));
        const message = messageAt(catalog, page.key);
        assert.ok(typeof message === "string" && message.trim() !== "", `${locale} ${page.key}`);
        // The title is the gate's; a catalog that kept its own would be a second one.
        assert.doesNotMatch(JSON.stringify(catalog), /"accessDenied(Message)?":/, locale);
      }
    });
  }

  it("is the only user of the gate's views and the only taker of the permission wait, the named files aside", () => {
    const gated = GATED.map(pathOf);
    const failedView = GATED.filter((page) => page.firstLoad[1] === LOADING_OR_FAILED).map(pathOf);
    const users: Record<string, string[]> = { ReadGate: [], PageDenied: [], PageLoadFailed: [], PageLoading: [] };
    const takers: string[] = [];
    for (const path of sourceFiles("src")) {
      if (path === STATES) continue;
      const { source } = parse(readFileSync(path, "utf8"));
      const tags = new Set(jsxElements(source).map(tagOf));
      for (const tag of Object.keys(users)) if (tags.has(tag)) users[tag].push(path);
      // What the file takes from usePermissions: a wait or a failure belongs to the gate.
      const taken = new Set<string>();
      const hooks = new Set(["usePermissions", ...permissionHooks(source)]);
      const walk = (node: ts.Node) => {
        if (ts.isCallExpression(node) && hooks.has(node.expression.getText().split(".").pop() ?? "")) {
          const parent = node.parent;
          if (ts.isVariableDeclaration(parent) && ts.isObjectBindingPattern(parent.name)) {
            for (const element of parent.name.elements) taken.add(element.dotDotDotToken ? "*" : (element.propertyName ?? element.name).getText());
          } else if (ts.isPropertyAccessExpression(parent)) taken.add(parent.name.text);
          else taken.add("*");
        }
        ts.forEachChild(node, walk);
      };
      walk(source);
      if (["isLoading", "error", "*"].some((name) => taken.has(name))) takers.push(path);
    }
    assert.deepEqual(users.ReadGate.sort(), [...gated].sort());
    assert.deepEqual(users.PageDenied, [GATE]);
    assert.deepEqual(users.PageLoadFailed.sort(), [...failedView, GATE].sort());
    assert.deepEqual(users.PageLoading.sort(), [...gated, GATE].sort());
    assert.deepEqual(takers.sort(), [...NOT_MOVED_YET, ...WAITS_FOR_ONE_CONTROL, GATE].sort());
  });
});

describe("the read gate", () => {
  const { source } = parse(readFileSync(GATE, "utf8"));
  const gate = functionsOf(source).find((declaration) => declaration.name?.text === "ReadGate");
  assert.ok(gate?.body);
  const statements = gate.body.statements;

  it("is built from the hook, the decision and the views themselves, with nothing of the same name made beside it", () => {
    assert.deepEqual(importedNames(source), {
      ReactNode: "react",
      AppLayout: "@/components/layout/AppLayout",
      PageDenied: "@/components/layout/PageStates",
      PageLoadFailed: "@/components/layout/PageStates",
      PageLoading: "@/components/layout/PageStates",
      readAccess: "@/hooks/permissions-state",
      usePermissions: "@/hooks/usePermissions",
      FeatureGroup: "@/lib/api/user-management",
    });
    assert.deepEqual(declaredBy(source), ["reloadPage", "ReadGate"]);
    // Its props are its only parameter: nothing passed in can stand in for the hook or the decision.
    assert.deepEqual(gate.parameters.map(textOf), ["{ feature, deniedText, children }: ReadGateProps"]);
    assert.deepEqual([...declaredAnywhere(source)].sort(), ["ReadGate", "access", "canRead", "canWrite", "children", "deniedText", "error", "feature", "granted", "isLoading", "reloadPage"]);
  });

  it("reads the permissions once and decides with readAccess on its own feature", () => {
    assert.deepEqual(statements.slice(0, -1).map(textOf), [
      "const { canRead, canWrite, isLoading, error } = usePermissions();",
      "const access = readAccess(isLoading, canRead(feature), error);",
    ]);
  });

  it("mounts the page only for a grant, and shows one view for each other answer, all inside the layout", () => {
    // No way out before the layout: the declarations above, then the one return.
    const layout = returnedBy(statements);
    assert.ok(layout && ts.isJsxElement(layout) && tagOf(layout) === "AppLayout");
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
      ['access === "granted"', "children({ hasWrite: canWrite(feature), canRead })"],
      ['access === "loading"', "<PageLoading />"],
      ['access === "failed"', "<PageLoadFailed message={error} onRetry={reloadPage} />"],
      ["otherwise", "<PageDenied text={deniedText} />"],
    ]);
  });

  it("asks again by reloading the page, since every part of the layout read the permissions on its own", () => {
    const reload = source.statements
      .filter(ts.isVariableStatement)
      .flatMap((statement) => [...statement.declarationList.declarations])
      .find((declaration) => declaration.name.getText() === "reloadPage");
    assert.ok(reload?.initializer);
    assert.equal(textOf(reload.initializer), "() => window.location.reload()");
  });

  it("shows a spinner, a failure with a retry, and the refusal under the shared title, each from the common catalog", () => {
    const { source: states } = parse(readFileSync(STATES, "utf8"));
    assert.deepEqual(importedNames(states), {
      Lock: "lucide-react",
      RefreshCw: "lucide-react",
      useTranslations: "next-intl",
      Button: "@/components/ui/button",
      FormErrorLine: "@/components/ui/form-error-line",
      LoadingSpinner: "@/components/ui/loading-spinner",
    });
    assert.deepEqual(declaredBy(states), ["CENTERED", "PageLoading", "PageLoadFailed", "PageDenied"]);
    assert.deepEqual(
      functionsOf(states).map((declaration) => declaration.parameters.map(textOf)),
      [[], ["{ message, onRetry }: { message: string | null; onRetry: () => void }"], ["{ text }: { text: string }"]],
    );
    const view = (name: string) => {
      const declaration = functionsOf(states).find((candidate) => candidate.name?.text === name);
      assert.ok(declaration?.body, name);
      // Its translator, then the one view.
      assert.equal(declaration.body.statements.length, 2, name);
      assert.equal(textOf(declaration.body.statements[0]), 'const tc = useTranslations("common");', name);
      const returned = returnedBy(declaration.body.statements);
      assert.ok(returned && isJsx(returned), name);
      const elements = jsxElements(returned);
      const only = (tag: string) => elements.filter((element) => tagOf(element) === tag)[0];
      return { tags: elements.map(tagOf), parts: elements.map((element) => [tagOf(element), attributesOf(element)]), only, shown: elements.flatMap((element) => contentOf(element).filter((item) => typeof item === "string")) };
    };
    // Each view holds exactly these elements: nothing rides along beside a failure or a refusal.
    const loading = view("PageLoading");
    assert.deepEqual(loading.tags, ["div", "LoadingSpinner"]);
    assert.deepEqual(attributesOf(loading.only("LoadingSpinner")), { message: 'tc("loading")', size: '"lg"' });
    assert.deepEqual(loading.shown, []);
    assert.deepEqual(loading.parts, [
      ["div", { className: "CENTERED" }],
      ["LoadingSpinner", { message: 'tc("loading")', size: '"lg"' }],
    ]);
    const failed = view("PageLoadFailed");
    assert.deepEqual(failed.tags, ["div", "div", "FormErrorLine", "Button", "RefreshCw"]);
    assert.deepEqual(attributesOf(failed.only("FormErrorLine")), { message: "message" });
    assert.deepEqual(attributesOf(failed.only("Button")), { onClick: "onRetry" });
    assert.deepEqual(failed.shown, ['tc("retry")']);
    assert.deepEqual(failed.parts, [
      ["div", { className: "CENTERED" }],
      ["div", { className: '"flex flex-col items-center gap-4"' }],
      ["FormErrorLine", { message: "message" }],
      ["Button", { onClick: "onRetry" }],
      ["RefreshCw", { className: '"h-4 w-4 mr-2"' }],
    ]);
    const denied = view("PageDenied");
    assert.deepEqual(denied.tags, ["div", "div", "Lock", "p", "p"]);
    assert.deepEqual(denied.shown, ['tc("accessDenied")', "text"]);
    assert.deepEqual(denied.parts, [
      ["div", { className: "CENTERED" }],
      ["div", { className: '"text-center space-y-4"' }],
      ["Lock", { className: '"h-12 w-12 text-muted-foreground mx-auto"' }],
      ["p", { className: '"text-lg font-medium"' }],
      ["p", { className: '"text-sm text-muted-foreground"' }],
    ]);
    const centered = states.statements
      .filter(ts.isVariableStatement)
      .flatMap((statement) => [...statement.declarationList.declarations])
      .find((declaration) => declaration.name.getText() === "CENTERED");
    assert.equal(centered?.initializer && textOf(centered.initializer), '"flex items-center justify-center h-[calc(100vh-200px)]"');
    for (const locale of ["en", "zh-CN"]) {
      const common = JSON.parse(readFileSync(`messages/${locale}/common.json`, "utf8"));
      for (const key of ["accessDenied", "loading", "retry"]) assert.ok(typeof common[key] === "string" && common[key].trim() !== "", `${locale} ${key}`);
    }
  });
});
