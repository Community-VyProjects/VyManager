import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mayStage, notifyPendingChanged, onPendingChanged, signalsPending } from "./pending-signal";

describe("pending signal", () => {
  it("counts a write under /vyos/ as a save that may have staged a change", () => {
    assert.equal(mayStage("/vyos/ntp/batch", "POST"), true);
    assert.equal(mayStage("/vyos/config/pending/abc", "delete"), true);
    assert.equal(mayStage("/vyos/firewall/groups/batch?x=1", "POST"), true);
    assert.equal(mayStage("/vyos/ntp/config", "GET"), false);
    assert.equal(mayStage("/vyos/ntp/config", "get"), false);
    assert.equal(mayStage("/session/connect", "POST"), false);
    assert.equal(mayStage("/user-management/vyos/x", "POST"), false);
  });

  it("fetches again on the signal and on every (re)connect of the stream, on nothing else", () => {
    assert.equal(signalsPending("pending_changes"), true);
    assert.equal(signalsPending("banner_state"), true);
    assert.equal(signalsPending("config_diff"), false);
    assert.equal(signalsPending("commit_confirm"), false);
    assert.equal(signalsPending("power_status"), false);
  });

  it("tells every listener until it unsubscribes", () => {
    const heard: string[] = [];
    const offA = onPendingChanged(() => heard.push("a"));
    const offB = onPendingChanged(() => heard.push("b"));

    notifyPendingChanged();
    offA();
    notifyPendingChanged();
    offB();
    notifyPendingChanged();

    assert.deepEqual(heard, ["a", "b", "b"]);
  });

  it("lets a listener unsubscribe while it is being told", () => {
    const heard: string[] = [];
    const off = onPendingChanged(() => {
      heard.push("once");
      off();
    });
    onPendingChanged(() => heard.push("other"));

    notifyPendingChanged();
    notifyPendingChanged();

    assert.deepEqual(heard, ["once", "other", "other"]);
  });
});
