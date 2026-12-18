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
    it(`${file} confirms through the shared dialog and reads errors with caughtMessage`, () => {
      const source = read(file);
      assert.doesNotMatch(source, /<AlertDialog\b|SettingsConfirmDialog/);
      assert.doesNotMatch(source, /thrownMessage|instanceof Error/);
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
    assert.match(helper, /fail\(caughtMessage\(err, tc\("unexpectedError"\)\)\);/);
  });

  it("checks a refused conntrack reorder with failedSaveMessage", () => {
    const panel = read("ConntrackPanel.tsx");
    assert.match(panel, /const refused = failedSaveMessage\(result, tc\("saveFailed"\)\);/);
    assert.doesNotMatch(panel, /result\.error \|\|/);
  });

  it("keeps the restore confirm open on a refused restore", () => {
    const modal = read("ArchiveRestoreModal.tsx");
    assert.match(modal, /if \(refused\) throw new Error\(refused\);/);
    assert.match(modal, /throw new Error\(caughtMessage\(err, t\("archive\.restoreUnexpected"\)\)\);/);
  });
});

describe("system settings page load", () => {
  it("shows the backend's reason for a failed load in the shared error line", () => {
    assert.match(page, /\.catch\(\(err: unknown\) => setError\(caughtMessage\(err, t\("page\.loadFailed"\)\)\)\)/);
    assert.match(page, /<FormErrorLine message=\{error\} \/>/);
  });

  it("keeps the tabs mounted while a refresh runs", () => {
    assert.match(page, /\{config && capabilities && \(\n\s*<Tabs /);
    assert.doesNotMatch(page, /!loading && config/);
    const load = page.slice(page.indexOf("const load = "), page.indexOf("useEffect("));
    assert.doesNotMatch(load, /setLoading\(true\)/);
  });

  it("derives the selected tab from the URL instead of copying it into state in an effect", () => {
    assert.doesNotMatch(page, /set-state-in-effect|setSelectedTab/);
    assert.match(page, /const selectedTab = picked && picked\.urlTab === urlTab \? picked\.tab : urlTab;/);
  });

  it("passes the task scheduler only what it reads", () => {
    const scheduler = page.slice(page.indexOf("<TaskSchedulerPanel"), page.indexOf("/>", page.indexOf("<TaskSchedulerPanel")));
    assert.doesNotMatch(scheduler, /capabilities/);
    assert.doesNotMatch(read("TaskSchedulerPanel.tsx"), /SystemCapabilities/);
  });
});
