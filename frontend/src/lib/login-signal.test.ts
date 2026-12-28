import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { notifyLoginQuestioned, onLoginQuestioned, sentToLogin } from "./login-signal";

describe("sentToLogin", () => {
  it("is a request the proxy redirected to the login page", () => {
    assert.equal(sentToLogin({ redirected: true, url: "https://vym.example/login" }), true);
  });

  it("is not an answer of the backend, or a redirect elsewhere", () => {
    assert.equal(sentToLogin({ redirected: false, url: "https://vym.example/login" }), false);
    assert.equal(sentToLogin({ redirected: true, url: "https://vym.example/api/session/current" }), false);
    assert.equal(sentToLogin({ redirected: true, url: "https://vym.example/login/other" }), false);
    assert.equal(sentToLogin({ redirected: true, url: "" }), false);
    assert.equal(sentToLogin({ redirected: true, url: "not a url" }), false);
    assert.equal(sentToLogin({}), false);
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
