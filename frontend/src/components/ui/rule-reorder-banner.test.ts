import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { messageCatalog } from "@/lib/test-messages";
import { sourceCode } from "@/lib/test-source";

// Every screen that lets the user drag rows shows an unsaved rule order through the one
// RuleReorderBanner. The scan takes every screen with a drag context: it either renders the shared
// banner or is listed below with what it sorts instead, so a new rule list cannot bring its own bar.
// Not followed: a drag context reached through a wrapper component under another name, and a rule
// order changed without dragging.
const SRC = new URL("../../", import.meta.url);
const SHARED = "components/ui/rule-reorder-banner.tsx";
const files = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .map((path) => path.replaceAll("\\", "/"))
  .filter((path) => path.endsWith(".tsx"));
const read = (path: string) => readFileSync(new URL(path, SRC), "utf8");

const COLUMNS = "components/column-toggle/ColumnToggleButton.tsx";
/** Drag contexts that sort something other than rules, saved as it is dropped. */
const NOT_RULES: Record<string, string> = {
  "app/page.tsx": "the dashboard's cards",
  [COLUMNS]: "a table's columns",
};

/**
 * How each screen drops an order that renumbers no rule, so the banner never reads "0 rules":
 * the statement at the end of its drag handler, or the condition its banner is shown on.
 */
const DROPS_NOTHING_TO_SAVE: Record<string, RegExp> = {
  "app/firewall/bridge/page.tsx": /setReorderedRules\(moved\.every\(\(rule, index\) => rule === loadedRules\[index\]\) \? null : moved\);/,
  "app/firewall/policies/page.tsx": /setReordered\(reorderMoves\(order\)\.some\(\(move\) => move\.old_number !== move\.new_number\) \? order : null\);/,
  "app/firewall/zones/page.tsx": /\{isReordering && renumbered > 0 && \(\n\s*<RuleReorderBanner\n/,
  "app/network/nat/page.tsx": /const unchanged = reorderMoveCount\(moved\.map\(\(rule\) => rule\.rule_number\)\) === 0;\n\s*setReorder\(unchanged \? null : \{ type: listType, rules: moved \}\);/,
  "app/policies/access-list/page.tsx": /if \(reorderMoveCount\(next\.map\(\(r\) => r\.rule_number\)\) === 0\) resetReorder\(\);/,
  "app/policies/local-route/page.tsx": /if \(reorderMoveCount\(next\.map\(\(r\) => r\.rule_number\)\) === 0\) resetReorder\(\);/,
  "app/policies/prefix-list/page.tsx": /if \(reorderMoveCount\(next\.map\(\(r\) => r\.rule_number\)\) === 0\) resetReorder\(\);/,
  "app/policies/route-map/page.tsx": /if \(reorderMoveCount\(next\.map\(\(r\) => r\.rule_number\)\) === 0\) resetReorder\(\);/,
  "app/policies/route/page.tsx": /if \(reorderMoveCount\(next\.map\(\(r\) => r\.rule_number\)\) === 0\) resetReorder\(\);/,
  "components/policies/PolicyListContent.tsx": /if \(reorderMoveCount\(next\.map\(\(r\) => r\.rule_number\)\) === 0\) resetReorder\(\);/,
  "components/system/settings/ConntrackPanel.tsx": /if \(renumberedCount\(moved\) === 0\) \{\n\s*clearReorder\(\);\n\s*return;/,
};

/** The count each screen hands the banner: what its save renumbers. */
const COUNT: Record<string, RegExp> = {
  "app/firewall/bridge/page.tsx": /const renumbered = reorderedRules\n\s*\? reorderedRules\.filter\(\(rule, index\) => rule\.rule_number !== reorderedNumber\(index\)\)\.length\n\s*: 0;[^]*<RuleReorderBanner\n\s*count=\{renumbered\}\n/,
  "app/firewall/policies/page.tsx": /const renumbered = moves\.filter\(\(entry\) => entry\.old_number !== entry\.new_number\)\.length;[^]*<RuleReorderBanner\n\s*count=\{renumbered\}\n/,
  "app/firewall/zones/page.tsx": /const renumbered = reorderedMoves\.filter\(\(move\) => move\.old_number !== move\.new_number\)\.length;[^]*<RuleReorderBanner\n\s*count=\{renumbered\}\n/,
  "app/network/nat/page.tsx": /\bcount=\{reorderMoveCount\(pendingOrder\.map\(\(rule\) => rule\.rule_number\)\)\}\n/,
  "app/policies/access-list/page.tsx": /\bcount=\{reorderMoveCount\(reorder\.rules\.map\(\(r\) => r\.rule_number\)\)\}\n/,
  "app/policies/local-route/page.tsx": /\bcount=\{reorderMoveCount\(reorder\.rules\.map\(\(r\) => r\.rule_number\)\)\}\n/,
  "app/policies/prefix-list/page.tsx": /\bcount=\{reorderMoveCount\(reorder\.rules\.map\(\(r\) => r\.rule_number\)\)\}\n/,
  "app/policies/route-map/page.tsx": /\bcount=\{reorderMoveCount\(reorder\.rules\.map\(\(r\) => r\.rule_number\)\)\}\n/,
  "app/policies/route/page.tsx": /\bcount=\{reorderMoveCount\(reorder\.rules\.map\(\(r\) => r\.rule_number\)\)\}\n/,
  "components/policies/PolicyListContent.tsx": /\bcount=\{reorderMoveCount\(reorderedRules\.map\(\(r\) => r\.rule_number\)\)\}\n/,
  // Each family's numbers are handed out again in the new order, as the backend does.
  "components/system/settings/ConntrackPanel.tsx": /familiesOf\(rules\)\.reduce\(\(count, family\) => count \+ reorderMoveCount\(orderOf\(rules, family\)\), 0\);[^]*<RuleReorderBanner\n\s*count=\{renumberedCount\(reordered\)\}\n/,
};

const dragScreens = files.filter((path) => /<DndContext\b/.test(read(path)));
const hosts = dragScreens.filter((path) => !(path in NOT_RULES)).sort();

/** The banner tag of a host, as `prop -> expression`. */
const bannerProps = (path: string) => {
  const tag = read(path).match(/<RuleReorderBanner\n([^]*?)\n\s*\/>/);
  assert.ok(tag, path);
  return Object.fromEntries([...tag[1].matchAll(/^\s*(\w+)=\{(.*)\}$/gm)].map((m) => [m[1], m[2]]));
};

describe("the rule reorder banner", () => {
  it("finds the screens that hold an unsaved rule order", () => {
    assert.deepEqual(hosts, Object.keys(COUNT).sort());
    assert.deepEqual(hosts, Object.keys(DROPS_NOTHING_TO_SAVE).sort());
    for (const [path, sorts] of Object.entries(NOT_RULES)) {
      // An exempt screen still drags, and saves no rule order.
      assert.ok(dragScreens.includes(path), path);
      assert.doesNotMatch(read(path), /\.reorder\w*\(|RuleReorderBanner|rule_number/, `${path}: ${sorts}`);
    }
  });

  it("is the only reorder banner, shown once by every such screen", () => {
    assert.deepEqual(files.filter((path) => /reorder-?banner/i.test(path)), [SHARED]);
    for (const path of hosts) {
      const host = read(path);
      assert.match(host, /import \{ RuleReorderBanner \} from "@\/components\/ui\/rule-reorder-banner";/, path);
      assert.equal(host.match(/<RuleReorderBanner\b/g)?.length, 1, path);
    }
    // Nothing else draws the banner or reads its texts.
    for (const path of files) {
      if (path === SHARED) continue;
      const source = read(path);
      assert.doesNotMatch(source, /\bruleReorder\./, path);
      if (!hosts.includes(path)) assert.doesNotMatch(source, /<RuleReorderBanner\b/, path);
    }
  });

  it("sits in the page, not floating over it", () => {
    const positioned = /(?<![\w-])(?:fixed|absolute|sticky)(?![\w-])/;
    assert.doesNotMatch(read(SHARED), positioned);
    // No host has a fixed bar of its own to put it in.
    for (const path of hosts) assert.doesNotMatch(read(path), /(?<![\w-])fixed(?![\w-])/, path);
  });

  it("gets every prop from the screen's own reorder state", () => {
    for (const path of hosts) {
      const props = bannerProps(path);
      assert.deepEqual(Object.keys(props).sort(), ["count", "error", "onCancel", "onSave", "saving"], path);
      assert.equal(props.error, "reorderError", path);
      assert.match(props.saving, /^(?:savingReorder|busy)$/, path);
      assert.match(props.onSave, /^(?:\(\) => void )?(?:handleSaveReorder|saveReorder)(?:\(\))?$/, path);
      assert.match(props.onCancel, /^(?:handleCancelReorder|resetReorder|clearReorder)$/, path);
    }
  });

  it("holds its texts once, in the common catalog", () => {
    const banner = read(SHARED);
    assert.deepEqual(
      [...banner.matchAll(/\bt\("([\w.]+)"/g)].map((m) => m[1]),
      ["ruleReorder.title", "ruleReorder.renumbered", "cancel", "ruleReorder.saving", "ruleReorder.save"],
    );
    for (const locale of ["en", "zh-CN"]) {
      const common = messageCatalog(locale, "common");
      assert.deepEqual(Object.keys(common.ruleReorder), ["title", "renumbered", "save", "saving"], locale);
      assert.ok(common.ruleReorder.renumbered.includes("{count"), locale);
      for (const [name, group] of [
        ["accessList", "banner"],
        ["prefixList", "banner"],
        ["routeMap", "reorder"],
        ["routePolicy", "reorderBanner"],
        ["localRoute", "banner"],
        ["firewallCommon", "reorderBanner"],
        ["nat", "reorder"],
      ]) {
        assert.equal(group in messageCatalog(locale, name), false, `${locale} ${name}`);
      }
      assert.deepEqual(Object.keys(messageCatalog(locale, "policyList").reorder), ["failed"], locale);
    }
  });

  it("is never shown with nothing to renumber", () => {
    for (const path of hosts) assert.match(read(path), DROPS_NOTHING_TO_SAVE[path], path);
  });

  it("counts the rules the save renumbers", () => {
    for (const path of hosts) assert.match(read(path), COUNT[path], path);
  });

  it("keeps Refresh off while an order is unsaved or being saved", () => {
    // A reload under an unsaved order drops it, or leaves it built on old rule numbers.
    const lock: Record<string, RegExp> = {
      "app/firewall/bridge/page.tsx": /disabled=\{refreshing \|\| savingReorder \|\| reorderPending\}/,
      "app/firewall/policies/page.tsx": /const busy = refreshing \|\| savingReorder \|\| reordered !== null;[^]*onClick=\{\(\) => void reload\(family\)\}\n\s*disabled=\{busy\}/,
      "app/firewall/zones/page.tsx": /onClick=\{\(\) => loadData\(true\)\} disabled=\{isReordering\}/,
      "app/network/nat/page.tsx": /const writeBusy = loading \|\| pendingOrder !== null \|\| savingReorder;/,
      "app/policies/access-list/page.tsx": /disabled=\{writeDisabled \|\| hasReorder\}>\n\s*<RefreshCw/,
      "app/policies/local-route/page.tsx": /disabled=\{writeDisabled \|\| hasReorder\}>\n\s*<RefreshCw/,
      "app/policies/prefix-list/page.tsx": /disabled=\{writeDisabled \|\| hasReorder\}>\n\s*<RefreshCw/,
      "app/policies/route-map/page.tsx": /disabled=\{writeDisabled \|\| hasReorder\}>\n\s*<RefreshCw/,
      "app/policies/route/page.tsx": /disabled=\{writeDisabled \|\| hasReorder\}>\n\s*<RefreshCw/,
      "components/policies/PolicyListContent.tsx": /disabled=\{writeDisabled \|\| hasReorder\}>\n\s*<RefreshCw/,
      // The panel has no Refresh of its own; nothing in it saves (and so reloads) beside an order.
      "components/system/settings/ConntrackPanel.tsx": /const ruleBusy = busy \|\| reorderKind !== null;/,
    };
    assert.deepEqual(Object.keys(lock).sort(), hosts);
    for (const path of hosts) assert.match(read(path), lock[path], path);
    const nat = read("app/network/nat/page.tsx");
    assert.equal(nat.match(/onClick=\{\(\) => void reload\(\)\}\n\s*disabled=\{writeBusy\}\n/g)?.length, nat.match(/<RefreshCw\b/g)?.length);
  });

  it("holds the order still while it is saved", () => {
    // No drag while the save runs.
    const drag: Record<string, RegExp> = {
      "app/firewall/bridge/page.tsx": /disabled=\{!hasWrite \|\| refreshing \|\| savingReorder \|\| !!query\}/,
      "app/firewall/policies/page.tsx": /canDrag=\{hasWrite && !searching && !savingReorder && !refreshing\}/,
      "app/firewall/zones/page.tsx": /useSortable\(\{ id, disabled: dragDisabled, /,
      "app/network/nat/page.tsx": /dragDisabled=\{loading \|\| savingReorder \|\| !!searchQuery\}/,
      "app/policies/access-list/page.tsx": /const writeDisabled = refreshing \|\| savingReorder;[^]*dragDisabled=\{writeDisabled \|\| ruleSearchQuery\.trim\(\) !== ""\}/,
      "app/policies/local-route/page.tsx": /const writeDisabled = refreshing \|\| savingReorder;[^]*dragDisabled=\{writeDisabled \|\| query !== ""\}/,
      "app/policies/prefix-list/page.tsx": /const writeDisabled = refreshing \|\| savingReorder;[^]*dragDisabled=\{writeDisabled \|\| ruleSearchQuery\.trim\(\) !== ""\}/,
      "app/policies/route-map/page.tsx": /const writeDisabled = refreshing \|\| savingReorder;[^]*dragDisabled=\{writeDisabled \|\| ruleSearchQuery\.trim\(\) !== ""\}/,
      "app/policies/route/page.tsx": /const writeDisabled = refreshing \|\| savingReorder;[^]*dragDisabled=\{writeDisabled \|\| ruleSearchQuery\.trim\(\) !== ""\}/,
      "components/policies/PolicyListContent.tsx": /const writeDisabled = refreshing \|\| savingReorder;[^]*dragDisabled=\{writeDisabled \|\| ruleSearchQuery\.trim\(\) !== ""\}/,
      "components/system/settings/ConntrackPanel.tsx": /useSortable\(\{\n\s*id: ruleKey\(rule\),\n\s*disabled: dragDisabled,\n/,
    };
    assert.deepEqual(Object.keys(drag).sort(), hosts);
    for (const path of hosts) assert.match(read(path), drag[path], path);

    // Zones: reorder mode has its own exit, and nothing else leaves it or reloads under it.
    const zones = sourceCode("app/firewall/zones/page.tsx");
    assert.equal(zones.match(/\n\s*dragDisabled=\{savingReorder\}\n/g)?.length, zones.match(/<SortableRuleRow\n/g)?.length);
    assert.equal(zones.match(/if \(isReordering\) handleCancelReorder\(\); \}\}\n\s*disabled=\{savingReorder\}\n/g)?.length, 2);
    assert.match(zones, /if \(isLocalSelf \|\| savingReorder\) return;/);
    assert.match(zones, /disabled=\{savingReorder\}\n\s*onClick=\{\(\) => \{\n\s*setPickedPair\("all"\);\s*if \(isReordering\) handleCancelReorder\(\);/);
    assert.match(zones, /disabled=\{savingReorder \|\| \(!isReordering && !canReorder\)\}\n\s*onClick=\{isReordering \? handleCancelReorder : handleEnterReorder\}/);
    assert.match(zones, /onClick=\{\(\) => setCreateOpen\(true\)\} disabled=\{isReordering\}/);
    assert.match(zones, /onClick=\{\(\) => setEditOpen\(true\)\} disabled=\{isReordering\}/);

    // Conntrack: no drag in the other list, beside a card's draft, or for a reader.
    const conntrack = read("components/system/settings/ConntrackPanel.tsx");
    assert.match(conntrack, /const dragDisabled = \(kind: ConntrackRuleKind\) =>\n\s*isReadOnly \|\| busy \|\| editingCard \|\| \(reorderKind !== null && reorderKind !== kind\);/);
    assert.match(conntrack, /const editingCard = sizes\.editing \|\| tcp\.editing \|\| log\.editing \|\| timeouts\.editing \|\| addingEvent;/);
    assert.match(conntrack, /if \(!over \|\| active\.id === over\.id \|\| dragDisabled\(kind\)\) return;/);
    assert.match(conntrack, /const cardsEditable = canEdit && reorderKind === null;/);
    assert.equal(conntrack.match(/<EditableCard\b[^>]*\bcanEdit=\{cardsEditable\}/g)?.length, conntrack.match(/<EditableCard\b/g)?.length);
    assert.doesNotMatch(conntrack.slice(conntrack.indexOf("const ruleCard = ")), /disabled=\{(?:isReadOnly \|\| )?busy\}(?! onClick=\{\(\) => \{ setAddingEvent\(false\)|>\{busy \? )/);
  });

  it("shows a refused save's error only beside the order that was sent", () => {
    // A drag to a new order clears the previous refusal on every host.
    const clears: Record<string, RegExp> = {
      "app/firewall/bridge/page.tsx": /const moved = arrayMove\(items, oldIndex, newIndex\);\n\s*setReorderError\(null\);/,
      "app/firewall/policies/page.tsx": /setReorderError\(null\);\n\s*setReordered\(reorderMoves\(order\)/,
      "app/firewall/zones/page.tsx": /setReorderError\(null\);\n\s*setReorderedRows\(\(prev\) => \{/,
      "app/network/nat/page.tsx": /const moved = arrayMove\(currentRules, oldIndex, newIndex\);\n\s*setReorderError\(null\);/,
      "components/system/settings/ConntrackPanel.tsx": /setReordered\(moved\);\n\s*setReorderKind\(kind\);\n\s*setReorderError\(null\);/,
    };
    for (const path of hosts) {
      const pattern = clears[path] ?? /resetReorder\(\);\n\s*else set\w+\([^\n]*\);\s*setReorderError\(null\);/;
      assert.match(sourceCode(path), pattern, path);
    }
    assert.equal(Object.keys(clears).every((path) => hosts.includes(path)), true);
  });

  it("leaves no drag or order behind when the drag is cancelled or the link changes", () => {
    // dnd-kit calls only onDragCancel on Escape: a host that keeps the dragged id clears it there.
    for (const path of hosts) {
      const host = read(path);
      const keepsDragged = /\bsetActive\w*Id\(/.test(host);
      assert.equal(/\bonDragCancel=\{/.test(host), keepsDragged, path);
    }
    assert.match(read("app/network/nat/page.tsx"), /onDragCancel=\{\(\) => setActiveId\(null\)\}/);
    assert.match(read("app/firewall/zones/page.tsx"), /const handleDragCancel = \(\) => \{\n\s*setActiveId\(null\);\n\s*setActiveSeparatorId\(null\);\n\s*\};/);
    // The firewall policies page takes its chain from the link: a new link drops the unsaved order.
    assert.match(
      sourceCode("app/firewall/policies/page.tsx"),
      /if \(seenLink !== linkKey\) \{\n[^}]*setPicked\(\{\}\);\s*setReordered\(null\);\n\s*setReorderError\(null\);\n\s*\}/,
    );
    // A save still running then has no banner for its refusal: the page shows it instead.
    assert.match(read("app/firewall/policies/page.tsx"), /\{!reordered && <FormErrorLine message=\{reorderError\} \/>\}/);
  });

  it("can be reached from the keyboard, with translated drag texts, on every screen", () => {
    for (const path of [...hosts, COLUMNS]) {
      const host = read(path);
      const count = (pattern: RegExp) => host.match(pattern)?.length ?? 0;
      const contexts = count(/<DndContext\b/g);
      // Every sensor set has the keyboard sensor, and every drag context takes a sensor set.
      assert.ok(count(/\buseSensors\(/g) >= 1, path);
      assert.equal(count(/useSensor\(KeyboardSensor, \{ coordinateGetter: sortableKeyboardCoordinates \}\)/g), count(/\buseSensors\(/g), path);
      assert.equal(count(/<DndContext\n\s*sensors=\{/g), contexts, path);
      assert.equal(count(/\baccessibility=\{(?:ruleDragAccessibility\(tc(?:, \w+)?\)|ruleDragTexts)\}/g), contexts, path);
    }
    // Conntrack rule ids repeat per family: its texts name the family, and a drop on the other
    // family's rule (which moves nothing) is announced as a plain drop.
    const conntrack = read("components/system/settings/ConntrackPanel.tsx");
    assert.match(conntrack, /const dragTexts = ruleDragAccessibility\(tc, ruleName\);/);
    assert.match(conntrack, /over: over && familyOfKey\(over\.id\) === familyOfKey\(active\.id\) \? over : null,/);
    // The popover would close on Escape before the drag is cancelled, and on a click outside while
    // the move goes on: it stays open while a column is moved.
    const columns = read(COLUMNS);
    assert.match(columns, /<Popover open=\{open\} onOpenChange=\{\(next\) => \{ if \(!dragging\) setOpen\(next\); \}\}>/);
    assert.match(columns, /const handleDragEnd = \(event: DragEndEvent\) => \{\n\s*setDragging\(false\);/);
    assert.match(columns, /onDragStart=\{\(\) => setDragging\(true\)\}\n\s*onDragCancel=\{\(\) => setDragging\(false\)\}/);
    // Every sortable row names its role from the catalog.
    const rows = files.filter((path) => /\buseSortable\(/.test(read(path)) && path !== "app/page.tsx");
    assert.ok(rows.length >= hosts.length - 2, String(rows.length));
    for (const path of rows) {
      const row = read(path);
      assert.equal(row.match(/\battributes: \{ roleDescription: \w+\("\w+\.roleDescription"\) \}/g)?.length ?? 0, row.match(/\buseSortable\(/g)?.length, path);
    }
  });
});
