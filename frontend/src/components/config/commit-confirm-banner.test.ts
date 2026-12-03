import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  commitConfirmActionKey,
  commitConfirmIdentity,
  commitConfirmOffer,
  commitConfirmRebootWarns,
  commitConfirmStarter,
  commitConfirmWarnsBeforeArming,
} from "./commit-confirm-banner";

describe("who is offered the Confirm button", () => {
  it("is who may change the configuration, unless the pending one is known not to be theirs", () => {
    assert.equal(commitConfirmOffer(true, true), "confirm");
    assert.equal(commitConfirmOffer(true, false), "notYours");
    assert.equal(commitConfirmOffer(true, null), "confirm"); // not known yet: the backend decides
    assert.equal(commitConfirmOffer(true, undefined), "confirm");
    assert.equal(commitConfirmOffer(false, true), "none");
    assert.equal(commitConfirmOffer(false, false), "none");
    assert.equal(commitConfirmOffer(false, null), "none");
  });

  it("asks once per timer: the same one keeps its name, the next one has another, none has none", () => {
    const first = { active: true, started_at: "2026-12-02T10:00:00+00:00", expires_at: "2026-12-02T10:05:00+00:00" };
    assert.equal(commitConfirmIdentity({ ...first, seconds_remaining: 300 }), commitConfirmIdentity({ ...first, seconds_remaining: 290 }));
    assert.notEqual(commitConfirmIdentity(first), commitConfirmIdentity({ ...first, started_at: "2026-12-02T10:06:00+00:00" }));
    assert.notEqual(commitConfirmIdentity(first), commitConfirmIdentity({ ...first, expires_at: "2026-12-02T10:07:00+00:00" }));
    assert.equal(typeof commitConfirmIdentity({ active: true }), "string");
    assert.equal(commitConfirmIdentity({ active: false, started_at: first.started_at }), null);
    assert.equal(commitConfirmIdentity(null), null);
  });
});

describe("commit-confirm banner", () => {
  it("names the router's action, reboot when the router sets none", () => {
    assert.equal(commitConfirmActionKey("reload"), "actionReload");
    assert.equal(commitConfirmActionKey("reboot"), "actionReboot");
    assert.equal(commitConfirmActionKey(undefined), "actionReboot");
    assert.equal(commitConfirmActionKey(null), "actionReboot");
    assert.equal(commitConfirmActionKey("something-new"), null);
  });

  it("treats only a reboot revert as losing unsaved changes", () => {
    assert.equal(commitConfirmRebootWarns("reboot"), true);
    assert.equal(commitConfirmRebootWarns(null), true);
    assert.equal(commitConfirmRebootWarns("reload"), false);
  });

  it("warns before arming only when this instance arms a reboot-action timer", () => {
    assert.equal(commitConfirmWarnsBeforeArming({ active: false, enabled: true, action: "reboot" }), true);
    assert.equal(commitConfirmWarnsBeforeArming({ active: false, enabled: true, action: null }), true);
    assert.equal(commitConfirmWarnsBeforeArming({ active: false, enabled: true, action: "reload" }), false);
    assert.equal(commitConfirmWarnsBeforeArming({ active: false, enabled: false, action: "reboot" }), false);
    assert.equal(commitConfirmWarnsBeforeArming({ active: true, enabled: true, action: "reboot" }), false);
    assert.equal(commitConfirmWarnsBeforeArming(null), false);
  });

  it("shows the starter's name, or an anonymous starter from another organization", () => {
    assert.deepEqual(
      commitConfirmStarter({ active: true, started_by_known: true, started_by_name: "Alice" }),
      { key: "startedBy", name: "Alice" },
    );
    assert.deepEqual(
      commitConfirmStarter({ active: true, started_by_known: true, started_by_name: null }),
      { key: "startedByOther" },
    );
    assert.equal(commitConfirmStarter({ active: true }), null);
  });
});
