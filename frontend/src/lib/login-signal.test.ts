import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sourceCode } from "./test-source";
import { holdPage, notifyLoginQuestioned, onLoginQuestioned, pageHeld, questionsLogin } from "./login-signal";

describe("questionsLogin", () => {
  it("is a request the proxy redirected to the login page, or one the backend answered 401", () => {
    assert.equal(questionsLogin({ status: 200, redirected: true, url: "https://vym.example/login" }), true);
    assert.equal(questionsLogin({ status: 401, redirected: false, url: "https://vym.example/api/session/current" }), true);
  });

  it("is not another answer of the backend, or a redirect elsewhere", () => {
    assert.equal(questionsLogin({ redirected: false, url: "https://vym.example/login" }), false);
    assert.equal(questionsLogin({ redirected: true, url: "https://vym.example/api/session/current" }), false);
    assert.equal(questionsLogin({ redirected: true, url: "https://vym.example/login/other" }), false);
    assert.equal(questionsLogin({ redirected: true, url: "" }), false);
    assert.equal(questionsLogin({ redirected: true, url: "not a url" }), false);
    assert.equal(questionsLogin({}), false);
    for (const status of [200, 400, 403, 404, 429, 500, 503]) {
      assert.equal(questionsLogin({ status, redirected: false, url: "https://vym.example/api/x" }), false, String(status));
    }
  });
});

describe("onLoginQuestioned", () => {
  it("calls each listener until it is taken off", () => {
    let calls = 0;
    const stop = onLoginQuestioned(() => {
      calls += 1;
    });
    notifyLoginQuestioned();
    notifyLoginQuestioned();
    stop();
    notifyLoginQuestioned();
    assert.equal(calls, 2);
  });
});

describe("holdPage", () => {
  it("holds the page until every hold has ended, and asks about the login as each ends", () => {
    let asked = 0;
    const stop = onLoginQuestioned(() => {
      asked += 1;
    });
    assert.equal(pageHeld(), false);
    const first = holdPage();
    const second = holdPage();
    assert.equal(pageHeld(), true);
    first();
    first(); // ending a hold twice ends it once
    assert.equal(pageHeld(), true);
    assert.equal(asked, 1);
    second();
    assert.equal(pageHeld(), false);
    assert.equal(asked, 2);
    stop();
  });
});

describe("the restore dialog", () => {
  const modal = sourceCode("components/session/BackupRestoreModal.tsx");

  it("holds the page from before the restore is sent, so its result can be read", () => {
    assert.match(modal, /hold\.current \?\?= holdPage\(\);\s*try \{\s*const result = await sessionService\.restore\(/);
  });

  it("ends the hold when the restore failed, when the dialog closes in any way, and when it is taken off the page", () => {
    assert.match(modal, /\} catch \(err\) \{\s*endHold\(\);\s*setRestoreError\(/);
    assert.match(modal, /if \(!next && busy\) return;\s*if \(!next\) endHold\(\);\s*onOpenChange\(next\);/);
    assert.match(modal, /const close = \(\) => \{\s*endHold\(\);\s*onOpenChange\(false\);/);
    assert.match(modal, /useEffect\(\(\) => \(\) => hold\.current\?\.\(\), \[\]\);/);
    // Esc, the X and a click outside go through the function that ends the hold; nothing else closes it.
    assert.match(modal, /<Dialog open=\{open\} onOpenChange=\{handleOpenChange\}>/);
    assert.equal(modal.match(/onOpenChange\b/g)?.length, 5);
  });

  it("stays on its page while it is open, although the session the page reads is gone", () => {
    assert.match(sourceCode("app/sites/page.tsx"), /\{\(canManage \|\| backupRestoreOpen\) && \(\s*<BackupRestoreModal\s+open=\{backupRestoreOpen\}/);
    assert.match(sourceCode("app/administration/page.tsx"), /\{\(canManage \|\| backupOpen\) && \(\s*<BackupRestoreModal\s+open=\{backupOpen\}/);
  });
});
