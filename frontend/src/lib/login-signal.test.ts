import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { notifyLoginQuestioned, onLoginQuestioned, questionsLogin } from "./login-signal";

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
