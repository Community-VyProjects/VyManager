import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  authServerProblem,
  operatorGroupProblem,
  sshKeyProblem,
  taskIntervalValid,
  taskProblem,
} from "./login-form";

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
    assert.equal(sshKeyProblem(add({ keyName: " laptop " }), ["laptop"]), "keyNameExists");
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
    assert.equal(authServerProblem({ server: " 10.0.0.1 ", key: "k", disable: false }, servers, null), "serverExists");
    assert.equal(authServerProblem({ server: "10.0.0.3", key: "", disable: false }, servers, null), "keyRequired");
    assert.equal(authServerProblem({ server: "10.0.0.3", key: "k", disable: false }, servers, null), null);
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
    assert.equal(operatorGroupProblem({ name: "ops", allow: ["show"] }, ["ops"]), "nameExists");
    assert.equal(operatorGroupProblem({ name: "ops", allow: [] }, []), "allowRequired");
    assert.equal(operatorGroupProblem({ name: "ops", allow: ["show"] }, null), null);
  });
});

describe("task checks", () => {
  it("reads the lab interval forms", () => {
    for (const ok of ["", "5", "30m", "6h", "1d"]) assert.equal(taskIntervalValid(ok), true, ok);
    for (const bad of ["0", "1w", "h", "1.5h", "-1d"]) assert.equal(taskIntervalValid(bad), false, bad);
  });

  it("needs a new name on add", () => {
    assert.equal(taskProblem({ name: " ", interval: "" }, []), "nameRequired");
    assert.equal(taskProblem({ name: "backup", interval: "" }, ["backup"]), "nameExists");
    assert.equal(taskProblem({ name: "x", interval: "1w" }, null), "intervalInvalid");
    assert.equal(taskProblem({ name: "x", interval: "1h" }, null), null);
  });
});
