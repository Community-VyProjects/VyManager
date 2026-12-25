import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";

// The prefix-list, access-list, route-map, policy route and local route screens: the same habits the
// policy list screens are held to in policy-list-catches.test.ts, over every component and the five pages.
const DIR = "src/components/policies";
const PAGES = ["prefix-list", "access-list", "route-map", "route", "local-route"].map((page) => `src/app/policies/${page}/page.tsx`);
const components = readdirSync(DIR).filter((name) => name.endsWith(".tsx") && !name.startsWith("PolicyList") && !name.endsWith("PolicyListModal.tsx"));
const sources = [...components.map((name) => `${DIR}/${name}`), ...PAGES];
const read = (path: string) => readFileSync(path, "utf8");

const lines = (pattern: RegExp, paths: string[] = sources) => {
  const found: string[] = [];
  for (const path of paths) {
    const source = read(path);
    for (const match of source.matchAll(pattern)) {
      found.push(`${path}:${source.slice(0, match.index).split("\n").length}`);
    }
  }
  return found;
};

const DIALOGS = sources.filter((path) => /Modal\.tsx$/.test(path));

describe("the policies screens' catches", () => {
  it("finds the screens", () => {
    assert.deepEqual(
      sources.map((path) => path.slice(path.lastIndexOf("/", path.lastIndexOf("/") - 1) + 1)).sort(),
      [
        "access-list/page.tsx",
        "local-route/page.tsx",
        "policies/AccessListRuleFields.tsx",
        "policies/AccessListRuleModal.tsx",
        "policies/AccessListRuleRow.tsx",
        "policies/CreateAccessListModal.tsx",
        "policies/CreatePrefixListModal.tsx",
        "policies/CreateRouteMapModal.tsx",
        "policies/CreateRoutePolicyModal.tsx",
        "policies/EditAccessListModal.tsx",
        "policies/EditPrefixListModal.tsx",
        "policies/EditRouteMapModal.tsx",
        "policies/EditRoutePolicyModal.tsx",
        "policies/LocalRouteModal.tsx",
        "policies/LocalRouteRuleRow.tsx",
        "policies/ManagePolicyInterfacesModal.tsx",
        "policies/PolicyInterfacesField.tsx",
        "policies/PrefixListRuleFields.tsx",
        "policies/PrefixListRuleModal.tsx",
        "policies/PrefixListRuleRow.tsx",
        "policies/RouteMapEvpnSections.tsx",
        "policies/RouteMapRuleFields.tsx",
        "policies/RouteMapRuleModal.tsx",
        "policies/RouteMapRuleRow.tsx",
        "policies/RouteRuleModal.tsx",
        "policies/RouteRuleRow.tsx",
        "policies/RuleReorderBanner.tsx",
        "prefix-list/page.tsx",
        "route-map/page.tsx",
        "route/page.tsx",
      ],
    );
  });

  it("do not read the thrown message themselves", () => {
    assert.deepEqual(lines(/\binstanceof\s+Error\b|\bthrownMessage\(|as ApiError\)\.message|\bresult\.error\b/g), []);
  });

  it("show every caught failure through caughtMessage", () => {
    // The route-map page's picker loads and the rule modal's group load name their own failure.
    const catches = lines(/\bcatch \((?:err|error)\) \{/g);
    const shown = lines(/\bcatch \((?:err|error)\) \{\n(?:\s*\/\/[^\n]*\n)*\s*(?:const reason = |(?:set\w+|fail)\((?:\(\w+\) => [^\n]*)?)caughtMessage\((?:err|error), /g);
    assert.deepEqual(catches.filter((line) => !shown.includes(line)), []);
    assert.ok(catches.length >= 16, String(catches.length));
  });

  it("render errors through the shared error line", () => {
    // Red icon buttons carry `hover:text-destructive`; an error text is a tag styled red by itself.
    assert.deepEqual(lines(/bg-destructive\/10|<(?:p|span|div)\b[^>]*\btext-destructive\b/g), []);
    assert.deepEqual(lines(/<(?:p|span|div)\b[^>]*className=\{(?:cn\(|`)[^}]*\btext-destructive\b/g), []);
  });

  it("leave numbers as text", () => {
    assert.deepEqual(lines(/type="number"/g), []);
  });

  it("keep every dialog open while its save runs", () => {
    assert.equal(DIALOGS.length, 14);
    for (const path of DIALOGS) {
      const source = read(path);
      assert.match(source, /if \(!next && saving\) return;/, path);
      assert.match(source, /<Dialog open=\{open\} onOpenChange=\{handleOpenChange\}>/, path);
      assert.match(source, /<form noValidate onSubmit=\{handleSubmit\}/, path);
      assert.match(source, /<DialogDescription>/, path);
      assert.match(source, /max-h-\[85vh\] overflow-y-auto/, path);
      assert.match(source, /<Button type="submit" /, path);
    }
  });

  it("leave a failed save in its dialog: the catch shows the error and returns before the close", () => {
    for (const path of DIALOGS) {
      const source = read(path);
      assert.match(
        source,
        /\} catch \(err\) \{\n(?:\s*\/\/[^\n]*\n)?\s*(?:setError\(caughtMessage\(err, [^\n]+\)\);|const reason = caughtMessage\(err, [^\n]+\);\n\s*\/\/[^\n]*\n\s*setError\(\w+Created \? `\$\{t\("create\.ruleFailed", \{ name \}\)\}\\n\$\{reason\}` : reason\);)\n(?:\s*if \(\w+\) set\w+\("rule"\);\n)?\s*return;\n\s*\} finally \{\n\s*setSaving\(false\);\n\s*\}\n\s*onOpenChange\(false\);\n\s*onSuccess\(/,
        path,
      );
    }
  });
});

describe("a create whose first rule is refused", () => {
  it("says the list is on the device, above the device's reason, in the dialog that stays open", () => {
    for (const [file, catalog] of [
      ["CreatePrefixListModal", "prefixList"],
      ["CreateAccessListModal", "accessList"],
      ["CreateRouteMapModal", "routeMap"],
    ]) {
      const modal = read(`${DIR}/${file}.tsx`);
      assert.match(modal, /setError\(\w+Created \? `\$\{t\("create\.ruleFailed", \{ name \}\)\}\\n\$\{reason\}` : reason\);/, file);
      for (const locale of ["en", "zh-CN"]) {
        const text: string = JSON.parse(read(`messages/${locale}/${catalog}.json`)).create.ruleFailed;
        assert.ok(text.includes("{name}"), `${locale} ${catalog}`);
      }
    }
  });
});

describe("the policies clients", () => {
  it("throw a refused batch and a refused reorder, post nothing for no ops, and re-read nothing after a save", () => {
    for (const feature of ["prefix-list", "access-list", "route-map", "route", "local-route"]) {
      const client = read(`src/lib/api/${feature}.ts`);
      assert.match(client, /if \(request\.operations\.length === 0\) return NO_CHANGES;\n\s*return throwIfFailed\(await apiClient\.post<VyOSResponse>\(/, feature);
      assert.match(client, /return throwIfFailed\(\n\s*await apiClient\.post<VyOSResponse>\("\/vyos\/[a-z-]+\/reorder", /, feature);
      assert.equal(client.match(/apiClient\.post</g)?.length, 2, feature);
      assert.doesNotMatch(client, /refresh: "true"|getConfig\(true\)|import [^\n]*\bApiError\b/, feature);
    }
  });
});

describe("the policies pages", () => {
  const rows = ["PrefixListRuleRow", "AccessListRuleRow", "RouteMapRuleRow", "RouteRuleRow", "LocalRouteRuleRow"].map((name) => `${DIR}/${name}.tsx`);

  it("move a rule from the keyboard and announce it in the user's language", () => {
    for (const path of PAGES) {
      const page = read(path);
      assert.match(page, /useSensor\(KeyboardSensor, \{ coordinateGetter: sortableKeyboardCoordinates \}\),/, path);
      assert.match(page, /useSensor\(PointerSensor, /, path);
      assert.match(page, /accessibility=\{ruleDragAccessibility\(tc\)\}/, path);
      assert.doesNotMatch(page, /Announcements|ruleDrag\./, path);
    }
    for (const path of rows) {
      const row = read(path);
      assert.match(row, /useSortable\(\{\n\s*id: rule\.rule_number,\n\s*disabled: !canWrite \|\| dragDisabled,\n\s*attributes: \{ roleDescription: tc\("ruleDrag\.roleDescription"\) \},\n\s*\}\);/, path);
      // The handle is a real button with a name; the row actions show on keyboard focus too.
      assert.match(row, /<button\n\s*\{\.\.\.attributes\}\n\s*\{\.\.\.listeners\}\n\s*type="button"\n\s*aria-label=\{\w+\("(?:page\.)?dragRule", \{ number: rule\.rule_number \}\)\}\n\s*disabled=\{dragDisabled\}/, path);
      assert.match(row, /opacity-0 group-hover:opacity-100 group-focus-within:opacity-100/, path);
    }
  });

  it("count the rules a reorder moves, drop it when dragged back, and keep a refused one with its error", () => {
    for (const path of PAGES) {
      const page = read(path);
      assert.match(page, /import \{ [^}]*\breorderMoveCount\b[^}]* \} from "@\/lib\/rule-list";/, path);
      // The order is held with the list it belongs to, and the save targets that list.
      assert.match(page, /const \[reorder, setReorder\] = useState<PendingReorder \| null>\(null\);/, path);
      assert.match(page, /const hasReorder = reorder !== null;/, path);
      assert.match(page, /\.reorderRules\(\n(?:\s*reorder\.type,\n)?\s*(?:reorder\.list,\n\s*)?reorder\.rules\.map\(\(r\) => r\.rule_number\),\n/, path);
      // The local route page has two families and no list to pick.
      if (path.includes("local-route")) assert.match(page, /<TabsTrigger key=\{type\} value=\{type\} disabled=\{hasReorder\}/, path);
      else assert.match(page, /onClick=\{\(\) => handle\w+Select\([\w.]+\)\}\n\s*disabled=\{hasReorder\}/, path);
      assert.doesNotMatch(page, /savingReorder \|\| hasReorder/, path);
      assert.match(page, /if \(reorderMoveCount\(next\.map\(\(r\) => r\.rule_number\)\) === 0\) resetReorder\(\);/, path);
      assert.match(page, /count=\{reorderMoveCount\(/, path);
      assert.match(page, /\} catch \(err\) \{\n\s*setReorderError\(caughtMessage\(err, t\("page\.reorderFailed"\)\)\);\n\s*return;\n\s*\} finally \{/, path);
      assert.match(page, /error=\{reorderError\}/, path);
      assert.match(page, /const writeDisabled = refreshing \|\| savingReorder;/, path);
    }
  });

  it("read the family from the query during render, never copied in an effect", () => {
    for (const path of PAGES) {
      const page = read(path);
      assert.doesNotMatch(page, /useEffect\(\(\) => \{\n\s*set\w+\(/, path);
      if (path.includes("route-map")) continue;
      assert.match(page, /searchParams\.get\("section"\)/, path);
      assert.match(page, /<Suspense>/, path);
    }
  });

  it("show every later load failure as a line", () => {
    for (const path of PAGES) {
      const page = read(path);
      assert.match(page, /<FormErrorLine message=\{reloadError\} \/>/, path);
      assert.doesNotMatch(page, /Delete\w*Modal/, path);
      assert.equal(page.match(/key=\{modalKey\}/g)?.length, page.match(/<\w+Modal\n/g)?.length, path);
    }
  });

  it("share one reorder banner, with its texts once in the common catalog", () => {
    for (const name of ["AccessList", "PrefixList", "RouteMap", "Route", "LocalRoute", "PolicyList"]) {
      assert.equal(existsSync(`${DIR}/${name}ReorderBanner.tsx`), false, name);
    }
    for (const path of [...PAGES, `${DIR}/PolicyListContent.tsx`]) {
      const host = read(path);
      assert.match(host, /import \{ RuleReorderBanner \} from "(?:@\/components\/policies|\.)\/RuleReorderBanner";/, path);
      assert.equal(host.match(/<RuleReorderBanner\n/g)?.length, 1, path);
    }
    const banner = read(`${DIR}/RuleReorderBanner.tsx`);
    assert.deepEqual(
      [...banner.matchAll(/\bt\("([\w.]+)"/g)].map((m) => m[1]),
      ["ruleReorder.title", "ruleReorder.renumbered", "cancel", "ruleReorder.saving", "ruleReorder.save"],
    );
    for (const locale of ["en", "zh-CN"]) {
      const common = JSON.parse(read(`messages/${locale}/common.json`));
      assert.deepEqual(Object.keys(common.ruleReorder), ["title", "renumbered", "save", "saving"], locale);
      assert.ok(common.ruleReorder.renumbered.includes("{count"), locale);
      for (const [catalog, group] of [
        ["accessList", "banner"],
        ["prefixList", "banner"],
        ["routeMap", "reorder"],
        ["routePolicy", "reorderBanner"],
        ["localRoute", "banner"],
      ]) {
        assert.equal(group in JSON.parse(read(`messages/${locale}/${catalog}.json`)), false, `${locale} ${catalog}`);
      }
      assert.deepEqual(Object.keys(JSON.parse(read(`messages/${locale}/policyList.json`)).reorder), ["failed"], locale);
    }
  });
});

// ---------------------------------------------------------------------------
// Writes are for a writer: the openers return early, the dialogs are not mounted and the buttons
// are not rendered for a reader. Each guard is checked by removing it from a copy of the source.
// ---------------------------------------------------------------------------

/** The `[start, end)` of every `{<guard> && ...}` JSX block. */
function guardedBlocks(source: string, guard: string): [number, number][] {
  const blocks: [number, number][] = [];
  for (const match of source.matchAll(new RegExp(`\\{${guard} && `, "g"))) {
    let depth = 0;
    let end = match.index;
    for (; end < source.length; end += 1) {
      if (source[end] === "{") depth += 1;
      else if (source[end] === "}" && (depth -= 1) === 0) break;
    }
    blocks.push([match.index, end + 1]);
  }
  return blocks;
}

const lineOf = (source: string, index: number) => source.slice(0, index).split("\n").length;

/** Every write of a page a reader could reach. */
function pageWriteProblems(page: string): string[] {
  const problems: string[] = [];
  // The write grant is the read gate's own, handed to the screen as its prop.
  const screen = /^function (\w+Screen)\(\{ hasWrite \}: \{ hasWrite: boolean \}\) \{$/m.exec(page)?.[1];
  if (!screen || !page.includes(`{({ hasWrite }) => <${screen} hasWrite={hasWrite} />}`)) problems.push("hasWrite is not the read gate's grant");
  for (const opener of ["openModal", "openConfirm"]) {
    if (!new RegExp(`const ${opener} = \\([^)]*\\) => \\{\\n\\s*if \\(!hasWrite\\) return;`).test(page)) {
      problems.push(`${opener} opens for a reader`);
    }
  }
  if (!/const handleSaveReorder = async \(\) => \{\n\s*if \(!hasWrite \|\| !reorder\) return;/.test(page)) {
    problems.push("handleSaveReorder saves for a reader");
  }
  const blocks = guardedBlocks(page, "hasWrite");
  const guarded = (index: number) => blocks.some(([start, end]) => index > start && index < end);
  for (const mount of page.matchAll(/<(\w+Modal|PageConfirmDialog)\n/g)) {
    if (!guarded(mount.index)) problems.push(`<${mount[1]}> is mounted for a reader (line ${lineOf(page, mount.index)})`);
  }
  // A rule row takes the permission itself and renders its own buttons by it.
  const rows = [...page.matchAll(/<\w+RuleRow\n[\s\S]*?\n\s*\/>/g)].map((row) => ({
    start: row.index,
    end: row.index + row[0].length,
    gated: row[0].includes("canWrite={hasWrite}"),
  }));
  for (const call of page.matchAll(/(?<!const )\b(openModal|openConfirm)\(/g)) {
    const row = rows.find(({ start, end }) => call.index > start && call.index < end);
    if (row ? !row.gated : !guarded(call.index)) {
      problems.push(`${call[1]} has a button a reader sees (line ${lineOf(page, call.index)})`);
    }
  }
  return problems;
}

/** Every button of a rule row a reader would see. */
function rowWriteProblems(row: string): string[] {
  const blocks = guardedBlocks(row, "canWrite");
  const problems: string[] = [];
  if (!/disabled: !canWrite \|\| dragDisabled,/.test(row)) problems.push("a reader can drag the row");
  for (const button of row.matchAll(/<(?:button|Button)\n/g)) {
    if (!blocks.some(([start, end]) => button.index > start && button.index < end)) {
      problems.push(`a button is rendered for a reader (line ${lineOf(row, button.index)})`);
    }
  }
  return problems;
}

/** The source once per occurrence of `guard`, each with that one occurrence replaced. */
function withoutEach(source: string, guard: string, replacement: string): string[] {
  const copies: string[] = [];
  for (let at = source.indexOf(guard); at !== -1; at = source.indexOf(guard, at + 1)) {
    copies.push(source.slice(0, at) + replacement + source.slice(at + guard.length));
  }
  return copies;
}

/**
 * Write buttons: create, delete list, edit list and add rule. Dialogs: list create and edit, the rule
 * modal and the confirm. The route page also manages interfaces; the local route page has no lists,
 * so two create buttons, the rule modal and the confirm.
 */
function counts(path: string): { buttons: number; dialogs: number } {
  if (path.includes("/local-route/")) return { buttons: 2, dialogs: 2 };
  return path.includes("/route/") ? { buttons: 5, dialogs: 5 } : { buttons: 4, dialogs: 4 };
}

describe("the policies pages write only for a writer", () => {
  const ROWS = ["PrefixListRuleRow", "AccessListRuleRow", "RouteMapRuleRow", "RouteRuleRow", "LocalRouteRuleRow"].map((name) => `${DIR}/${name}.tsx`);

  it("guard every opener, every dialog mount and every write button", () => {
    for (const path of PAGES) {
      const page = read(path);
      assert.deepEqual(pageWriteProblems(page), [], path);
      const buttons = guardedBlocks(page, "hasWrite").filter(([start, end]) => /\bopen(?:Modal|Confirm)\(/.test(page.slice(start, end)));
      assert.equal(buttons.length, counts(path).buttons, path);
      assert.equal(page.match(/<(\w+Modal|PageConfirmDialog)\n/g)?.length, counts(path).dialogs, path);
    }
    for (const path of ROWS) {
      const row = read(path);
      assert.deepEqual(rowWriteProblems(row), [], path);
      // The drag handle, Edit and Delete.
      assert.equal(row.match(/<(?:button|Button)\n/g)?.length, 3, path);
    }
  });

  it("fail when any one guard is removed", () => {
    for (const path of PAGES) {
      const page = read(path);
      const mutants = [
        ...withoutEach(page, "if (!hasWrite) return;", ""),
        ...withoutEach(page, "if (!hasWrite || !reorder) return;", "if (!reorder) return;"),
        ...withoutEach(page, "canWrite={hasWrite}", ""),
        // A guard around a write button or a dialog; the hint texts a reader does not get are not writes.
        ...guardedBlocks(page, "hasWrite")
          .filter(([start, end]) => /\bopen(?:Modal|Confirm)\(|<(?:\w+Modal|PageConfirmDialog)\n/.test(page.slice(start, end)))
          .map(([start]) => page.slice(0, start) + page.slice(start).replace("{hasWrite && ", "{")),
      ];
      assert.equal(mutants.length, counts(path).buttons + counts(path).dialogs + 4, path);
      mutants.forEach((mutant, i) => assert.notDeepEqual(pageWriteProblems(mutant), [], `${path} mutant ${i}`));
    }
    for (const path of ROWS) {
      const row = read(path);
      const mutants = [
        ...withoutEach(row, "{canWrite && (", "{("),
        ...withoutEach(row, "disabled: !canWrite || dragDisabled,", "disabled: dragDisabled,"),
      ];
      assert.equal(mutants.length, 3, path);
      mutants.forEach((mutant, i) => assert.notDeepEqual(rowWriteProblems(mutant), [], `${path} mutant ${i}`));
    }
  });
});
