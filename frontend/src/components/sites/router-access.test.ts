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
  RouterAccessSave,
  RouterAccessStep,
} from "@/lib/api/session";
import {
  INITIAL_CHOICES,
  MANAGED_SSH_USER,
  OWN_CERTIFICATE_REQUEST,
  STEP_IDS,
  ROW_AFTER_REMOVAL,
  SAVED_CHOICES,
  deleteInstance,
  deleteSite,
  deleteStopText,
  failureText,
  installOwnCertificate,
  keyRemovalOffered,
  keyRemovalTicked,
  nextAction,
  ownCertificateOffer,
  planView,
  reasonKey,
  removalStopText,
  removeRouterKey,
  resultAfterSave,
  resultView,
  saveRouter,
  routerAccessRequest,
  rowAfterRun,
  rowOfPlan,
  runFailure,
  setupAction,
  setupFinished,
  setupNote,
  siteDeleteStopText,
  siteKeyRemovals,
  sshChangeNeeded,
  sshStatus,
  sshUnavailable,
  sshUserKind,
  stoppedUnsaved,
  unsavedText,
  wanAddressProblem,
  wanAsked,
  wanComplete,
  wanLimitOf,
  wanPreviewOf,
  type PlanView,
  type ResultView,
} from "./router-access";
import { emptyInstanceDraft, instanceDraftFrom, setupFieldsUnsaved } from "./sites-form";

const REASONS: RouterAccessReason[] = [
  "unreachable",
  "refused",
  "certificate",
  "rejected",
  "outcome_unknown",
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
  "save_failed",
  "unsaved_changes",
  "saved_unknown",
  "certificate_unfinished",
  "wan_interface",
  "wan_no_room",
  "wan_cut_off",
  "wan_source_unknown",
  "certificate_not_presented",
  "not_saved",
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
  wan: null,
  wan_limited_on: [],
  ...fields,
});

const step = (id: RouterAccessStep["id"], status: RouterAccessStep["status"], fields: Partial<RouterAccessStep> = {}) => ({
  id,
  status,
  reason: null,
  detail: null,
  ...fields,
});
const result = (
  steps: RouterAccessStep[],
  keyConfigured = false,
  sshUsername: string | null = null,
): RouterAccessResult => ({
  steps,
  key_configured: keyConfigured,
  ssh_username: sshUsername,
});

const row = (ssh_username: string | null | undefined, ssh_key_configured: boolean) => ({ ssh_username, ssh_key_configured });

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
  it("is offered for every instance that is not on a user of the administrator's own", () => {
    assert.equal(keyRemovalOffered(row("vymanager", true)), true);
    assert.equal(keyRemovalOffered(row("vymanager", false)), true);
    // The route also takes a row with no username: it sends nothing when the router holds nothing.
    assert.equal(keyRemovalOffered(row(null, true)), true);
    assert.equal(keyRemovalOffered(row("", false)), true);
    assert.equal(keyRemovalOffered(row("ops", true)), false);
    assert.equal(keyRemovalOffered(row("vyos", false)), false);
  });

  it("starts ticked only when a row it deletes is on the managed user", () => {
    assert.equal(keyRemovalTicked([row("vymanager", true)]), true);
    assert.equal(keyRemovalTicked([row("vymanager", false)]), true);
    // A row that never ran the setup: offered, not ticked, so its delete does not wait for a router that is gone.
    assert.equal(keyRemovalTicked([row(null, false)]), false);
    assert.equal(keyRemovalTicked([row(null, true)]), false);
    assert.equal(keyRemovalTicked([row("ops", true)]), false);
    assert.equal(keyRemovalTicked([]), false);
    // A site: one managed instance is enough, and the removal then still visits every offered one.
    assert.equal(keyRemovalTicked([row(null, false), row("ops", true), row("vymanager", false)]), true);
    assert.equal(keyRemovalTicked([row(null, false), row("ops", true)]), false);
  });

  it("covers those instances of a site, the inactive ones too, by id and name", () => {
    const listed = [
      instance("a", { ssh_username: "vymanager" }),
      instance("b", { ssh_username: "ops" }),
      instance("c"),
      instance("d", { ssh_username: "vymanager", is_active: false }),
    ];
    // An inactive instance's key would otherwise stay on its router with no instance holding it.
    assert.deepEqual(siteKeyRemovals(listed), [
      { id: "a", name: "edge-a" },
      { id: "c", name: "edge-c" },
      { id: "d", name: "edge-d" },
    ]);
    assert.deepEqual(siteKeyRemovals([]), []);
  });

  const removed: RouterAccessRemoval = { success: true, removed: true, reason: null, detail: null, unsaved: null };
  // The router held nothing of the instance: a success that took nothing off it.
  const nothingHeld: RouterAccessRemoval = { success: true, removed: false, reason: null, detail: null, unsaved: null };
  const refused: RouterAccessRemoval = { success: false, removed: false, reason: "rejected", detail: "user in use", unsaved: null };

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
      saveRouterConfig: async (): Promise<RouterAccessSave> => assert.fail("nothing was to be saved"),
      deleteInstance: (id: string) => end(`delete ${id}`),
      deleteSite: (id: string) => end(`delete site ${id}`),
    };
  };

  it("answers whether this call took the key off, or the refusal or the failed request that stopped it", async () => {
    assert.deepEqual(await removeRouterKey("i1", false, service({})), { stop: null, removed: true });
    assert.deepEqual(await removeRouterKey("i1", false, service({ i1: nothingHeld })), { stop: null, removed: false });
    assert.deepEqual(await removeRouterKey("i1", false, service({ i1: refused })), {
      stop: { refusal: { reason: "rejected", detail: "user in use" } },
      removed: false,
    });
    const failure = new Error("down");
    assert.deepEqual(await removeRouterKey("i1", false, service({ i1: failure })), { stop: { error: failure }, removed: false });
  });

  it("takes the key off the router first, then deletes the instance", async () => {
    const calls = service({});
    assert.equal(await deleteInstance("i1", true, null, calls), null);
    assert.deepEqual(calls.calls, ["remove i1", "delete i1"]);
  });

  it("only deletes the instance when the box is unticked or the offer was not made", async () => {
    const calls = service({});
    assert.equal(await deleteInstance("i1", false, null, calls), null);
    assert.deepEqual(calls.calls, ["delete i1"]);
  });

  it("deletes nothing when the router does not give the key up, or the removal request fails", async () => {
    const calls = service({ i1: refused });
    assert.deepEqual(await deleteInstance("i1", true, null, calls), {
      at: "removal",
      stop: { refusal: { reason: "rejected", detail: "user in use" } },
      keyRemoved: false,
    });
    assert.deepEqual(calls.calls, ["remove i1"]);
    const failure = new Error("down");
    const failing = service({ i1: failure });
    assert.deepEqual(await deleteInstance("i1", true, null, failing), { at: "removal", stop: { error: failure }, keyRemoved: false });
    assert.deepEqual(failing.calls, ["remove i1"]);
  });

  it("says whether a key was taken off the router before a delete that failed", async () => {
    const failure = new Error("gone");
    assert.deepEqual(await deleteInstance("i1", true, null, service({}, failure)), { at: "delete", error: failure, keyRemoved: true });
    // A removal that found nothing on the router removed no key.
    assert.deepEqual(await deleteInstance("i1", true, null, service({ i1: nothingHeld }, failure)), {
      at: "delete",
      error: failure,
      keyRemoved: false,
    });
    assert.deepEqual(await deleteInstance("i1", false, null, service({}, failure)), { at: "delete", error: failure, keyRemoved: false });
  });

  const sites = [
    { id: "a", name: "edge-a" },
    { id: "b", name: "edge-b" },
    { id: "c", name: "edge-c" },
  ];

  it("takes a site's keys off one instance at a time, then deletes the site", async () => {
    const calls = service({});
    assert.equal(await deleteSite("s1", sites, null, calls), null);
    assert.deepEqual(calls.calls, ["remove a", "remove b", "remove c", "delete site s1"]);
    const plain = service({});
    assert.equal(await deleteSite("s1", [], null, plain), null);
    assert.deepEqual(plain.calls, ["delete site s1"]);
  });

  it("stops a site delete at the first key that stays, naming its instance and counting the keys gone", async () => {
    const calls = service({ b: refused });
    assert.deepEqual(await deleteSite("s1", sites, null, calls), {
      at: "removal",
      instanceId: "b",
      instanceName: "edge-b",
      stop: { refusal: { reason: "rejected", detail: "user in use" } },
      removed: 1,
    });
    assert.deepEqual(calls.calls, ["remove a", "remove b"]);
    const first = await deleteSite("s1", sites, null, service({ a: new Error("down") }));
    assert.equal(first?.removed, 0);
    // A router that held nothing is passed without being counted.
    const none = await deleteSite("s1", sites, null, service({ a: nothingHeld, b: refused }));
    assert.equal(none?.removed, 0);
  });

  it("counts the keys gone when the site delete itself fails", async () => {
    const failure = new Error("gone");
    assert.deepEqual(await deleteSite("s1", sites, null, service({}, failure)), { at: "delete", error: failure, removed: 3 });
    assert.deepEqual(await deleteSite("s1", [], null, service({}, failure)), { at: "delete", error: failure, removed: 0 });
    assert.deepEqual(await deleteSite("s1", sites, null, service({ b: nothingHeld }, failure)), { at: "delete", error: failure, removed: 2 });
  });

  const text = {
    reason: (key: string) => `<${key}>`,
    unsaved: "not saved, saving saves all",
    removeFailed: "remove failed",
    deleteFailed: "delete failed",
    untick: "untick to delete anyway",
    untickUnsaved: "untick to delete unsaved",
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
      deleteStopText({ at: "removal", stop: { refusal: { reason: "busy", detail: null } }, keyRemoved: false }, text),
      "<busy>\nuntick to delete anyway",
    );
    assert.equal(deleteStopText({ at: "removal", stop: { error: transport }, keyRemoved: false }, text), "remove failed\nuntick to delete anyway");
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
      siteDeleteStopText({ at: "removal", instanceId: "b", instanceName: "edge-b", stop, removed: 0 }, text),
      "edge-b: <sshLogin>\nuntick to delete anyway",
    );
    assert.equal(
      siteDeleteStopText({ at: "removal", instanceId: "b", instanceName: "edge-b", stop, removed: 2 }, text),
      "edge-b: <sshLogin>\nuntick to delete anyway\nkey removed, nothing deleted",
    );
    assert.equal(siteDeleteStopText({ at: "delete", error: transport, removed: 0 }, text), "delete failed");
    assert.equal(
      siteDeleteStopText({ at: "delete", error: transport, removed: 1 }, text),
      "delete failed\nkey removed, nothing deleted",
    );
  });

  const unsaved = { reason: "unsaved_changes" as const, detail: null };
  /** Routers whose removal is not saved, and how saving them ends. */
  const unsavedService = (saved: RouterAccessSave | Error, removed = true) => {
    const calls: string[] = [];
    return {
      calls,
      // As the backend: once the router was saved, the next removal finds nothing left to save.
      removeRouterAccess: async (id: string): Promise<RouterAccessRemoval> => {
        const isSaved = calls.includes(`save ${id}`);
        calls.push(`remove ${id}`);
        return { success: true, removed: removed && !isSaved, reason: null, detail: null, unsaved: isSaved ? null : unsaved };
      },
      saveRouterConfig: async (id: string) => {
        calls.push(`save ${id}`);
        if (saved instanceof Error) throw saved;
        return saved;
      },
      deleteInstance: async (id: string) => {
        calls.push(`delete ${id}`);
        return { success: true, message: "" };
      },
      deleteSite: async (id: string) => {
        calls.push(`delete site ${id}`);
        return { success: true, message: "" };
      },
    };
  };
  const SAVED: RouterAccessSave = { success: true, reason: null, detail: null };

  it("deletes nothing while the router's saved config still holds the key, until saving it is asked for", async () => {
    const calls = unsavedService(SAVED);
    const stop = await deleteInstance("i1", true, null, calls);
    assert.deepEqual(stop, { at: "removal", stop: { unsaved }, keyRemoved: true });
    assert.equal(stop && stoppedUnsaved(stop), true);
    assert.deepEqual(calls.calls, ["remove i1"]);
    assert.equal(await deleteInstance("i1", true, "i1", calls), null);
    assert.deepEqual(calls.calls, ["remove i1", "remove i1", "save i1", "remove i1", "delete i1"]);
  });

  it("saves only the routers of a site that were asked for, and counts a key that is off its router", async () => {
    const calls = unsavedService(SAVED);
    assert.deepEqual(await deleteSite("s1", sites, "a", calls), {
      at: "removal",
      instanceId: "b",
      instanceName: "edge-b",
      stop: { unsaved },
      removed: 2,
    });
    assert.deepEqual(calls.calls, ["remove a", "save a", "remove a", "remove b"]);
    // A key an earlier try took off is not counted by this one.
    assert.equal((await deleteSite("s1", sites, null, unsavedService(SAVED, false)))?.removed, 0);
  });

  it("keeps the instance when the save that was asked for fails, with its reason", async () => {
    const failed = { reason: "save_failed" as const, detail: "disk full" };
    const calls = unsavedService({ success: false, ...failed });
    assert.deepEqual(await deleteInstance("i1", true, "i1", calls), { at: "removal", stop: { unsaved: failed }, keyRemoved: true });
    assert.deepEqual(calls.calls, ["remove i1", "save i1"]);
    assert.deepEqual(await saveRouter("i1", unsavedService(new Error("down"))), { reason: "save_failed", detail: null });
    const refused = Object.assign(new Error("HTTP error"), answered);
    assert.deepEqual(await saveRouter("i1", unsavedService(refused)), { reason: "save_failed", detail: "Admin access required" });
  });

  it("does not save a router whose removal is finished, nor one whose certificate is not", async () => {
    // The service fails the test when it is asked to save.
    assert.equal(await deleteInstance("i1", true, "i1", service({ i1: nothingHeld })), null);
    const unfinished: RouterAccessRemoval = { ...nothingHeld, unsaved: { reason: "certificate_unfinished", detail: null } };
    assert.deepEqual(await deleteInstance("i1", true, "i1", service({ i1: unfinished })), {
      at: "removal",
      stop: { unsaved: unfinished.unsaved },
      keyRemoved: false,
    });
  });

  it("still says that the key is off the router when the removal stops after the save", async () => {
    const calls = unsavedService(SAVED);
    const removeRouterAccess = async (id: string) => (calls.calls.includes(`save ${id}`) ? refused : calls.removeRouterAccess(id));
    const stop = { refusal: { reason: "rejected" as const, detail: "user in use" } };
    const stopped = await deleteInstance("i1", true, "i1", { ...calls, removeRouterAccess });
    assert.deepEqual(stopped, { at: "removal", stop, keyRemoved: true });
    assert.equal(stopped && deleteStopText(stopped, text), "<rejected>\nuser in use\nuntick to delete anyway\nkey removed, nothing deleted");
    assert.deepEqual(await deleteSite("s1", sites, "a", { ...calls, calls: [], removeRouterAccess }), {
      at: "removal",
      instanceId: "a",
      instanceName: "edge-a",
      stop,
      removed: 1,
    });
  });

  it("offers the save with what it saves, whatever the reason, and not while a certificate is unfinished", () => {
    for (const reason of ["unsaved_changes", "saved_unknown", "save_failed", "unreachable", "commit_confirm_pending"] as const) {
      const stop = { at: "removal" as const, stop: { unsaved: { reason, detail: null } }, keyRemoved: false };
      assert.equal(stoppedUnsaved(stop), true, reason);
      assert.equal(deleteStopText(stop, text), `<${reasonKey(reason)}>\n${text.unsaved}\n${text.untickUnsaved}`, reason);
    }
    const unfinished = { reason: "certificate_unfinished" as const, detail: null };
    assert.equal(stoppedUnsaved({ at: "removal", stop: { unsaved: unfinished }, keyRemoved: true }), false);
    assert.equal(unsavedText(unfinished, text), "<certificateUnfinished>");
    assert.equal(stoppedUnsaved({ at: "removal", stop: { error: null }, keyRemoved: false }), false);
    assert.equal(stoppedUnsaved({ at: "delete", error: null, keyRemoved: true }), false);
  });

  it("does not say that unticking leaves the router as it was once a key is off it", () => {
    const stop = { unsaved };
    assert.equal(deleteStopText({ at: "removal", stop, keyRemoved: true }, text), `<unsavedChanges>\n${text.unsaved}\n${text.untickUnsaved}\n${text.keyRemoved}`);
    assert.equal(
      siteDeleteStopText({ at: "removal", instanceId: "b", instanceName: "edge-b", stop, removed: 1 }, text),
      `edge-b: <unsavedChanges>\n${text.unsaved}\n${text.untickUnsaved}\n${text.keyRemoved}`,
    );
  });

  it("is a checkbox of the page's one confirm, set each time it opens, for an instance and for a site", () => {
    const page = readFileSync("src/app/sites/page.tsx", "utf8");
    assert.match(page, /setConfirmSubject\(subject\);\n\s*setRemoveKey\(removeKeyTicked\);\n\s*setSaveFor\(null\);\n\s*setConfirmOpen\(true\);/);
    assert.match(page, /\},\n\s*keyRemovalTicked\(listed \?\? \[\]\),\n\s*\);/);
    assert.match(page, /\},\n\s*keyRemovalTicked\(\[instance\]\),\n\s*\);/);
    assert.match(
      page,
      /option: subject\.keyRemovalOffered\n\s*\? \{\n\s*label: t\("routerAccess\.removeKey", \{ user: MANAGED_SSH_USER \}\),\n\s*checked: removeKey,\n\s*onCheckedChange: setRemoveKey,\n\s*\}\n\s*: undefined,/,
    );
    assert.match(page, /await deleteInstance\(subject\.id, subject\.keyRemovalOffered && removeKey, saveFor\);/);
    assert.match(
      page,
      /subject\.keyRemovals\.length > 0\n\s*\? \{\n\s*label: t\("routerAccess\.removeKeys", \{ user: MANAGED_SSH_USER \}\),\n\s*checked: removeKey,\n\s*onCheckedChange: setRemoveKey,\n\s*\}\n\s*: undefined,/,
    );
    assert.match(page, /await deleteSite\(subject\.id, removeKey \? subject\.keyRemovals : \[\], saveFor\);/);
    assert.match(page, /keyRemovals: siteKeyRemovals\(listed \?\? \[\]\),/);
  });

  it("reloads the list when a delete stopped after a removal may have cleared a key", () => {
    const page = readFileSync("src/app/sites/page.tsx", "utf8");
    assert.match(page, /if \(stop\.at === "delete" \|\| "unsaved" in stop\.stop\) handleInstanceSuccess\(\);\n\s*throw new Error\(/);
    assert.match(page, /if \(!stop\) return;\n\s*setSaveFor\(stop\.at === "removal" && stoppedUnsaved\(stop\) \? stop\.instanceId : null\);\n[^\n]*\n\s*reloadInstances\(\);\n\s*throw new Error\(/);
    // Only keys this delete took off a router are told as removed.
    assert.match(page, /keyRemoved: t\("routerAccess\.keysRemovedSiteKept", \{ count: stop\.removed \}\),/);
  });
});

describe("the SSH line and the button of a saved instance", () => {
  const ran = (sshFailed: boolean, sshWorked: boolean) => ({ sshFailed, sshWorked });

  it("says whether the SSH login works, and nothing for a user of the administrator's own", () => {
    assert.equal(sshStatus(row(null, false), null, false), "sshUnavailable");
    assert.equal(sshStatus(row("vymanager", false), null, false), "sshUnavailable");
    assert.equal(sshStatus(row("vymanager", true), null, false), "sshWorks");
    assert.equal(sshStatus(row("ops", false), null, false), null);
    assert.equal(sshStatus(row("ops", true), null, false), null);
    assert.equal(sshStatus(row("ops", true), ran(true, false), false), null);
  });

  it("claims no tested login for a key marked configured on a row with no username", () => {
    assert.equal(sshStatus(row(null, true), null, false), "sshKeyMarked");
    assert.equal(sshStatus(row("", true), null, false), "sshKeyMarked");
  });

  it("goes by a login the setup just tried, whatever the row holds", () => {
    // A key marked by hand does not make a failed login as the managed user work.
    assert.equal(sshStatus(row(null, true), ran(true, false), false), "sshUnavailable");
    assert.equal(sshStatus(row("vymanager", true), ran(true, false), false), "sshUnavailable");
    assert.equal(sshStatus(row(null, false), ran(false, true), false), "sshWorks");
    assert.equal(sshStatus(row(null, true), ran(false, true), false), "sshWorks");
    // A run that did not try the login leaves the row's word.
    assert.equal(sshStatus(row("vymanager", true), ran(false, false), false), "sshWorks");
    assert.equal(sshStatus(row(null, true), ran(false, false), false), "sshKeyMarked");
    assert.equal(sshStatus(row(null, false), ran(false, false), false), "sshUnavailable");
  });

  it("claims no working login for a managed row whose plan lists the SSH change as needed again", () => {
    // The stored key does not open, or is gone from the router: the row is still marked configured.
    const reopened = plan([graphql(false), ssh(true)], { ssh_username: "vymanager", key_configured: true, has_key: false });
    const view = planView(reopened, INITIAL_CHOICES, null);
    assert.deepEqual(view, {
      kind: "changes",
      changes: [
        { ...graphql(false), ticked: true },
        { ...ssh(true), ticked: true },
      ],
      action: "apply",
      onlyOptional: false,
    });
    assert.equal(sshChangeNeeded(view), true);
    assert.equal(sshStatus(rowOfPlan(reopened), null, true), "sshUnavailable");
    assert.deepEqual(routerAccessRequest(reopened, INITIAL_CHOICES, null), { graphql: false, own_certificate: false, ssh: true, test_ssh: true, wan: null });
    // Opted out of, nothing is sent and no login is tried with a key that does not open.
    assert.deepEqual(routerAccessRequest(reopened, { graphql: true, own_certificate: true, ssh: false, wan: false }, null), { graphql: false, own_certificate: false, ssh: false, test_ssh: false, wan: null });
    // A run that then logs in says so; a plan that does not list the change as needed changes nothing.
    assert.equal(sshStatus(rowOfPlan(reopened), ran(false, true), true), "sshWorks");
    assert.equal(sshChangeNeeded(planView(plan([graphql(true), ssh(false)]), INITIAL_CHOICES, null)), false);
    assert.equal(sshChangeNeeded({ kind: "nothingToDo" }), false);
    assert.equal(sshChangeNeeded(null), false);
    // A key marked by hand on a row with no username keeps its own word while the setup is offered.
    assert.equal(sshStatus(row(null, true), null, true), "sshKeyMarked");
    assert.equal(sshStatus(row("ops", true), null, true), null);
    assert.match(readFileSync(PANEL, "utf8"), /sshStatus\(saved, outcome, sshChangeNeeded\(shown\)\)/);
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
      // How the setup's commit is made: the version's commands, and commit-confirm with its timer.
      { vyosVersion: "1.4" },
      { commitConfirmEnabled: true },
      { commitConfirmEnabled: true, commitConfirmMinutes: "10" },
    ]) {
      assert.equal(setupFieldsUnsaved(saved, { ...draft, ...change }), true, JSON.stringify(change));
    }
    // What the setup does not read does not hold it up.
    for (const change of [{ name: "renamed" }, { description: "border" }]) {
      assert.equal(setupFieldsUnsaved(saved, { ...draft, ...change }), false, JSON.stringify(change));
    }
    assert.deepEqual(Object.keys(emptyInstanceDraft()).sort(), Object.keys(draft).sort());
  });

  it("does not wait for a save of what the untouched form would send by itself", () => {
    // A 1.4 row that stores commit-confirm on: every save of it turns that off, whatever the user changed.
    const saved = instance("i1", { ssh_username: "vymanager", vyos_version: "1.4", commit_confirm_enabled: true });
    const draft = instanceDraftFrom(saved);
    assert.equal(setupFieldsUnsaved(saved, draft), false);
    assert.equal(setupFieldsUnsaved(saved, { ...draft, name: "renamed" }), false);
    assert.equal(setupFieldsUnsaved(saved, { ...draft, host: "192.0.2.9" }), true);
  });

  it("is told so by the dialog in one line, for the row as it is now", () => {
    const modal = readFileSync("src/components/sites/InstanceModal.tsx", "utf8");
    assert.match(modal, /blocked=\{setupFieldsUnsaved\(current, draft\) \? t\("routerAccess\.saveFirst"\) : null\}/);
    assert.match(modal, /const current = existing \? \{ \.\.\.existing, \.\.\.sshRow \} : null;/);
    assert.match(modal, /saved=\{sshRow\}\n\s*onRowChange=\{takeSshRow\}/);
    // Where there is nothing to press the line is not shown.
    assert.equal(setupNote({ inactive: false, blocked: true, managed: false, hasNext: false }), null);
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
    const files = ["router_access.py", "router_save.py", "wan_access.py", "own_certificate.py"].map((name) => fileURLToPath(new URL(`../../../../backend/${name}`, import.meta.url)));
    if (!files.every((file) => existsSync(file))) return;
    const source = files.map((file) => readFileSync(file, "utf8")).join("\n");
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

  it("says of a lost answer that the change may still have been applied, and to try again", () => {
    assert.equal(reasonKey("outcome_unknown"), "outcomeUnknown");
    const line = (language: string) => JSON.parse(readFileSync(`messages/${language}/sites.json`, "utf8")).routerAccess.reasons.outcomeUnknown;
    assert.match(line("en"), /may still have been applied/);
    assert.match(line("en"), /Try again/);
    assert.match(line("zh-CN"), /可能已经生效/);
    assert.match(line("zh-CN"), /请重试/);
    // Also shown for a removal and a delete, which send nothing "missing".
    assert.doesNotMatch(line("en"), /sends|missing/);
  });

  it("says of a pending rollback timer to confirm it or wait for it, then to try again", () => {
    const line = (language: string) => JSON.parse(readFileSync(`messages/${language}/sites.json`, "utf8")).routerAccess.reasons.commitConfirmPending;
    assert.match(line("en"), /rollback timer/);
    assert.match(line("en"), /Confirm it in the commit-confirm banner, or wait/);
    assert.match(line("en"), /try again/);
    assert.match(line("zh-CN"), /回滚计时器/);
    assert.match(line("zh-CN"), /重试/);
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
    assert.deepEqual(routerAccessRequest(both, INITIAL_CHOICES, null), { graphql: true, own_certificate: false, ssh: true, test_ssh: true, wan: null });
    assert.deepEqual(routerAccessRequest(both, { graphql: false, own_certificate: true, ssh: true, wan: false }, null), { graphql: false, own_certificate: false, ssh: true, test_ssh: true, wan: null });
    assert.deepEqual(routerAccessRequest(both, { graphql: true, own_certificate: true, ssh: false, wan: false }, null), { graphql: true, own_certificate: false, ssh: false, test_ssh: false, wan: null });
    assert.deepEqual(routerAccessRequest(both, { graphql: false, own_certificate: true, ssh: false, wan: false }, null), { graphql: false, own_certificate: false, ssh: false, test_ssh: false, wan: null });
  });

  it("never sends a change the router already holds as accepted, and still asks for the login", () => {
    const held = plan([graphql(false), ssh(false)]);
    assert.deepEqual(routerAccessRequest(held, INITIAL_CHOICES, null), { graphql: false, own_certificate: false, ssh: false, test_ssh: true, wan: null });
    // The tick of a change that is not shown with one is not read.
    assert.deepEqual(routerAccessRequest(held, { graphql: false, own_certificate: true, ssh: false, wan: false }, null), { graphql: false, own_certificate: false, ssh: false, test_ssh: true, wan: null });
    const mixed = plan([graphql(true), ssh(false)]);
    assert.deepEqual(routerAccessRequest(mixed, INITIAL_CHOICES, null), { graphql: true, own_certificate: false, ssh: false, test_ssh: true, wan: null });
  });

  it("asks for nothing over SSH for an instance with its own user, which has no SSH change", () => {
    const custom = plan([graphql(true)], { custom_user: true, ssh_username: "ops" });
    assert.deepEqual(routerAccessRequest(custom, INITIAL_CHOICES, null), { graphql: true, own_certificate: false, ssh: false, test_ssh: false, wan: null });
    // Also if a plan listed one for it.
    const listed = plan([graphql(false), ssh(false)], { custom_user: true, ssh_username: "ops" });
    assert.equal(routerAccessRequest(listed, INITIAL_CHOICES, null).test_ssh, false);
    assert.deepEqual(routerAccessRequest(plan([]), INITIAL_CHOICES, null), { graphql: false, own_certificate: false, ssh: false, test_ssh: false, wan: null });
  });

  it("leaves out a change of a newer backend it can neither name nor send", () => {
    const newer = plan([graphql(true), { id: "ntp", needed: true, commands: ["set service ntp"] } as unknown as RouterAccessChange]);
    const view = planView(newer, INITIAL_CHOICES, null);
    assert.equal(view.kind, "changes");
    assert.deepEqual(view.kind === "changes" && view.changes.map((change) => change.id), ["graphql"]);
    assert.deepEqual(routerAccessRequest(newer, INITIAL_CHOICES, null), { graphql: true, own_certificate: false, ssh: false, test_ssh: false, wan: null });
  });
});

describe("what a plan shows", () => {
  it("is the failed API test, with its reason and the router's text", () => {
    const failed = plan([], { api: { ok: false, reason: "refused", detail: "bad key" } });
    assert.deepEqual(planView(failed, INITIAL_CHOICES, null), {
      kind: "apiFailed",
      failure: { reason: "refused", detail: "bad key" },
    });
  });

  it("lists each change with its commands and its tick, and applies while a needed one is ticked", () => {
    const view = planView(plan([graphql(false), ssh(true)]), INITIAL_CHOICES, null);
    assert.deepEqual(view, {
      kind: "changes",
      changes: [
        { ...graphql(false), ticked: true },
        { ...ssh(true), ticked: true },
      ],
      action: "apply",
      onlyOptional: false,
    });
  });

  it("has nothing to apply once every needed change is opted out of", () => {
    const view = planView(plan([graphql(true), ssh(true)]), { graphql: false, own_certificate: true, ssh: false, wan: false }, null);
    assert.equal(view.kind === "changes" && view.action, null);
    const one = planView(plan([graphql(true), ssh(true)]), { graphql: false, own_certificate: true, ssh: true, wan: false }, null);
    assert.equal(one.kind === "changes" && one.action, "apply");
  });

  it("only tries the SSH login when the key is on the router and has not worked yet", () => {
    const retry = plan([graphql(false), ssh(false)], { has_key: true, ssh_username: "vymanager" });
    const view = planView(retry, INITIAL_CHOICES, null);
    assert.equal(view.kind === "changes" && view.action, "testSsh");
    // An unticked needed change beside it leaves the login to try.
    const beside = planView(plan([graphql(true), ssh(false)]), { graphql: false, own_certificate: true, ssh: true, wan: false }, null);
    assert.equal(beside.kind === "changes" && beside.action, "testSsh");
  });

  it("offers the login for a row from before whose key is marked configured for another login", () => {
    // The key is under the managed user on the router, and the row has not logged in as that user yet.
    for (const ssh_username of [null, "vyos"]) {
      const before = plan([graphql(false), ssh(false)], { has_key: true, key_configured: true, ssh_username });
      const view = planView(before, INITIAL_CHOICES, null);
      assert.equal(view.kind === "changes" && view.action, "testSsh", String(ssh_username));
    }
  });

  it("has nothing to do when the router holds every change and the login as the managed user works", () => {
    const done = plan([graphql(false), ssh(false)], { has_key: true, key_configured: true, ssh_username: "vymanager" });
    assert.deepEqual(planView(done, INITIAL_CHOICES, null), { kind: "nothingToDo" });
    // An instance with its own user has no SSH change: GraphQL in place is all there is.
    assert.deepEqual(planView(plan([graphql(false)], { custom_user: true }), INITIAL_CHOICES, null), { kind: "nothingToDo" });
  });

  it("still lists a needed change when the key works", () => {
    const working = { key_configured: true, ssh_username: "vymanager" };
    const view = planView(plan([graphql(true), ssh(false)], working), INITIAL_CHOICES, null);
    assert.equal(view.kind === "changes" && view.action, "apply");
    // Opted out of, it leaves nothing to press.
    const left = planView(plan([graphql(true), ssh(false)], working), { graphql: false, own_certificate: true, ssh: true, wan: false }, null);
    assert.equal(left.kind === "changes" && left.action, null);
  });
});

describe("the WAN limit", () => {
  const NO_ADDRESSES = ["203.0.113.0/24", "office", "0.0.0.0", "::", "0::0", "224.0.0.1", "ff02::1", "fe80::1%eth0"];
  const wan = (needed: boolean): RouterAccessChange => ({ id: "wan", needed, commands: [] });
  const limit = { interface: "eth0", addresses: ["203.0.113.10"] };
  const done = { has_key: true, key_configured: true, ssh_username: "vymanager" };
  const picked = { ...INITIAL_CHOICES, wan: true };

  it("is sent only when the user ticks it, as it was picked", () => {
    const offered = plan([graphql(true), ssh(true), wan(true)]);
    assert.equal(INITIAL_CHOICES.wan, false);
    assert.equal(routerAccessRequest(offered, INITIAL_CHOICES, limit).wan, null);
    assert.deepEqual(routerAccessRequest(offered, picked, limit), { graphql: true, own_certificate: false, ssh: true, test_ssh: true, wan: limit });
    // In place already: its tick is not read.
    assert.equal(routerAccessRequest(plan([wan(false)]), picked, limit).wan, null);
  });

  it("holds the button back until its commands are on screen, also beside another change", () => {
    const offered = plan([graphql(true), ssh(false), wan(true)], done);
    const action = (choices: typeof picked, shown: typeof limit | null) => {
      const view = planView(offered, choices, shown);
      return view.kind === "changes" && view.action;
    };
    assert.equal(action(picked, null), null);
    assert.equal(action(picked, limit), "apply");
    assert.equal(action({ ...picked, graphql: false }, limit), "apply");
    assert.equal(action(INITIAL_CHOICES, null), "apply");
    assert.equal(action({ ...INITIAL_CHOICES, graphql: false }, null), null);
  });

  it("leaves a setup finished when it is all that is left and not picked", () => {
    const left = plan([graphql(false), ssh(false), wan(true)], done);
    assert.equal(setupFinished(planView(left, INITIAL_CHOICES, null), null), true);
    assert.equal(setupFinished(planView(left, picked, limit), null), false);
    // The SSH login is still to be tried, or another change was left out.
    assert.equal(setupFinished(planView({ ...left, key_configured: false }, INITIAL_CHOICES, null), null), false);
    const skipped = plan([graphql(true), ssh(false), wan(true)], done);
    assert.equal(setupFinished(planView(skipped, { ...INITIAL_CHOICES, graphql: false }, null), null), false);
    assert.deepEqual(planView(plan([graphql(false), ssh(false), wan(false)], done), INITIAL_CHOICES, null), { kind: "nothingToDo" });
  });

  it("takes the address still in the add box, once", () => {
    const draft = { interface: "eth0", addresses: ["2001:db8::1"], addressDraft: " 203.0.113.10 " };
    assert.deepEqual(wanLimitOf(draft), { interface: "eth0", addresses: ["2001:db8::1", "203.0.113.10"] });
    assert.deepEqual(wanLimitOf({ ...draft, addressDraft: "2001:DB8:0::1" }).addresses, ["2001:db8::1"]);
  });

  it("is complete with an interface and addresses hosts can have", () => {
    assert.equal(wanComplete(limit), true);
    assert.equal(wanComplete({ ...limit, interface: "" }), false);
    assert.equal(wanComplete({ ...limit, addresses: [] }), false);
    for (const address of NO_ADDRESSES) {
      assert.equal(wanComplete({ ...limit, addresses: ["203.0.113.10", address] }), false);
    }
  });

  it("names a value that is no address, and the one in the add box only once the user has left it", () => {
    const draft = { interface: "", addresses: ["203.0.113.10"], addressDraft: "" };
    for (const address of NO_ADDRESSES) {
      assert.equal(wanAddressProblem({ ...draft, addresses: ["203.0.113.10", address] }, false), address);
      assert.equal(wanAddressProblem({ ...draft, addressDraft: address }, false), null);
      assert.equal(wanAddressProblem({ ...draft, addressDraft: address }, true), address);
    }
    assert.equal(wanAddressProblem({ ...draft, addressDraft: "2001:db8::1" }, true), null);
  });

  it("asks for a limit that is picked and filled in", () => {
    assert.equal(wanAsked(null), null);
    assert.equal(wanAsked({ interface: "eth0", addresses: [], addressDraft: "203" }), null);
    assert.equal(wanAsked({ interface: "eth0", addresses: [], addressDraft: "203.0.113.10" }), JSON.stringify(limit));
  });

  it("takes an answer for the choice on screen and the plan it was made on only", () => {
    const read = plan([wan(true)]);
    const asked = JSON.stringify(limit);
    const preview = { commands: ["set x"], reason: null, detail: null };
    const answer = { plan: read, asked, preview, error: null };
    const unknown = { preview: null, error: null, limit: null };
    assert.deepEqual(wanPreviewOf(read, asked, answer), { preview, error: null, loading: false, limit });
    assert.deepEqual(wanPreviewOf(read, asked, null), { ...unknown, loading: true });
    // Another choice, and the same choice on a plan read later, also one that reads the same.
    const other = JSON.stringify({ ...limit, interface: "eth1" });
    assert.deepEqual(wanPreviewOf(read, other, answer), { ...unknown, loading: true });
    assert.deepEqual(wanPreviewOf(plan([wan(true)]), asked, answer), { ...unknown, loading: true });
    // Not picked or not filled in, and no plan on screen: nothing is asked.
    assert.deepEqual(wanPreviewOf(read, null, answer), { ...unknown, loading: false });
    assert.deepEqual(wanPreviewOf(null, asked, answer), { ...unknown, loading: false });
    // A refused choice and a failed call cannot be applied.
    const refused = { commands: [], reason: "wan_cut_off" as const, detail: "203.0.113.9" };
    assert.deepEqual(wanPreviewOf(read, asked, { ...answer, preview: refused }), {
      preview: refused, error: null, loading: false, limit: null,
    });
    assert.deepEqual(wanPreviewOf(read, asked, { ...answer, preview: null, error: "no" }), {
      ...unknown, error: "no", loading: false,
    });
  });

  it("starts over after a removal", () => {
    const panel = readFileSync("src/components/sites/RouterAccessPanel.tsx", "utf8");
    assert.match(panel, /setAnswer\(null\);\s*setChoices\(startChoices\);\s*setWanEdited\(null\);\s*setRequest\(0\);/);
    assert.match(panel, /planView\(plan, choices, wanPreview\.limit\)/);
  });
});

describe("the API's own certificate", () => {
  const own = (needed: boolean, commands: string[] = []): RouterAccessChange => ({ id: "own_certificate", needed, commands });
  const commands = ["set service https certificates certificate vymanager-api"];

  it("is sent with the other changes unless the user opts out", () => {
    const offered = plan([graphql(false), own(true, commands)], { custom_user: true });
    assert.equal(routerAccessRequest(offered, INITIAL_CHOICES, null).own_certificate, true);
    assert.equal(routerAccessRequest(offered, { ...INITIAL_CHOICES, own_certificate: false }, null).own_certificate, false);
    assert.equal(routerAccessRequest(plan([own(false)]), INITIAL_CHOICES, null).own_certificate, false);
  });

  it("is still to be applied when only its save is left, which has no commands", () => {
    const view = planView(plan([own(true)], { custom_user: true }), INITIAL_CHOICES, null);
    assert.equal(view.kind === "changes" && view.action, "apply");
  });

  it("is offered by itself only where the router lacks it", () => {
    assert.deepEqual(ownCertificateOffer(plan([graphql(true), own(true, commands)])), { kind: "offered", commands });
    assert.deepEqual(ownCertificateOffer(plan([own(false)])), { kind: "inPlace" });
    assert.deepEqual(ownCertificateOffer(plan([graphql(true)])), { kind: "notPinned" });
    const failed = plan([], { api: { ok: false, reason: "certificate", detail: null } });
    assert.deepEqual(ownCertificateOffer(failed), { kind: "apiFailed", failure: { reason: "certificate", detail: null } });
  });

  it("asks for nothing else by itself", () => {
    assert.deepEqual(OWN_CERTIFICATE_REQUEST, { graphql: false, own_certificate: true, ssh: false, test_ssh: false, wan: null });
  });

  it("is not ticked in the panel of a saved instance, whose login test still sends nothing", () => {
    const tested = plan([graphql(false), own(true, commands), ssh(false)]);
    const view = planView(tested, SAVED_CHOICES, null);
    assert.equal(view.kind === "changes" && view.action, "testSsh");
    assert.deepEqual(routerAccessRequest(tested, SAVED_CHOICES, null), {
      graphql: false, own_certificate: false, ssh: false, test_ssh: true, wan: null,
    });
    const rest = plan([graphql(false), own(true, commands)], { custom_user: true });
    assert.equal(setupFinished(planView(rest, SAVED_CHOICES, null), null), true);
    assert.equal(setupFinished(planView(rest, INITIAL_CHOICES, null), null), false);
    const panel = readFileSync("src/components/sites/RouterAccessPanel.tsx", "utf8");
    assert.match(panel, /const startChoices = saved \? SAVED_CHOICES : INITIAL_CHOICES;/);
  });

  it("is installed only when its own step says so, and a failure keeps its reason", async () => {
    const text = { reason: (key: string) => `reason:${key}`, failed: "failed" };
    const answering = (steps: RouterAccessStep[]) => ({ applyRouterAccess: async () => result(steps) });
    assert.equal(await installOwnCertificate("i1", text, answering([step("api", "ok"), step("own_certificate", "ok")])), true);
    // Another administrator set one, or the pin is gone: nothing was sent, and the plan is read again to say which.
    assert.equal(await installOwnCertificate("i1", text, answering([step("api", "ok"), step("own_certificate", "skipped")])), false);
    const unsaved = answering([step("own_certificate", "failed", { reason: "not_saved", detail: "disk full" })]);
    await assert.rejects(installOwnCertificate("i1", text, unsaved), { message: "reason:notSaved\ndisk full" });
    const broken = { applyRouterAccess: async () => Promise.reject(new TypeError("fetch failed")) };
    await assert.rejects(installOwnCertificate("i1", text, broken), { message: "failed" });
    // The dialog shows a thrown Error's own text: wrapped once more, the reason would be lost.
    assert.match(readFileSync("src/components/sites/OwnCertificateOffer.tsx", "utf8"), /else await read\(\);[^]*\n\s*run: install,\n/);
  });

  it("fails with the reason of the step that failed", () => {
    const steps = [step("api", "ok"), step("commit", "ok"), step("own_certificate", "failed", { reason: "not_saved", detail: "disk full" })];
    assert.deepEqual(runFailure(result(steps)), { reason: "not_saved", detail: "disk full" });
    assert.equal(runFailure(result([step("api", "ok"), step("own_certificate", "ok")])), null);
  });
});

describe("what a result shows", () => {
  it("is the steps in the order they run, whatever order the answer has", () => {
    assert.deepEqual(STEP_IDS, ["api", "commit", "confirm", "own_certificate", "save", "ssh"]);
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

  it("offers the save when the save step failed, and takes that save's end as the step's", () => {
    const ran = result([step("api", "ok"), step("commit", "ok"), step("save", "failed", { reason: "unsaved_changes" }), step("ssh", "ok")], true);
    assert.equal(resultView(ran).saveFailed, true);
    const saved = resultView(resultAfterSave(ran, null));
    assert.deepEqual([saved.saveFailed, saved.failed, saved.sshWorked], [false, false, true]);
    const again = resultView(resultAfterSave(ran, { reason: "save_failed", detail: "disk full" }));
    assert.deepEqual(again.steps[2].failure, { reason: "save_failed", detail: "disk full" });
    assert.equal(again.saveFailed, true);
    const { reason, detail } = resultAfterSave(ran, null).steps[2];
    assert.deepEqual([reason, detail], [null, null]);
    assert.equal(resultView(result([step("save", "skipped")])).saveFailed, false);
    assert.equal(resultView(result([step("commit", "failed", { reason: "rejected" }), step("save", "skipped")])).saveFailed, false);
    const unfinished = resultView(result([step("save", "failed", { reason: "certificate_unfinished" })]));
    assert.deepEqual([unfinished.saveFailed, unfinished.failed], [false, true]);
  });

  it("has no Retry beside the save offer, which leaving the results would take away", () => {
    const at = (steps: RouterAccessStep[]) =>
      nextAction({ saved: undefined, inactive: false, asked: true, loadFailed: false, plan: { kind: "nothingToDo" }, result: resultView(result(steps)) });
    const failedLogin = step("ssh", "failed", { reason: "ssh_unreachable" });
    assert.equal(at([step("save", "failed", { reason: "unsaved_changes" }), failedLogin]), null);
    assert.equal(at([step("save", "ok"), failedLogin])?.does, "review");
    assert.equal(at([step("save", "failed", { reason: "certificate_unfinished" })])?.does, "review");
  });

  it("shows a run refused as busy as a failed API step", () => {
    const view = resultView(
      result([step("api", "failed", { reason: "busy" }), step("commit", "skipped"), step("confirm", "skipped"), step("ssh", "skipped")]),
    );
    assert.deepEqual(view.steps[0].failure, { reason: "busy", detail: null });
    assert.equal(view.sshFailed, false);
  });

  it("skips a step the answer does not hold or this version does not know", () => {
    const view = resultView(result([step("api", "ok"), step("later" as RouterAccessStep["id"], "ok")]));
    assert.deepEqual(view.steps.map((shown) => shown.id), ["api"]);
  });
});

describe("the panel's buttons", () => {
  const changes = (action: "apply" | "testSsh" | null): PlanView => ({ kind: "changes", changes: [], action, onlyOptional: false });
  const ended = (failed: boolean): ResultView => ({
    steps: [],
    failed,
    sshFailed: false,
    sshWorked: false,
    hostKeyRefused: false,
  });
  const nothing = { saved: undefined, inactive: false, asked: true, loadFailed: false, plan: null, result: null };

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

  it("goes back from a failed run to the plan read after it, and applies nothing from under the results", () => {
    const failed = { ...nothing, result: ended(true) };
    const review = { does: "review", label: "retry", disabled: false };
    // The changes are listed again before any is sent: one that became needed meanwhile is seen first.
    assert.deepEqual(nextAction({ ...failed, plan: changes("apply") }), review);
    assert.deepEqual(nextAction({ ...failed, plan: changes("testSsh") }), review);
    assert.deepEqual(nextAction({ ...failed, plan: changes(null) }), review);
    assert.deepEqual(nextAction({ ...failed, plan: { kind: "nothingToDo" } }), review);
    for (const result of [ended(true), ended(false)]) {
      for (const plan of [changes("apply"), changes("testSsh"), changes(null), { kind: "nothingToDo" } as const, null]) {
        for (const loadFailed of [false, true]) {
          assert.notEqual(nextAction({ ...nothing, loadFailed, plan, result })?.does, "apply");
        }
      }
    }
    // While that plan is read there is nothing to press; one that cannot be read is read again.
    assert.equal(nextAction(failed), null);
    const read = { does: "read", label: "retry", disabled: false };
    assert.deepEqual(nextAction({ ...failed, loadFailed: true }), read);
    assert.deepEqual(nextAction({ ...failed, plan: { kind: "apiFailed", failure: { reason: "unreachable", detail: null } } }), read);
  });

  it("offers nothing more after a run that worked", () => {
    assert.equal(nextAction({ ...nothing, plan: changes("apply"), result: ended(false) }), null);
    assert.equal(nextAction({ ...nothing, loadFailed: true, result: ended(false) }), null);
    assert.equal(nextAction({ ...nothing, plan: { kind: "nothingToDo" } }), null);
  });

  it("offers no setup for a saved instance that is inactive, whatever its SSH state", () => {
    const idle = { ...nothing, asked: false, inactive: true };
    for (const saved of [row(null, false), row("vymanager", false), row("vymanager", true), row("ops", false)]) {
      assert.equal(nextAction({ ...idle, saved }), null);
    }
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
    assert.match(panel, /sessionService\.applyRouterAccess\(instanceId, routerAccessRequest\(plan, choices, wanPreview\.limit\)\)/);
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
    assert.match(panel, /onSuccess: \(\) => startOver\(ROW_AFTER_REMOVAL\),/);
  });

  it("does not let the managed user's row become another user's: no username edit and no manual key setup", () => {
    const modal = readFileSync("src/components/sites/InstanceModal.tsx", "utf8");
    assert.match(modal, /const userKind = sshUserKind\(sshRow\);/);
    const username = tags("src/components/sites/InstanceModal.tsx").find((tag) => tag.attributes.get("id") === '"instance-ssh-username"');
    // Nor is it typed in while a plan is read, whose answer replaces it.
    assert.equal(username?.attributes.get("disabled"), '{keyBusy || routerReading || userKind === "managed"}');
    assert.equal(username?.attributes.has("placeholder"), false);
    assert.match(modal, /const keySetupShown = advancedOpen && userKind !== "managed";/);
    assert.match(modal, /\{isEdit && existing && !sessionPending && keySetupShown && \(/);
  });

  it("tells the dialog of a read where it starts and where it is answered, and sets no state in an effect's body", () => {
    const panel = readFileSync(PANEL, "utf8");
    assert.match(panel, /const readPlan = \(\) => \{\n\s*onReadingChange\?\.\(true\);\n\s*setRequest\(\(count\) => count \+ 1\);\n\s*\};/);
    assert.match(panel, /onRowChange\?\.\(rowOfPlan\(plan\)\);\n\s*onReadingChange\?\.\(false\);\n\s*\}\)/);
    assert.match(panel, /if \(stale\) return;\n\s*setAnswer\(\{ request, plan: null, error: [^\n]*\n\s*onReadingChange\?\.\(false\);\n\s*\}\);/);
    // Only the cleanup of an effect tells it: a panel that goes away during a read.
    assert.match(panel, /useEffect\(\(\) => \(\) => onReadingChange\?\.\(false\), \[onReadingChange\]\);/);
    assert.equal(panel.match(/onReadingChange\?\.\(true\)/g)?.length, 1);
    assert.equal(panel.match(/useEffect\(/g)?.length, 2);
    assert.match(readFileSync("src/components/sites/InstanceModal.tsx", "utf8"), /onReadingChange=\{setRouterReading\}/);
  });

  it("takes the row from every run's own answer, without waiting for the plan read after it", () => {
    const steps = (ssh: RouterAccessStep["status"]) => [step("api", "ok"), step("commit", "ok"), step("confirm", "skipped"), step("ssh", ssh)];
    // A new keypair was stored and the login then failed: the row is the managed user's all the same.
    assert.deepEqual(rowAfterRun(result(steps("failed"), false, "vymanager")), {
      ssh_username: "vymanager",
      ssh_key_configured: false,
    });
    assert.equal(sshUserKind(rowAfterRun(result(steps("failed"), false, "vymanager"))), "managed");
    // The keypair of a row with no username was used again and the login failed: nothing was written.
    assert.deepEqual(rowAfterRun(result(steps("failed"), true, null)), { ssh_username: null, ssh_key_configured: true });
    assert.equal(sshUserKind(rowAfterRun(result(steps("failed"), false, null))), "unset");
    assert.deepEqual(rowAfterRun(result(steps("ok"), true, "vymanager")), { ssh_username: "vymanager", ssh_key_configured: true });
    // Nothing accepted: the row is as it was, whoever's it is.
    const idle = [step("api", "ok"), step("commit", "skipped"), step("confirm", "skipped"), step("ssh", "skipped")];
    assert.deepEqual(rowAfterRun(result(idle, false, null)), { ssh_username: null, ssh_key_configured: false });
    assert.deepEqual(rowAfterRun(result(idle, true, "ops")), { ssh_username: "ops", ssh_key_configured: true });
    // No step is read for it: an answer that says "managed" under a skipped login is taken at its word.
    assert.equal(sshUserKind(rowAfterRun(result(idle, false, "vymanager"))), "managed");
    const panel = readFileSync(PANEL, "utf8");
    assert.match(panel, /setResult\(ran\);\n[^\n]*\n\s*onRowChange\?\.\(rowAfterRun\(ran\)\);/);
  });

  it("follows a key the manual setup marked, generated or deleted", () => {
    const setup = readFileSync("src/components/monitoring/SSHKeySetup.tsx", "utf8");
    assert.match(setup, /setStatus\(data\);\n\s*onStatusChange\?\.\(data\.configured\);/);
    const modal = readFileSync("src/components/sites/InstanceModal.tsx", "utf8");
    assert.match(modal, /onStatusChange=\{markKeyConfigured\}/);
    // The list behind the dialog shows the new state too, however the dialog is closed.
    assert.match(
      modal,
      /const markKeyConfigured = \(configured: boolean\) => \{\n\s*if \(configured !== sshRow\.ssh_key_configured\) setRouterChanged\(true\);\n\s*setSshRow\(\(row\) => \(\{ \.\.\.row, ssh_key_configured: configured \}\)\);\n\s*\};/,
    );
    assert.match(modal, /if \(!next && routerChanged\) onSuccess\(\);/);
  });

  it("sends a plan only from its list on screen: never from under a run's results", () => {
    const panel = readFileSync(PANEL, "utf8");
    assert.equal(panel.match(/applyRouterAccess\(/g)?.length, 1);
    assert.match(panel, /const apply = async \(\) => \{\n\s*if \(!plan \|\| result \|\| applying\) return;/);
    assert.equal(panel.match(/\bapply\(\)/g)?.length, 1);
    // Leaving the results clears them, and the list is shown only without them.
    assert.match(
      panel,
      /const goOn = \(does: NextAction\["does"\]\) => \{\n\s*if \(does === "apply"\) return apply\(\);\n\s*setResult\(null\);\n\s*if \(does === "read"\) readPlan\(\);\n\s*\};/,
    );
    assert.match(panel, /\{!outcome && shown\?\.kind === "changes" && \(/);
    assert.match(panel, /onClick=\{\(\) => goOn\(next\.does\)\}/);
  });

  it("shows a failed API test once: as the plan's line, or as the run's failed step", () => {
    const panel = readFileSync(PANEL, "utf8");
    assert.equal(panel.match(/shown\?\.kind === "apiFailed" &&/g)?.length, 1);
    assert.match(panel, /\{!outcome && shown\?\.kind === "apiFailed" && <FormErrorLine /);
  });

  it("says one line for a saved inactive instance and keeps the removal for a managed one", () => {
    const panel = readFileSync(PANEL, "utf8");
    assert.match(panel, /const note = setupNote\(\{ inactive, blocked: blocked !== null, managed, hasNext: next !== null \}\);/);
    assert.match(panel, /\{note === "blocked" \? blocked : t\("routerAccess\.activateFirst"\)\}/);
    const flags = [false, true];
    for (const blocked of flags) {
      for (const managed of flags) {
        for (const hasNext of flags) {
          // Inactive: always exactly one line, save-first before activate-first.
          assert.equal(setupNote({ inactive: true, blocked, managed, hasNext }), blocked ? "blocked" : "activateFirst");
          // Active: the save-first line only where a button waits for the save.
          const expected = blocked && (managed || hasNext) ? "blocked" : null;
          assert.equal(setupNote({ inactive: false, blocked, managed, hasNext }), expected);
        }
      }
    }
    const remove = tags(PANEL).find((tag) => tag.attributes.get("onClick") === "{openRemoval}");
    assert.equal(remove?.attributes.get("disabled"), "{applying || loading || blocked !== null}");
    assert.match(readFileSync("src/components/sites/InstanceModal.tsx", "utf8"), /inactive=\{!current\.is_active\}/);
  });

  it("offers the managed user's removal and its host key reset in the panel, each after a question", () => {
    const panel = readFileSync(PANEL, "utf8");
    assert.match(panel, /const managed = saved !== undefined && sshUserKind\(saved\) === "managed";/);
    assert.match(panel, /\{managed && \(\n\s*<Button\n\s*type="button"\n\s*variant="outline"\n\s*onClick=\{openRemoval\}/);
    assert.match(panel, /const \{ stop \} = await removeRouterKey\(instanceId, removalUnsaved\);\n\s*if \(!stop\) return;\n\s*setRemovalUnsaved\("unsaved" in stop && saveOffered\(stop\.unsaved\)\);\n\s*if \("unsaved" in stop\) startOver\(ROW_REMOVAL_UNSAVED\);\n\s*throw new Error\(removalStopText\(stop, /);
    assert.match(panel, /description: t\.rich\(removalUnsaved \? "routerAccess\.removalUnsaved" : "routerAccess\.removeConfirm", \{/);
    assert.match(panel, /destructive: !removalUnsaved,\n\s*run: remove,/);
    // One reset per dialog: the panel's only where the manual key setup, which has its own, is not on screen.
    assert.match(panel, /\{!keySetupShown && \(managed \|\| outcome\?\.hostKeyRefused\) && \(\n\s*<SshHostKeyReset instanceId=\{instanceId\} instanceName=\{instanceName\} disabled=\{applying\} \/>/);
    assert.match(readFileSync("src/components/sites/InstanceModal.tsx", "utf8"), /keySetupShown=\{keySetupShown\}/);
    // The reset is one component, which the manual key setup shows as well.
    const reset = readFileSync("src/components/monitoring/SshHostKeyReset.tsx", "utf8");
    assert.equal(reset.match(/monitoringService\.resetSSHHostKey\(/g)?.length, 1);
    const setup = readFileSync("src/components/monitoring/SSHKeySetup.tsx", "utf8");
    assert.match(setup, /<SshHostKeyReset\n/);
    for (const path of [PANEL, "src/components/monitoring/SSHKeySetup.tsx", "src/components/sites/InstanceModal.tsx"]) {
      assert.doesNotMatch(readFileSync(path, "utf8"), /resetSSHHostKey|resetHostKey/, path);
    }
  });

  it("saves everything on a button of its own, and in the removal's question once the removal is not saved", () => {
    const panel = readFileSync(PANEL, "utf8");
    const save = tags(PANEL).find((tag) => tag.attributes.get("onClick") === "{saveNow}");
    assert.equal(save?.attributes.get("disabled"), "{applying || blocked !== null}");
    assert.match(panel, /\{outcome\?\.saveFailed && \(\n\s*<Button type="button" onClick=\{saveNow\}/);
    assert.match(panel, /const saveNow = async \(\) => \{\n\s*if \(!result \|\| applying\) return;\n\s*onBusyChange\?\.\(true\);/);
    assert.match(panel, /setSaving\(false\);\n\s*setApplying\(false\);\n\s*onBusyChange\?\.\(false\);/);
    assert.match(panel, /const openRemoval = \(\) => \{\n\s*setRemovalUnsaved\(false\);/);
    assert.match(panel, /confirmLabel: removalUnsaved \? t\("routerAccess\.saveNow"\) : t\("routerAccess\.remove"\),/);
    assert.match(panel, /step\.id === "save" \? unsavedText\(step\.failure, unsavedTexts\)/);
    const page = readFileSync("src/app/sites/page.tsx", "utf8");
    assert.match(page, /const deleteLabel = removeKey && saveFor !== null \? t\("routerAccess\.saveAndDelete"\) : tc\("delete"\);/);
    assert.equal(page.match(/confirmLabel: deleteLabel,/g)?.length, 2);
    assert.match(page, /setSaveFor\(stoppedUnsaved\(stop\) \? subject\.id : null\);/);
  });

  it("shows no command block for a change the router already holds, under a title that claims no more", () => {
    const panel = readFileSync(PANEL, "utf8");
    assert.match(panel, /\{change\.commands\.length > 0 && \(\n\s*<pre /);
    assert.match(panel, /\{t\(`routerAccess\.inPlace\.\$\{change\.id\}`, \{ user, interfaces: [^}]+\}\)\}<\/span>\n\s*<Badge variant="outline">\{t\("routerAccess\.alreadyInPlace"\)\}<\/Badge>/);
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
    assert.match(panel, /return \(\) => \{\n\s*stale = true;\n\s*\};\n\s*\}, \[instanceId, request, t, onRowChange, onReadingChange\]\);/);
    // The dialog hands a function that stays the same, or every render would read the plan again.
    assert.match(readFileSync("src/components/sites/InstanceModal.tsx", "utf8"), /onRowChange=\{takeSshRow\}/);
    assert.equal(panel.match(/sessionService\n\s*\.getRouterAccess\(/g)?.length, 1);
  });

  it("tells the dialog around it while the apply call runs, and shows a failed call through the backend's text", () => {
    const panel = readFileSync(PANEL, "utf8");
    assert.ok(panel.includes("    onBusyChange?.(true);\n    try {\n      setApplying(true);"));
    assert.ok(panel.includes("    } finally {\n      setApplying(false);\n      onBusyChange?.(false);\n"));
    // Also after a call that failed, the plan is read again and the dialog is told the row may have changed.
    assert.match(panel, /onBusyChange\?\.\(false\);\n(?:\s*\/\/[^\n]*\n)+\s*readPlan\(\);\n\s*onChanged\?\.\(\);\n\s*\}\n\s*\};/);
    assert.match(panel, /setApplyError\(answeredMessage\(err, t\("routerAccess\.applyFailed"\)\)\);/);
    assert.match(panel, /error: answeredMessage\(err, t\("routerAccess\.loadFailed"\)\)/);
    assert.doesNotMatch(panel, /\.message\b|caughtMessage/);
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
    ["activateFirst", []],
    ["addedDescription", ["name"]],
    ["alreadyInPlace", []],
    ["apiOk", []],
    ["applyFailed", []],
    ["changes.graphql", []],
    ["changes.own_certificate", []],
    ["changes.ssh", ["user"]],
    ["changes.wan", []],
    ["changesTitle", []],
    ["check", []],
    ["done", []],
    ["inPlace.graphql", []],
    ["inPlace.own_certificate", []],
    ["inPlace.ssh", ["user"]],
    ["inPlace.wan", ["interfaces"]],
    ["keyRemovedInstanceKept", []],
    ["keysRemovedSiteKept", ["count"]],
    ["loadFailed", []],
    ["nothingToDo", []],
    ["removalUnsaved", ["name", "user"]],
    ["remove", []],
    ["removeConfirm", ["name", "user"]],
    ["removeFailed", []],
    ["removeFailedFor", ["failure", "name"]],
    ["removeKey", ["user"]],
    ["removeKeys", ["user"]],
    ["removeUntick", []],
    ["removeUntickUnsaved", []],
    ["saveAndDelete", []],
    ["saveFirst", []],
    ["saveNow", []],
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
    ["steps.own_certificate", []],
    ["steps.save", []],
    ["steps.ssh", []],
    ["testSsh", []],
    ["title", []],
    ["unsaved", []],
    ["wan.addressChange", []],
    ["wan.addressInvalid", ["value"]],
    ["wan.addresses", []],
    ["wan.interface", []],
    ["wan.previewFailed", []],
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
    assert.deepEqual(Object.keys(words.changes), Object.keys(INITIAL_CHOICES));
    assert.deepEqual(Object.keys(words.inPlace), Object.keys(INITIAL_CHOICES));
    assert.deepEqual(Object.keys(words.steps), [...STEP_IDS]);
    assert.deepEqual(Object.keys(words.stepStatus), ["failed", "ok", "skipped"]);
  });
});
