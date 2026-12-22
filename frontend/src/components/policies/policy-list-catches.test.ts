import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";

// The API client throws plain objects, so a catch that reads `err.message` itself shows the
// client's English on a transport failure; the policy list screens use caughtMessage instead.
// Their error lines are the shared FormErrorLine, not a hand-styled block.
const DIR = "src/components/policies";
const sources = readdirSync(DIR)
  .filter((name) => /^PolicyList\w*\.tsx$|PolicyListModal\.tsx$/.test(name))
  .map((name) => `${DIR}/${name}`);

const lines = (pattern: RegExp) => {
  const found: string[] = [];
  for (const path of sources) {
    const source = readFileSync(path, "utf8");
    for (const match of source.matchAll(pattern)) {
      found.push(`${path}:${source.slice(0, match.index).split("\n").length}`);
    }
  }
  return found;
};

describe("the policy list screens' catches", () => {
  it("finds the screens", () => {
    assert.deepEqual(
      sources.map((path) => path.slice(DIR.length + 1)).sort(),
      [
        "CreatePolicyListModal.tsx",
        "EditPolicyListModal.tsx",
        "PolicyListContent.tsx",
        "PolicyListReorderBanner.tsx",
        "PolicyListRuleFields.tsx",
        "PolicyListRuleModal.tsx",
        "PolicyListRuleRow.tsx",
      ],
    );
  });

  it("do not read the thrown message themselves", () => {
    assert.deepEqual(lines(/\binstanceof\s+Error\b|\bthrownMessage\(|as ApiError\)\.message|\bresult\.error\b/g), []);
  });

  it("show every caught failure through caughtMessage", () => {
    const catches = lines(/\bcatch \(err\) \{/g);
    assert.equal(catches.length, 6);
    assert.equal(lines(/\bcatch \(err\) \{\n\s*set\w+\(caughtMessage\(err, /g).length, catches.length);
    assert.deepEqual(lines(/\bcatch\s*\{|\.catch\(/g), []);
  });

  it("render errors through the shared error line", () => {
    // Red icon buttons carry `hover:text-destructive`; an error text is a tag styled red by itself.
    assert.deepEqual(lines(/bg-destructive\/10|<(?:p|span|div)\b[^>]*\btext-destructive\b/g), []);
  });

  it("keep every dialog open while its save runs and leave numbers as text", () => {
    for (const path of sources.filter((name) => name.endsWith("Modal.tsx"))) {
      const source = readFileSync(path, "utf8");
      assert.match(source, /if \(!next && saving\) return;/, path);
      assert.match(source, /<Dialog open=\{open\} onOpenChange=\{handleOpenChange\}>/, path);
      assert.match(source, /<form noValidate onSubmit=\{handleSubmit\}/, path);
      assert.match(source, /<DialogDescription>/, path);
    }
    assert.deepEqual(lines(/type="number"/g), []);
  });

  it("leave a failed save in its dialog: the catch shows the error and returns before the close", () => {
    for (const path of sources.filter((name) => name.endsWith("Modal.tsx"))) {
      const source = readFileSync(path, "utf8");
      assert.match(
        source,
        /\} catch \(err\) \{\n\s*setError\(caughtMessage\(err, [^\n]+\)\);\n\s*return;\n\s*\} finally \{\n\s*setSaving\(false\);\n\s*\}\n\s*onOpenChange\(false\);\n\s*onSuccess\(/,
        path,
      );
      // The close after a save is the only direct close; Cancel goes through the guarded handler.
      assert.equal(source.match(/\bonOpenChange\(false\)/g)?.length, 1, path);
      assert.equal(source.match(/\bonSuccess\(/g)?.length, 1, path);
    }
  });
});

describe("the policy list dialogs' taken checks", () => {
  const page = readFileSync(`${DIR}/PolicyListContent.tsx`, "utf8");
  const create = readFileSync(`${DIR}/CreatePolicyListModal.tsx`, "utf8");
  const ruleModal = readFileSync(`${DIR}/PolicyListRuleModal.tsx`, "utf8");

  it("checks a new list name against the loaded lists: a create on a taken name would merge into that list", () => {
    assert.match(page, /<CreatePolicyListModal\n[^/]*\n\s*existingNames=\{lists\.map\(\(l\) => l\.name\)\}\n/);
    assert.match(create, /const listProblem = policyListProblem\(listForm, existingNames, capabilities\);/);
    assert.equal(create.match(/policyListProblem\(/g)?.length, 1);
  });

  it("checks a new rule number against the list's loaded rules: a create on a taken number would overwrite that rule", () => {
    assert.match(page, /<PolicyListRuleModal\n[^/]*\n\s*list=\{modal\.list\}\n\s*existing=\{modal\.kind === "editRule" \? modal\.rule : null\}\n/);
    assert.match(ruleModal, /const problem = policyListRuleProblem\(existing \?\? null, form, capabilities, list\.rules\);/);
    assert.equal(ruleModal.match(/policyListRuleProblem\(/g)?.length, 1);
    // A new list has no rules yet.
    assert.match(create, /const ruleProblem = policyListRuleProblem\(null, ruleForm, capabilities, \[\]\);/);
  });
});

describe("the policy list screen's reorder", () => {
  const page = readFileSync(`${DIR}/PolicyListContent.tsx`, "utf8");
  const row = readFileSync(`${DIR}/PolicyListRuleRow.tsx`, "utf8");

  it("moves a rule from the keyboard", () => {
    assert.match(page, /useSensor\(KeyboardSensor, \{ coordinateGetter: sortableKeyboardCoordinates \}\),/);
    assert.match(page, /useSensor\(PointerSensor, /);
  });

  it("announces a move in the user's language", () => {
    // One helper builds the instructions and announcements from the common catalog for every rule table.
    assert.match(
      page,
      /<DndContext\n\s*sensors=\{sensors\}\n\s*collisionDetection=\{closestCenter\}\n\s*onDragEnd=\{handleDragEnd\}\n\s*accessibility=\{ruleDragAccessibility\(tc\)\}\n\s*>/,
    );
    assert.match(page, /import \{ ruleDragAccessibility \} from "@\/lib\/rule-drag-accessibility";/);
    assert.doesNotMatch(page, /Announcements|ruleDrag\./);
    // dnd-kit's own role description is the English word "sortable".
    assert.match(row, /useSortable\(\{\n\s*id: rule\.rule_number,\n\s*disabled: !canWrite \|\| dragDisabled,\n\s*attributes: \{ roleDescription: tc\("ruleDrag\.roleDescription"\) \},\n\s*\}\);/);
  });

  it("keeps the drag text once, in the common catalog of both locales", () => {
    const keys = ["instructions", "start", "over", "overNone", "end", "endNone", "cancel", "roleDescription"];
    for (const locale of ["en", "zh-CN"]) {
      const common = JSON.parse(readFileSync(`messages/${locale}/common.json`, "utf8"));
      assert.deepEqual(Object.keys(common.ruleDrag), keys, locale);
      assert.equal("dnd" in JSON.parse(readFileSync(`messages/${locale}/routeMap.json`, "utf8")), false, locale);
      assert.equal("reorder" in JSON.parse(readFileSync(`messages/${locale}/policyList.json`, "utf8")), true, locale);
    }
    const helper = readFileSync("src/lib/rule-drag-accessibility.ts", "utf8");
    const read = [...helper.matchAll(/\btc\("ruleDrag\.(\w+)"/g)].map((match) => match[1]);
    assert.deepEqual(read, ["instructions", "start", "over", "overNone", "end", "endNone", "cancel"]);
    const routeMap = readFileSync("src/app/policies/route-map/page.tsx", "utf8");
    assert.match(routeMap, /accessibility=\{ruleDragAccessibility\(tc\)\}/);
    assert.doesNotMatch(routeMap, /\bt\("dnd\.|Announcements|ruleDrag\./);
  });

  it("drops the pending order when a rule is dragged back, and counts the rules that move", () => {
    assert.match(
      page,
      /const next = arrayMove\(currentRules, oldIndex, newIndex\);\n\s*\/\/[^\n]*\n\s*if \(reorderMoveCount\(next\.map\(\(r\) => r\.rule_number\)\) === 0\) resetReorder\(\);\n\s*else setReorderedRules\(next\);/,
    );
    assert.equal(page.match(/setReorderedRules\(/g)?.length, 3);
    assert.match(page, /const resetReorder = \(\) => \{\n\s*setReorderedRules\(\[\]\);/);
    assert.match(page, /<PolicyListReorderBanner\n[^/]*count=\{reorderMoveCount\(reorderedRules\.map\(\(r\) => r\.rule_number\)\)\}\n/);
  });

  it("keeps the pending order and shows the device error when the reorder is refused", () => {
    assert.match(
      page,
      /\} catch \(err\) \{\n\s*setReorderError\(caughtMessage\(err, t\("reorder\.failed"\)\)\);\n\s*return;\n\s*\} finally \{\n\s*setSavingReorder\(false\);\n\s*\}\n\s*resetReorder\(\);\n\s*void reload\(\);\n\s*\};/,
    );
    assert.match(page, /<PolicyListReorderBanner\n[^/]*error=\{reorderError\}\n\s*\/>/);
  });

  it("locks every other write and the list switch while an order is pending or saving", () => {
    assert.match(page, /const hasReorder = reorderedRules\.length > 0;/);
    assert.match(page, /const writeDisabled = refreshing \|\| savingReorder;/);
    const disabledOf = (opener: RegExp) => {
      const at = page.search(opener);
      assert.notEqual(at, -1, String(opener));
      // The nearest `disabled` of the control: before its handler or after it, whichever the tag wrote.
      const before = page.slice(0, at).lastIndexOf("disabled={");
      const after = page.indexOf("disabled={", at);
      const nearest = at - before < after - at ? before : after;
      return page.slice(nearest, page.indexOf("}", nearest) + 1);
    };
    assert.equal(disabledOf(/onClick=\{\(\) => handleListSelect\(list\.name\)\}/), "disabled={savingReorder || hasReorder}");
    for (const opener of [
      /onClick=\{\(\) => openModal\("createList"\)\}/,
      /onClick=\{\(\) => openModal\("editList", selectedListData\)\}/,
      /onClick=\{\(\) => openModal\("createRule", selectedListData\)\}/,
      /onClick=\{\(\) => openConfirm\(\{ list: list\.name, rule: null \}\)\}/,
    ]) {
      assert.equal(disabledOf(opener), "disabled={writeDisabled || hasReorder}", String(opener));
    }
    // The row's edit and delete buttons take `disabled`; its drag handle takes `dragDisabled`.
    assert.match(page, /dragDisabled=\{writeDisabled \|\| ruleSearchQuery\.trim\(\) !== ""\}\n\s*disabled=\{writeDisabled \|\| hasReorder\}/);
    assert.equal(row.match(/\n\s*disabled=\{disabled\}\n/g)?.length, 2);
    assert.match(row, /disabled=\{dragDisabled\}/);
  });

  it("shows the add-rules hint only to a writer", () => {
    assert.match(page, /\{\(ruleSearchQuery\.trim\(\) \|\| hasWrite\) && \(\n\s*<p [^>]*>\n\s*\{ruleSearchQuery\.trim\(\) \? t\("adjustSearch"\) : t\("addRulesHint"\)\}/);
  });
});
