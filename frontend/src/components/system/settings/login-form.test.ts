import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  authServerProblem,
  operatorGroupProblem,
  sshKeyProblem,
  taskIntervalValid,
  taskProblem,
  userProblem,
} from "./login-form";

describe("userProblem", () => {
  const user = (over: Partial<{ username: string; password: string; confirmPassword: string; encrypted: boolean }> = {}) => ({
    username: "ann",
    password: "",
    confirmPassword: "",
    encrypted: false,
    ...over,
  });

  it("needs a new name on add", () => {
    assert.equal(userProblem(user(), ["bob"]), null);
    assert.equal(userProblem(user({ username: "  " }), []), "usernameRequired");
    assert.equal(userProblem(user({ username: " bob " }), ["bob"]), "exists");
    // An edit does not check the (fixed) name.
    assert.equal(userProblem(user({ username: "" }), null), null);
  });

  it("checks a plain-text password against its confirmation, not a crypt hash", () => {
    assert.equal(userProblem(user({ password: "a", confirmPassword: "b" }), null), "passwordMismatch");
    assert.equal(userProblem(user({ password: "a", confirmPassword: "a" }), null), null);
    assert.equal(userProblem(user({ password: "$6$x$y", encrypted: true }), null), null);
    for (const encrypted of [false, true]) {
      assert.equal(userProblem(user({ password: "***", confirmPassword: "***", encrypted }), null), "secretIsMask");
    }
    // Only spaces count as no password, as in the save.
    assert.equal(userProblem(user({ password: "  ", confirmPassword: "" }), null), null);
  });
});

describe("sshKeyProblem", () => {
  const add = (over: Partial<{ keyName: string; keyType: string; keyData: string }> = {}) => ({
    keyName: "laptop",
    keyType: "ssh-ed25519",
    keyData: "AAAA",
    ...over,
  });

  it("checks a new key's name, type and body", () => {
    assert.equal(sshKeyProblem(add(), []), null);
    assert.equal(sshKeyProblem(add({ keyName: " " }), []), "keyNameRequired");
    assert.equal(sshKeyProblem(add({ keyName: "a,b" }), []), "keyNameComma");
    assert.equal(sshKeyProblem(add({ keyName: " laptop " }), ["laptop"]), "exists");
    assert.equal(sshKeyProblem(add({ keyType: "" }), []), "keyTypeRequired");
    assert.equal(sshKeyProblem(add({ keyData: "  " }), []), "keyDataRequired");
  });

  it("lets an edit keep the stored key body", () => {
    assert.equal(sshKeyProblem(add({ keyData: "" }), null), null);
  });
});

describe("authServerProblem", () => {
  const servers = [
    { server: "10.0.0.1", disable: false },
    { server: "10.0.0.2", disable: true },
  ];

  it("needs a new address and a key on add", () => {
    assert.equal(authServerProblem({ server: "", key: "k", disable: false }, servers, null), "serverRequired");
    assert.equal(authServerProblem({ server: " 10.0.0.1 ", key: "k", disable: false }, servers, null), "exists");
    assert.equal(authServerProblem({ server: "10.0.0.3", key: "", disable: false }, servers, null), "keyRequired");
    assert.equal(authServerProblem({ server: "10.0.0.3", key: "k", disable: false }, servers, null), null);
  });

  it("reads a key of only spaces as none", () => {
    assert.equal(authServerProblem({ server: "10.0.0.3", key: "  ", disable: false }, servers, null), "keyRequired");
    assert.equal(authServerProblem({ server: "", key: "  ", disable: false }, servers, "10.0.0.1"), null);
  });

  it("refuses the mask typed as a key, on add and on edit", () => {
    assert.equal(authServerProblem({ server: "10.0.0.3", key: "***", disable: false }, servers, null), "secretIsMask");
    assert.equal(authServerProblem({ server: "", key: " *** ", disable: false }, servers, "10.0.0.1"), "secretIsMask");
  });

  it("keeps the key on edit when left blank", () => {
    assert.equal(authServerProblem({ server: "", key: "", disable: false }, servers, "10.0.0.2"), null);
  });

  it("refuses to disable the last enabled server", () => {
    assert.equal(authServerProblem({ server: "", key: "", disable: true }, servers, "10.0.0.1"), "lastEnabledServer");
    assert.equal(authServerProblem({ server: "10.0.0.3", key: "k", disable: true }, [], null), "lastEnabledServer");
    assert.equal(authServerProblem({ server: "10.0.0.3", key: "k", disable: true }, servers, null), null);
  });
});

describe("operatorGroupProblem", () => {
  it("needs a new name and one allowed command", () => {
    assert.equal(operatorGroupProblem({ name: "", allow: ["show"] }, []), "nameRequired");
    assert.equal(operatorGroupProblem({ name: "ops", allow: ["show"] }, ["ops"]), "exists");
    assert.equal(operatorGroupProblem({ name: "ops", allow: [] }, []), "allowRequired");
    assert.equal(operatorGroupProblem({ name: "ops", allow: ["show"] }, null), null);
  });
});

describe("task checks", () => {
  it("reads the lab interval forms", () => {
    for (const ok of ["", "5", "30m", "6h", "1d"]) assert.equal(taskIntervalValid(ok), true, ok);
    for (const bad of ["0", "1w", "h", "1.5h", "-1d"]) assert.equal(taskIntervalValid(bad), false, bad);
  });

  const task = (over: Partial<{ name: string; interval: string; crontabSpec: string; executablePath: string }> = {}) => ({
    name: "x",
    interval: "1h",
    crontabSpec: "",
    executablePath: "/usr/bin/true",
    ...over,
  });

  it("needs a new name on add", () => {
    assert.equal(taskProblem(task({ name: " " }), []), "nameRequired");
    assert.equal(taskProblem(task({ name: "backup" }), ["backup"]), "exists");
    assert.equal(taskProblem(task({ interval: "1w" }), null), "intervalInvalid");
    assert.equal(taskProblem(task(), null), null);
  });

  it("needs an executable path and exactly one of interval and crontab-spec", () => {
    assert.equal(taskProblem(task({ executablePath: "  " }), []), "pathRequired");
    assert.equal(taskProblem(task({ interval: "" }), null), "scheduleRequired");
    assert.equal(taskProblem(task({ crontabSpec: "0 2 * * *" }), null), "scheduleRequired");
    assert.equal(taskProblem(task({ interval: "", crontabSpec: "0 2 * * *" }), null), null);
  });
});
