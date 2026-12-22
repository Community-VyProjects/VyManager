import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";

// The prefix-list, access-list, route-map and policy route screens: the same habits the policy
// list screens are held to in policy-list-catches.test.ts, over every component and the four pages.
const DIR = "src/components/policies";
/** The local route screen is a legacy slice with its own cleanup. */
const LEFTOVER = ["DeleteLocalRouteModal.tsx", "LocalRouteModal.tsx", "LocalRouteReorderBanner.tsx", "LocalRouteRuleRow.tsx"];
const PAGES = ["prefix-list", "access-list", "route-map", "route"].map((page) => `src/app/policies/${page}/page.tsx`);
const components = readdirSync(DIR).filter((name) => name.endsWith(".tsx") && !name.startsWith("PolicyList") && !name.endsWith("PolicyListModal.tsx"));
const sources = [...components.filter((name) => !LEFTOVER.includes(name)).map((name) => `${DIR}/${name}`), ...PAGES];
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
  it("finds the screens, and names the ones left out", () => {
    assert.deepEqual(components.filter((name) => LEFTOVER.includes(name)).sort(), LEFTOVER);
    assert.deepEqual(
      sources.map((path) => path.slice(path.lastIndexOf("/", path.lastIndexOf("/") - 1) + 1)).sort(),
      [
        "access-list/page.tsx",
        "policies/AccessListReorderBanner.tsx",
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
        "policies/ManagePolicyInterfacesModal.tsx",
        "policies/PolicyInterfacesField.tsx",
        "policies/PrefixListReorderBanner.tsx",
        "policies/PrefixListRuleFields.tsx",
        "policies/PrefixListRuleModal.tsx",
        "policies/PrefixListRuleRow.tsx",
        "policies/RouteMapEvpnSections.tsx",
        "policies/RouteMapReorderBanner.tsx",
        "policies/RouteMapRuleFields.tsx",
        "policies/RouteMapRuleModal.tsx",
        "policies/RouteMapRuleRow.tsx",
        "policies/RouteReorderBanner.tsx",
        "policies/RouteRuleModal.tsx",
        "policies/RouteRuleRow.tsx",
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
    const shown = lines(/\bcatch \((?:err|error)\) \{\n(?:\s*\/\/[^\n]*\n)*\s*(?:set\w+|fail)\((?:\(\w+\) => [^\n]*)?caughtMessage\((?:err|error), /g);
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
    assert.equal(DIALOGS.length, 13);
    for (const path of DIALOGS) {
      const source = read(path);
      assert.match(source, /if \(!next && (?:saving|loading)\) return;/, path);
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
        /\} catch \(err\) \{\n(?:\s*\/\/[^\n]*\n)?\s*setError\(caughtMessage\(err, [^\n]+\)\);\n(?:\s*if \(\w+\) set\w+\("rule"\);\n)?\s*return;\n\s*\} finally \{\n\s*set(?:Saving|Loading)\(false\);\n\s*\}\n\s*onOpenChange\(false\);\n\s*onSuccess\(/,
        path,
      );
    }
  });
});

describe("the policies clients", () => {
  it("throw a refused batch and a refused reorder, post nothing for no ops, and re-read nothing after a save", () => {
    for (const feature of ["prefix-list", "access-list", "route-map", "route"]) {
      const client = read(`src/lib/api/${feature}.ts`);
      assert.match(client, /if \(request\.operations\.length === 0\) return NO_CHANGES;\n\s*return throwIfFailed\(await apiClient\.post<VyOSResponse>\(/, feature);
      assert.match(client, /return throwIfFailed\(\n\s*await apiClient\.post<VyOSResponse>\("\/vyos\/[a-z-]+\/reorder", /, feature);
      assert.equal(client.match(/apiClient\.post</g)?.length, 2, feature);
      assert.doesNotMatch(client, /refresh: "true"|getConfig\(true\)|import [^\n]*\bApiError\b/, feature);
    }
  });
});

describe("the policies pages", () => {
  const rows = ["PrefixListRuleRow", "AccessListRuleRow", "RouteMapRuleRow", "RouteRuleRow"].map((name) => `${DIR}/${name}.tsx`);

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
      assert.match(page, /import \{ reorderMoveCount \} from "@\/lib\/rule-list";/, path);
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

  it("show every later load failure as a line and only write for a writer", () => {
    for (const path of PAGES) {
      const page = read(path);
      assert.match(page, /<FormErrorLine message=\{reloadError\} \/>/, path);
      assert.match(page, /const hasWrite = canWrite\(FeatureGroup\.\w+\);/, path);
      assert.doesNotMatch(page, /Delete\w*Modal/, path);
      assert.equal(page.match(/key=\{modalKey\}/g)?.length, page.match(/<\w+Modal\n/g)?.length, path);
    }
  });
});
