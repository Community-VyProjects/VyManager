import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import type {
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
  deleteInstance,
  deleteStopText,
  failureText,
  keyRemovalOffered,
  nextAction,
  planView,
  reasonKey,
  resultView,
  routerAccessRequest,
  setupAction,
  setupFinished,
  sshStatus,
  sshUnavailable,
  sshUserKind,
  type PlanView,
  type ResultView,
} from "./router-access";
import { sshUsernameUnsaved } from "./sites-form";

const REASONS: RouterAccessReason[] = [
  "unreachable",
  "refused",
  "certificate",
  "rejected",
  "conflict",
  "commit_confirm_pending",
  "not_staged",
  "confirm_failed",
  "ssh_unreachable",
  "ssh_login",
  "ssh_host_key",
  "busy",
];

const graphql = (needed: boolean): RouterAccessChange => ({
  id: "graphql",
  needed,
  commands: ["set service https api graphql", "set service https api graphql authentication type key"],
});
const ssh = (needed: boolean): RouterAccessChange => ({
  id: "ssh",
  needed,
  commands: [
    "set system login user vymanager authentication public-keys vymanager-i1 type ssh-ed25519",
    "set system login user vymanager authentication public-keys vymanager-i1 key <key>",
  ],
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

const row = (ssh_username: string | null | undefined, ssh_key_configured: boolean) => ({ ssh_username, ssh_key_configured });

describe("whose SSH user an instance has", () => {
  it("is the setup's own while no username is stored, or the managed one is", () => {
    assert.equal(sshUserKind(row(null, false)), "managed");
    assert.equal(sshUserKind(row(undefined, false)), "managed");
    assert.equal(sshUserKind(row("", false)), "managed");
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

  it("is a key installed by hand when the key works and no username is stored", () => {
    assert.equal(sshUserKind(row(null, true)), "legacy");
    assert.equal(sshUserKind(row("", true)), "legacy");
  });

  it("names the user the backend creates", () => {
    const backend = fileURLToPath(new URL("../../../../backend/router_access.py", import.meta.url));
    // The frontend image is built without the backend directory.
    if (!existsSync(backend)) return;
    assert.match(readFileSync(backend, "utf8"), new RegExp(`^MANAGED_USER = "${MANAGED_SSH_USER}"$`, "m"));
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

describe("the removal offer of an instance delete", () => {
  it("is made only for an instance on the setup's own user", () => {
    assert.equal(keyRemovalOffered(row("vymanager", true)), true);
    assert.equal(keyRemovalOffered(row("vymanager", false)), true);
    assert.equal(keyRemovalOffered(row(null, true)), false);
    assert.equal(keyRemovalOffered(row("", false)), false);
    assert.equal(keyRemovalOffered(row("ops", true)), false);
  });

  const service = (removal: RouterAccessRemoval | Error, deleted: unknown = { success: true, message: "" }) => {
    const calls: string[] = [];
    return {
      calls,
      removeRouterAccess: async (id: string) => {
        calls.push(`remove ${id}`);
        if (removal instanceof Error) throw removal;
        return removal;
      },
      deleteInstance: async (id: string) => {
        calls.push(`delete ${id}`);
        if (deleted instanceof Error) throw deleted;
        return deleted as { success: boolean; message: string };
      },
    };
  };
  const removed: RouterAccessRemoval = { success: true, reason: null, detail: null };

  it("takes the key off the router first, then deletes the instance", async () => {
    const calls = service(removed);
    assert.equal(await deleteInstance("i1", true, calls), null);
    assert.deepEqual(calls.calls, ["remove i1", "delete i1"]);
  });

  it("only deletes the instance when the box is unticked or the offer was not made", async () => {
    const calls = service(removed);
    assert.equal(await deleteInstance("i1", false, calls), null);
    assert.deepEqual(calls.calls, ["delete i1"]);
  });

  it("deletes nothing when the router does not give the key up", async () => {
    const calls = service({ success: false, reason: "rejected", detail: "user in use" });
    assert.deepEqual(await deleteInstance("i1", true, calls), {
      at: "removal",
      refusal: { reason: "rejected", detail: "user in use" },
    });
    assert.deepEqual(calls.calls, ["remove i1"]);
  });

  it("deletes nothing when the removal request itself fails", async () => {
    const failure = new Error("down");
    const calls = service(failure);
    assert.deepEqual(await deleteInstance("i1", true, calls), { at: "removal", error: failure });
    assert.deepEqual(calls.calls, ["remove i1"]);
  });

  it("answers a failed delete after a removal that worked", async () => {
    const failure = new Error("gone");
    const calls = service(removed, failure);
    assert.deepEqual(await deleteInstance("i1", true, calls), { at: "delete", error: failure });
  });

  const text = { reason: (key: string) => `<${key}>`, removeFailed: "remove failed", deleteFailed: "delete failed" };

  it("shows the router's refusal as its translated reason with the router's text under it", () => {
    assert.equal(
      deleteStopText({ at: "removal", refusal: { reason: "rejected", detail: "line 1\nline 2" } }, text),
      "<rejected>\nline 1\nline 2",
    );
    assert.equal(deleteStopText({ at: "removal", refusal: { reason: "busy", detail: null } }, text), "<busy>");
  });

  it("shows a failed request as the backend's own text, else the fallback of the step that failed", () => {
    const answered = { message: "HTTP error! status: 403", status: 403, details: { detail: "Admin access required" } };
    assert.equal(deleteStopText({ at: "removal", error: answered }, text), "Admin access required");
    // The API client's own English is never shown.
    const transport = { message: "Network error occurred", status: 0 };
    assert.equal(deleteStopText({ at: "removal", error: transport }, text), "remove failed");
    assert.equal(deleteStopText({ at: "delete", error: transport }, text), "delete failed");
    assert.equal(deleteStopText({ at: "delete", error: new Error("boom") }, text), "delete failed");
  });

  it("is a checkbox of the page's one confirm, ticked each time it opens", () => {
    const page = readFileSync("src/app/sites/page.tsx", "utf8");
    assert.match(page, /const \[removeKey, setRemoveKey\] = useState\(true\);/);
    assert.match(page, /setConfirmSubject\(subject\);\n\s*setRemoveKey\(true\);\n\s*setConfirmOpen\(true\);/);
    assert.match(
      page,
      /option: subject\.keyRemovalOffered\n\s*\? \{\n\s*label: t\("routerAccess\.removeKey", \{ user: MANAGED_SSH_USER \}\),\n\s*checked: removeKey,\n\s*onCheckedChange: setRemoveKey,\n\s*\}\n\s*: undefined,/,
    );
    assert.match(page, /await deleteInstance\(subject\.id, subject\.keyRemovalOffered && removeKey\);/);
  });
});

describe("the SSH line and the button of a saved instance", () => {
  it("says whether the SSH login works, and nothing for a user of the administrator's own", () => {
    assert.equal(sshStatus("managed", false), "sshUnavailable");
    assert.equal(sshStatus("managed", true), "sshWorks");
    assert.equal(sshStatus("legacy", true), "sshWorks");
    assert.equal(sshStatus("custom", false), null);
    assert.equal(sshStatus("custom", true), null);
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

  it("waits for the save while the username typed is not the saved one", () => {
    assert.equal(sshUsernameUnsaved(null, ""), false);
    assert.equal(sshUsernameUnsaved("vymanager", " vymanager "), false);
    assert.equal(sshUsernameUnsaved(null, "ops"), true);
    assert.equal(sshUsernameUnsaved("vymanager", ""), true);
    const modal = readFileSync("src/components/sites/InstanceModal.tsx", "utf8");
    assert.match(
      modal,
      /blocked=\{\n\s*sshUsernameUnsaved\(existing\.ssh_username, draft\.sshUsername\)\n\s*\? t\("routerAccess\.saveUsernameFirst"\)\n\s*: null\n\s*\}/,
    );
    // The panel acts on the saved row, never on the draft.
    assert.match(modal, /saved=\{existing\}/);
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
  it("accepts every listed change until the user opts out of one that is needed", () => {
    const both = plan([graphql(true), ssh(true)]);
    assert.deepEqual(routerAccessRequest(both, ALL_ACCEPTED), { graphql: true, ssh: true });
    assert.deepEqual(routerAccessRequest(both, { graphql: false, ssh: true }), { graphql: false, ssh: true });
    assert.deepEqual(routerAccessRequest(both, { graphql: true, ssh: false }), { graphql: true, ssh: false });
    assert.deepEqual(routerAccessRequest(both, { graphql: false, ssh: false }), { graphql: false, ssh: false });
  });

  it("keeps a change the router already holds accepted, so its SSH login is still tried", () => {
    const held = plan([graphql(false), ssh(false)]);
    assert.deepEqual(routerAccessRequest(held, { graphql: false, ssh: false }), { graphql: true, ssh: true });
  });

  it("does not accept a change the plan does not list: the SSH change of an instance with its own user", () => {
    const custom = plan([graphql(true)], { custom_user: true, ssh_username: "ops" });
    assert.deepEqual(routerAccessRequest(custom, ALL_ACCEPTED), { graphql: true, ssh: false });
    assert.deepEqual(routerAccessRequest(plan([]), ALL_ACCEPTED), { graphql: false, ssh: false });
  });

  it("leaves out a change of a newer backend it can neither name nor send", () => {
    const newer = plan([graphql(true), { id: "ntp", needed: true, commands: ["set service ntp"] } as unknown as RouterAccessChange]);
    const view = planView(newer, ALL_ACCEPTED);
    assert.equal(view.kind, "changes");
    assert.deepEqual(view.kind === "changes" && view.changes.map((change) => change.id), ["graphql"]);
    assert.deepEqual(routerAccessRequest(newer, ALL_ACCEPTED), { graphql: true, ssh: false });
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

  it("has nothing to do when the router holds every change and the key works", () => {
    const done = plan([graphql(false), ssh(false)], { has_key: true, key_configured: true });
    assert.deepEqual(planView(done, ALL_ACCEPTED), { kind: "nothingToDo" });
    // An instance with its own user has no SSH change: GraphQL in place is all there is.
    assert.deepEqual(planView(plan([graphql(false)], { custom_user: true }), ALL_ACCEPTED), { kind: "nothingToDo" });
  });

  it("still lists a needed change when the key works", () => {
    const view = planView(plan([graphql(true), ssh(false)], { key_configured: true }), ALL_ACCEPTED);
    assert.equal(view.kind === "changes" && view.action, "apply");
  });
});

describe("what a result shows", () => {
  it("is the four steps in the order they run, whatever order the answer has", () => {
    assert.deepEqual(STEP_IDS, ["api", "commit", "confirm", "ssh"]);
    const view = resultView(result([step("ssh", "ok"), step("confirm", "skipped"), step("commit", "ok"), step("api", "ok")], true));
    assert.deepEqual(view.steps.map((shown) => shown.id), ["api", "commit", "confirm", "ssh"]);
    assert.equal(view.failed, false);
    assert.equal(view.sshFailed, false);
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
  });

  it("marks a failed SSH login: what was committed stays", () => {
    const view = resultView(
      result([step("api", "ok"), step("commit", "ok"), step("confirm", "skipped"), step("ssh", "failed", { reason: "ssh_unreachable" })]),
    );
    assert.equal(view.failed, true);
    assert.equal(view.sshFailed, true);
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
  const ended = (failed: boolean): ResultView => ({ steps: [], failed, sshFailed: false });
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

  it("repeats the apply call after a failed step, and offers nothing more after a run that worked", () => {
    assert.deepEqual(nextAction({ ...nothing, plan: changes("apply"), result: ended(true) }), {
      does: "apply",
      label: "retry",
      disabled: false,
    });
    assert.equal(nextAction({ ...nothing, plan: changes("apply"), result: ended(false) }), null);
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
    for (const path of [PANEL, "src/components/sites/SshUnavailableBadge.tsx"]) {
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
      for (const panel of shown) assert.ok(panel.attributes.has("instanceId"), path);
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
    assert.match(modal, /onSuccess\(\);\n[^\n]*\n\s*if \(created\) setAdded\(created\);\n\s*else onOpenChange\(false\);/);
    assert.match(modal, /\{added \? \(\n\s*<RouterAccessPanel\n\s*instanceId=\{added\.id\}/);
    assert.match(modal, /if \(!next && routerChanged\) onSuccess\(\);\n\s*onOpenChange\(next\);/);
    const panels = tags("src/components/sites/InstanceModal.tsx").filter((tag) => tag.name === "RouterAccessPanel");
    for (const panel of panels) {
      assert.equal(panel.attributes.get("onChanged"), "{() => setRouterChanged(true)}");
      assert.equal(panel.attributes.get("onBusyChange"), "{setRouterBusy}");
    }
    // A saved instance's panel is for a System Administrator, as its routes are.
    assert.match(modal, /\{isAdmin && existing && !sessionPending && \(\n[^\n]*\n\s*<fieldset disabled=\{keyBusy\}[^>]*>\n[^\n]*\n\s*<RouterAccessPanel\n/);
  });

  it("follows the first-run setup's instance with the setup, before the dashboard", () => {
    const page = readFileSync("src/app/onboarding/page.tsx", "utf8");
    assert.match(page, /added\.instanceId = \(await sessionService\.createInstance\(buildInstanceCreate\(instanceData, siteId\)\)\)\.id;/);
    assert.match(page, /if \(added\.instanceId !== null\) \{\n\s*setAddedInstanceId\(added\.instanceId\);\n\s*setStep\(4\);\n\s*return;\n\s*\}\n\s*openApp\(\);/);
    assert.match(page, /<RouterAccessPanel instanceId=\{addedInstanceId\} onClose=\{openApp\} \/>/);
  });

  it("reads the plan with a stale flag and sets no state in the effect's body", () => {
    const panel = readFileSync(PANEL, "utf8");
    assert.match(panel, /useEffect\(\(\) => \{\n\s*if \(request === 0\) return;\n\s*let stale = false;\n\s*sessionService\n/);
    assert.match(panel, /if \(!stale\) setAnswer\(\{ request, plan, error: null \}\);/);
    assert.match(panel, /return \(\) => \{\n\s*stale = true;\n\s*\};\n\s*\}, \[instanceId, request, t\]\);/);
    assert.equal(panel.match(/useEffect\(/g)?.length, 1);
  });

  it("tells the dialog around it while the apply call runs, and shows a failed call through the backend's text", () => {
    const panel = readFileSync(PANEL, "utf8");
    assert.ok(panel.includes("    onBusyChange?.(true);\n    try {\n      setApplying(true);"));
    assert.ok(panel.includes("    } finally {\n      setApplying(false);\n      onBusyChange?.(false);\n    }"));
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
    ["loadFailed", []],
    ["nothingToDo", []],
    ["removeFailed", []],
    ["removeKey", ["user"]],
    ["saveUsernameFirst", []],
    ["setUp", []],
    ["skip", []],
    ["sshRetry", []],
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
    assert.deepEqual(Object.keys(words.steps), [...STEP_IDS]);
    assert.deepEqual(Object.keys(words.stepStatus), ["failed", "ok", "skipped"]);
  });
});
