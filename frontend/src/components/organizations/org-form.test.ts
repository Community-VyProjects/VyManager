import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addableUsers, orgConfirmSubjectPresent, orgCreateBody, orgDraftFrom, orgUpdatePatch } from "./org-form";

describe("an organization draft", () => {
  it("is seeded from the stored record, or empty for a new one", () => {
    assert.deepEqual(orgDraftFrom(null), { name: "", description: "" });
    assert.deepEqual(orgDraftFrom({ name: "Lab", description: null }), { name: "Lab", description: "" });
    assert.deepEqual(orgDraftFrom({ name: "Lab", description: "Test routers" }), { name: "Lab", description: "Test routers" });
  });

  it("sends nothing when nothing changed", () => {
    assert.equal(orgUpdatePatch({ name: "Lab", description: "Test" }, { name: "Lab", description: "Test" }), null);
    assert.equal(orgUpdatePatch({ name: "Lab", description: null }, { name: " Lab ", description: "  " }), null);
  });

  it("sends only the changed fields, trimmed", () => {
    assert.deepEqual(orgUpdatePatch({ name: "Lab", description: "Test" }, { name: " Lab 2 ", description: "Test" }), { name: "Lab 2" });
    assert.deepEqual(orgUpdatePatch({ name: "Lab", description: null }, { name: "Lab", description: " New " }), { description: "New" });
  });

  it("clears a description with null, as a site and an instance do", () => {
    assert.deepEqual(orgUpdatePatch({ name: "Lab", description: "Test" }, { name: "Lab", description: "" }), { description: null });
    assert.deepEqual(orgUpdatePatch({ name: "Lab", description: "Test" }, { name: "Lab", description: "  " }), { description: null });
    // A description stored as an empty text is already clear.
    assert.equal(orgUpdatePatch({ name: "Lab", description: "" }, { name: "Lab", description: "" }), null);
  });

  it("creates with the trimmed name, and null for a description left empty", () => {
    assert.deepEqual(orgCreateBody({ name: " Lab ", description: " Test routers " }), { name: "Lab", description: "Test routers" });
    assert.deepEqual(orgCreateBody({ name: "Lab", description: "  " }), { name: "Lab", description: null });
  });
});

describe("the add-member picker", () => {
  const users = [
    { id: "u2", email: "zoe@example.com" },
    { id: "u1", email: "amy@example.com" },
    { id: "u3", email: "bob@example.com" },
  ];

  it("offers the users who are not members yet, by email", () => {
    assert.deepEqual(addableUsers(users, [{ userId: "u3" }]).map((user) => user.id), ["u1", "u2"]);
    assert.deepEqual(addableUsers(users, []).map((user) => user.id), ["u1", "u3", "u2"]);
  });

  it("offers nobody once all are members", () => {
    assert.deepEqual(addableUsers(users, [{ userId: "u1" }, { userId: "u2" }, { userId: "u3" }]), []);
  });
});

describe("the organizations confirm", () => {
  const shown = { orgIds: ["default", "lab"], expandedOrgId: "lab", memberIds: ["u1"] };

  it("stays for an organization that is still listed", () => {
    assert.equal(orgConfirmSubjectPresent({ kind: "organization", id: "lab", name: "Lab" }, shown), true);
    assert.equal(orgConfirmSubjectPresent({ kind: "organization", id: "gone", name: "Lab" }, shown), false);
  });

  it("stays for a member only while that organization is expanded and still lists the member", () => {
    const member = { kind: "member", orgId: "lab", userId: "u1", email: "amy@example.com", orgName: "Lab" } as const;
    assert.equal(orgConfirmSubjectPresent(member, shown), true);
    assert.equal(orgConfirmSubjectPresent({ ...member, userId: "u2" }, shown), false);
    assert.equal(orgConfirmSubjectPresent(member, { ...shown, expandedOrgId: "default" }), false);
    assert.equal(orgConfirmSubjectPresent(member, { ...shown, expandedOrgId: null }), false);
    // The same user id in another organization is another membership.
    assert.equal(orgConfirmSubjectPresent({ ...member, orgId: "default" }, shown), false);
  });
});
