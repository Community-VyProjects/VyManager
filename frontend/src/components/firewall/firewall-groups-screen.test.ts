import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { GROUP_TYPES, PROBLEM_FIELD } from "../../lib/api/firewall-groups-save-ops";

const PAGE = "src/app/firewall/groups/page.tsx";
const MODAL = "src/components/firewall/GroupModal.tsx";
const read = (path: string) => readFileSync(path, "utf8");
/** Text as a regular expression that matches it literally. */
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const page = read(PAGE);
const modal = read(MODAL);

describe("the firewall groups screen", () => {
  it("has one dialog for create and edit", () => {
    for (const gone of ["CreateGroupModal", "EditGroupModal", "DeleteGroupModal"]) {
      assert.equal(existsSync(`src/components/firewall/${gone}.tsx`), false, gone);
    }
    assert.equal(page.match(/<GroupModal\n\s*key=\{modalKey\}/g)?.length, 1);
    // The groups to include come from the page: the dialog reads nothing itself.
    assert.match(page, /config=\{groups\}/);
    assert.doesNotMatch(modal, /getConfig|getCapabilities|useEffect/);
  });

  it("shows every caught failure through caughtMessage, in the shared error line", () => {
    for (const [path, source, count] of [[PAGE, page, 2], [MODAL, modal, 1]] as const) {
      assert.equal(source.match(/\bcatch\b/g)?.length, count, path);
      assert.equal(source.match(/\} catch \(err\) \{\n\s*set\w+\(caughtMessage\(err, /g)?.length, count, path);
      assert.doesNotMatch(source, /\binstanceof\s+Error\b|\bthrownMessage\(|as ApiError|result\.error|console\./, path);
      assert.doesNotMatch(source, /bg-destructive\/10|<(?:p|span|div)\b[^>]*\btext-destructive\b/, path);
      assert.doesNotMatch(source, /type="number"/, path);
    }
    assert.match(page, /<FormErrorLine message=\{reloadError\} \/>/);
    assert.match(modal, /<FormErrorLine message=\{error\} \/>/);
    for (const field of new Set(Object.values(PROBLEM_FIELD))) {
      assert.equal(modal.split(`{fieldError("${field}")}`).length, 2, field);
    }
  });

  it("keeps the dialog open while its save runs and after a refused one, within the screen height", () => {
    assert.match(modal, /if \(!next && saving\) return;/);
    assert.match(modal, /<Dialog open=\{open\} onOpenChange=\{handleOpenChange\}>/);
    assert.match(modal, /<DialogContent className="sm:max-w-2xl max-h-\[85vh\] overflow-y-auto">/);
    assert.match(modal, /<DialogDescription>/);
    assert.match(modal, /<form noValidate onSubmit=\{handleSubmit\}/);
    assert.match(modal, /<fieldset disabled=\{saving\}/);
    assert.match(modal, /setError\(caughtMessage\([^\n]+\n\s*return;\n\s*\} finally \{\n\s*setSaving\(false\);\n\s*\}\n\s*onOpenChange\(false\);\n\s*onSuccess\(\);/);
    assert.match(modal, /<Button type="submit" disabled=\{saving \|\| nothingToSave\}>/);
    assert.match(modal, /const nothingToSave = groupSaveOps\(group, saved\)\.length === 0 && problem === null;/);
  });

  it("checks and saves the text left in the add boxes, and drops it with the type", () => {
    assert.match(modal, /const saved = withDrafts\(draft, drafts\);\n\s*const problem = groupProblem\(group, saved, capabilities, config\);/);
    assert.match(modal, /updateGroup\(group, saved\) : firewallGroupsService\.createGroup\(saved\)/);
    const boxes = modal.match(/<MultiValueInput\n(?:(?!\/>)[\s\S])*\/>/g) ?? [];
    assert.equal(boxes.length, 2);
    for (const box of boxes) {
      assert.match(box, /draft=\{drafts\.members\}\n\s*onDraftChange=\{setPending\}/);
      assert.match(box, /disabled=\{saving\}/);
    }
    assert.match(modal, /<InterfaceMultiSelect\n/);
    assert.doesNotMatch(modal, /<Badge|<input\b|<Textarea/);
    assert.match(modal, /draftOfType\(current, type\)\);\n\s*setDrafts\(NO_DRAFTS\);/);
  });

  it("ties every label to its control", () => {
    const ids = [...modal.matchAll(/\bid=(?:"([\w-]+)"|\{(`[^`]+`)\})/g)].map((m) => m[1] ?? m[2]);
    const labels = [...modal.matchAll(/htmlFor=(?:"([\w-]+)"|\{(`[^`]+`)\})/g)].map((m) => m[1] ?? m[2]);
    assert.ok(labels.length >= 7);
    for (const label of labels) assert.ok(ids.includes(label), label);
    assert.equal(modal.match(/<Label /g)?.length, labels.length);
    assert.match(modal, /aria-label=\{t\("form\.searchGroups"\)\}/);
    assert.match(page, /aria-label=\{t\("page\.searchPlaceholder"\)\}/);
    assert.match(page, /aria-label=\{t\("page\.editGroup", \{ name: group\.name \}\)\}/);
    assert.match(page, /aria-label=\{t\("page\.deleteGroup", \{ name: group\.name \}\)\}/);
    assert.match(page, /opacity-0 group-hover:opacity-100 focus-within:opacity-100/);
  });
});

/** The `[start, end)` of every `{hasWrite && ...}` JSX block. */
function writerBlocks(source: string): [number, number][] {
  return [...source.matchAll(/\{hasWrite && /g)].map(({ index }) => {
    let depth = 0;
    let end = index;
    for (; end < source.length; end += 1) {
      if (source[end] === "{") depth += 1;
      else if (source[end] === "}" && (depth -= 1) === 0) break;
    }
    return [index, end + 1];
  });
}

/** Every write a reader could reach. */
function writeProblems(source: string): string[] {
  const problems: string[] = [];
  if (!source.includes("const hasWrite = canWrite(FeatureGroup.FIREWALL_GROUPS);")) problems.push("hasWrite");
  for (const opener of ["openModal", "openConfirm"]) {
    if (!new RegExp(`const ${opener} = \\([^)]*\\) => \\{\\n\\s*if \\(!hasWrite\\) return;`).test(source)) problems.push(opener);
  }
  const blocks = writerBlocks(source);
  for (const use of source.matchAll(/<(?:GroupModal|PageConfirmDialog)\n|=> open(?:Modal|Confirm)\(/g)) {
    if (!blocks.some(([start, end]) => use.index > start && use.index < end)) problems.push(use[0]);
  }
  return problems;
}

describe("the firewall groups page permissions", () => {
  it("write only for a writer, and fail this check when any one guard is removed", () => {
    assert.deepEqual(writeProblems(page), []);
    const without = (guard: string, replacement: string) =>
      [...page.matchAll(new RegExp(escaped(guard), "g"))].map(
        ({ index }) => page.slice(0, index) + replacement + page.slice(index + guard.length),
      );
    const mutants = [...without("if (!hasWrite) return;", ""), ...without("{hasWrite && ", "{")];
    // Two openers; the create button, the card buttons, the dialog and the confirm.
    assert.equal(mutants.length, 6);
    mutants.forEach((mutant, i) => assert.notDeepEqual(writeProblems(mutant), [], `mutant ${i}`));
  });

  it("read only for a reader, and hold the write buttons while the page re-reads", () => {
    assert.match(page, /if \(permissionsLoading \|\| !hasRead\) return;\n\s*void loadData\(\);/);
    const denied = page.indexOf("if (!hasRead && !permissionsLoading) {");
    assert.ok(denied > 0 && denied < page.indexOf("if (loading || permissionsLoading) {"));
    for (const click of ["openModal(null)", "openModal(group)", "openConfirm(group)", "void reload()"]) {
      assert.match(page, new RegExp(`onClick=\\{\\(\\) => ${escaped(click)}\\}\\s*disabled=\\{refreshing\\}`), click);
    }
  });
});

describe("the firewallGroups catalog", () => {
  const flatten = (value: object, prefix = ""): [string, string][] =>
    Object.entries(value).flatMap(([key, child]) =>
      typeof child === "string" ? [[prefix + key, child] as [string, string]] : flatten(child, `${prefix}${key}.`),
    );
  const catalog = (locale: string, name: string) => flatten(JSON.parse(read(`messages/${locale}/${name}.json`)));

  it("holds the keys the screen reads and no other, in one order", () => {
    const keys = catalog("en", "firewallGroups").map(([key]) => key);
    assert.deepEqual(catalog("zh-CN", "firewallGroups").map(([key]) => key), keys);
    const literal = [...(page + modal).matchAll(/\bt\("([\w.]+)"/g)].map((match) => match[1]);
    const all = GROUP_TYPES.map(({ message }) => message);
    const listed = GROUP_TYPES.filter(({ members }) => members).map(({ message }) => message);
    const templates = [...new Set([...(page + modal).matchAll(/\bt\(`([^`]+)`/g)].map((match) => match[1].replace(/\$\{[^}]+\}/, "*")))];
    assert.deepEqual(templates.sort(), ["errors.*", "form.*Count", "memberLabels.*", "memberPlaceholders.*", "types.*", "typesShort.*"]);
    const read_ = new Set([
      ...literal,
      ...all.flatMap((message) => [`types.${message}`, `typesShort.${message}`]),
      ...listed.flatMap((message) => [`memberLabels.${message}`, `memberPlaceholders.${message}`]),
      ...["selected", "available"].map((id) => `form.${id}Count`),
      ...Object.keys(PROBLEM_FIELD).filter((key) => key !== "alreadyConfigured").map((key) => `errors.${key}`),
    ]);
    assert.deepEqual([...read_].sort(), [...keys].sort());
  });

  it("says nothing twice, and nothing the common catalog says but the Port type label", () => {
    const own = catalog("en", "firewallGroups").map(([key, text]) => [key, text.toLowerCase()]);
    const seen = new Map<string, string>();
    const repeated: string[] = [];
    for (const [key, text] of own) {
      if (seen.has(text)) repeated.push(`${seen.get(text)} = ${key}`);
      seen.set(text, key);
    }
    assert.deepEqual(repeated, []);
    const common = new Set(catalog("en", "common").filter(([key]) => !key.startsWith("shown.")).map(([, text]) => text.toLowerCase()));
    // Read through the `typesShort` template with the other types.
    assert.deepEqual(own.filter(([, text]) => common.has(text)).map(([key]) => key), ["typesShort.portGroup"]);
  });
});
