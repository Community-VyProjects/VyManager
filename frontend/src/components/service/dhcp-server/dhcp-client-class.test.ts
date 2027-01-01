import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { DHCPClientClass, DHCPSharedNetwork } from "@/lib/api/dhcp-server";
import { clientClassOperations, draftProblem, duplicateClassName, removeProblem } from "./dhcp-client-class";

const stored = {
  name: "LAN",
  disable: true,
  circuit_id: "ge-0",
  remote_id: "aa",
};

describe("clientClassOperations", () => {
  it("deletes cleared relay fields on the existing class", () => {
    const ops = clientClassOperations(
      { name: "LAN", disable: false, circuitId: "", remoteId: "", originalName: "LAN" },
      stored,
    );
    assert.deepEqual(ops.map((op) => op.op), [
      "set_client_class",
      "delete_client_class_disable",
      "delete_client_class_circuit_id",
      "delete_client_class_remote_id",
    ]);
    assert.ok(ops.every((op) => op.value === "LAN" || op.value?.startsWith("LAN|")));
  });

  it("does not delete relay fields on the new name when the class is renamed", () => {
    const ops = clientClassOperations(
      { name: "WAN", disable: false, circuitId: "", remoteId: "bb", originalName: "LAN" },
      stored,
    );
    assert.deepEqual(ops, [
      { op: "delete_client_class", value: "LAN" },
      { op: "set_client_class", value: "WAN" },
      { op: "set_client_class_remote_id", value: "WAN|bb" },
    ]);
    assert.equal(ops.some((op) => op.op.startsWith("delete_client_class_")), false);
  });

  it("rejects a rename onto a class that already exists", () => {
    assert.equal(duplicateClassName("WAN", [{ name: "LAN" }, { name: "WAN" }], "LAN"), true);
    assert.equal(duplicateClassName("LAN", [{ name: "LAN" }], "LAN"), false);
    assert.equal(duplicateClassName("NEW", [{ name: "LAN" }], null), false);
  });

  it("the modal shows a refusal and sends nothing", () => {
    const modal = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "DHCPClientClassModal.tsx"), "utf8");
    for (const call of ["draftProblem(draft, rows, networks)", "removeProblem(item, rows, networks)"]) {
      assert.match(
        modal.slice(modal.indexOf(call)),
        /^[^;]*;\s*if \(problem\) \{\s*setError\(issueText\(problem\)\);\s*return;\s*\}[\s\S]*?batchConfigure\(/,
        call,
      );
    }
  });

  it("the modal takes no change while the page re-reads the classes it checks against", () => {
    const read = (file: string) => readFileSync(join(dirname(fileURLToPath(import.meta.url)), file), "utf8");
    const modal = read("DHCPClientClassModal.tsx");
    assert.match(modal, /const busy = loading \|\| refreshing;/);
    assert.match(modal, /<fieldset disabled=\{busy\}/);
    assert.match(modal, /<Button onClick=\{saveDraft\} disabled=\{busy \|\|/);
    assert.doesNotMatch(modal, /disabled=\{loading/);
    assert.match(read("DHCPServerContent.tsx"), /<DHCPClientClassModal\b(?:(?!\/>)[\s\S])*?refreshing=\{refreshing\}/);
  });

  it("the modal drops the refusal and the draft of a class that is no longer in the form", () => {
    const modal = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "DHCPClientClassModal.tsx"), "utf8");
    assert.match(modal, /const editDraft = \(next: Draft\) => \{\s*setDraft\(next\);\s*setError\(null\);\s*\};/);
    assert.equal(modal.match(/onClick=\{\(\) =>\s*editDraft\(/g)?.length, 2);
    assert.match(modal, /onSuccess\(\);\s*if \(draft\.originalName === item\.name\) setDraft\(emptyDraft\(\)\);/);
  });

  it("the modal rejects a taken name before it saves", () => {
    const text = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "DHCPClientClassModal.tsx"),
      "utf8",
    );
    const call = text.indexOf("duplicateClassName(");
    const save = text.indexOf("batchConfigure(");
    assert.notEqual(call, -1);
    assert.ok(call < save);
    assert.ok(text.indexOf("return;", call) < save);
  });
});

// Every accepted and refused case below was committed on the 1.5 lab.
describe("what the commit wants of the client classes", () => {
  const item = (name: string, disable = false): DHCPClientClass => ({ name, disable, circuit_id: "ge-0" });
  const draft = (edits = {}) => ({ name: "C", disable: false, circuitId: "ge-0", remoteId: "", originalName: null, ...edits });
  const network = {
    name: "LAN",
    subnets: [
      { subnet: "10.0.0.0/24", catalog: { "client-class": "C" }, ranges: [{ range_id: "r1", catalog: { "client-class": "D" } }] },
      { subnet: "10.0.1.0/24", ranges: [{ range_id: "r2", catalog: { "client-class": "C" } }, { range_id: "r3" }] },
    ],
  } as unknown as DHCPSharedNetwork;
  const key = (issue: { problem: string } | null) => issue && issue.problem;

  it("an enabled class needs a match, a disabled one does not", () => {
    assert.equal(draftProblem(draft(), [], []), null);
    assert.equal(draftProblem(draft({ circuitId: "", remoteId: "aa" }), [], []), null);
    assert.equal(key(draftProblem(draft({ circuitId: "  " }), [item("D")], [])), "clientClass.matchRequired");
    assert.equal(draftProblem(draft({ circuitId: "", disable: true }), [item("D")], []), null);
  });

  it("one class stays enabled", () => {
    const disabled = draft({ disable: true });
    assert.equal(key(draftProblem(disabled, [], [])), "clientClass.lastEnabled");
    assert.equal(key(draftProblem(disabled, [item("D", true)], [])), "clientClass.lastEnabled");
    assert.equal(draftProblem(disabled, [item("D", true), item("E")], []), null);
    // The stored row of the edited class is not one of the others, under its old name too.
    assert.equal(key(draftProblem({ ...disabled, originalName: "C" }, [item("C")], [])), "clientClass.lastEnabled");
    assert.equal(key(draftProblem({ ...disabled, name: "N", originalName: "C" }, [item("C")], [])), "clientClass.lastEnabled");
    assert.equal(removeProblem(item("C"), [item("C")], []), null);
    assert.equal(removeProblem(item("C"), [item("C"), item("D")], []), null);
    assert.equal(key(removeProblem(item("C"), [item("C"), item("D", true)], [])), "clientClass.lastEnabled");
    // A server that is off can hold disabled classes only; each can still be deleted.
    assert.equal(removeProblem(item("C", true), [item("C", true), item("D", true)], []), null);
  });

  it("a relay value has no quote, and hex after 0x", () => {
    for (const value of ["0xAB", "0xabc", "0Xzz", "ge 0/1", "a|b", "a,b", "g\u00e90"]) {
      assert.equal(draftProblem(draft({ circuitId: value }), [], []), null, value);
      assert.equal(draftProblem(draft({ remoteId: value }), [], []), null, value);
    }
    for (const value of ["0x", "0xZZ", "0x1 ,", "a'b", 'a"b']) {
      const params = { value };
      assert.deepEqual(draftProblem(draft({ circuitId: ` ${value} ` }), [], []), { problem: "catalog.valueInvalid", params, field: "circuit_id" });
      assert.deepEqual(draftProblem(draft({ remoteId: value }), [], []), { problem: "catalog.valueInvalid", params, field: "remote_id" });
    }
  });

  it("a class in use is not deleted or renamed", () => {
    const inUse = { problem: "clientClass.inUse", params: { name: "C", users: "10.0.0.0/24, 10.0.1.0/24 (r2)" } };
    const classes = [item("C"), item("D"), item("E")];
    assert.deepEqual(removeProblem(item("C"), classes, [network]), inUse);
    assert.equal(removeProblem(item("E"), classes, [network]), null);
    assert.deepEqual(draftProblem(draft({ name: "N", originalName: "C" }), classes, [network]), inUse);
    assert.equal(draftProblem(draft({ originalName: "C", circuitId: "ge-1" }), classes, [network]), null);
    assert.equal(draftProblem(draft({ originalName: "C", disable: true }), classes, [network]), null);
  });
});
