import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  commitConfirmActionKey,
  commitConfirmAsks,
  commitConfirmIdentity,
  commitConfirmMay,
  commitConfirmOffer,
  confirmRefused,
  refusedAsNotYours,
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

describe("what is known about who may confirm", () => {
  const timer = { active: true, started_at: "2026-12-02T10:00:00+00:00", expires_at: "2026-12-02T10:05:00+00:00" };
  const name = commitConfirmIdentity(timer) as string;
  const next = { ...timer, started_at: "2026-12-02T10:06:00+00:00" };

  it("is what the status itself says, when it says", () => {
    assert.equal(commitConfirmMay({ ...timer, can_confirm: true }, null), true);
    assert.equal(commitConfirmMay({ ...timer, can_confirm: false }, { of: name, may: true }), false);
    assert.equal(commitConfirmAsks({ ...timer, can_confirm: false }, null), false);
  });

  it("is what was learned about this same timer, when a push of the stream does not say", () => {
    assert.equal(commitConfirmMay(timer, { of: name, may: false }), false);
    assert.equal(commitConfirmMay(timer, { of: name, may: true }), true);
    assert.equal(commitConfirmMay({ ...timer, can_confirm: null }, { of: name, may: false }), false);
    assert.equal(commitConfirmAsks(timer, { of: name, may: false }), false);
    assert.equal(commitConfirmAsks(timer, { of: name, may: null }), false); // asked already; the answer did not say
  });

  it("is not known, and is asked, for a timer nothing was learned about", () => {
    assert.equal(commitConfirmMay(timer, null), null);
    assert.equal(commitConfirmAsks(timer, null), true);
    // What was learned about the last timer says nothing about the next.
    assert.equal(commitConfirmMay(next, { of: name, may: false }), null);
    assert.equal(commitConfirmAsks(next, { of: name, may: false }), true);
  });

  it("is nothing to know or ask with no timer pending", () => {
    assert.equal(commitConfirmMay({ active: false, can_confirm: true }, { of: name, may: true }), null);
    assert.equal(commitConfirmMay(null, null), null);
    assert.equal(commitConfirmAsks({ active: false }, null), false);
    assert.equal(commitConfirmAsks(null, null), false);
  });

  it("lets a confirm refused as not theirs outweigh a status from before, for that timer only", () => {
    // The status on screen still says they may (their role changed since): the refusal is newer.
    assert.equal(commitConfirmMay({ ...timer, can_confirm: true }, { of: name, may: true }, name), false);
    assert.equal(commitConfirmMay(timer, { of: name, may: true }, name), false);
    assert.equal(commitConfirmMay(timer, null, name), false);
    // The next timer starts afresh.
    assert.equal(commitConfirmMay({ ...next, can_confirm: true }, null, name), true);
    assert.equal(commitConfirmMay(next, null, name), null);
    assert.equal(commitConfirmMay({ active: false }, null, name), null);
  });

  it("calls a refusal 'not yours' only when the status asked after it says so", () => {
    assert.equal(refusedAsNotYours({ ...timer, can_confirm: false }), name);
    // A 403 for another reason (no right to change the configuration): the status does not say "not yours".
    assert.equal(refusedAsNotYours({ ...timer, can_confirm: true }), null);
    assert.equal(refusedAsNotYours(timer), null);
    assert.equal(refusedAsNotYours({ active: false, can_confirm: false }), null);
    assert.equal(refusedAsNotYours(null), null); // the status could not be asked
  });

  it("takes only a 403 for a refusal", () => {
    assert.equal(confirmRefused({ status: 403, message: "Only Alice..." }), true);
    assert.equal(confirmRefused({ status: 409, message: "No commit-confirm is pending" }), false);
    assert.equal(confirmRefused({ status: 503 }), false);
    assert.equal(confirmRefused(new Error("network")), false);
    assert.equal(confirmRefused(null), false);
    assert.equal(confirmRefused("403"), false);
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
