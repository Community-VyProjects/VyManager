import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { userManagementService, type MyPermissionsResponse } from "@/lib/api/user-management";
import { sessionService, type ActiveSession } from "@/lib/api/session";
import { NO_PERMISSIONS } from "@/hooks/permissions-state";
import { usePermissionsStore } from "./permissions-store";
import { useSessionStore } from "./session-store";

// One answer for every component: every read is a request, only the newest asking answers, and a
// failed read keeps the last answer only for the same instance.

const original = {
  getMyPermissions: userManagementService.getMyPermissions,
  getOnboardingStatus: sessionService.getOnboardingStatus,
  getCurrentSession: sessionService.getCurrentSession,
};

afterEach(() => {
  Object.assign(userManagementService, { getMyPermissions: original.getMyPermissions });
  Object.assign(sessionService, { getOnboardingStatus: original.getOnboardingStatus, getCurrentSession: original.getCurrentSession });
  usePermissionsStore.getState().reset();
  useSessionStore.setState({ activeSession: null, isLoading: false, error: null, errorKey: null, appliance: false });
});

const granted = (instance: string, permissions: Record<string, string>): MyPermissionsResponse => ({
  has_active_session: true,
  instance_id: instance,
  permissions,
});
// As the backend sends it: the instance is null, not left out.
const NO_SESSION: MyPermissionsResponse = { has_active_session: false, instance_id: null, permissions: {} };
const DOWN = { message: "x", status: 503, details: { detail: "Backend down" } };

/** A permission read whose answers the test gives one by one, in the order it chooses. */
function held() {
  const waiting: { resolve: (response: MyPermissionsResponse) => void; reject: (failure: unknown) => void }[] = [];
  userManagementService.getMyPermissions = () =>
    new Promise<MyPermissionsResponse>((resolve, reject) => {
      waiting.push({ resolve, reject });
    });
  return waiting;
}

/** A session read the test answers when it chooses. */
function heldSession() {
  const waiting: ((session: ActiveSession | null) => void)[] = [];
  sessionService.getOnboardingStatus = async () => ({ needs_onboarding: false }) as never;
  sessionService.getCurrentSession = () =>
    new Promise<ActiveSession | null>((resolve) => {
      waiting.push(resolve);
    });
  return waiting;
}

/** Lets everything already answered run on. */
const settled = () => new Promise((resolve) => setImmediate(resolve));

const answer = () => usePermissionsStore.getState().answer;
const asking = () => usePermissionsStore.getState().asking;
const sessionOn = (instance: string) => ({ instance_id: instance, connected_at: "2026-01-01T00:00:00Z" }) as ActiveSession;

describe("the permissions store", () => {
  it("holds no answer before the first read", () => {
    assert.deepEqual(answer(), NO_PERMISSIONS);
    assert.equal(asking(), false);
  });

  it("keeps the answer with the instance it was asked for, and is asking until it has it", async () => {
    const waiting = held();
    const read = usePermissionsStore.getState().read("router-a");
    assert.equal(asking(), true);
    waiting[0].resolve(granted("router-a", { NAT: "WRITE" }));
    await read;
    assert.equal(asking(), false);
    assert.deepEqual(answer(), {
      answeredFor: "router-a",
      permissions: { NAT: "WRITE" },
      hasActiveSession: true,
      instanceId: "router-a",
      error: null,
    });
  });

  it("sends a request for every read, and keeps the last answer on screen while the next runs", async () => {
    const waiting = held();
    const first = usePermissionsStore.getState().read("router-a");
    waiting[0].resolve(granted("router-a", { NAT: "READ" }));
    await first;
    void usePermissionsStore.getState().read("router-a");
    assert.equal(waiting.length, 2);
    assert.deepEqual(answer().permissions, { NAT: "READ" });
    assert.equal(asking(), true);
    // A page opened while that one hangs asks anew instead of waiting on it.
    void usePermissionsStore.getState().read("router-a");
    assert.equal(waiting.length, 3);
  });

  it("lets only the newest read answer, whichever ends first", async () => {
    const waiting = held();
    const forA = usePermissionsStore.getState().read("router-a");
    const forB = usePermissionsStore.getState().read("router-b");
    // The older one ends first: it neither answers nor ends the asking of the newer.
    waiting[0].resolve(granted("router-a", { NAT: "WRITE" }));
    await forA;
    assert.deepEqual(answer(), NO_PERMISSIONS);
    assert.equal(asking(), true);
    waiting[1].resolve(granted("router-b", { NAT: "READ" }));
    await forB;
    assert.equal(answer().answeredFor, "router-b");
    assert.equal(asking(), false);
    // The older one ends last: nothing changes, a failure of it included.
    const again = held();
    const older = usePermissionsStore.getState().read("router-a");
    const newer = usePermissionsStore.getState().read("router-b");
    again[1].resolve(granted("router-b", { NAT: "READ" }));
    await newer;
    again[0].reject(DOWN);
    await older;
    assert.equal(answer().answeredFor, "router-b");
    assert.equal(answer().error, null);
    assert.equal(asking(), false);
  });

  it("keeps the backend's own text of a failed read, or the key of the translated one", async () => {
    userManagementService.getMyPermissions = async () => {
      throw DOWN;
    };
    await usePermissionsStore.getState().read("router-a");
    assert.deepEqual(answer(), { answeredFor: "router-a", permissions: {}, hasActiveSession: false, error: "Backend down" });
    assert.equal(asking(), false);
    for (const failure of [
      { message: "HTTP error! status: 502", status: 502 },
      { message: "Network error occurred" },
      { message: "Failed to proxy request to backend", status: 500, details: { error: "Failed to proxy request to backend" } },
    ]) {
      userManagementService.getMyPermissions = async () => {
        throw failure;
      };
      await usePermissionsStore.getState().read("router-a");
      assert.deepEqual(answer().error, { key: "fetchFailed" });
    }
  });

  it("keeps the last answer after a failed read for the same instance only", async () => {
    userManagementService.getMyPermissions = async () => granted("router-a", { NAT: "WRITE" });
    await usePermissionsStore.getState().read("router-a");
    userManagementService.getMyPermissions = async () => {
      throw { message: "Network error occurred" };
    };
    await usePermissionsStore.getState().read("router-a");
    assert.deepEqual(answer().permissions, { NAT: "WRITE" });
    assert.deepEqual(answer().error, { key: "fetchFailed" });
    await usePermissionsStore.getState().read("router-b");
    assert.deepEqual(answer(), { answeredFor: "router-b", permissions: {}, hasActiveSession: false, error: { key: "fetchFailed" } });
  });

  it("forgets the answer on a reset, and drops a read that was still running", async () => {
    const waiting = held();
    const running = usePermissionsStore.getState().read("router-a");
    usePermissionsStore.getState().reset();
    assert.equal(asking(), false);
    waiting[0].resolve(granted("router-a", { NAT: "WRITE" }));
    await running;
    assert.deepEqual(answer(), NO_PERMISSIONS);
    assert.equal(asking(), false);
  });

  it("drops the last user's answer at once when the read is asked as another user", async () => {
    userManagementService.getMyPermissions = async () => granted("router-a", { NAT: "WRITE" });
    await usePermissionsStore.getState().read("router-a", "user-1");
    // The same user, and a read that does not say who asks, keep it on screen meanwhile.
    const waiting = held();
    void usePermissionsStore.getState().read("router-a", "user-1");
    void usePermissionsStore.getState().read("router-a");
    assert.deepEqual(answer().permissions, { NAT: "WRITE" });
    const other = usePermissionsStore.getState().read("router-a", "user-2");
    assert.deepEqual(answer(), NO_PERMISSIONS);
    // A failure then leaves the new user nothing of the old one's.
    waiting[2].reject(DOWN);
    await other;
    assert.deepEqual(answer().permissions, {});
    // A reset forgets who asked: the next user's first read drops nothing it just read.
    userManagementService.getMyPermissions = async () => granted("router-a", { NAT: "READ" });
    await usePermissionsStore.getState().read("router-a", "user-2");
    usePermissionsStore.getState().reset();
    await usePermissionsStore.getState().read("router-a");
    void usePermissionsStore.getState().read("router-a", "user-3");
    assert.deepEqual(answer().permissions, { NAT: "READ" });
  });

  it("keeps an answer for another router than the one held here under that router, and reads the session again", async () => {
    useSessionStore.setState({ activeSession: sessionOn("router-a") });
    const sessions = heldSession();
    userManagementService.getMyPermissions = async () => granted("router-b", { NAT: "WRITE" });
    await usePermissionsStore.getState().read("router-a");
    // Not router A's answer: it opens nothing while A is the one shown.
    assert.equal(answer().answeredFor, "router-b");
    assert.equal(sessions.length, 1);
    // An answer for the router asked for, or asked without one, reads no session.
    userManagementService.getMyPermissions = async () => granted("router-b", { NAT: "WRITE" });
    await usePermissionsStore.getState().read("router-b");
    await usePermissionsStore.getState().read("");
    assert.equal(answer().answeredFor, "");
    // An answer without a session names no router: it is router A's own, and reads no session by itself.
    userManagementService.getMyPermissions = async () => NO_SESSION;
    await usePermissionsStore.getState().read("router-a");
    assert.deepEqual(answer(), { answeredFor: "router-a", permissions: {}, hasActiveSession: false, instanceId: undefined, error: null });
    assert.equal(sessions.length, 1);
    sessions[0](null);
  });
});

describe("a retry of the permission read", () => {
  const session = sessionOn("router-a");

  it("asks again for the active instance and is asking meanwhile", async () => {
    useSessionStore.setState({ activeSession: session });
    const waiting = held();
    const sessions = heldSession();
    const retry = usePermissionsStore.getState().retry();
    assert.equal(asking(), true);
    // A second press while it runs asks nothing more.
    await usePermissionsStore.getState().retry();
    await settled();
    assert.equal(waiting.length, 1);
    waiting[0].resolve(granted("router-a", { NAT: "READ" }));
    await retry;
    assert.equal(asking(), false);
    assert.equal(answer().answeredFor, "router-a");
    // The session is known: it is not looked for again.
    assert.equal(sessions.length, 0);
  });

  it("asks nothing while a read is running", async () => {
    useSessionStore.setState({ activeSession: session });
    const waiting = held();
    const read = usePermissionsStore.getState().read("router-a");
    await usePermissionsStore.getState().retry();
    assert.equal(waiting.length, 1);
    waiting[0].resolve(granted("router-a", {}));
    await read;
  });

  it("looks for the router session first when there is none, and asks for the instance it found", async () => {
    const sessions = heldSession();
    const waiting = held();
    const retry = usePermissionsStore.getState().retry();
    // Asking already while the session is looked for, and no read before it is known.
    assert.equal(asking(), true);
    await settled();
    assert.equal(waiting.length, 0);
    sessions[0](session);
    await settled();
    assert.equal(waiting.length, 1);
    waiting[0].resolve(granted("router-a", { NAT: "READ" }));
    await retry;
    assert.equal(useSessionStore.getState().activeSession, session);
    assert.equal(answer().answeredFor, "router-a");
    assert.equal(asking(), false);
  });

  it("looks for the session again when the backend answered that it has none for the one held here", async () => {
    useSessionStore.setState({ activeSession: session });
    userManagementService.getMyPermissions = async () => NO_SESSION;
    await usePermissionsStore.getState().read("router-a");
    const sessions = heldSession();
    const waiting = held();
    const retry = usePermissionsStore.getState().retry();
    await settled();
    sessions[0](null);
    await settled();
    // The session held here was gone: the read is for no instance.
    assert.equal(useSessionStore.getState().activeSession, null);
    waiting[0].resolve(NO_SESSION);
    await retry;
    assert.equal(answer().answeredFor, "");
  });

  it("sends its own read after the session was found, whatever was asked before", async () => {
    // The backend had no session for the router held here; the retry finds it again under the same id.
    useSessionStore.setState({ activeSession: session });
    userManagementService.getMyPermissions = async () => NO_SESSION;
    await usePermissionsStore.getState().read("router-a");
    const sessions = heldSession();
    const waiting = held();
    const retry = usePermissionsStore.getState().retry();
    await settled();
    sessions[0](session);
    await settled();
    assert.equal(waiting.length, 1);
    waiting[0].resolve(granted("router-a", { NAT: "READ" }));
    await retry;
    assert.equal(answer().hasActiveSession, true);
  });

  it("leaves the asking to a read sent while it looked for the session", async () => {
    const sessions = heldSession();
    const waiting = held();
    const retry = usePermissionsStore.getState().retry();
    await settled();
    // The frame asks for the session it was just handed, before the retry goes on.
    const frame = usePermissionsStore.getState().read("router-a");
    sessions[0](session);
    await retry;
    assert.equal(waiting.length, 1);
    assert.equal(asking(), true);
    waiting[0].resolve(granted("router-a", { NAT: "READ" }));
    await frame;
    assert.equal(asking(), false);
  });

  it("ends with a reset: no read is sent for the last user's session, and nothing is kept", async () => {
    const sessions = heldSession();
    const waiting = held();
    const retry = usePermissionsStore.getState().retry();
    await settled();
    usePermissionsStore.getState().reset();
    // Not asking at once, so the next frame's retry is not held up by this one.
    assert.equal(asking(), false);
    sessions[0](session);
    await retry;
    assert.equal(waiting.length, 0);
    assert.deepEqual(answer(), NO_PERMISSIONS);
    assert.equal(asking(), false);
  });

  it("ends asking after a read that failed again, and keeps the session as it is", async () => {
    useSessionStore.setState({ activeSession: session });
    userManagementService.getMyPermissions = async () => {
      throw DOWN;
    };
    const sessions = heldSession();
    await usePermissionsStore.getState().retry();
    await usePermissionsStore.getState().retry();
    assert.equal(asking(), false);
    assert.equal(answer().error, "Backend down");
    // A failed read says nothing about the session.
    assert.equal(sessions.length, 0);
  });
});

// The sources: one place asks, one hook reads, and no component keeps an answer of its own.

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !entry.name.endsWith(".test.ts") ? [path] : [];
  });
}

describe("the permission read in the sources", () => {
  const STORE = "src/store/permissions-store.ts";
  const HOOK = "src/hooks/usePermissions.ts";
  const FRAME = "src/components/layout/AppLayout.tsx";
  const CLIENT = "src/lib/api/user-management.ts";
  const files = sourceFiles("src");
  const using = (pattern: RegExp) => files.filter((path) => pattern.test(readFileSync(path, "utf8"))).sort();

  it("is sent by the store alone, through the one endpoint", () => {
    assert.deepEqual(using(/\bgetMyPermissions\b/), [CLIENT, STORE].sort());
    assert.deepEqual(using(/my-permissions/), [CLIENT]);
    // The second endpoint the dashboard used is gone, here and on the backend.
    assert.deepEqual(using(/vyos\\?\/\(?permissions/), []);
    assert.doesNotMatch(readFileSync("../backend/app.py", "utf8"), /vyos\/permissions/);
    assert.doesNotMatch(readFileSync("../backend/fastapi_permissions.py", "utf8"), /get_user_feature_permissions/);
  });

  it("is asked for by the app frame alone and read through the hook alone", () => {
    assert.deepEqual(using(/\busePermissionsStore\b/), [FRAME, HOOK, STORE].sort());
    const hook = readFileSync(HOOK, "utf8");
    // The hook only reads: no request, no state and no effect of its own.
    assert.doesNotMatch(hook, /\b(?:useEffect|useState|userManagementService|read\(|reset\()/);
    assert.deepEqual([...hook.matchAll(/usePermissionsStore\(\(state\) => state\.(\w+)\)/g)].map((match) => match[1]), ["answer", "retry", "asking"]);
    const frame = readFileSync(FRAME, "utf8");
    assert.deepEqual([...frame.matchAll(/usePermissionsStore\(\(state\) => state\.(\w+)\)/g)].map((match) => match[1]), ["read", "reset"]);
    // Once the session is known; for the active router, a session made again for it and the login; and again for each page opened.
    assert.match(
      frame,
      /useEffect\(\(\) => \{\n\s*if \(!isChecking\) void readPermissions\(instanceKey, userId\);\n\s*\}, \[isChecking, instanceKey, sessionSince, userId, pathname, readPermissions\]\);/,
    );
    assert.match(frame, /const instanceKey = activeSession\?\.instance_id \?\? "";/);
    assert.match(frame, /const sessionSince = activeSession\?\.connected_at \?\? "";/);
    assert.match(frame, /const userId = useSession\(\)\.data\?\.user\?\.id \?\? "";/);
    // The answer goes with the frame: a sign-in after it starts with none.
    assert.match(frame, /useEffect\(\(\) => resetPermissions, \[resetPermissions\]\);/);
  });

  it("decides the dashboard's edit controls too", () => {
    const dashboard = readFileSync("src/app/page.tsx", "utf8");
    assert.match(
      dashboard,
      /const \{\n\s*canWrite,\n\s*isLoading: permissionsLoading,\n\s*error: permissionsError,\n\s*retry: retryPermissions,\n\s*isAsking: permissionsAsking,\n\s*\} = usePermissions\(\);\n\s*const canEditDashboard = canWrite\(FeatureGroup\.DASHBOARD\);/,
    );
    assert.doesNotMatch(dashboard, /setCanEditDashboard/);
    // The page is outside the read gate: a failed read that leaves no edit controls says so, with the shared retry.
    assert.match(
      dashboard,
      /\{permissionsError && !canEditDashboard && \(\s*<div className="mb-6">\s*<LoadFailedLine message=\{permissionsError\} onRetry=\{\(\) => void retryPermissions\(\)\} busy=\{permissionsAsking\} \/>/,
    );
    // Editing ends with the permission, and nothing is called empty or read-only before the answer.
    // Editing ends with the permission; the add-card dialog lives in a control that exists only in edit mode, so it ends with it.
    assert.match(dashboard, /const \[editOn, setEditOn\] = useState\(false\);/);
    assert.match(dashboard, /const editMode = editOn && canEditDashboard;/);
    assert.equal(dashboard.match(/\beditOn\b/g)?.length, 2);
    assert.match(dashboard, /\{editMode && <AddCardControl onAddCard=\{handleAddCard\} \/>\}/);
    assert.match(
      dashboard,
      /function AddCardControl\(\{ onAddCard \}: \{ onAddCard: \(cardType: string\) => void \}\) \{\n\s*const t = useTranslations\("dashboard"\);\n\s*const \[open, setOpen\] = useState\(false\);/,
    );
    assert.equal(dashboard.match(/<AddCardModal /g)?.length, 1);
    assert.match(dashboard, /<AddCardModal open=\{open\} onOpenChange=\{setOpen\} onAddCard=\{onAddCard\} \/>/);
    assert.match(dashboard, /\{layoutLoaded && !permissionsLoading && \(canEditDashboard \? t\("page\.emptyEditable"\) : t\("page\.empty"\)\)\}/);
    assert.doesNotMatch(readFileSync("src/lib/api/dashboard.ts", "utf8"), /[Pp]ermissions/);
  });
});
