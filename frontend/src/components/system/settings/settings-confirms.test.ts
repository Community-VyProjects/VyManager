import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

// System settings confirm through the shared page confirm, which stays open with a refused or
// failed change, and show the backend's reason rather than the API client's English.

const dir = dirname(fileURLToPath(import.meta.url));
const read = (file: string) => readFileSync(join(dir, file), "utf8");
const screens = readdirSync(dir).filter((name) => name.endsWith(".tsx"));
const page = readFileSync(join(dir, "../../../app/system/settings/page.tsx"), "utf8");

describe("system settings confirms", () => {
  it("keeps no settings copy of the page confirm", () => {
    assert.equal(existsSync(join(dir, "SettingsConfirmDialog.tsx")), false);
  });

  for (const file of screens) {
    it(`${file} confirms through the shared dialog`, () => {
      const source = read(file);
      assert.doesNotMatch(source, /<AlertDialog\b|SettingsConfirmDialog/);
      if (source.includes("<PageConfirmDialog")) {
        assert.match(source, /import \{ PageConfirmDialog, type PageConfirmAction \} from "@\/components\/ui\/page-confirm-dialog";/);
        assert.match(source, /<PageConfirmDialog open=\{confirmOpen\} onOpenChange=\{setConfirmOpen\} action=\{confirm\} \/>/);
      }
    });
  }

  it("throws a refused or failed save from the confirm run, so the dialog keeps the message", () => {
    const helper = read("EditableCard.tsx");
    const body = helper.slice(helper.indexOf("const confirmRun = "), helper.indexOf("return { busy, run, confirmRun };"));
    assert.match(body, /const saved = await run\(send, done, \(message\) => \{\n\s*failure = message;\n\s*\}, fallback\);\n\s*if \(!saved\) throw new Error\(failure\);/);
    assert.match(helper, /fail\(caughtMessage\(err, fallback \?\? tc\("saveFailed"\)\)\);/);
  });

  it("stays busy until the page reload after a save has landed", () => {
    const helper = read("EditableCard.tsx");
    assert.match(helper, /export function useSettingsSave\(onRefresh: \(\) => Promise<void>\)/);
    assert.match(helper, /if \(staged\(\)\) toast\.staged\(done\);\n\s*await onRefresh\(\);\n\s*return true;/);
    for (const file of screens) {
      assert.doesNotMatch(read(file), /^  (onRefresh|onSuccess|onChanged|onRestored): \(\) => void;/m, file);
    }
  });

  it("asks before a conntrack module is turned on as well as off", () => {
    const panel = read("ConntrackPanel.tsx");
    const toggle = panel.slice(panel.indexOf("const toggleModule = "), panel.indexOf("const sizes = "));
    assert.doesNotMatch(toggle, /\brun\(/);
    assert.match(toggle, /ask\(\n\s*enable\n\s*\? \{\n\s*title: t\("modules\.enableTitle"\)/);
  });

  it("decides a config-dependent removal from the config shown when Apply is clicked", () => {
    assert.match(read("SyslogPanel.tsx"), /const confirm: PageConfirmAction \| null = removal && \{/);
    assert.match(read("LoginAuthPanel.tsx"), /const confirm: PageConfirmAction \| null = asked && \{/);
    const users = read("UserManagementPanel.tsx");
    assert.match(users, /const confirm: PageConfirmAction \| null = asked && \{/);
    assert.match(users, /const members = operatorGroupUsers\(removal\.name, config\.login\.users\);\n\s*if \(members\.length > 0\) \{/);
    assert.match(read("FlowAccountingPanel.tsx"), /run: \(\) => confirmRun\(\(\) => pending\.send\(config\), pending\.done, tc\("deleteFailed"\)\),/);
  });

  it("locks every control of the login dialogs while they save", () => {
    for (const file of ["UserModal.tsx", "SshKeyModal.tsx", "OperatorGroupModal.tsx", "AuthServerModal.tsx"]) {
      const source = read(file);
      assert.match(source, /<fieldset disabled=\{loading\}/, file);
      // Radix controls and chip lists take the flag themselves.
      for (const [control] of source.matchAll(/<(?:Select|Checkbox|MultiValueInput)\n?\s[\s\S]*?\n?\s*\/?>\n/g)) {
        assert.match(control, /disabled=\{loading\}/, `${file}: ${control}`);
      }
    }
  });

  it("checks a conntrack rule's description as it is sent, trimmed", () => {
    assert.match(read("ConntrackPanel.tsx"), /const described = descriptionIssue\(draft\.description\.trim\(\)\);/);
    // The emit sends every rule leaf through `leaf`, which trims.
    const ops = readFileSync(join(dir, "../../../lib/api/system-save-ops.ts"), "utf8");
    assert.ok(ops.includes("if (pair) leaf(ops, pair[0], pair[1], before?.[field], after[field], rule);"));
  });

  it("names the family a conntrack reorder failed for", () => {
    const panel = read("ConntrackPanel.tsx");
    assert.match(panel, /throw new Error\(tc\("rowError", \{ name: family, error: caughtMessage\(err, tc\("saveFailed"\)\) \}\)\);/);
  });

  it("keeps the restore confirm open on a refused restore", () => {
    const modal = read("ArchiveRestoreModal.tsx");
    assert.match(modal, /await systemSettingsService\.restoreFromArchive\(archive, filename\);\n\s*toast\.success\(t\("archive\.restored"\)\);/);
    assert.match(modal, /failedMessage: t\("archive\.restoreFailedDetail"\),/);
  });

  it("keeps the restore confirm running until the page reload landed", () => {
    assert.match(read("ArchiveRestoreModal.tsx"), /await restore\(archive, filename\);\n\s*await onRestored\(\);/);
  });

  it("reloads a partly renumbered conntrack reorder before the rules leave busy", () => {
    const panel = read("ConntrackPanel.tsx");
    assert.match(panel, /if \(renumbered\) await onRefresh\(\);/);
    assert.doesNotMatch(panel, /void onRefresh\(\)/);
  });

  it("shows the restore button only to users who may restore", () => {
    assert.match(read("ArchiveRestoreModal.tsx"), /\{!cannotRestore && \(\n\s*<Button disabled=\{!activeFilename \|\| diffLoading\} onClick=\{askRestore\}>/);
  });
});

describe("system settings page load", () => {
  it("shows the backend's reason for a failed load in the shared error line", () => {
    assert.match(page, /\(err: unknown\) => \{\n\s*if \(!overtaken\(\)\) setError\(caughtMessage\(err, t\("page\.loadFailed"\)\)\);/);
    assert.match(page, /<FormErrorLine message=\{error\} \/>/);
  });

  it("keeps the tabs mounted while a refresh runs", () => {
    assert.match(page, /\{config && capabilities && \(\n\s*<Tabs /);
    assert.doesNotMatch(page, /!loading && config/);
    const load = page.slice(page.indexOf("const load = "), page.indexOf("useEffect("));
    assert.doesNotMatch(load, /setLoading\(true\)/);
    // The panels' saves wait for this reload, and only the newest reload's answer is shown.
    assert.match(load, /const load = useCallback\(async \(\) => \{/);
    assert.match(load, /if \(overtaken\(\)\) return;\n\s*setConfig\(cfg\);/);
    assert.match(load, /if \(!overtaken\(\)\) setError\(caughtMessage\(err, t\("page\.loadFailed"\)\)\);/);
    assert.match(load, /while \(newestLoad\.current !== awaited\) \{\n\s*awaited = newestLoad\.current;\n\s*await awaited;\n\s*\}/);
    assert.equal(page.match(/onRefresh=\{load\}/g)?.length, 10);
  });

  it("takes its tab from the link through the shared hook", () => {
    assert.doesNotMatch(page, /set-state-in-effect/);
    assert.match(page, /const \[selectedTab, setSelectedTab\] = useLinkedSection\(SYSTEM_SETTINGS_TABS\);/);
  });

  it("passes the task scheduler only what it reads", () => {
    const scheduler = page.slice(page.indexOf("<TaskSchedulerPanel"), page.indexOf("/>", page.indexOf("<TaskSchedulerPanel")));
    assert.doesNotMatch(scheduler, /capabilities/);
    assert.doesNotMatch(read("TaskSchedulerPanel.tsx"), /SystemCapabilities/);
  });
});
