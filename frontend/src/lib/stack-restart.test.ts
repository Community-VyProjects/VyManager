import assert from "node:assert/strict";
import { describe, it } from "node:test";
import en from "../../messages/en/containers.json";
import { restartStack, type StackActions, type StackResult } from "./stack-restart";

const POSTGRES = "vymanager-postgres";
const BACKEND = "vymanager-backend";
const FRONTEND = "vymanager-frontend";
const STACK = [BACKEND, FRONTEND, POSTGRES];

const LOST = { message: "Failed to proxy request to backend", status: 500, details: { error: "Failed to proxy request to backend" } };
const NO_ROUTE = { message: "Not Found", status: 404, details: { detail: "Not Found" } };

/** A router with the stack: a restart gives a container a new id and the image its tag points at. */
function router(overrides: Partial<StackActions> = {}) {
  const calls: string[] = [];
  const steps: string[] = [];
  const tags = new Map(STACK.map((name) => [name, 1]));
  const running = new Map(STACK.map((name) => [name, { id: 1, image: 1 }]));
  const renew = (name: string) => {
    running.set(name, { id: (running.get(name)?.id ?? 0) + 1, image: tags.get(name) ?? 0 });
  };
  const actions: StackActions = {
    pull: async (name) => {
      calls.push(`pull ${name}`);
      tags.set(name, 2);
      return { success: true };
    },
    restart: async (name) => {
      calls.push(`restart ${name}`);
      renew(name);
      if (name !== POSTGRES) throw LOST;
      return { success: true };
    },
    runningImage: async (name) => {
      const now = running.get(name);
      return { running: true, container_id: String(now?.id), up_to_date: now?.image === tags.get(name) };
    },
    apiAnswers: async () => true,
    uiAnswers: async () => true,
    becomes: async (check) => (await check()) || (await check()),
    ...overrides,
  };
  const run = (names: string[], pull: boolean): Promise<StackResult> =>
    restartStack(names, pull, actions, (step, name, replaces) => {
      if (replaces) steps.pop();
      steps.push(`${step} ${name}`);
    });
  return { calls, steps, renew, actions, run };
}

describe("restartStack", () => {
  it("pulls every image, then restarts postgres, backend and frontend", async () => {
    const r = router();
    assert.deepEqual(await r.run(STACK, true), { ok: true });
    assert.deepEqual(r.calls, [
      ...STACK.map((name) => `pull ${name}`),
      ...[POSTGRES, BACKEND, FRONTEND].map((name) => `restart ${name}`),
    ]);
    assert.deepEqual(r.steps, [
      ...STACK.map((name) => `pulled ${name}`),
      ...[POSTGRES, BACKEND, FRONTEND].flatMap((name) => [`restarting ${name}`, `restarted ${name}`]),
    ]);
  });

  it("restarts without a pull when none is asked", async () => {
    const r = router();
    assert.deepEqual(await r.run([BACKEND], false), { ok: true });
    assert.deepEqual(r.calls, [`restart ${BACKEND}`]);
  });

  it("leaves the frontend alone when the backend still runs its old image", async () => {
    const r = router();
    const { restart } = r.actions;
    r.actions.restart = async (name) => {
      if (name !== BACKEND) return restart(name);
      r.calls.push(`restart ${name}`);
      throw { message: "Internal Server Error", status: 500 };
    };
    assert.deepEqual(await r.run(STACK, true), { ok: false, failed: "notUpdated", name: BACKEND, error: "" });
    assert.ok(!r.calls.includes(`restart ${FRONTEND}`));
  });

  it("does not take the same container for a restarted one, although its image did not change", async () => {
    const r = router({ restart: async () => { throw LOST; } });
    assert.deepEqual(await r.run([BACKEND], false), { ok: false, failed: "notUpdated", name: BACKEND, error: "" });
  });

  it("does not take a container that stopped, or runs another image, for a restarted one", async () => {
    for (const now of [{ running: false, up_to_date: true }, { running: true, up_to_date: false }]) {
      let id = 0;
      const r = router({ runningImage: async () => ({ ...now, container_id: String((id += 1)) }) });
      assert.deepEqual(await r.run([POSTGRES], false), { ok: false, failed: "notUpdated", name: POSTGRES, error: "" });
    }
  });

  it("asks again while the restart is under way", async () => {
    let asked = 0;
    const r = router({
      runningImage: async () => {
        asked += 1;
        if (asked === 2) throw LOST;
        return { running: true, container_id: String(asked), up_to_date: true };
      },
    });
    assert.deepEqual(await r.run([BACKEND], false), { ok: true });
    assert.equal(asked, 3);
  });

  it("stops at a failed pull before any restart, a lost one included", async () => {
    const refused = router({ pull: async () => ({ success: false, error: "no such host" }) });
    assert.deepEqual(await refused.run(STACK, true), { ok: false, failed: "pullFailed", name: BACKEND, error: "no such host" });
    const lost = router({ pull: async () => { throw { message: "Failed to fetch" }; } });
    assert.deepEqual(await lost.run(STACK, true), { ok: false, failed: "pullFailed", name: BACKEND, error: "" });
    assert.deepEqual([...refused.calls, ...lost.calls], []);
  });

  it("stops at a refused restart with the text it was given", async () => {
    const failed = router({ restart: async () => ({ success: false, error: null }) });
    assert.deepEqual(await failed.run(STACK, false), { ok: false, failed: "restartFailed", name: POSTGRES, error: "" });
    const refused = router({ restart: async () => { throw { message: "x", status: 409, details: { detail: "SSH key not configured." } }; } });
    assert.deepEqual(await refused.run(STACK, false), { ok: false, failed: "restartFailed", name: POSTGRES, error: "SSH key not configured." });
  });

  it("restarts nothing when it cannot read what runs before", async () => {
    const r = router({ runningImage: async () => { throw { message: "x", status: 502, details: { detail: "GraphQL request failed" } }; } });
    assert.deepEqual(await r.run([POSTGRES], false), { ok: false, failed: "restartFailed", name: POSTGRES, error: "GraphQL request failed" });
    assert.deepEqual(r.calls, []);
  });

  it("stops when the API or the UI does not come back", async () => {
    const api = router({ apiAnswers: async () => false });
    assert.deepEqual(await api.run(STACK, false), { ok: false, failed: "apiNotAnswering", name: POSTGRES, error: "" });
    const ui = router({ uiAnswers: async () => false });
    assert.deepEqual(await ui.run(STACK, false), { ok: false, failed: "uiNotAnswering", name: FRONTEND, error: "" });
  });

  describe("with a backend from before it could tell which image runs", () => {
    it("gets it updated", async () => {
      let old = true;
      const r = router();
      const { restart, runningImage } = r.actions;
      r.actions.restart = async (name) => {
        if (name === BACKEND) old = false;
        return restart(name);
      };
      r.actions.runningImage = async (name) => {
        if (old) throw NO_ROUTE;
        return runningImage(name);
      };
      assert.deepEqual(await r.run(STACK, true), { ok: true });
      assert.ok(r.calls.includes(`restart ${FRONTEND}`));
    });

    it("stops when that backend is still the one answering after its restart", async () => {
      const r = router({ runningImage: async () => { throw NO_ROUTE; } });
      assert.deepEqual(await r.run(STACK, true), { ok: false, failed: "notUpdated", name: BACKEND, error: "" });
    });
  });

  it("has a text for every step and failure", () => {
    const keys = [
      "pulling", "pulled", "restarting", "waitingApi", "waitingUi", "checking", "restarted",
      "pullFailed", "restartFailed", "apiNotAnswering", "uiNotAnswering", "notUpdated",
    ];
    for (const key of keys) assert.ok(key in en.tab, key);
  });
});
