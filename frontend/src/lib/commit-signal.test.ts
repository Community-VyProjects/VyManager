import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CommittedChange, HistoryEntry, PendingAuthor } from "./api/pending";
import { ConfigRevisions } from "./api/config-revisions";
import { TOAST_EVERY_MS, committedId, mayToast, noticeFor, notifyCommitted, onCommitted } from "./commit-signal";

const me: PendingAuthor = { name: "Me", mine: true, other_organization: false };
const bob: PendingAuthor = { name: "Bob", mine: false, other_organization: false };

const change = (feature: string | null, author: PendingAuthor): CommittedChange => ({
  id: `c-${feature}-${author.name}`, feature, author, operations: [],
});

const entry = (over: Partial<HistoryEntry> = {}): HistoryEntry => ({
  id: "e1", created_at: "2026-12-02T10:00:00+00:00", actor: bob, scope: "all", status: "applied",
  changes: [change("firewall/groups", bob)], ...over,
});

/** A page that loaded these directories, asked the way the client asks. */
const page = (...directories: string[]) => {
  const revisions = new ConfigRevisions();
  const begun = revisions.begin("/page");
  for (const directory of directories) {
    revisions.record(`${directory}/config`, "rev-1", begun);
  }
  return (feature?: string) => revisions.shows(feature);
};

describe("commit signal", () => {
  it("reads the entry a config_committed event names, and nothing from any other event", () => {
    assert.equal(committedId("config_committed", { id: "e1" }), "e1");
    assert.equal(committedId("config_committed", null), null);
    assert.equal(committedId("config_committed", {}), null);
    assert.equal(committedId("config_committed", { id: 7 }), null);
    assert.equal(committedId("config_committed", { id: "" }), null);
    assert.equal(committedId("pending_changes", { id: "e1" }), null);
    assert.equal(committedId("banner_state", { id: "e1" }), null);
  });

  it("tells every listener the id until it unsubscribes", () => {
    const heard: string[] = [];
    const offA = onCommitted((id) => heard.push(`a:${id}`));
    const offB = onCommitted((id) => heard.push(`b:${id}`));

    notifyCommitted("e1");
    offA();
    notifyCommitted("e2");
    offB();
    notifyCommitted("e3");

    assert.deepEqual(heard, ["a:e1", "b:e1", "b:e2"]);
  });

  it("allows one commit toast in ten seconds", () => {
    assert.equal(mayToast(5_000, null), true);
    assert.equal(mayToast(5_000 + TOAST_EVERY_MS - 1, 5_000), false);
    assert.equal(mayToast(5_000 + TOAST_EVERY_MS, 5_000), true);
  });
});

describe("what a page shows", () => {
  it("is the feature a save from the page would be judged for: its directory or the one above", () => {
    const shows = page("/vyos/firewall/groups", "/vyos/vpn/wireguard");

    assert.equal(shows("firewall/groups"), true);
    assert.equal(shows("vpn/wireguard"), true);
    assert.equal(shows("vpn/wireguard/peer"), true); // the WireGuard screen saves peers a level down
    assert.equal(shows("firewall/zones"), false); // a sibling screen
    assert.equal(shows("firewall"), false);
    assert.equal(shows("ntp"), false);
    assert.equal(shows(), true);
    assert.equal(page()(), false);
    assert.equal(page()("ntp"), false);
  });
});

describe("what a commit means for this user", () => {
  const onGroups = page("/vyos/firewall/groups");
  const onNtp = page("/vyos/ntp");
  const nothingLoaded = page();

  it("tells of another user's commit, and marks the page only when it shows what was committed", () => {
    assert.deepEqual(noticeFor(entry(), onGroups), { toast: "committed", page: "changed" });
    assert.deepEqual(noticeFor(entry(), onNtp), { toast: "committed", page: null });
    assert.deepEqual(noticeFor(entry({ scope: "mine" }), nothingLoaded), { toast: "committed", page: null });
  });

  it("says nothing about a commit that left nothing on the router", () => {
    for (const status of ["reverted", "failed"]) {
      assert.deepEqual(noticeFor(entry({ status }), onGroups), { toast: null, page: null });
    }
    assert.deepEqual(noticeFor(entry({ status: "something-new" }), onGroups), { toast: null, page: null });
  });

  it("warns of a commit that may have left part of itself on the router, the user's own too", () => {
    for (const status of ["partial", "unknown", "rejected"]) {
      assert.deepEqual(noticeFor(entry({ status }), onGroups), { toast: "unclean", page: "changed" });
      assert.deepEqual(noticeFor(entry({ status }), onNtp), { toast: "unclean", page: null });
      assert.deepEqual(
        noticeFor(entry({ status, actor: me, changes: [change("firewall/groups", me)] }), onGroups),
        { toast: null, page: "changed" },
      );
    }
  });

  it("lets a clean commit of the user's own changes stand as what the page shows", () => {
    const mine = entry({ actor: me, changes: [change("firewall/groups", me), change("ntp", me)] });

    assert.deepEqual(noticeFor(mine, onGroups), { toast: null, page: "forget" });
    assert.deepEqual(noticeFor(mine, page("/vyos/dhcp")), { toast: null, page: null });
  });

  it("does the same when someone else sent the commit that carried only the user's changes to the page", () => {
    const byBob = entry({ changes: [change("firewall/groups", me), change("ntp", bob)] });

    assert.deepEqual(noticeFor(byBob, onGroups), { toast: "committed", page: "forget" });
    assert.deepEqual(noticeFor(byBob, onNtp), { toast: "committed", page: "changed" });
  });

  it("marks the page when the user's own commit carried someone else's change to it", () => {
    const all = entry({ actor: me, changes: [change("firewall/groups", me), change("firewall/groups", bob), change("ntp", bob)] });

    assert.deepEqual(noticeFor(all, onGroups), { toast: null, page: "changed" });
    // Someone else's change went to another page: this one shows only the user's own.
    assert.deepEqual(noticeFor(entry({ actor: me, changes: [change("firewall/groups", me), change("ntp", bob)] }), onGroups), {
      toast: null, page: "forget",
    });
  });

  it("takes a restored archive and a discard for a change to every page that shows config", () => {
    assert.deepEqual(noticeFor(entry({ scope: "restore", changes: [] }), onNtp), { toast: "restored", page: "changed" });
    assert.deepEqual(noticeFor(entry({ scope: "discard", changes: [] }), onNtp), { toast: "discarded", page: "changed" });
    assert.deepEqual(noticeFor(entry({ scope: "restore", changes: [] }), nothingLoaded), { toast: "restored", page: null });
    assert.deepEqual(noticeFor(entry({ scope: "discard", actor: me, changes: [] }), onNtp), { toast: null, page: "changed" });
  });

  it("tells of a commit made at once but marks no page: it does not say which page it belongs to", () => {
    const direct = entry({ scope: "direct", changes: [change(null, bob)] });

    assert.deepEqual(noticeFor(direct, onGroups), { toast: "committed", page: null });
  });
});
