import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { generateCommands } from "./config-diff-commands";

describe("generateCommands", () => {
  it("sets an added subtree leaf by leaf, a multi-value leaf once per value, a valueless node by its path", () => {
    assert.deepEqual(
      generateCommands(
        { "system.name-server": ["192.0.2.1", "192.0.2.2"], "system.option": { "reboot-on-panic": {} }, "system.host-name": "r1" },
        "added",
      ),
      [
        "set system name-server 192.0.2.1",
        "set system name-server 192.0.2.2",
        "set system option reboot-on-panic",
        "set system host-name r1",
      ],
    );
  });

  it("deletes a removed subtree or single leaf by path and a multi-value leaf per value", () => {
    assert.deepEqual(
      generateCommands({ "system.option": { "reboot-on-panic": {} }, "system.host-name": "r1", "system.name-server": ["a", "b"] }, "removed"),
      ["delete system option", "delete system host-name", "delete system name-server a", "delete system name-server b"],
    );
  });

  it("turns a modified multi-value leaf into deletes of the dropped values and sets of the new ones", () => {
    assert.deepEqual(generateCommands({ "system.name-server": { old: ["a", "b"], new: ["a", "c"] } }, "modified"), [
      "delete system name-server b",
      "set system name-server c",
    ]);
    assert.deepEqual(generateCommands({ "system.host-name": { old: "r1", new: "r2" } }, "modified"), [
      "delete system host-name r1",
      "set system host-name r2",
    ]);
    // A one-value multi leaf parses as a plain value: the old value goes before the new one is set.
    assert.deepEqual(generateCommands({ "system.name-server": { old: "b", new: "a" } }, "modified"), [
      "delete system name-server b",
      "set system name-server a",
    ]);
  });

  it("rewrites a multi-value leaf whose order changed", () => {
    assert.deepEqual(generateCommands({ "system.name-server": { old: ["a", "b"], new: ["b", "a"] } }, "modified"), [
      "delete system name-server",
      "set system name-server b",
      "set system name-server a",
    ]);
    assert.deepEqual(generateCommands({ "system.name-server": { old: ["a", "b"], new: ["c", "a"] } }, "modified"), [
      "delete system name-server",
      "set system name-server c",
      "set system name-server a",
    ]);
  });

  it("prints an empty value as '' and quotes glob brackets", () => {
    assert.deepEqual(generateCommands({ "system.description": "", "system.note": "a[1]" }, "added"), [
      "set system description ''",
      "set system note 'a[1]'",
    ]);
  });

  it("quotes a value the shell would split or expand, an inner quote as '\\''", () => {
    assert.deepEqual(generateCommands({ "system.login.banner.pre-login": "it's $HOME; ok" }, "added"), [
      "set system login banner pre-login 'it'\\''s $HOME; ok'",
    ]);
    assert.deepEqual(generateCommands({ "system.description": 'say "hi"' }, "added"), ["set system description 'say \"hi\"'"]);
  });
});
