import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";
import ts from "typescript";

// A failed request is shown one way in the whole project: the catch hands what it caught to
// caughtMessage / answeredMessage with a translated fallback. The API client throws plain objects
// whose `message` is often its own English, so nothing reads that `message` or tests for an Error
// itself. A refusal (`success: false`) is thrown by the client method through throwIfFailed, so no
// screen checks `success`. These checks read every source file.

const sources = readdirSync("src", { recursive: true, encoding: "utf8" })
  .map((name) => `src/${name.replaceAll("\\", "/")}`)
  .filter((path) => /\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path))
  .sort();
const read = (path: string) => readFileSync(path, "utf8");

/** What a caught value may be handed to: the shared texts, a yes/no question about it, the console. */
const TAKES_FAILURE = new Set([
  "caughtMessage", "answeredMessage", "isRefused", "isDisconnectError",
  "console.error", "console.warn",
  // user-form.ts: the key of a save refused for its email; table-layout.ts: the layouts of a 409.
  "saveRefusalKey", "conflictPayload", "applyConflict",
  // session-store.ts: answeredMessage with the key to show instead; the status.
  "sessionError", "apiStatus",
  // router-reads.ts: the read was not sent, the session is on another router.
  "routerLeft",
]);

/** Files that use a caught failure in another way: how many places, and why. */
const USES_FAILURE: Record<string, [number, string]> = {
  "src/app/api/internal/create-user/route.ts": [8, "a server route: what it caught is no API answer"],
  "src/components/config/PendingChangesBanner.tsx": [1, "the comparison's failure: the backend's text says no more than the translated one"],
  "src/components/sites/router-access.ts": [3, "kept in the stop, whose text answeredMessage gives"],
  "src/lib/api/client.ts": [3, "makes the ApiError out of what fetch threw"],
  "src/lib/backend-proxy.ts": [4, "a server route: writes the proxy's own error answer"],
  "src/lib/credential-account.ts": [6, "a server helper: tells its own thrown Error from the library's"],
};

/** Files that read `success` of an answer: how many places, and why. */
const READS_SUCCESS: Record<string, [number, string]> = {
  "src/components/config/PendingChangesBanner.tsx": [1, "a refused commit is a report: conflicts, what is left on the router"],
  "src/components/container/ContainersTab.tsx": [6, "shows a command's output, failed or not"],
  "src/components/container/ImagesTab.tsx": [3, "shows a command's output, failed or not"],
  "src/components/dashboard/RouterSetupWizard.tsx": [1, "a refused setup carries a reason code the screen words"],
  "src/components/sites/router-access.ts": [2, "a refused removal or save carries a reason code the screen words"],
  "src/lib/account-rules.ts": [1, "zod's parse result"],
  "src/lib/api-error.ts": [1, "throwIfFailed itself"],
  "src/lib/api/client.ts": [1, "records a refusal for the bug report"],
};

function parse(path: string, text = read(path)): ts.SourceFile {
  return ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, path.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
}

function walk(node: ts.Node, visit: (node: ts.Node) => void): void {
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
}

const lineOf = (node: ts.Node) => node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line + 1;

/** The expression past parentheses and casts around it: `(err as ApiError)` for `err`. */
function outermost(node: ts.Node): ts.Node {
  let at = node;
  while (
    ts.isParenthesizedExpression(at.parent) || ts.isAsExpression(at.parent) ||
    ts.isSatisfiesExpression(at.parent) || ts.isNonNullExpression(at.parent)
  ) at = at.parent;
  return at;
}

const isFunction = (node: ts.Node | undefined): node is ts.ArrowFunction | ts.FunctionExpression =>
  node !== undefined && (ts.isArrowFunction(node) || ts.isFunctionExpression(node));

/** Every catch clause, `.catch(cb)` and second callback of `.then`: the caught value's name and the code that has it. */
function catches(file: ts.SourceFile): { name: ts.BindingName | null; body: ts.Node; handler?: ts.Node }[] {
  const found: { name: ts.BindingName | null; body: ts.Node; handler?: ts.Node }[] = [];
  walk(file, (node) => {
    if (ts.isCatchClause(node)) found.push({ name: node.variableDeclaration?.name ?? null, body: node.block });
    if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return;
    const method = node.expression.name.text;
    const handler = method === "catch" ? node.arguments[0] : method === "then" ? node.arguments[1] : undefined;
    if (!handler) return;
    if (isFunction(handler)) found.push({ name: handler.parameters[0]?.name ?? null, body: handler.body });
    else found.push({ name: null, body: handler, handler });
  });
  return found;
}

/** The lines that use a caught value for anything but the helpers, its status, or throwing it on. */
function handUsed(file: ts.SourceFile): number[] {
  const lines: number[] = [];
  for (const { name, body, handler } of catches(file)) {
    // A handler by name hides what it does with the failure; a destructured one reads it.
    if (handler || (name && !ts.isIdentifier(name))) lines.push(lineOf(handler ?? name!));
    if (!name) {
      // Nothing is bound, so what the backend said is dropped from the text shown.
      walk(body, (node) => {
        if (ts.isCallExpression(node) && /^(set\w*Error|showError|fail|toast\.error)$/.test(node.expression.getText())) lines.push(lineOf(node));
      });
      continue;
    }
    if (!ts.isIdentifier(name)) continue;
    walk(body, (node) => {
      if (!ts.isIdentifier(node) || node.text !== name.text) return;
      if (ts.isPropertyAccessExpression(node.parent) && node.parent.name === node) return; // another object's
      const at = outermost(node);
      const { parent } = at;
      if (ts.isThrowStatement(parent)) return;
      if (ts.isPropertyAccessExpression(parent) && parent.expression === at && parent.name.text === "status") return;
      if (ts.isCallExpression(parent) && parent.expression !== at && TAKES_FAILURE.has(parent.expression.getText())) return;
      lines.push(lineOf(node));
    });
  }
  return lines;
}

/** The lines that throw or reject with something that is neither an Error nor what was caught. */
function throwsObject(file: ts.SourceFile): number[] {
  const caughtNames = new Set(catches(file).flatMap(({ name }) => (name && ts.isIdentifier(name) ? [name.text] : [])));
  const lines: number[] = [];
  const bare = (node: ts.Expression): ts.Expression =>
    ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node) ? bare(node.expression) : node;
  walk(file, (node) => {
    if (ts.isThrowStatement(node)) {
      const thrown = bare(node.expression);
      const made = ts.isNewExpression(thrown) || ts.isCallExpression(thrown);
      if (!made && !(ts.isIdentifier(thrown) && caughtNames.has(thrown.text))) lines.push(lineOf(node));
    }
    if (ts.isCallExpression(node) && node.expression.getText() === "Promise.reject" && node.arguments[0]) {
      if (ts.isObjectLiteralExpression(bare(node.arguments[0]))) lines.push(lineOf(node));
    }
  });
  return lines;
}

/** The lines that read a `success`: `x.success`, `x["success"]`, `const { success } = x`. `toast.success(...)` is a call. */
function readsSuccess(file: ts.SourceFile): number[] {
  const lines: number[] = [];
  walk(file, (node) => {
    const called = node.parent && ts.isCallExpression(node.parent) && node.parent.expression === node;
    if (ts.isPropertyAccessExpression(node) && node.name.text === "success" && !called) lines.push(lineOf(node));
    if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression) && node.argumentExpression.text === "success") {
      lines.push(lineOf(node));
    }
    // A component's own `success` prop is destructured in its parameters, not from an answer.
    if (ts.isBindingElement(node) && (node.propertyName ?? node.name).getText() === "success" && ts.isVariableDeclaration(node.parent.parent)) {
      lines.push(lineOf(node));
    }
  });
  return lines;
}

/** Every place outside the table, and every listed file whose count is not the listed one. */
function outside(exempt: Record<string, [number, string]>, scan: (file: ts.SourceFile) => number[]): string[] {
  return sources.flatMap((path) => {
    const lines = scan(parse(path));
    if (!Object.hasOwn(exempt, path)) return lines.map((line) => `${path}:${line}`);
    return lines.length === exempt[path][0] ? [] : [`${path}: ${lines.length} places, listed with ${exempt[path][0]}`];
  });
}

describe("a failed request on every screen", () => {
  it("is read through caughtMessage or answeredMessage", () => {
    assert.ok(sources.length > 500);
    assert.deepEqual(outside(USES_FAILURE, handUsed), []);
  });

  it("is thrown as an Error or by the client, never as an object made on the spot", () => {
    assert.deepEqual(outside({ "src/lib/api/client.ts": [3, "makes the ApiError"] }, throwsObject), []);
  });

  it("is no `success` a screen checks", () => {
    assert.deepEqual(outside(READS_SUCCESS, readsSuccess), []);
  });

  it("lists only files that exist", () => {
    for (const path of [...Object.keys(USES_FAILURE), ...Object.keys(READS_SUCCESS)]) assert.ok(sources.includes(path), path);
  });
});

describe("the scans", () => {
  const count = (scan: (file: ts.SourceFile) => number[], text: string) => scan(parse("probe.ts", text)).length;

  it("find every way a caught text is read by hand", () => {
    for (const use of [
      "setError(err instanceof Error ? 'a' : x)",
      "setError((err as ApiError).message || x)",
      "setError(err['message'])",
      "setError(String(err))",
      "setError(`${err}`)",
      "setError('' + err)",
      "setError(JSON.stringify(err))",
      "const failure = err as ApiError; setError(failure.message)",
      "const { message } = err as ApiError; setError(message)",
      "setError(textOf(err))",
    ]) {
      assert.notEqual(count(handUsed, `try { a(); } catch (err) { ${use}; }`), 0, use);
      assert.notEqual(count(handUsed, `a().catch((err) => { ${use}; });`), 0, use);
      assert.notEqual(count(handUsed, `a().then(b, (err: unknown) => { ${use}; });`), 0, use);
    }
    assert.equal(count(handUsed, "try { a(); } catch ({ message }) { setError(message); }"), 1);
    assert.equal(count(handUsed, "a().catch(showFailure);"), 1);
    assert.equal(count(handUsed, "try { a(); } catch { setLoadError(t('x')); }"), 1);
    assert.equal(count(handUsed, "a().catch(() => toast.error(t('x')));"), 1);
    assert.equal(count(handUsed, "a().catch(() => null);"), 0);
  });

  it("leave the helpers, a status, a rethrow and another object's message", () => {
    for (const use of [
      "setError(caughtMessage(err, x))", "if ((err as ApiError).status === 404) b()", "if (!isRefused(err)) b()",
      "throw err", "console.error('x', err)", "setError(entry.message)", "setError(entry.err)",
    ]) {
      assert.equal(count(handUsed, `try { a(); } catch (err) { ${use}; }`), 0, use);
    }
  });

  it("find an object thrown in place of an Error", () => {
    for (const text of [
      "throw { message: 'x' };", "throw { message: 'x' } as ApiError;", "throw { message: 'x' } satisfies ApiError;",
      "const rejection: ApiError = { message: 'x' }; throw rejection;", "Promise.reject({ message: 'x' });", "throw 'x';",
    ]) assert.equal(count(throwsObject, text), 1, text);
    for (const text of ["throw new Error('x');", "throw rejectedCommit(r);", "try { a(); } catch (err) { throw err; }"]) {
      assert.equal(count(throwsObject, text), 0, text);
    }
  });

  it("find a refusal checked by hand", () => {
    for (const text of ["if (!r.success) b();", "if (r['success']) b();", "const { success, error } = await a();", "const { success: ok } = r;"]) {
      assert.equal(count(readsSuccess, text), 1, text);
    }
    for (const text of ["toast.success('x');", "function A({ success }: Props) {}"]) assert.equal(count(readsSuccess, text), 0, text);
  });
});

describe("the shared pickers", () => {
  it("show a failed load of their own list as an error, with the backend's text or the translated one", () => {
    for (const [path, key, kind] of [
      ["src/components/ui/interface-select.tsx", "interfaceSelect", "interfaces"],
      ["src/components/ui/vrf-select.tsx", "vrfSelect", "vrfs"],
    ]) {
      const source = read(path);
      assert.match(source, /const \{ lists, loading, error: loadError \} = usePickLists\(PICKS, !provided\);/, path);
      assert.match(source, /const loadFailed = !provided && loadError !== null;/, path);
      assert.match(source, new RegExp(`\\? t\\("${key}\\.loading"\\)\\n\\s*: loadFailed\\n\\s*\\? pickListText\\("${kind}"\\)`), path);
      assert.match(source, /\{loadFailed && \(\n\s*<div [^>]*>\{loadError\}<\/div>/, path);
      assert.match(source, /&& !loadFailed \? \(/, path);
    }
  });

  /** Who takes the interface list besides the picker, and why the picker's own load does not do. */
  const OWN_LIST: Record<string, string> = {
    "src/components/interfaces/BondingModal.tsx": "the member checks are drawn from it",
    "src/components/interfaces/BridgeModal.tsx": "the member rows are drawn from it",
    "src/components/interfaces/LoopbackModal.tsx": "three pickers share one read",
    "src/components/isis/IsisContent.tsx": "the cards and the dialogs share one read",
    "src/components/mpls/MplsContent.tsx": "three dialogs share one read",
    "src/components/service/suricata/SuricataContent.tsx": "two dialogs share one read",
    "src/components/ui/interface-select.tsx": "the picker itself",
  };

  it("load the interface list themselves in every form with one picker", () => {
    const takers = sources.filter((path) => /PICKS = \[[^\]]*"interfaces"|PickLists\(\["interfaces"/.test(read(path)));
    assert.deepEqual(takers, Object.keys(OWN_LIST).sort());
  });

  it("leave out what is configured already", () => {
    assert.match(read("src/components/openfabric/OpenfabricFormFields.tsx"), /filter=\{\(iface\) => !usedInterfaces\.includes\(iface\.name\)\}/);
    for (const name of ["OpenfabricDomainModal", "OpenfabricInterfaceModal"]) {
      const source = read(`src/components/openfabric/${name}.tsx`);
      assert.match(source, /const usedInterfaces = config\.domains\.flatMap\(\(d\) => d\.interfaces\.map\(\(i\) => i\.name\)\);/, name);
      assert.match(source, /usedInterfaces=\{usedInterfaces\}/, name);
    }
    for (const path of ["ospf/OspfInterfaceModal", "ospfv3/Ospfv3InterfaceModal"]) {
      assert.match(
        read(`src/components/${path}.tsx`),
        /filter=\{\(iface\) =>\n\s*isEditMode \|\|\n\s*\(!configuredInterfaces\.includes\(iface\.name\) &&\n\s*\(memberInterfaces === undefined \|\| memberInterfaces\.includes\(iface\.name\)\)\)\n\s*\}/,
        path,
      );
    }
    assert.match(
      read("src/components/nhrp/NhrpTunnelModal.tsx"),
      /onValueChange=\{\(v\) => update\("name", v\)\}\n\s*filter=\{\(iface\) => \/\^tun\\d\+\$\/\.test\(iface\.name\) && !configuredTunnels\.includes\(iface\.name\)\}/,
    );
  });
});

describe("what a failure does on a screen", () => {
  it("stops a deploy at the step that failed, with its reason on the task", () => {
    const wizard = read("src/components/container/GenericAppWizard.tsx");
    assert.match(wizard, /await call\(\);\n\s*return true;\n\s*\} catch \(err: unknown\) \{\n\s*fail\(idx, caughtMessage\(err, failed\)\);\n\s*setDeployError\(summary\);\n\s*return false;/);
    for (const step of ["dirs", "touch", "pull"]) assert.match(wizard, new RegExp(`if \\(!\\(await attempt\\(${step}, [^\\n]+\\)\\)\\) return;`), step);
    // The pull answers its refusal, for the output dialog of the other screens.
    assert.match(wizard, /const pull = async \(\) => throwIfFailed\(await containerService\.pullImage\(app\.dockerImage\)\);/);
  });

  it("stops a container save whose directories could not be made", () => {
    assert.match(
      read("src/components/container/ContainerModal.tsx"),
      /await answeredRun\(\(\) => containerService\.createContainerDirs\(\[\.\.\.dirs\]\), t\("modal\.createDirsFailed"\)\)\(\);\n\s*await onSubmit\(saved\);/,
    );
  });

  it("keeps an unread container file from being edited or saved over", () => {
    const files = read("src/components/container/ContainerFilesModal.tsx");
    assert.match(files, /setLoaded\(false\);\n\s*setLoading\(true\);/);
    assert.match(files, /setContent\(result\.content \?\? ""\);\n\s*setLoaded\(true\);/);
    assert.match(files, /\) : loaded && \(\n\s*<textarea/);
    assert.match(files, /onClick=\{save\} disabled=\{saving \|\| !loaded\}/);
  });

  it("keeps an unread dashboard layout from being edited, and a failed save unsaved", () => {
    const page = read("src/app/page.tsx");
    assert.match(page, /setLayoutError\(\{ failed: "load", text: answeredMessage\(err, ""\) \}\);\n\s*\}\n\s*\}, \[\]\);/);
    // Unsaved is any list of cards other than the one last read or saved: a failed save or read leaves it so,
    // and so does a card changed while the save ran, since only what was sent counts as saved.
    assert.match(page, /const hasUnsavedChanges = layoutLoaded && heldCards !== savedCards;/);
    // The layout is one router's: it counts as read only for the active one, and until then no card of another is shown.
    // The layout is one user's of one router: it counts as read only for the pair the page is on, and until then no card of another is shown.
    assert.match(page, /const layoutOf = !isChecking && instanceId \? JSON\.stringify\(\[userId \?\? "", instanceId\]\) : null;/);
    assert.match(page, /const layoutLoaded = layoutOf !== null && layoutFor === layoutOf;\n\s*const cards = layoutLoaded \? heldCards : NO_CARDS;/);
    assert.match(page, /const instanceId = activeSession\?\.instance_id \?\? null;/);
    assert.match(page, /setLayoutFor\(of\);\n\s*setLayoutError\(null\);/);
    assert.equal(page.match(/setLayoutFor\(/g)?.length, 1);
    // It is read for that pair once this page's session check is through, again when the pair changes or (while unread) the
    // session is made anew, never over a layout already held for it, and by nothing else that re-runs (the login hook's new objects).
    assert.match(
      page,
      /useEffect\(\(\) => \{\n\s*if \(layoutOf !== null && layoutFor !== layoutOf\) void loadDashboard\(layoutOf\);\n\s*\}, \[layoutOf, layoutFor, sessionSince, loadDashboard\]\);/,
    );
    assert.match(page, /const sessionSince = activeSession\?\.connected_at \?\? "";/);
    assert.match(page, /useEffect\(\(\) => \{\n\s*layoutWanted\.current = layoutOf;\n\s*\}, \[layoutOf\]\);/);
    assert.match(page, /\}, \[router, userId, isPending, loadSession\]\);/);
    assert.match(page, /const userId = session\?\.user\?\.id;/);
    assert.equal(page.match(/\bsession\?\./g)?.length, 1);
    assert.doesNotMatch(page, /\}, \[[^\]]*\bsession\b[^\]]*\]\);/);
    assert.equal(page.match(/loadDashboard\(/g)?.length, 2);
    // Only the newest read answers, a failure included; and a save answers for the layout it was sent from.
    assert.match(
      page,
      /layoutRead\.current \+= 1;\n\s*const mine = layoutRead\.current;\n\s*const stillWanted = \(\) => mine === layoutRead\.current && of === layoutWanted\.current;/,
    );
    assert.equal(page.match(/if \(!stillWanted\(\)\) return;/g)?.length, 2);
    assert.match(
      page,
      /const of = layoutOf;\n\s*const read = layoutRead\.current;\n\s*const sent = \(\) => of === layoutWanted\.current && read === layoutRead\.current;/,
    );
    assert.match(page, /if \(sent\(\)\) setLayoutError\(\{ failed: "save", text: answeredMessage\(err, ""\) \}\);/);
    // A drag is of a card on screen: when the cards are replaced under it, nothing is drawn for the one that is gone.
    assert.match(page, /const draggedCard = activeId \? cards\.find\(\(card\) => card\.id === activeId\) : undefined;/);
    assert.match(page, /\{draggedCard \? \([\s\S]*?\{renderCard\(draggedCard\)\}/);
    assert.doesNotMatch(page, /\)!\)/);
    assert.doesNotMatch(page, /setHasUnsavedChanges/);
    assert.match(page, /const read = compactLayout\(normalized\);\n\s*setCards\(read\);\n\s*setSavedCards\(read\);/);
    assert.match(page, /setCards\(NO_CARDS\);\n\s*setSavedCards\(NO_CARDS\);/);
    assert.match(page, /useState<DashboardCard\[\]>\(NO_CARDS\);[\s\S]*?useState<DashboardCard\[\]>\(NO_CARDS\);/);
    assert.match(page, /const layout: DashboardLayout = \{ cards \};\n\s*await dashboardService\.saveLayout\(layout\);\n\s*if \(sent\(\)\) setSavedCards\(layout\.cards\);\n\s*\} catch/);
    assert.equal(page.match(/setSavedCards\(/g)?.length, 3);
    assert.match(page, /onClick=\{toggleEdit\}\n\s*disabled=\{!layoutLoaded\}/);
    // A failed read offers to ask again, which reads the saved layout as Cancel does, one read at a time; a failed save is the line alone.
    // An outage fails the permission read too, so the same retry asks for it again.
    assert.match(page, /const handleCancel = async \(\) => \{\s*setLayoutReading\(true\);\s*\/\/[^\n]*\n\s*if \(permissionsError\) void retryPermissions\(\);\s*if \(layoutOf\) await loadDashboard\(layoutOf\);\s*setLayoutReading\(false\);\s*\};/);
    // Cancel, Save and the retry all wait for that read, and for a save.
    assert.match(page, /onClick=\{handleCancel\} disabled=\{saving \|\| layoutReading\}/);
    assert.match(page, /onClick=\{handleSave\} disabled=\{saving \|\| layoutReading\}/);
    assert.match(page, /layoutError\.failed === "load" \? \(\s*<LoadFailedLine message=\{layoutError\.text \|\| t\("page\.loadFailed"\)\} onRetry=\{\(\) => void handleCancel\(\)\} busy=\{layoutReading\} disabled=\{saving\} \/>\s*\) : \(\s*<FormErrorLine message=\{layoutError\.text \|\| tc\("saveFailed"\)\} \/>/);
  });

  it("is said in the config banner's line and in its toast", () => {
    const banner = read("src/components/config/UnsavedChangesBanner.tsx");
    for (const change of ["confirm", "save", "discard"]) {
      assert.match(
        banner,
        new RegExp(`const msg = caughtMessage\\(err, t\\("banner\\.${change}Failed"\\)\\);\\n\\s*setError\\(msg\\);\\n\\s*toast\\.error\\(t\\("banner\\.${change}FailedTitle"\\), msg\\);`),
        change,
      );
    }
  });

  it("does not call a pending commit undone when its answer was lost", () => {
    assert.match(read("src/components/config/PendingChangesBanner.tsx"), /setError\(caughtMessage\(err, t\("commitUnanswered"\)\)\);/);
  });

  it("falls back to a translated text where the backend gave none", () => {
    assert.match(read("src/hooks/useSiteUpdates.ts"), /setError\(answeredMessage\(e, ""\) \|\| \{ key: "checkFailed" \}\);/);
    assert.match(read("src/components/openvpn/ClientExportModal.tsx"), /if \(!res\.config\) throw rejectedCommit\(res\);/);
  });

  it("does not call a sign-in code wrong when only the request failed", () => {
    for (const name of ["TwoFactorEnrollForm", "TwoFactorSettings"]) {
      assert.doesNotMatch(read(`src/components/auth/${name}.tsx`), /answeredMessage\(err, t\("enroll\.invalidCode"\)\)/, name);
    }
  });

  it("ends a refused single sign-on start, which is answered and not thrown", () => {
    assert.match(read("src/app/login/page.tsx"), /if \(refused\) \{\n\s*showError\(t\("errors\.oauthFailed"\)\);\n\s*setOauthLoading\(null\);\n\s*\}/);
  });

  it("keeps a DHCPv6 change its save check blocks from being sent", () => {
    assert.match(read("src/components/service/dhcpv6-server/DHCPv6ServerContent.tsx"), /if \(problem\) throw new Error\(problemText\(problem\)\);/);
  });
});
