import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CommittedChange, HistoryEntry, PendingAuthor } from "./api/pending";
import { ConfigRevisions } from "./api/config-revisions";
import {
  CommitWatcher, TOAST_EVERY_MS, barFor, committedId, hearEvent, mayToast, noticeFor, notifyCommitted,
  onCommitted, pageName, toastFor, visitOf, type PageMark,
} from "./commit-signal";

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

  it("passes on an event of the stream that tells of a commit, and no other", () => {
    const heard: string[] = [];
    const off = onCommitted((id) => heard.push(id));

    hearEvent("pending_changes", null);
    hearEvent("config_committed", { id: "e7" });
    hearEvent("banner_state", { config_diff: null });
    hearEvent("config_committed", null);
    off();

    assert.deepEqual(heard, ["e7"]);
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
    // A neighbour of the frame's own /vyos/config is a page like any other.
    assert.equal(page("/vyos/config-sync")("config-sync"), true);
    assert.equal(page("/vyos/config-sync")(), true);
    // A read of a feature group's own directory is not a read of the screens under it.
    assert.equal(page("/vyos/vpn")("vpn/wireguard"), false);
    assert.equal(page("/vyos/vpn")("vpn"), true);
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

    assert.deepEqual(noticeFor(mine, onGroups), { toast: null, page: "committed" });
    assert.deepEqual(noticeFor(mine, page("/vyos/dhcp")), { toast: null, page: null });
  });

  it("does the same when someone else sent the commit that carried only the user's changes to the page", () => {
    const byBob = entry({ changes: [change("firewall/groups", me), change("ntp", bob)] });

    assert.deepEqual(noticeFor(byBob, onGroups), { toast: "committed", page: "committed" });
    assert.deepEqual(noticeFor(byBob, onNtp), { toast: "committed", page: "changed" });
  });

  it("marks the page when the user's own commit carried someone else's change to it", () => {
    const all = entry({ actor: me, changes: [change("firewall/groups", me), change("firewall/groups", bob), change("ntp", bob)] });

    assert.deepEqual(noticeFor(all, onGroups), { toast: null, page: "changed" });
    // Someone else's change went to another page: this one shows only the user's own.
    assert.deepEqual(noticeFor(entry({ actor: me, changes: [change("firewall/groups", me), change("ntp", bob)] }), onGroups), {
      toast: null, page: "committed",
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

describe("what a removal of pending changes means for this user", () => {
  const groupsPage = page("/vyos/firewall/groups");
  const removal = (over: Partial<HistoryEntry> = {}) => entry({ scope: "remove", status: "removed", changes: [change("firewall/groups", me)], ...over });

  it("tells the author, and marks the page that shows the change", () => {
    assert.deepEqual(noticeFor(removal(), groupsPage), { toast: "removed", page: "removed" });
    assert.deepEqual(noticeFor(removal(), page("/vyos/nat")), { toast: "removed", page: null });
  });

  it("says nothing to anyone else: not to who removed it, and not to a third user", () => {
    assert.deepEqual(noticeFor(removal({ changes: [change("firewall/groups", bob)] }), groupsPage), { toast: null, page: null });
    assert.deepEqual(noticeFor(removal({ actor: me, changes: [change("firewall/groups", bob)] }), groupsPage), { toast: null, page: null });
    assert.deepEqual(noticeFor(removal({ actor: me }), groupsPage), { toast: null, page: null });
  });

  it("marks the page only for the user's own change on it, among others' in the same entry", () => {
    const mixed = removal({ changes: [change("firewall/groups", bob), change("nat", me)] });
    assert.deepEqual(noticeFor(mixed, groupsPage), { toast: "removed", page: null });
    assert.deepEqual(noticeFor(mixed, page("/vyos/nat")), { toast: "removed", page: "removed" });
  });

  it("is not taken for a commit, whatever status a newer backend gives it", () => {
    assert.deepEqual(noticeFor(removal({ status: "applied", changes: [change("firewall/groups", bob)] }), groupsPage), { toast: null, page: null });
  });
});

describe("the watcher of commits", () => {
  const groups = (id: string, over: Partial<HistoryEntry> = {}) => entry({ id, ...over });

  /** A watcher on the firewall-groups page; `history` answers each request in turn (an Error is thrown). */
  const watching = (...answers: Array<HistoryEntry[] | Error | (() => Promise<HistoryEntry[]>)>) => {
    const seen = { asked: [] as number[], toasts: [] as string[], marks: [] as PageMark[], page: "/firewall/groups#1", now: 100_000, router: 0 };
    const watcher = new CommitWatcher({
      history: async (limit) => {
        seen.asked.push(limit);
        const answer = answers.shift() ?? [];
        if (answer instanceof Error) {
          throw answer;
        }
        return typeof answer === "function" ? answer() : answer;
      },
      pageShows: page("/vyos/firewall/groups"),
      page: () => seen.page,
      router: () => seen.router,
      now: () => seen.now,
      toast: (kind, told) => seen.toasts.push(`${kind}:${told.id}`),
      mark: (mark) => seen.marks.push(mark),
    });
    return { watcher, seen };
  };

  it("asks the history for the entry it hears of, tells of it and marks the page it reached", async () => {
    const { watcher, seen } = watching([groups("e2"), groups("e1")]);

    await watcher.heard("e2");

    assert.deepEqual(seen.asked, [11]);
    assert.deepEqual(seen.toasts, ["committed:e2"]);
    assert.deepEqual(seen.marks.map((mark) => [mark.page, mark.kind, mark.entry.id]), [["/firewall/groups#1", "changed", "e2"]]);
  });

  it("does nothing when the history cannot be read or does not show the entry, and goes on hearing", async () => {
    const { watcher, seen } = watching(new Error("403"), [groups("other")], [groups("e3")]);

    await watcher.heard("e1");
    await watcher.heard("e2");
    assert.deepEqual([seen.toasts, seen.marks], [[], []]);

    await watcher.heard("e3");
    assert.deepEqual(seen.toasts, ["committed:e3"]);
  });

  it("marks no page when the user went elsewhere, or the page loaded anew, while the history was asked for", async () => {
    for (const after of ["/service/ntp#1", "/firewall/groups#2"]) {
      const { watcher, seen } = watching(async () => {
        seen.page = after;
        return [groups("e1")];
      });

      await watcher.heard("e1");

      assert.deepEqual(seen.toasts, ["committed:e1"]);
      assert.deepEqual(seen.marks, []);
    }
  });

  it("tells nothing of the last router's commits once the session turned to another", async () => {
    const { watcher, seen } = watching(async () => {
      seen.router += 1;
      return [groups("e1", { status: "partial" })];
    }, [groups("e2")]);

    await watcher.heard("e1");
    assert.deepEqual([seen.toasts, seen.marks], [[], []]);

    await watcher.heard("e2"); // on the new router it goes on as before
    assert.deepEqual(seen.toasts, ["committed:e2"]);
  });

  it("asks once more for the commits that came while it was asking, oldest first", async () => {
    let release: (entries: HistoryEntry[]) => void = () => {};
    const { watcher, seen } = watching(
      () => new Promise<HistoryEntry[]>((resolve) => { release = resolve; }),
      [groups("e3", { status: "partial" }), groups("e2", { status: "unknown" }), groups("e1")],
    );

    const first = watcher.heard("e1");
    const second = watcher.heard("e2");
    const third = watcher.heard("e3");
    release([groups("e1")]);
    await Promise.all([first, second, third]);

    assert.deepEqual(seen.asked, [11, 12]);
    assert.deepEqual(seen.toasts, ["committed:e1", "unclean:e2", "unclean:e3"]);
    assert.deepEqual(seen.marks.map((mark) => mark.entry.id), ["e1", "e2", "e3"]);
  });

  it("never asks for more than fifty entries", async () => {
    let release: (entries: HistoryEntry[]) => void = () => {};
    const { watcher, seen } = watching(() => new Promise<HistoryEntry[]>((resolve) => { release = resolve; }));

    const all = [watcher.heard("first"), ...Array.from({ length: 60 }, (_, n) => watcher.heard(`e${n}`))];
    release([]);
    await Promise.all(all);

    assert.deepEqual(seen.asked, [11, 50]);
  });

  it("tells of clean commits once in ten seconds but marks the page each time, and always tells of an unclean one", async () => {
    const { watcher, seen } = watching([groups("e1")], [groups("e2")], [groups("e3", { status: "rejected" })], [groups("e4")], [groups("e5")]);

    await watcher.heard("e1");
    seen.now += TOAST_EVERY_MS - 1;
    await watcher.heard("e2");
    await watcher.heard("e3");
    await watcher.heard("e4"); // the unclean one did not start the pause anew
    seen.now += 1;
    await watcher.heard("e5");

    assert.deepEqual(seen.toasts, ["committed:e1", "unclean:e3", "committed:e5"]);
    assert.deepEqual(seen.marks.map((mark) => mark.entry.id), ["e1", "e2", "e3", "e4", "e5"]);
  });

  it("does not toast the user's own commit, and says when it put their changes on this page onto the router", async () => {
    const own = groups("e1", { actor: me, changes: [change("firewall/groups", me)] });
    const { watcher, seen } = watching([own]);

    await watcher.heard("e1");

    assert.deepEqual(seen.toasts, []);
    assert.deepEqual(seen.marks.map((mark) => mark.kind), ["committed"]);
  });

  it("marks the page for the user's own discard or restore too: most pages do not load the config again by themselves", async () => {
    const { watcher, seen } = watching([groups("e1", { scope: "discard", actor: me, changes: [] })]);

    await watcher.heard("e1");

    assert.deepEqual(seen.toasts, []);
    assert.deepEqual(seen.marks.map((mark) => mark.kind), ["changed"]);
  });

  it("does not take back that a page changed when the user's own commit follows, until the page is loaded anew", async () => {
    const own = (id: string) => groups(id, { actor: me, changes: [change("firewall/groups", me)] });
    const { watcher, seen } = watching([groups("e1")], [own("e2")], [own("e3")], [own("e3b")], [groups("e4")], [own("e5")]);

    await watcher.heard("e1"); // someone else's: changed
    await watcher.heard("e2"); // the user's own: the page still lacks e1
    seen.page = "/firewall/groups#2";
    await watcher.heard("e3"); // loaded anew: now only the user's own
    await watcher.heard("e3b"); // and once more: said again
    await watcher.heard("e4"); // changed replaces committed
    await watcher.heard("e5");

    assert.deepEqual(seen.marks.map((mark) => [mark.entry.id, mark.kind]), [["e1", "changed"], ["e3", "committed"], ["e3b", "committed"], ["e4", "changed"]]);
  });
});

describe("the watcher, of a removal", () => {
  const removal = (id: string) => entry({ id, scope: "remove", status: "removed", changes: [change("firewall/groups", me)] });
  const watching = (...answers: HistoryEntry[][]) => {
    const seen = { toasts: [] as string[], marks: [] as PageMark[], now: 100_000 };
    const watcher = new CommitWatcher({
      history: async () => answers.shift() ?? [],
      pageShows: page("/vyos/firewall/groups"),
      page: () => "/firewall/groups#1",
      router: () => 0,
      now: () => seen.now,
      toast: (kind, told) => seen.toasts.push(`${kind}:${told.id}`),
      mark: (mark) => seen.marks.push(mark),
    });
    return { watcher, seen };
  };

  it("always tells the author, also right after a commit toast, and does not start the pause", async () => {
    const { watcher, seen } = watching([entry({ id: "e1" })], [removal("r1")], [removal("r2")], [entry({ id: "e2" })], [entry({ id: "e3" })]);

    await watcher.heard("e1");
    seen.now += TOAST_EVERY_MS / 2;
    await watcher.heard("r1");
    await watcher.heard("r2");
    await watcher.heard("e2"); // still within the pause the first commit started
    seen.now += TOAST_EVERY_MS / 2;
    await watcher.heard("e3"); // ten seconds after the first commit, not after the removals

    assert.deepEqual(seen.toasts, ["committed:e1", "removed:r1", "removed:r2", "committed:e3"]);
  });

  it("lets the later of a removal and someone else's commit be what the bar says", async () => {
    const first = watching([entry({ id: "e1" })], [removal("r1")]);
    await first.watcher.heard("e1");
    await first.watcher.heard("r1");
    assert.deepEqual(first.seen.marks.map((mark) => [mark.kind, mark.entry.id]), [["changed", "e1"], ["removed", "r1"]]);

    const second = watching([removal("r1")], [entry({ id: "e1" })]);
    await second.watcher.heard("r1");
    await second.watcher.heard("e1");
    assert.deepEqual(second.seen.marks.map((mark) => [mark.kind, mark.entry.id]), [["removed", "r1"], ["changed", "e1"]]);
  });

  it("keeps saying the change was removed when a commit of the user's own changes follows", async () => {
    const own = entry({ id: "e1", changes: [change("firewall/groups", me)] });
    const { watcher, seen } = watching([removal("r1")], [own]);

    await watcher.heard("r1");
    await watcher.heard("e1");

    assert.deepEqual(seen.marks.map((mark) => [mark.kind, mark.entry.id]), [["removed", "r1"]]);
  });
});

describe("what the bar says", () => {
  const mark = (kind: PageMark["kind"], over: Partial<HistoryEntry> = {}): PageMark => ({ page: "/p#0#1", kind, entry: entry(over) });

  it("is shown only for the page, the visit and the load it was made for", () => {
    assert.equal(pageName("/p", 0, 1), "/p#0#1");
    assert.notEqual(barFor(mark("changed"), pageName("/p", 0, 1)), null);
    assert.equal(barFor(mark("changed"), pageName("/q", 0, 1)), null);
    assert.equal(barFor(mark("changed"), pageName("/p", 1, 1)), null);
    assert.equal(barFor(mark("changed"), pageName("/p", 0, 2)), null);
    assert.equal(barFor(null, pageName("/p", 0, 1)), null);
  });

  it("counts leaving a page and coming back as another visit", () => {
    const first = { pathname: "/p", count: 0 };

    assert.equal(visitOf(first, "/p"), first);
    assert.deepEqual(visitOf(first, "/q"), { pathname: "/q", count: 1 });
    assert.deepEqual(visitOf(visitOf(first, "/q"), "/p"), { pathname: "/p", count: 2 });
  });

  it("names who committed, restored or discarded, and not the user themselves", () => {
    assert.deepEqual(barFor(mark("changed"), "/p#0#1"), { title: "pageChanged", by: "committedBy", hint: "reloadToSee" });
    assert.deepEqual(barFor(mark("changed", { scope: "restore" }), "/p#0#1"), { title: "pageChanged", by: "restoredBy", hint: "reloadToSee" });
    assert.deepEqual(barFor(mark("changed", { scope: "discard" }), "/p#0#1"), { title: "pageChanged", by: "discardedBy", hint: "reloadToSee" });
    assert.deepEqual(barFor(mark("changed", { scope: "discard", actor: me }), "/p#0#1"), { title: "pageChanged", by: null, hint: "reloadToSee" });
    assert.deepEqual(barFor(mark("committed"), "/p#0#1"), { title: "pageCommitted", by: "committedBy", hint: "reloadToChange" });
    assert.deepEqual(barFor(mark("committed", { actor: me }), "/p#0#1"), { title: "pageCommitted", by: null, hint: "reloadToChange" });
    assert.deepEqual(barFor(mark("removed", { scope: "remove" }), "/p#0#1"), { title: "pageRemoved", by: "removedBy", hint: "reloadToChange" });
  });

  it("gives each kind of toast its own words, and an unclean commit an error", () => {
    assert.deepEqual(toastFor("committed"), { variant: "info", title: "committedTitle", message: "changedMessage" });
    assert.deepEqual(toastFor("restored"), { variant: "info", title: "restoredTitle", message: "changedMessage" });
    assert.deepEqual(toastFor("discarded"), { variant: "info", title: "discardedTitle", message: "changedMessage" });
    assert.deepEqual(toastFor("unclean"), { variant: "error", title: "uncleanTitle", message: "uncleanMessage" });
    assert.deepEqual(toastFor("removed"), { variant: "info", title: "removedTitle", message: "removedMessage" });
  });

  it("has every word it can ask for in both languages", async () => {
    const { readFileSync } = await import("node:fs");
    // Every key the component can ask for, with the values it passes.
    const words: Record<string, string[]> = {
      committedTitle: ["name"], restoredTitle: ["name"], discardedTitle: ["name"], uncleanTitle: ["name"],
      removedTitle: ["name"], changedMessage: [], uncleanMessage: [], removedMessage: [],
      pageChanged: [], pageCommitted: [], pageRemoved: [],
      committedBy: ["name"], restoredBy: ["name"], discardedBy: ["name"], removedBy: ["name"],
      reloadToSee: [], reloadToChange: [], reload: [], dismiss: [],
    };
    const placeholders = (message: string) =>
      [...new Set([...message.matchAll(/\{(\w+)(?=[,}])/g)].map((found) => found[1]))].sort();
    for (const language of ["en", "zh-CN"]) {
      const messages = JSON.parse(readFileSync(`messages/${language}/configChanges.json`, "utf8")).commitNotice;
      assert.deepEqual(Object.keys(messages).sort(), Object.keys(words).sort(), language);
      for (const [key, values] of Object.entries(words)) {
        assert.deepEqual(placeholders(messages[key]), values, `${language} ${key}`);
      }
    }
  });
});

describe("an answer that comes after the browser moved on", () => {
  it("is not the new page's: it shows nothing of it", () => {
    const revisions = new ConfigRevisions();
    const begun = revisions.begin("/a");
    revisions.begin("/b");

    revisions.record("/vyos/ntp/config", "rev-1", begun);

    assert.equal(revisions.shows("ntp"), false);
    assert.equal(revisions.shows(), false);
    assert.equal(revisions.baseFor("/vyos/ntp/batch"), undefined);
  });
});

describe("the page's load", () => {
  it("tells its listeners each time what was loaded stops counting", () => {
    const revisions = new ConfigRevisions();
    const loads: number[] = [];
    const off = revisions.onLoad(() => loads.push(revisions.load));
    const first = revisions.load;

    revisions.begin("/a"); // a first page: what was loaded before (nothing) is forgotten
    revisions.begin("/a");
    revisions.begin("/b");
    revisions.clear();
    off();
    revisions.clear();

    assert.deepEqual(loads, [first + 1, first + 2, first + 3]);
  });
});
