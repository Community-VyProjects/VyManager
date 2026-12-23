import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import type {
  Instance,
  RouterAccessChange,
  RouterAccessPlan,
  RouterAccessReason,
  RouterAccessRemoval,
  RouterAccessResult,
  RouterAccessStep,
} from "@/lib/api/session";
import {
  ALL_ACCEPTED,
  MANAGED_SSH_USER,
  STEP_IDS,
  ROW_AFTER_REMOVAL,
  deleteInstance,
  deleteSite,
  deleteStopText,
  failureText,
  keyRemovalOffered,
  nextAction,
  planView,
  reasonKey,
  removalStopText,
  removeRouterKey,
  resultView,
  routerAccessRequest,
  rowOfPlan,
  setupAction,
  setupFinished,
  siteDeleteStopText,
  siteKeyRemovals,
  sshStatus,
  sshUnavailable,
  sshUserKind,
  type PlanView,
  type ResultView,
} from "./router-access";
import { emptyInstanceDraft, instanceDraftFrom, setupFieldsUnsaved } from "./sites-form";

const REASONS: RouterAccessReason[] = [
  "unreachable",
  "refused",
  "certificate",
  "rejected",
  "conflict",
  "commit_confirm_pending",
  "not_staged",
  "already_pending",
  "confirm_failed",
  "ssh_unreachable",
  "ssh_login",
  "ssh_host_key",
  "key_storage",
  "instance_changed",
  "busy",
];

// A change the router already holds comes without commands.
const graphql = (needed: boolean): RouterAccessChange => ({
  id: "graphql",
  needed,
  commands: needed ? ["set service https api graphql", "set service https api graphql authentication type key"] : [],
});
const ssh = (needed: boolean): RouterAccessChange => ({
  id: "ssh",
  needed,
  commands: needed
    ? [
        "set system login user vymanager authentication public-keys vymanager-i1 type ssh-ed25519",
        "set system login user vymanager authentication public-keys vymanager-i1 key <key>",
      ]
    : [],
});

const plan = (changes: RouterAccessChange[], fields: Partial<RouterAccessPlan> = {}): RouterAccessPlan => ({
  managed_user: "vymanager",
  ssh_username: null,
  custom_user: false,
  has_key: false,
  key_configured: false,
  api: { ok: true, reason: null, detail: null },
  changes,
  ...fields,
});

const step = (id: RouterAccessStep["id"], status: RouterAccessStep["status"], fields: Partial<RouterAccessStep> = {}) => ({
  id,
  status,
  reason: null,
  detail: null,
  ...fields,
});
const result = (steps: RouterAccessStep[], keyConfigured = false): RouterAccessResult => ({
  steps,
  key_configured: keyConfigured,
});

const row = (ssh_username: string | null | undefined, ssh_key_configured: boolean, is_active = true) => ({
  ssh_username,
  ssh_key_configured,
  is_active,
});

const instance = (id: string, fields: Partial<Instance> = {}): Instance => ({
  id,
  site_id: "site-1",
  name: `edge-${id}`,
  host: "192.0.2.1",
  port: 443,
  protocol: "https",
  verify_ssl: false,
  vyos_version: "1.5",
  is_active: true,
  ssh_port: 22,
  ssh_username: null,
  ssh_key_configured: false,
  commit_confirm_enabled: false,
  commit_confirm_minutes: 5,
  timeout: 10,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  ...fields,
});

describe("whose SSH user an instance has", () => {
  it("is not set while no username is stored, whatever the key's state", () => {
    assert.equal(sshUserKind(row(null, false)), "unset");
    assert.equal(sshUserKind(row(undefined, false)), "unset");
    assert.equal(sshUserKind(row("", false)), "unset");
    assert.equal(sshUserKind(row(null, true)), "unset");
  });

  it("is the setup's own once the managed user is stored", () => {
    assert.equal(sshUserKind(row("vymanager", false)), "managed");
    assert.equal(sshUserKind(row("vymanager", true)), "managed");
  });

  it("is the administrator's own for any other username, whatever the key's state", () => {
    assert.equal(sshUserKind(row("vyos", false)), "custom");
    assert.equal(sshUserKind(row("ops", true)), "custom");
    // The backend compares the stored text as it is.
    assert.equal(sshUserKind(row("Vymanager", false)), "custom");
    assert.equal(sshUserKind(row("vymanager ", false)), "custom");
  });

  it("names the user the backend creates", () => {
    const backend = fileURLToPath(new URL("../../../../backend/router_access.py", import.meta.url));
    // The frontend image is built without the backend directory.
    if (!existsSync(backend)) return;
    assert.match(readFileSync(backend, "utf8"), new RegExp(`^MANAGED_USER = "${MANAGED_SSH_USER}"$`, "m"));
  });

  it("is read from a plan, and is not set again after a removal", () => {
    assert.deepEqual(rowOfPlan(plan([], { ssh_username: "vymanager", key_configured: true })), {
      ssh_username: "vymanager",
      ssh_key_configured: true,
    });
    assert.deepEqual(rowOfPlan(plan([])), { ssh_username: null, ssh_key_configured: false });
    assert.equal(sshUserKind(ROW_AFTER_REMOVAL), "unset");
    assert.equal(ROW_AFTER_REMOVAL.ssh_key_configured, false);
  });
});

describe("the SSH unavailable mark of the instance list", () => {
  it("is shown until an SSH login with the instance's key has worked", () => {
    assert.equal(sshUnavailable(row(null, false)), true);
    assert.equal(sshUnavailable(row("vymanager", false)), true);
    assert.equal(sshUnavailable(row("ops", false)), true);
    assert.equal(sshUnavailable(row("vymanager", true)), false);
    assert.equal(sshUnavailable(row(null, true)), false);
  });

  it("is one badge in the cards and the table, a button only for a user who may edit the instance", () => {
    for (const name of ["InstanceCard", "InstanceTableView"]) {
      const source = readFileSync(`src/components/sites/${name}.tsx`, "utf8");
      assert.match(source, /\{sshUnavailable\(instance\) && \(\n\s*<SshUnavailableBadge\b/, name);
      const badges = tags(`src/components/sites/${name}.tsx`).filter((tag) => tag.name === "SshUnavailableBadge");
      assert.ok(badges.length > 0, name);
      for (const shown of badges) {
        assert.equal(shown.attributes.get("onOpen"), '{canManage ? () => onEdit(instance, "ssh") : undefined}', name);
        assert.equal(shown.attributes.get("disabled"), "{busy}", name);
      }
      assert.doesNotMatch(source, /routerAccess\.sshUnavailable/, name);
    }
    const badge = readFileSync("src/components/sites/SshUnavailableBadge.tsx", "utf8");
    assert.match(badge, /if \(!onOpen\) \{\n\s*return \(\n\s*<Badge variant="outline" className=\{TONE\}>/);
    assert.match(badge, /<button type="button" onClick=\{onOpen\} disabled=\{disabled\}>/);
  });

  it("opens the instance dialog on its SSH tab", () => {
    const page = readFileSync("src/app/sites/page.tsx", "utf8");
    assert.match(page, /setInstanceEditor\(\(previous\) => \(\{ key: previous\.key \+ 1, existing, tab \}\)\);/);
    assert.match(page, /initialTab=\{instanceEditor\.tab\}/);
    assert.ok(page.split("onEdit={openInstanceEditor}").length - 1 >= 2);
  });
});

describe("taking the key off the router before a delete", () => {
  it("is offered for every active instance that is not on a user of the administrator's own", () => {
    assert.equal(keyRemovalOffered(row("vymanager", true)), true);
    assert.equal(keyRemovalOffered(row("vymanager", false)), true);
    // The route also takes a row with no username: it sends nothing when the router holds nothing.
    assert.equal(keyRemovalOffered(row(null, true)), true);
    assert.equal(keyRemovalOffered(row("", false)), true);
    assert.equal(keyRemovalOffered(row("ops", true)), false);
    assert.equal(keyRemovalOffered(row("vyos", false)), false);
  });

  it("is not offered for an inactive instance, whose router the backend refuses to talk to", () => {
    assert.equal(keyRemovalOffered(row("vymanager", true, false)), false);
    assert.equal(keyRemovalOffered(row(null, false, false)), false);
  });

  it("covers those instances of a site, by id and name", () => {
    const listed = [
      instance("a", { ssh_username: "vymanager" }),
      instance("b", { ssh_username: "ops" }),
      instance("c"),
      instance("d", { ssh_username: "vymanager", is_active: false }),
    ];
    assert.deepEqual(siteKeyRemovals(listed), [
      { id: "a", name: "edge-a" },
      { id: "c", name: "edge-c" },
    ]);
    assert.deepEqual(siteKeyRemovals([]), []);
  });

  const removed: RouterAccessRemoval = { success: true, reason: null, detail: null };
  const refused: RouterAccessRemoval = { success: false, reason: "rejected", detail: "user in use" };

  /** A service that answers each instance's removal from `removals` and records every call. */
  const service = (removals: Record<string, RouterAccessRemoval | Error>, deleted: unknown = { success: true, message: "" }) => {
    const calls: string[] = [];
    const end = async (call: string) => {
      calls.push(call);
      if (deleted instanceof Error) throw deleted;
      return deleted as { success: boolean; message: string };
    };
    return {
      calls,
      removeRouterAccess: async (id: string) => {
        calls.push(`remove ${id}`);
        const removal = removals[id] ?? removed;
        if (removal instanceof Error) throw removal;
        return removal;
      },
      deleteInstance: (id: string) => end(`delete ${id}`),
      deleteSite: (id: string) => end(`delete site ${id}`),
    };
  };

  it("answers nothing for a key that is off the router, the refusal or the failed request otherwise", async () => {
    assert.equal(await removeRouterKey("i1", service({})), null);
    assert.deepEqual(await removeRouterKey("i1", service({ i1: refused })), {
      refusal: { reason: "rejected", detail: "user in use" },
    });
    const failure = new Error("down");
    assert.deepEqual(await removeRouterKey("i1", service({ i1: failure })), { error: failure });
  });

  it("takes the key off the router first, then deletes the instance", async () => {
    const calls = service({});
    assert.equal(await deleteInstance("i1", true, calls), null);
    assert.deepEqual(calls.calls, ["remove i1", "delete i1"]);
  });

  it("only deletes the instance when the box is unticked or the offer was not made", async () => {
    const calls = service({});
    assert.equal(await deleteInstance("i1", false, calls), null);
    assert.deepEqual(calls.calls, ["delete i1"]);
  });

  it("deletes nothing when the router does not give the key up, or the removal request fails", async () => {
    const calls = service({ i1: refused });
    assert.deepEqual(await deleteInstance("i1", true, calls), {
      at: "removal",
      stop: { refusal: { reason: "rejected", detail: "user in use" } },
    });
    assert.deepEqual(calls.calls, ["remove i1"]);
    const failure = new Error("down");
    const failing = service({ i1: failure });
    assert.deepEqual(await deleteInstance("i1", true, failing), { at: "removal", stop: { error: failure } });
    assert.deepEqual(failing.calls, ["remove i1"]);
  });

  it("says whether the key was removed before a delete that failed", async () => {
    const failure = new Error("gone");
    assert.deepEqual(await deleteInstance("i1", true, service({}, failure)), { at: "delete", error: failure, keyRemoved: true });
    assert.deepEqual(await deleteInstance("i1", false, service({}, failure)), { at: "delete", error: failure, keyRemoved: false });
  });

  const sites = [
    { id: "a", name: "edge-a" },
    { id: "b", name: "edge-b" },
    { id: "c", name: "edge-c" },
  ];

  it("takes a site's keys off one instance at a time, then deletes the site", async () => {
    const calls = service({});
    assert.equal(await deleteSite("s1", sites, calls), null);
    assert.deepEqual(calls.calls, ["remove a", "remove b", "remove c", "delete site s1"]);
    const plain = service({});
    assert.equal(await deleteSite("s1", [], plain), null);
    assert.deepEqual(plain.calls, ["delete site s1"]);
  });

  it("stops a site delete at the first key that stays, naming its instance and counting the keys gone", async () => {
    const calls = service({ b: refused });
    assert.deepEqual(await deleteSite("s1", sites, calls), {
      at: "removal",
      instanceName: "edge-b",
      stop: { refusal: { reason: "rejected", detail: "user in use" } },
      removed: 1,
    });
    assert.deepEqual(calls.calls, ["remove a", "remove b"]);
    const first = await deleteSite("s1", sites, service({ a: new Error("down") }));
    assert.equal(first?.removed, 0);
  });

  it("counts the keys gone when the site delete itself fails", async () => {
    const failure = new Error("gone");
    assert.deepEqual(await deleteSite("s1", sites, service({}, failure)), { at: "delete", error: failure, removed: 3 });
    assert.deepEqual(await deleteSite("s1", [], service({}, failure)), { at: "delete", error: failure, removed: 0 });
  });

  const text = {
    reason: (key: string) => `<${key}>`,
    removeFailed: "remove failed",
    deleteFailed: "delete failed",
    untick: "untick to delete anyway",
    keyRemoved: "key removed, nothing deleted",
    forInstance: (name: string, failure: string) => `${name}: ${failure}`,
  };
  const answered = { message: "HTTP error! status: 403", status: 403, details: { detail: "Admin access required" } };
  // The API client's own English is never shown.
  const transport = { message: "Network error occurred", status: 0 };

  it("tells a removal's stop as the translated reason with the router's text, or the backend's own text", () => {
    assert.equal(removalStopText({ refusal: { reason: "rejected", detail: "line 1\nline 2" } }, text), "<rejected>\nline 1\nline 2");
    assert.equal(removalStopText({ refusal: { reason: "already_pending", detail: null } }, text), "<alreadyPending>");
    assert.equal(removalStopText({ error: answered }, text), "Admin access required");
    assert.equal(removalStopText({ error: transport }, text), "remove failed");
  });

  it("adds to a removal that stopped an instance delete that unticking the option deletes without it", () => {
    assert.equal(
      deleteStopText({ at: "removal", stop: { refusal: { reason: "busy", detail: null } } }, text),
      "<busy>\nuntick to delete anyway",
    );
    assert.equal(deleteStopText({ at: "removal", stop: { error: transport } }, text), "remove failed\nuntick to delete anyway");
  });

  it("says that the key is gone when the instance delete failed after the removal, and only then", () => {
    assert.equal(
      deleteStopText({ at: "delete", error: transport, keyRemoved: true }, text),
      "delete failed\nkey removed, nothing deleted",
    );
    assert.equal(deleteStopText({ at: "delete", error: transport, keyRemoved: false }, text), "delete failed");
    assert.equal(deleteStopText({ at: "delete", error: answered, keyRemoved: false }, text), "Admin access required");
    assert.equal(deleteStopText({ at: "delete", error: new Error("boom"), keyRemoved: false }, text), "delete failed");
  });

  it("names the instance whose key stopped a site delete, and says so when earlier keys are gone", () => {
    const stop = { refusal: { reason: "ssh_login", detail: null } };
    assert.equal(
      siteDeleteStopText({ at: "removal", instanceName: "edge-b", stop, removed: 0 }, text),
      "edge-b: <sshLogin>\nuntick to delete anyway",
    );
    assert.equal(
      siteDeleteStopText({ at: "removal", instanceName: "edge-b", stop, removed: 2 }, text),
      "edge-b: <sshLogin>\nuntick to delete anyway\nkey removed, nothing deleted",
    );
    assert.equal(siteDeleteStopText({ at: "delete", error: transport, removed: 0 }, text), "delete failed");
    assert.equal(
      siteDeleteStopText({ at: "delete", error: transport, removed: 1 }, text),
      "delete failed\nkey removed, nothing deleted",
    );
  });

  it("is a checkbox of the page's one confirm, ticked each time it opens, for an instance and for a site", () => {
    const page = readFileSync("src/app/sites/page.tsx", "utf8");
    assert.match(page, /const \[removeKey, setRemoveKey\] = useState\(true\);/);
    assert.match(page, /setConfirmSubject\(subject\);\n\s*setRemoveKey\(true\);\n\s*setConfirmOpen\(true\);/);
    assert.match(
      page,
      /option: subject\.keyRemovalOffered\n\s*\? \{\n\s*label: t\("routerAccess\.removeKey", \{ user: MANAGED_SSH_USER \}\),\n\s*checked: removeKey,\n\s*onCheckedChange: setRemoveKey,\n\s*\}\n\s*: undefined,/,
    );
    assert.match(page, /await deleteInstance\(subject\.id, subject\.keyRemovalOffered && removeKey\);/);
    assert.match(
      page,
      /subject\.keyRemovals\.length > 0\n\s*\? \{\n\s*label: t\("routerAccess\.removeKeys", \{ user: MANAGED_SSH_USER \}\),\n\s*checked: removeKey,\n\s*onCheckedChange: setRemoveKey,\n\s*\}\n\s*: undefined,/,
    );
    assert.match(page, /await deleteSite\(subject\.id, removeKey \? subject\.keyRemovals : \[\]\);/);
    assert.match(page, /keyRemovals: siteKeyRemovals\(listed \?\? \[\]\),/);
  });

  it("reloads the list when keys are gone and nothing was deleted", () => {
    const page = readFileSync("src/app/sites/page.tsx", "utf8");
    assert.match(page, /if \(stop\.at === "delete" && stop\.keyRemoved\) handleInstanceSuccess\(\);\n\s*throw new Error\(/);
    assert.match(page, /if \(stop\.removed > 0\) reloadInstances\(\);\n\s*throw new Error\(/);
  });
});

describe("the SSH line and the button of a saved instance", () => {
  const ran = (sshFailed: boolean, sshWorked: boolean) => ({ sshFailed, sshWorked });

  it("says whether the SSH login works, and nothing for a user of the administrator's own", () => {
    assert.equal(sshStatus(row(null, false), null), "sshUnavailable");
    assert.equal(sshStatus(row("vymanager", false), null), "sshUnavailable");
    assert.equal(sshStatus(row("vymanager", true), null), "sshWorks");
    assert.equal(sshStatus(row("ops", false), null), null);
    assert.equal(sshStatus(row("ops", true), null), null);
    assert.equal(sshStatus(row("ops", true), ran(true, false)), null);
  });

  it("claims no tested login for a key marked configured on a row with no username", () => {
    assert.equal(sshStatus(row(null, true), null), "sshKeyMarked");
    assert.equal(sshStatus(row("", true), null), "sshKeyMarked");
  });

  it("goes by a login the setup just tried, whatever the row holds", () => {
    // A key marked by hand does not make a failed login as the managed user work.
    assert.equal(sshStatus(row(null, true), ran(true, false)), "sshUnavailable");
    assert.equal(sshStatus(row("vymanager", true), ran(true, false)), "sshUnavailable");
    assert.equal(sshStatus(row(null, false), ran(false, true)), "sshWorks");
    assert.equal(sshStatus(row(null, true), ran(false, true)), "sshWorks");
    // A run that did not try the login leaves the row's word.
    assert.equal(sshStatus(row("vymanager", true), ran(false, false)), "sshWorks");
    assert.equal(sshStatus(row(null, true), ran(false, false)), "sshKeyMarked");
    assert.equal(sshStatus(row(null, false), ran(false, false)), "sshUnavailable");
  });

  it("offers Set up before the setup ran, Retry once its user is stored and the login has not worked", () => {
    assert.equal(setupAction(row(null, false)), "setUp");
    assert.equal(setupAction(row("", false)), "setUp");
    assert.equal(setupAction(row("vymanager", false)), "retry");
  });

  it("offers a check where SSH is not in question", () => {
    assert.equal(setupAction(row("vymanager", true)), "check");
    assert.equal(setupAction(row(null, true)), "check");
    assert.equal(setupAction(row("ops", false)), "check");
    assert.equal(setupAction(row("ops", true)), "check");
  });

  it("waits for the save while the draft changes a field the setup reads", () => {
    const saved = instance("i1", { ssh_username: "vymanager" });
    const draft = instanceDraftFrom(saved);
    assert.equal(setupFieldsUnsaved(saved, draft), false);
    for (const change of [
      { sshUsername: "" },
      { sshPort: "2222" },
      { host: "192.0.2.9" },
      { port: "8443" },
      { protocol: "http" },
      { apiKey: "another-key" },
      { verifySsl: true },
      { timeout: "30" },
      { isActive: false },
    ]) {
      assert.equal(setupFieldsUnsaved(saved, { ...draft, ...change }), true, JSON.stringify(change));
    }
    // What the setup does not read does not hold it up.
    for (const change of [{ name: "renamed" }, { description: "border" }, { vyosVersion: "1.4" }, { commitConfirmEnabled: true }]) {
      assert.equal(setupFieldsUnsaved(saved, { ...draft, ...change }), false, JSON.stringify(change));
    }
    assert.deepEqual(Object.keys(emptyInstanceDraft()).sort(), Object.keys(draft).sort());
  });

  it("is told so by the dialog in one line, for the row as it is now", () => {
    const modal = readFileSync("src/components/sites/InstanceModal.tsx", "utf8");
    assert.match(modal, /blocked=\{setupFieldsUnsaved\(current, draft\) \? t\("routerAccess\.saveFirst"\) : null\}/);
    assert.match(modal, /const current = existing \? \{ \.\.\.existing, \.\.\.sshRow \} : null;/);
    assert.match(modal, /saved=\{sshRow\}\n\s*onRowChange=\{takeSshRow\}/);
    const panel = readFileSync(PANEL, "utf8");
    // Where there is nothing to press the line is not shown.
    assert.match(panel, /\{blocked && \(next \|\| managed\) && <p className="text-sm text-muted-foreground">\{blocked\}<\/p>\}/);
  });
});

describe("a failure's reason", () => {
  it("has a message key for every reason code, each of its own", () => {
    const keys = REASONS.map(reasonKey);
    assert.equal(new Set(keys).size, REASONS.length);
    assert.equal(keys.includes("unknown"), false);
    assert.equal(reasonKey("commit_confirm_pending"), "commitConfirmPending");
    assert.equal(reasonKey("ssh_host_key"), "sshHostKey");
  });

  it("is the plain failure for a code this version does not know, never the raw code", () => {
    assert.equal(reasonKey("quota_exceeded"), "unknown");
    assert.equal(reasonKey(""), "unknown");
    assert.equal(reasonKey(null), "unknown");
    assert.equal(reasonKey(undefined), "unknown");
    // Names every object has are not reason codes.
    assert.equal(reasonKey("constructor"), "unknown");
    assert.equal(reasonKey("toString"), "unknown");
  });

  it("lists the backend's reason codes", () => {
    const backend = fileURLToPath(new URL("../../../../backend/router_access.py", import.meta.url));
    if (!existsSync(backend)) return;
    const source = readFileSync(backend, "utf8");
    for (const reason of REASONS) assert.match(source, new RegExp(`= "${reason}"$`, "m"), reason);
  });

  it("has a line in both languages for every key, with nothing to fill in", () => {
    for (const language of ["en", "zh-CN"]) {
      const words = JSON.parse(readFileSync(`messages/${language}/sites.json`, "utf8")).routerAccess.reasons;
      assert.deepEqual(Object.keys(words), [...REASONS.map(reasonKey), "unknown"].sort(), language);
      for (const [key, line] of Object.entries(words)) {
        assert.equal(typeof line, "string", `${language} ${key}`);
        assert.doesNotMatch(line as string, /[{}]/, `${language} ${key}`);
      }
    }
  });

  it("is shown with the router's own lines under it", () => {
    const say = (key: string) => `<${key}>`;
    assert.equal(failureText({ reason: "rejected", detail: "a\nb" }, say), "<rejected>\na\nb");
    assert.equal(failureText({ reason: "ssh_login", detail: null }, say), "<sshLogin>");
    assert.equal(failureText({ reason: "ssh_login", detail: "" }, say), "<sshLogin>");
    assert.equal(failureText({ reason: null, detail: "only text" }, say), "<unknown>\nonly text");
  });
});

describe("the changes of a plan", () => {
  it("sends a change only while it is needed and ticked, and asks for the login when the key will be there", () => {
    const both = plan([graphql(true), ssh(true)]);
    assert.deepEqual(routerAccessRequest(both, ALL_ACCEPTED), { graphql: true, ssh: true, test_ssh: true });
    assert.deepEqual(routerAccessRequest(both, { graphql: false, ssh: true }), { graphql: false, ssh: true, test_ssh: true });
    assert.deepEqual(routerAccessRequest(both, { graphql: true, ssh: false }), { graphql: true, ssh: false, test_ssh: false });
    assert.deepEqual(routerAccessRequest(both, { graphql: false, ssh: false }), { graphql: false, ssh: false, test_ssh: false });
  });

  it("never sends a change the router already holds as accepted, and still asks for the login", () => {
    const held = plan([graphql(false), ssh(false)]);
    assert.deepEqual(routerAccessRequest(held, ALL_ACCEPTED), { graphql: false, ssh: false, test_ssh: true });
    // The tick of a change that is not shown with one is not read.
    assert.deepEqual(routerAccessRequest(held, { graphql: false, ssh: false }), { graphql: false, ssh: false, test_ssh: true });
    const mixed = plan([graphql(true), ssh(false)]);
    assert.deepEqual(routerAccessRequest(mixed, ALL_ACCEPTED), { graphql: true, ssh: false, test_ssh: true });
  });

  it("asks for nothing over SSH for an instance with its own user, which has no SSH change", () => {
    const custom = plan([graphql(true)], { custom_user: true, ssh_username: "ops" });
    assert.deepEqual(routerAccessRequest(custom, ALL_ACCEPTED), { graphql: true, ssh: false, test_ssh: false });
    // Also if a plan listed one for it.
    const listed = plan([graphql(false), ssh(false)], { custom_user: true, ssh_username: "ops" });
    assert.equal(routerAccessRequest(listed, ALL_ACCEPTED).test_ssh, false);
    assert.deepEqual(routerAccessRequest(plan([]), ALL_ACCEPTED), { graphql: false, ssh: false, test_ssh: false });
  });

  it("leaves out a change of a newer backend it can neither name nor send", () => {
    const newer = plan([graphql(true), { id: "ntp", needed: true, commands: ["set service ntp"] } as unknown as RouterAccessChange]);
    const view = planView(newer, ALL_ACCEPTED);
    assert.equal(view.kind, "changes");
    assert.deepEqual(view.kind === "changes" && view.changes.map((change) => change.id), ["graphql"]);
    assert.deepEqual(routerAccessRequest(newer, ALL_ACCEPTED), { graphql: true, ssh: false, test_ssh: false });
  });
});

describe("what a plan shows", () => {
  it("is the failed API test, with its reason and the router's text", () => {
    const failed = plan([], { api: { ok: false, reason: "refused", detail: "bad key" } });
    assert.deepEqual(planView(failed, ALL_ACCEPTED), {
      kind: "apiFailed",
      failure: { reason: "refused", detail: "bad key" },
    });
  });

  it("lists each change with its commands and its tick, and applies while a needed one is ticked", () => {
    const view = planView(plan([graphql(false), ssh(true)]), ALL_ACCEPTED);
    assert.deepEqual(view, {
      kind: "changes",
      changes: [
        { ...graphql(false), ticked: true },
        { ...ssh(true), ticked: true },
      ],
      action: "apply",
    });
  });

  it("has nothing to apply once every needed change is opted out of", () => {
    const view = planView(plan([graphql(true), ssh(true)]), { graphql: false, ssh: false });
    assert.equal(view.kind === "changes" && view.action, null);
    const one = planView(plan([graphql(true), ssh(true)]), { graphql: false, ssh: true });
    assert.equal(one.kind === "changes" && one.action, "apply");
  });

  it("only tries the SSH login when the key is on the router and has not worked yet", () => {
    const retry = plan([graphql(false), ssh(false)], { has_key: true, ssh_username: "vymanager" });
    const view = planView(retry, ALL_ACCEPTED);
    assert.equal(view.kind === "changes" && view.action, "testSsh");
    // An unticked needed change beside it leaves the login to try.
    const beside = planView(plan([graphql(true), ssh(false)]), { graphql: false, ssh: true });
    assert.equal(beside.kind === "changes" && beside.action, "testSsh");
  });

  it("offers the login for a row from before whose key is marked configured for another login", () => {
    // The key is under the managed user on the router, and the row has not logged in as that user yet.
    for (const ssh_username of [null, "vyos"]) {
      const before = plan([graphql(false), ssh(false)], { has_key: true, key_configured: true, ssh_username });
      const view = planView(before, ALL_ACCEPTED);
      assert.equal(view.kind === "changes" && view.action, "testSsh", String(ssh_username));
    }
  });

  it("has nothing to do when the router holds every change and the login as the managed user works", () => {
    const done = plan([graphql(false), ssh(false)], { has_key: true, key_configured: true, ssh_username: "vymanager" });
    assert.deepEqual(planView(done, ALL_ACCEPTED), { kind: "nothingToDo" });
    // An instance with its own user has no SSH change: GraphQL in place is all there is.
    assert.deepEqual(planView(plan([graphql(false)], { custom_user: true }), ALL_ACCEPTED), { kind: "nothingToDo" });
  });

  it("still lists a needed change when the key works", () => {
    const working = { key_configured: true, ssh_username: "vymanager" };
    const view = planView(plan([graphql(true), ssh(false)], working), ALL_ACCEPTED);
    assert.equal(view.kind === "changes" && view.action, "apply");
    // Opted out of, it leaves nothing to press.
    const left = planView(plan([graphql(true), ssh(false)], working), { graphql: false, ssh: true });
    assert.equal(left.kind === "changes" && left.action, null);
  });
});

describe("what a result shows", () => {
  it("is the four steps in the order they run, whatever order the answer has", () => {
    assert.deepEqual(STEP_IDS, ["api", "commit", "confirm", "ssh"]);
    const view = resultView(result([step("ssh", "ok"), step("confirm", "skipped"), step("commit", "ok"), step("api", "ok")], true));
    assert.deepEqual(view.steps.map((shown) => shown.id), ["api", "commit", "confirm", "ssh"]);
    assert.equal(view.failed, false);
    assert.equal(view.sshFailed, false);
    assert.equal(view.sshWorked, true);
  });

  it("gives a failed step its reason and the router's text, and no other step one", () => {
    const view = resultView(
      result([
        step("api", "ok"),
        step("commit", "failed", { reason: "rejected", detail: "Configuration path is not valid" }),
        step("confirm", "skipped", { reason: "rejected" }),
        step("ssh", "skipped"),
      ]),
    );
    assert.deepEqual(view.steps.map((shown) => shown.failure), [
      null,
      { reason: "rejected", detail: "Configuration path is not valid" },
      null,
      null,
    ]);
    assert.equal(view.failed, true);
    assert.equal(view.sshFailed, false);
    // A login that was not tried did not work either.
    assert.equal(view.sshWorked, false);
  });

  it("marks a failed SSH login: what was committed stays", () => {
    const failedWith = (reason: RouterAccessReason) =>
      resultView(result([step("api", "ok"), step("commit", "ok"), step("confirm", "skipped"), step("ssh", "failed", { reason })]));
    const view = failedWith("ssh_unreachable");
    assert.equal(view.failed, true);
    assert.equal(view.sshFailed, true);
    assert.equal(view.sshWorked, false);
    assert.equal(view.hostKeyRefused, false);
  });

  it("marks a login refused on the pinned host key, whose reset is then offered", () => {
    const refusedOn = (id: RouterAccessStep["id"]) =>
      resultView(result([step(id, "failed", { reason: "ssh_host_key" })])).hostKeyRefused;
    assert.equal(refusedOn("ssh"), true);
    assert.equal(refusedOn("api"), false);
    assert.equal(resultView(result([step("ssh", "failed", { reason: "ssh_login" })])).hostKeyRefused, false);
    assert.equal(resultView(result([step("ssh", "ok")])).hostKeyRefused, false);
  });

  it("shows a run refused as busy as a failed API step", () => {
    const view = resultView(
      result([step("api", "failed", { reason: "busy" }), step("commit", "skipped"), step("confirm", "skipped"), step("ssh", "skipped")]),
    );
    assert.deepEqual(view.steps[0].failure, { reason: "busy", detail: null });
    assert.equal(view.sshFailed, false);
  });

  it("skips a step the answer does not hold or this version does not know", () => {
    const view = resultView(result([step("api", "ok"), step("save" as RouterAccessStep["id"], "ok")]));
    assert.deepEqual(view.steps.map((shown) => shown.id), ["api"]);
  });
});

describe("the panel's buttons", () => {
  const changes = (action: "apply" | "testSsh" | null): PlanView => ({ kind: "changes", changes: [], action });
  const ended = (failed: boolean): ResultView => ({
    steps: [],
    failed,
    sshFailed: false,
    sshWorked: false,
    hostKeyRefused: false,
  });
  const nothing = { saved: undefined, asked: true, loadFailed: false, plan: null, result: null };

  it("reads a saved instance's plan on its button, named after the instance's SSH state", () => {
    const idle = { ...nothing, asked: false };
    assert.deepEqual(nextAction({ ...idle, saved: row(null, false) }), { does: "read", label: "setUp", disabled: false });
    assert.deepEqual(nextAction({ ...idle, saved: row("vymanager", false) }), { does: "read", label: "retry", disabled: false });
    assert.deepEqual(nextAction({ ...idle, saved: row("vymanager", true) }), { does: "read", label: "check", disabled: false });
    // Once pressed, and for a new instance, the plan is being read: no button.
    assert.equal(nextAction({ ...nothing, saved: row(null, false) }), null);
    assert.equal(nextAction(nothing), null);
  });

  it("reads the plan again after a failed read or a failed API test", () => {
    const retry = { does: "read", label: "retry", disabled: false };
    assert.deepEqual(nextAction({ ...nothing, loadFailed: true }), retry);
    assert.deepEqual(nextAction({ ...nothing, plan: { kind: "apiFailed", failure: { reason: "refused", detail: null } } }), retry);
  });

  it("applies the plan, or only tries the SSH login, and waits for a tick when nothing is accepted", () => {
    assert.deepEqual(nextAction({ ...nothing, plan: changes("apply") }), { does: "apply", label: "apply", disabled: false });
    assert.deepEqual(nextAction({ ...nothing, plan: changes("testSsh") }), { does: "apply", label: "testSsh", disabled: false });
    assert.deepEqual(nextAction({ ...nothing, plan: changes(null) }), { does: "apply", label: "apply", disabled: true });
  });

  it("tries a failed step again from the plan read after the run, and offers nothing more after a run that worked", () => {
    const failed = { ...nothing, result: ended(true) };
    assert.deepEqual(nextAction({ ...failed, plan: changes("apply") }), { does: "apply", label: "retry", disabled: false });
    assert.deepEqual(nextAction({ ...failed, plan: changes("testSsh") }), { does: "apply", label: "retry", disabled: false });
    assert.deepEqual(nextAction({ ...failed, plan: changes(null) }), { does: "apply", label: "retry", disabled: true });
    // While that plan is read there is nothing to press; a plan that cannot be read is read again.
    assert.equal(nextAction(failed), null);
    assert.deepEqual(nextAction({ ...failed, loadFailed: true }), { does: "read", label: "retry", disabled: false });
    assert.equal(nextAction({ ...failed, plan: { kind: "nothingToDo" } }), null);
    assert.equal(nextAction({ ...nothing, plan: changes("apply"), result: ended(false) }), null);
    assert.equal(nextAction({ ...nothing, loadFailed: true, result: ended(false) }), null);
    assert.equal(nextAction({ ...nothing, plan: { kind: "nothingToDo" } }), null);
  });

  it("closes with Done only when nothing is left to do, else with Skip", () => {
    assert.equal(setupFinished(null, null), false);
    assert.equal(setupFinished(changes("apply"), null), false);
    assert.equal(setupFinished({ kind: "apiFailed", failure: { reason: "unreachable", detail: null } }, null), false);
    assert.equal(setupFinished({ kind: "nothingToDo" }, null), true);
    assert.equal(setupFinished(changes("apply"), ended(false)), true);
    assert.equal(setupFinished(changes("apply"), ended(true)), false);
  });
});

// ============================================================================
// Source checks: nothing here can be rendered, so these rules are read from the files.
// ============================================================================

const PANEL = "src/components/sites/RouterAccessPanel.tsx";

/** Every JSX opening tag of a file, with its attributes as text. */
function tags(path: string): { name: string; attributes: Map<string, string> }[] {
  const source = readFileSync(path, "utf8");
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: { name: string; attributes: Map<string, string> }[] = [];
  const walk = (node: ts.Node): void => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const attributes = new Map<string, string>();
      for (const attribute of node.attributes.properties) {
        if (ts.isJsxAttribute(attribute)) {
          attributes.set(attribute.name.getText(file), attribute.initializer?.getText(file) ?? "");
        }
      }
      found.push({ name: node.tagName.getText(file), attributes });
    }
    ts.forEachChild(node, walk);
  };
  walk(file);
  return found;
}

describe("the router setup panel's source", () => {
  it("submits no form around it: every button says it is one", () => {
    // The instance dialog renders the panel inside its form, where a button without a type saves the form.
    for (const path of [PANEL, "src/components/sites/SshUnavailableBadge.tsx", "src/components/monitoring/SshHostKeyReset.tsx"]) {
      const buttons = tags(path).filter((tag) => /^(button|Button)$/.test(tag.name));
      assert.ok(buttons.length > 0, path);
      for (const button of buttons) assert.equal(button.attributes.get("type"), '"button"', path);
    }
  });

  it("is the one panel the instance dialog and the first-run setup show", () => {
    const users = ["src/components/sites/InstanceModal.tsx", "src/app/onboarding/page.tsx"];
    for (const path of users) {
      const shown = tags(path).filter((tag) => tag.name === "RouterAccessPanel");
      assert.ok(shown.length > 0, path);
      for (const panel of shown) {
        assert.ok(panel.attributes.has("instanceId"), path);
        assert.ok(panel.attributes.has("instanceName"), path);
      }
    }
    assert.match(readFileSync(users[0], "utf8"), /import \{ RouterAccessPanel \} from "\.\/RouterAccessPanel";/);
    assert.match(readFileSync(users[1], "utf8"), /import \{ RouterAccessPanel \} from "@\/components\/sites\/RouterAccessPanel";/);
    // Nothing else reads or applies a plan.
    for (const path of [...users, "src/app/sites/page.tsx", "src/app/administration/page.tsx"]) {
      assert.doesNotMatch(readFileSync(path, "utf8"), /getRouterAccess|applyRouterAccess/, path);
    }
    const panel = readFileSync(PANEL, "utf8");
    assert.match(panel, /sessionService\s*\.getRouterAccess\(instanceId\)/);
    assert.match(panel, /sessionService\.applyRouterAccess\(instanceId, routerAccessRequest\(plan, choices\)\)/);
  });

  it("follows the instance dialog's add with the setup, and re-reads the list when the dialog closes after a run", () => {
    const modal = readFileSync("src/components/sites/InstanceModal.tsx", "utf8");
    assert.match(modal, /created = await submitInstanceCreate\(draft, site\.id\);/);
    // Not for an instance created inactive: the setup's routes refuse it.
    assert.match(modal, /onSuccess\(\);\n(?:\s*\/\/[^\n]*\n)+\s*if \(created\?\.is_active\) setAdded\(created\);\n\s*else onOpenChange\(false\);/);
    assert.match(modal, /\{added \? \(\n\s*<RouterAccessPanel\n\s*instanceId=\{added\.id\}/);
    assert.match(modal, /if \(!next && routerChanged\) onSuccess\(\);\n\s*onOpenChange\(next\);/);
    const panels = tags("src/components/sites/InstanceModal.tsx").filter((tag) => tag.name === "RouterAccessPanel");
    for (const panel of panels) {
      assert.equal(panel.attributes.get("onChanged"), "{() => setRouterChanged(true)}");
      assert.equal(panel.attributes.get("onBusyChange"), "{setRouterBusy}");
    }
    // A saved instance's panel is for a System Administrator, as its routes are.
    assert.match(modal, /\{isAdmin && current && !sessionPending && \(\n[^\n]*\n\s*<fieldset disabled=\{keyBusy\}[^>]*>\n[^\n]*\n\s*<RouterAccessPanel\n/);
  });

  it("keeps the SSH fields the setup writes in the dialog, and saves against the row as it is now", () => {
    const modal = readFileSync("src/components/sites/InstanceModal.tsx", "utf8");
    assert.match(modal, /await submitInstanceUpdate\(current, draft\);/);
    assert.doesNotMatch(modal, /submitInstanceUpdate\(existing\b/);
    // The username typed follows the row: the setup runs only while the two are the same.
    assert.match(
      modal,
      /const takeSshRow = useCallback\(\(row: SshRow\) => \{\n\s*setSshRow\(row\);\n\s*setDraft\(\(d\) => \(\{ \.\.\.d, sshUsername: row\.ssh_username \?\? "" \}\)\);\n\s*\}, \[\]\);/,
    );
    const panel = readFileSync(PANEL, "utf8");
    assert.match(panel, /setAnswer\(\{ request, plan, error: null \}\);\n\s*onRowChange\?\.\(rowOfPlan\(plan\)\);/);
    assert.match(panel, /onRowChange\?\.\(ROW_AFTER_REMOVAL\);/);
  });

  it("does not let the managed user's row become another user's: no username edit and no manual key setup", () => {
    const modal = readFileSync("src/components/sites/InstanceModal.tsx", "utf8");
    assert.match(modal, /const userKind = sshUserKind\(sshRow\);/);
    const username = tags("src/components/sites/InstanceModal.tsx").find((tag) => tag.attributes.get("id") === '"instance-ssh-username"');
    assert.equal(username?.attributes.get("disabled"), '{keyBusy || userKind === "managed"}');
    assert.equal(username?.attributes.has("placeholder"), false);
    assert.match(modal, /\{isEdit && existing && !sessionPending && userKind !== "managed" && \(/);
  });

  it("offers the managed user's removal and its host key reset in the panel, each after a question", () => {
    const panel = readFileSync(PANEL, "utf8");
    assert.match(panel, /const managed = saved !== undefined && sshUserKind\(saved\) === "managed";/);
    assert.match(panel, /\{managed && \(\n\s*<Button\n\s*type="button"\n\s*variant="outline"\n\s*onClick=\{\(\) => setRemoveOpen\(true\)\}/);
    assert.match(panel, /const stop = await removeRouterKey\(instanceId\);\n\s*if \(!stop\) return;\n\s*throw new Error\(removalStopText\(stop, /);
    assert.match(panel, /description: t\.rich\("routerAccess\.removeConfirm", \{ name: instanceName, user, strong \}\),/);
    assert.match(panel, /destructive: true,\n\s*run: remove,/);
    assert.match(panel, /\{\(managed \|\| outcome\?\.hostKeyRefused\) && \(\n\s*<SshHostKeyReset instanceId=\{instanceId\} instanceName=\{instanceName\} disabled=\{applying\} \/>/);
    // The reset is one component, which the manual key setup shows as well.
    const reset = readFileSync("src/components/monitoring/SshHostKeyReset.tsx", "utf8");
    assert.equal(reset.match(/monitoringService\.resetSSHHostKey\(/g)?.length, 1);
    const setup = readFileSync("src/components/monitoring/SSHKeySetup.tsx", "utf8");
    assert.match(setup, /<SshHostKeyReset\n/);
    for (const path of [PANEL, "src/components/monitoring/SSHKeySetup.tsx", "src/components/sites/InstanceModal.tsx"]) {
      assert.doesNotMatch(readFileSync(path, "utf8"), /resetSSHHostKey|resetHostKey/, path);
    }
  });

  it("shows no command block for a change the router already holds, under a title that claims no more", () => {
    const panel = readFileSync(PANEL, "utf8");
    assert.match(panel, /\{change\.commands\.length > 0 && \(\n\s*<pre /);
    assert.match(panel, /\{t\(`routerAccess\.inPlace\.\$\{change\.id\}`, \{ user \}\)\}<\/span>\n\s*<Badge variant="outline">\{t\("routerAccess\.alreadyInPlace"\)\}<\/Badge>/);
    for (const language of ["en", "zh-CN"]) {
      const words = JSON.parse(readFileSync(`messages/${language}/sites.json`, "utf8")).routerAccess;
      // A GraphQL node with another authentication type is "already on the router" too.
      assert.doesNotMatch(words.inPlace.graphql, /key|密钥|认证|authentication/i, language);
    }
  });

  it("follows the first-run setup's instance with the setup, before the dashboard", () => {
    const page = readFileSync("src/app/onboarding/page.tsx", "utf8");
    assert.match(page, /added\.instanceId = \(await sessionService\.createInstance\(buildInstanceCreate\(instanceData, siteId\)\)\)\.id;/);
    assert.match(page, /if \(added\.instanceId !== null\) \{\n\s*setAddedInstanceId\(added\.instanceId\);\n\s*setStep\(4\);\n\s*return;\n\s*\}\n\s*openApp\(\);/);
    assert.match(page, /<RouterAccessPanel\n\s*instanceId=\{addedInstanceId\}\n\s*instanceName=\{instanceData\.name\.trim\(\)\}\n\s*onClose=\{openApp\}\n\s*\/>/);
    // The step indicator shows the instance step as done while the setup is on screen.
    assert.match(page, /\{step > 3 \? <CheckCircle2 className="h-5 w-5" \/> : <Server className="h-5 w-5" \/>\}/);
  });

  it("reads the plan with a stale flag and sets no state in the effect's body", () => {
    const panel = readFileSync(PANEL, "utf8");
    assert.match(panel, /useEffect\(\(\) => \{\n\s*if \(request === 0\) return;\n\s*let stale = false;\n\s*sessionService\n/);
    assert.match(panel, /\.then\(\(plan\) => \{\n\s*if \(stale\) return;\n\s*setAnswer\(\{ request, plan, error: null \}\);/);
    assert.match(panel, /return \(\) => \{\n\s*stale = true;\n\s*\};\n\s*\}, \[instanceId, request, t, onRowChange\]\);/);
    // The dialog hands a function that stays the same, or every render would read the plan again.
    assert.match(readFileSync("src/components/sites/InstanceModal.tsx", "utf8"), /onRowChange=\{takeSshRow\}/);
    assert.equal(panel.match(/useEffect\(/g)?.length, 1);
  });

  it("tells the dialog around it while the apply call runs, and shows a failed call through the backend's text", () => {
    const panel = readFileSync(PANEL, "utf8");
    assert.ok(panel.includes("    onBusyChange?.(true);\n    try {\n      setApplying(true);"));
    assert.ok(panel.includes("    } finally {\n      setApplying(false);\n      onBusyChange?.(false);\n"));
    // Also after a call that failed, the plan is read again and the dialog is told the row may have changed.
    assert.match(panel, /onBusyChange\?\.\(false\);\n(?:\s*\/\/[^\n]*\n)+\s*readPlan\(\);\n\s*onChanged\?\.\(\);\n\s*\}\n\s*\};/);
    assert.match(panel, /setApplyError\(answeredMessage\(err, t\("routerAccess\.applyFailed"\)\)\);/);
    assert.match(panel, /error: answeredMessage\(err, t\("routerAccess\.loadFailed"\)\)/);
    assert.doesNotMatch(panel, /\.message\b|thrownMessage|caughtMessage/);
  });

  it("names the managed user through a placeholder, from the plan", () => {
    const panel = readFileSync(PANEL, "utf8");
    assert.match(panel, /const user = plan\?\.managed_user \?\? MANAGED_SSH_USER;/);
    for (const path of [PANEL, "src/components/sites/InstanceModal.tsx", "src/app/sites/page.tsx", "src/app/onboarding/page.tsx"]) {
      assert.doesNotMatch(readFileSync(path, "utf8"), /["'`]vymanager["'`]/, path);
    }
  });
});

describe("the router setup's lines", () => {
  /** The placeholders each key's text names, as the screens fill them. */
  const KEYS: [string, string[]][] = [
    ["addedDescription", ["name"]],
    ["alreadyInPlace", []],
    ["apiOk", []],
    ["applyFailed", []],
    ["changes.graphql", []],
    ["changes.ssh", ["user"]],
    ["changesTitle", []],
    ["check", []],
    ["done", []],
    ["inPlace.graphql", []],
    ["inPlace.ssh", ["user"]],
    ["keyRemovedInstanceKept", []],
    ["keysRemovedSiteKept", ["count"]],
    ["loadFailed", []],
    ["nothingToDo", []],
    ["remove", []],
    ["removeConfirm", ["name", "user"]],
    ["removeFailed", []],
    ["removeFailedFor", ["failure", "name"]],
    ["removeKey", ["user"]],
    ["removeKeys", ["user"]],
    ["removeUntick", []],
    ["saveFirst", []],
    ["setUp", []],
    ["skip", []],
    ["sshKeyMarked", []],
    ["sshUnavailable", []],
    ["sshWorks", []],
    ["stepStatus.failed", []],
    ["stepStatus.ok", []],
    ["stepStatus.skipped", []],
    ["steps.api", []],
    ["steps.commit", []],
    ["steps.confirm", []],
    ["steps.ssh", []],
    ["testSsh", []],
    ["title", []],
  ];

  const flat = (value: Record<string, unknown>, prefix = ""): [string, string][] =>
    Object.entries(value).flatMap(([key, child]) =>
      typeof child === "string" ? [[prefix + key, child] as [string, string]] : flat(child as Record<string, unknown>, `${prefix}${key}.`),
    );

  it("are the same keys in the same order in both languages, each with the placeholders the screens fill", () => {
    for (const language of ["en", "zh-CN"]) {
      const { reasons, ...words } = JSON.parse(readFileSync(`messages/${language}/sites.json`, "utf8")).routerAccess;
      assert.equal(typeof reasons, "object", language);
      const lines = flat(words);
      assert.deepEqual(lines.map(([key]) => key), KEYS.map(([key]) => key), language);
      for (const [index, [key, line]] of lines.entries()) {
        const named = [...line.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
        assert.deepEqual(named, KEYS[index][1], `${language} ${key}`);
      }
    }
  });

  it("never write the managed user's name or a command into a text", () => {
    for (const language of ["en", "zh-CN"]) {
      const words = JSON.parse(readFileSync(`messages/${language}/sites.json`, "utf8")).routerAccess;
      for (const [key, line] of flat(words)) {
        assert.doesNotMatch(line, new RegExp(`\\b${MANAGED_SSH_USER}\\b|\\bset (service|system)\\b`), `${language} ${key}`);
      }
    }
  });

  it("have a title for every change and step, and a word for every status", () => {
    const words = JSON.parse(readFileSync("messages/en/sites.json", "utf8")).routerAccess;
    assert.deepEqual(Object.keys(words.changes), Object.keys(ALL_ACCEPTED));
    assert.deepEqual(Object.keys(words.inPlace), Object.keys(ALL_ACCEPTED));
    assert.deepEqual(Object.keys(words.steps), [...STEP_IDS]);
    assert.deepEqual(Object.keys(words.stepStatus), ["failed", "ok", "skipped"]);
  });
});
