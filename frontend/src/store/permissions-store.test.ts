import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { userManagementService, type MyPermissionsResponse } from "@/lib/api/user-management";
import { sessionService, type ActiveSession } from "@/lib/api/session";
import { NO_PERMISSIONS } from "@/hooks/permissions-state";
import { usePermissionsStore } from "./permissions-store";
import { useSessionStore } from "./session-store";

// One answer for every component: the store asks once per instance, only the newest read answers,
// and a failed read keeps the last answer only for the same instance.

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

/** A permission read whose answers the test gives one by one, in the order it chooses. */
function held() {
  const waiting: { resolve: (response: MyPermissionsResponse) => void; reject: (failure: unknown) => void }[] = [];
  userManagementService.getMyPermissions = () =>
    new Promise<MyPermissionsResponse>((resolve, reject) => {
      waiting.push({ resolve, reject });
    });
  return waiting;
}

const answer = () => usePermissionsStore.getState().answer;

describe("the permissions store", () => {
  it("holds no answer before the first read", () => {
    assert.deepEqual(answer(), NO_PERMISSIONS);
    assert.equal(usePermissionsStore.getState().retrying, false);
  });

  it("keeps the answer with the instance it was asked for", async () => {
    userManagementService.getMyPermissions = async () => granted("router-a", { NAT: "WRITE" });
    await usePermissionsStore.getState().read("router-a");
    assert.deepEqual(answer(), {
      answeredFor: "router-a",
      permissions: { NAT: "WRITE" },
      hasActiveSession: true,
      instanceId: "router-a",
      error: null,
    });
  });

  it("joins a read already running for the same instance, and asks again once it answered", async () => {
    const waiting = held();
    const first = usePermissionsStore.getState().read("router-a");
    const second = usePermissionsStore.getState().read("router-a");
    assert.equal(first, second);
    assert.equal(waiting.length, 1);
    waiting[0].resolve(granted("router-a", { NAT: "READ" }));
    await first;
    void usePermissionsStore.getState().read("router-a");
    assert.equal(waiting.length, 2);
    // The last answer stays while it is asked again.
    assert.deepEqual(answer().permissions, { NAT: "READ" });
  });

  it("lets only the newest read answer when the instance changed meanwhile", async () => {
    const waiting = held();
    const forA = usePermissionsStore.getState().read("router-a");
    const forB = usePermissionsStore.getState().read("router-b");
    assert.equal(waiting.length, 2);
    waiting[1].resolve(granted("router-b", { NAT: "READ" }));
    await forB;
    waiting[0].resolve(granted("router-a", { NAT: "WRITE" }));
    await forA;
    assert.equal(answer().answeredFor, "router-b");
    assert.deepEqual(answer().permissions, { NAT: "READ" });
    // A late failure of the older read changes nothing either.
    const again = held();
    const older = usePermissionsStore.getState().read("router-a");
    const newer = usePermissionsStore.getState().read("router-b");
    again[1].resolve(granted("router-b", { NAT: "READ" }));
    await newer;
    again[0].reject({ message: "x", status: 503, details: { detail: "Backend down" } });
    await older;
    assert.equal(answer().error, null);
  });

  it("keeps the backend's own text of a failed read, or the key of the translated one", async () => {
    userManagementService.getMyPermissions = async () => {
      throw { message: "x", status: 503, details: { detail: "Backend down" } };
    };
    await usePermissionsStore.getState().read("router-a");
    assert.deepEqual(answer(), { answeredFor: "router-a", permissions: {}, hasActiveSession: false, error: "Backend down" });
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
    waiting[0].resolve(granted("router-a", { NAT: "WRITE" }));
    await running;
    assert.deepEqual(answer(), NO_PERMISSIONS);
    // The next read is a new request, not the dropped one.
    void usePermissionsStore.getState().read("router-a");
    assert.equal(waiting.length, 2);
  });
});

describe("a retry of the permission read", () => {
  const session = { instance_id: "router-a" } as ActiveSession;

  it("asks again for the active instance and is busy meanwhile", async () => {
    useSessionStore.setState({ activeSession: session });
    const waiting = held();
    let sessionReads = 0;
    sessionService.getCurrentSession = async () => {
      sessionReads += 1;
      return session;
    };
    const retry = usePermissionsStore.getState().retry();
    assert.equal(usePermissionsStore.getState().retrying, true);
    // A second press while it runs asks nothing more.
    await usePermissionsStore.getState().retry();
    await Promise.resolve();
    assert.equal(waiting.length, 1);
    waiting[0].resolve(granted("router-a", { NAT: "READ" }));
    await retry;
    assert.equal(usePermissionsStore.getState().retrying, false);
    assert.equal(answer().answeredFor, "router-a");
    // The session is known: it is not looked for again.
    assert.equal(sessionReads, 0);
  });

  it("looks for the router session first when there is none, and asks for the instance it found", async () => {
    sessionService.getOnboardingStatus = async () => ({ needs_onboarding: false }) as never;
    sessionService.getCurrentSession = async () => session;
    userManagementService.getMyPermissions = async () => granted("router-a", { NAT: "READ" });
    await usePermissionsStore.getState().retry();
    assert.equal(useSessionStore.getState().activeSession, session);
    assert.equal(answer().answeredFor, "router-a");
    assert.equal(usePermissionsStore.getState().retrying, false);
  });

  it("looks for the session again when the backend answered that it has none for the one held here", async () => {
    useSessionStore.setState({ activeSession: session });
    userManagementService.getMyPermissions = async () => ({ has_active_session: false, permissions: {} });
    await usePermissionsStore.getState().read("router-a");
    sessionService.getOnboardingStatus = async () => ({ needs_onboarding: false }) as never;
    sessionService.getCurrentSession = async () => null;
    const waiting = held();
    const retry = usePermissionsStore.getState().retry();
    await new Promise((resolve) => setImmediate(resolve));
    // The session held here was gone: the read is for no instance.
    assert.equal(useSessionStore.getState().activeSession, null);
    waiting[0].resolve({ has_active_session: false, permissions: {} });
    await retry;
    assert.equal(answer().answeredFor, "");
  });

  it("ends busy after a read that failed again", async () => {
    useSessionStore.setState({ activeSession: session });
    userManagementService.getMyPermissions = async () => {
      throw { message: "x", status: 503, details: { detail: "Backend down" } };
    };
    let sessionReads = 0;
    sessionService.getCurrentSession = async () => {
      sessionReads += 1;
      return session;
    };
    await usePermissionsStore.getState().retry();
    await usePermissionsStore.getState().retry();
    assert.equal(usePermissionsStore.getState().retrying, false);
    assert.equal(answer().error, "Backend down");
    // A failed read says nothing about the session: it is kept as it is.
    assert.equal(sessionReads, 0);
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
    assert.deepEqual(using(/\/vyos\/permissions/), []);
    assert.doesNotMatch(readFileSync("../backend/app.py", "utf8"), /vyos\/permissions/);
    assert.doesNotMatch(readFileSync("../backend/fastapi_permissions.py", "utf8"), /get_user_feature_permissions/);
  });

  it("is asked for by the app frame alone and read through the hook alone", () => {
    assert.deepEqual(using(/\busePermissionsStore\b/), [FRAME, HOOK, STORE].sort());
    const hook = readFileSync(HOOK, "utf8");
    // The hook only reads: no request, no state and no effect of its own.
    assert.doesNotMatch(hook, /\b(?:useEffect|useState|userManagementService|read\(|reset\()/);
    assert.deepEqual([...hook.matchAll(/usePermissionsStore\(\(state\) => state\.(\w+)\)/g)].map((match) => match[1]), ["answer", "retry", "retrying"]);
    const frame = readFileSync(FRAME, "utf8");
    assert.deepEqual([...frame.matchAll(/usePermissionsStore\(\(state\) => state\.(\w+)\)/g)].map((match) => match[1]), ["read", "reset"]);
    // Once the session is known, for the active router, and again for each page opened.
    assert.match(
      frame,
      /useEffect\(\(\) => \{\n\s*if \(!isChecking\) void readPermissions\(instanceKey\);\n\s*\}, \[isChecking, instanceKey, pathname, readPermissions\]\);/,
    );
    assert.match(frame, /const instanceKey = activeSession\?\.instance_id \?\? "";/);
    // The answer goes with the frame: a sign-in after it starts with none.
    assert.match(frame, /useEffect\(\(\) => resetPermissions, \[resetPermissions\]\);/);
  });

  it("decides the dashboard's edit controls too", () => {
    const dashboard = readFileSync("src/app/page.tsx", "utf8");
    assert.match(dashboard, /const \{ canWrite \} = usePermissions\(\);\n\s*const canEditDashboard = canWrite\(FeatureGroup\.DASHBOARD\);/);
    assert.doesNotMatch(dashboard, /setCanEditDashboard/);
    assert.doesNotMatch(readFileSync("src/lib/api/dashboard.ts", "utf8"), /[Pp]ermissions/);
  });
});
