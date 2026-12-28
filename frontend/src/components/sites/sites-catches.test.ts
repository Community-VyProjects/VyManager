import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";

// The API client throws plain objects, so a catch that reads `err.message` itself shows the
// client's English on a transport failure; the sites screens use answeredMessage instead. Their
// error lines are the shared FormErrorLine, not a hand-styled block.
const DIR = "src/components/sites";
const PAGE = "src/app/sites/page.tsx";
// The appliance's page opens the same instance dialog.
const ADMIN_PAGE = "src/app/administration/page.tsx";
const sources = [
  ...readdirSync(DIR)
    .filter((name) => name.endsWith(".tsx"))
    .map((name) => `${DIR}/${name}`),
  PAGE,
  ADMIN_PAGE,
];

const lines = (pattern: RegExp, files = sources) => {
  const found: string[] = [];
  for (const path of files) {
    const source = readFileSync(path, "utf8");
    for (const match of source.matchAll(pattern)) {
      found.push(`${path}:${source.slice(0, match.index).split("\n").length}`);
    }
  }
  return found;
};

describe("the sites screens' catches", () => {
  it("finds the screens", () => {
    for (const name of ["InstanceCard", "InstanceModal", "InstanceTableView", "MoveInstanceModal", "SiteModal"]) {
      assert.ok(sources.includes(`${DIR}/${name}.tsx`), name);
    }
    assert.ok(sources.includes(PAGE));
    assert.ok(sources.includes(ADMIN_PAGE));
  });

  it("do not log a failure instead of showing it", () => {
    assert.deepEqual(lines(/\bconsole\.\w+\(/g), []);
  });

  it("render errors through the shared error line", () => {
    // Red menu items carry `focus:text-destructive`; an error text is a tag styled red by itself.
    assert.deepEqual(lines(/bg-destructive\/10|<(?:p|span|div)\b[^>]*\btext-destructive\b/g), []);
  });

  it("keep a dialog open while its save runs, and lock its fields", () => {
    for (const name of ["InstanceModal", "MoveInstanceModal", "SiteModal"]) {
      const path = `${DIR}/${name}.tsx`;
      const source = readFileSync(path, "utf8");
      assert.match(source, /<Dialog open=\{open\} onOpenChange=\{handleOpenChange\}>/, path);
      // The instance dialog also re-reads the list on a close after its router setup ran.
      assert.match(source, /const handleOpenChange = \(next: boolean\) => \{\n\s*if \(!next && (loading|busy)\) return;\n(?:\s*\/\/[^\n]*\n)*(?:\s*if \(!next && routerChanged\) onSuccess\(\);\n)?\s*onOpenChange\(next\);/, path);
      assert.match(source, /onClick=\{\(\) => handleOpenChange\(false\)\}/, path);
      assert.match(source, /<fieldset disabled=\{loading\}/, path);
      // A form in the dialog grid and a fieldset both start at min-content width: unwrapped content (the key
      // setup's commands) would push the footer past the dialog's edge.
      assert.match(source, /<form onSubmit=\{\w+\} className="min-w-0 /, path);
      assert.match(source, /<fieldset disabled=\{loading\} className="min-w-0[ "]/, path);
      assert.match(source, /<DialogDescription>/, path);
      // A fieldset does not reach a Radix trigger; native inputs inside it carry no copy of the lock.
      const controls = [...source.matchAll(/<(Select|Checkbox)\n[\s\S]*?\n\s*\/?>/g)];
      // The site dialog has text fields only.
      if (name !== "SiteModal") assert.ok(controls.length > 0, path);
      for (const tag of controls) {
        assert.match(tag[0], /disabled=\{loading\b/, `${path}: ${tag[0]}`);
      }
      assert.deepEqual(lines(/<(?:Input|Textarea)\b[^>]*\bdisabled=\{loading\}/g, [path]), []);
    }
  });

  it("seed no state from props in an effect and carry no hook lint exceptions", () => {
    assert.deepEqual(lines(/eslint-disable[^\n]*react-hooks/g), []);
    for (const name of ["InstanceModal", "MoveInstanceModal", "SiteModal"]) {
      assert.deepEqual(lines(/\buseEffect\b/g, [`${DIR}/${name}.tsx`]), [], name);
    }
  });

  it("mount each dialog anew per open, since its draft is seeded when it mounts", () => {
    const page = readFileSync(PAGE, "utf8");
    // The opener bumps the counter the dialog is keyed on.
    assert.match(page, /setSiteEditor\(\(previous\) => \(\{ key: previous\.key \+ 1, existing \}\)\);/);
    assert.match(page, /<SiteModal\n\s*key=\{`site-\$\{siteEditor\.key\}`\}/);
    assert.match(page, /setInstanceEditor\(\(previous\) => \(\{ key: previous\.key \+ 1, existing, tab \}\)\);/);
    assert.match(page, /<InstanceModal\n\s*key=\{`instance-\$\{instanceEditor\.key\}`\}/);
    assert.match(page, /setInstanceMove\(\(previous\) => \(\{ key: previous\.key \+ 1, instance \}\)\);/);
    assert.match(page, /<MoveInstanceModal\n\s*key=\{`move-\$\{instanceMove\.key\}`\}/);
    const admin = readFileSync(ADMIN_PAGE, "utf8");
    // One opener bumps the key; the button and the URL-asked editor both go through it.
    assert.equal(admin.match(/setEditor\(\(previous\) => \(\{ key: previous\.key \+ 1, tab \}\)\);/g)?.length, 1);
    assert.equal(admin.match(/setEditOpen\(true\)/g)?.length, 1);
    assert.match(admin, /if \(editorToOpen\) \{\n\s*setHonoredEdit\(editorToOpen\);\n\s*openEditor\(editorToOpen\);/);
    assert.match(admin, /<InstanceModal\n\s*key=\{`instance-\$\{editor\.key\}`\}/);
    // No dialog remounts itself: one mechanism.
    for (const name of ["InstanceModal", "MoveInstanceModal", "SiteModal"]) {
      const source = readFileSync(`${DIR}/${name}.tsx`, "utf8");
      assert.doesNotMatch(source, /\bformKey\b|\bshownOpen\b/, name);
      assert.equal(source.match(/^export function /gm)?.length, 1, name);
    }
  });

  it("offer Backup & Restore to a System Administrator only, as its routes require", () => {
    for (const [path, opener, isOpen] of [
      [PAGE, "setBackupRestoreOpen(true)", "backupRestoreOpen"],
      [ADMIN_PAGE, "setBackupOpen(true)", "backupOpen"],
    ]) {
      const source = readFileSync(path, "utf8");
      assert.match(source, /const canManage = isSystemAdministrator\(session\?\.user\);/, path);
      // Once open it stays although the session is gone: a restore that replaces everything
      // ends this login, and the result is shown once. Only the gated control below opens it.
      assert.ok(source.includes(`{(canManage || ${isOpen}) && (\n`), path);
      assert.match(source, /\{\(canManage \|\| \w+\) && \(\n\s*<BackupRestoreModal\n/, path);
      assert.equal(source.match(/<BackupRestoreModal\b/g)?.length, 1, path);
      // The one control that opens it sits under the same gate.
      assert.equal(source.split(opener).length - 1, 1, path);
      const before = source.slice(0, source.indexOf(opener));
      const gate = before.lastIndexOf("{canManage && (");
      assert.ok(gate >= 0, path);
      assert.doesNotMatch(before.slice(gate + 1), /\n\s*\)\}\n/, path);
    }
  });

  it("read the update rollup again with every re-read of the instances: Refresh, a change, a restore", () => {
    const page = readFileSync(PAGE, "utf8");
    // The one re-read of the instances takes the rollup with it; nothing else bumps the counter.
    assert.match(page, /const reloadInstances = \(\) => \{\n\s*setInstancesReload\(\(count\) => count \+ 1\);\n\s*void refreshUpdates\(\);\n\s*\};/);
    assert.equal(page.match(/setInstancesReload\(/g)?.length, 1);
    assert.match(page, /const reloadAll = \(\) => \{\n\s*reloadSites\(\);\n\s*reloadInstances\(\);\n\s*\};/);
    assert.match(page, /onClick=\{reloadAll\}\n\s*disabled=\{busy\}/);
    assert.match(page, /const handleInstanceSuccess = \(\) => \{\n\s*reloadInstances\(\);/);
    assert.match(page, /onRestored=\{reloadAll\}/);
  });

  it("can retry a failed read of the appliance's instance", () => {
    const admin = readFileSync(ADMIN_PAGE, "utf8");
    assert.match(admin, /<FormErrorLine message=\{error\} \/>\n\s*<\/div>\n\s*<Button variant="ghost" size="sm" onClick=\{reloadInstance\} disabled=\{loading\}>/);
    assert.match(admin, /\{tc\("retry"\)\}/);
    // The error is kept while the retry runs.
    assert.ok(admin.indexOf("{error ? (") < admin.indexOf(") : loading ? ("));
  });

  it("re-read the session after the appliance's instance is saved or a backup is restored", () => {
    const admin = readFileSync(ADMIN_PAGE, "utf8");
    assert.match(admin, /const reloadAfterChange = \(\) => \{\n\s*reloadInstance\(\);\n\s*void loadSession\(\);\n\s*\};/);
    assert.match(admin, /onSuccess=\{reloadAfterChange\}/);
    assert.match(admin, /onRestored=\{reloadAfterChange\}/);
  });

  it("put no block element inside a button", () => {
    const found: string[] = [];
    // Also the sidebar and the key setup, and the Radix triggers that render a button.
    const scanned = [...sources, "src/components/layout/Sidebar.tsx", "src/components/monitoring/SSHKeySetup.tsx"];
    for (const path of scanned) {
      const source = readFileSync(path, "utf8");
      for (const match of source.matchAll(/<(button|Button|CollapsibleTrigger|TabsTrigger|SelectTrigger|DropdownMenuTrigger)\b[\s\S]*?<\/\1>/g)) {
        if (/<(?:div|p|h[1-6])\b/.test(match[0])) found.push(`${path}:${source.slice(0, match.index).split("\n").length}`);
      }
    }
    assert.deepEqual(found, []);
  });
});
