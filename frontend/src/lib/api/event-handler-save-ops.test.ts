import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  draftFromEvent,
  envVarProblem,
  eventCreateOps,
  eventDeleteOps,
  eventHandlerDeleteOps,
  eventProblem,
  eventUpdateOps,
  normalizeEventDraft,
  type EventDraft,
} from "./event-handler-save-ops";
import { eventHandlerService, type BatchOperation, type EventHandlerEntry } from "./event-handler";
import { apiClient } from "./client";

const STORED: EventHandlerEntry = {
  name: "wan-down",
  filter: { pattern: "link down", syslog_identifier: "netlink" },
  script: {
    path: "/config/scripts/notify.sh",
    arguments: "--now",
    environment: [
      { name: "A", value: "1" },
      { name: "BARE", value: null },
      { name: "EMPTY", value: "" },
    ],
  },
};

function draft(patch: Partial<EventDraft> = {}): EventDraft {
  return { ...draftFromEvent(STORED), ...patch };
}

function edit(patch: Partial<EventDraft>): BatchOperation[] {
  return eventUpdateOps(STORED, normalizeEventDraft(draft(patch)));
}

describe("create", () => {
  it("sets every filled leaf and each variable, empty values included", () => {
    const event = normalizeEventDraft({
      name: " T-ev ",
      pattern: " a,b ",
      syslogIdentifier: "",
      path: "/usr/bin/true",
      arguments: " x, y ",
      environment: [
        { name: " E1 ", value: "" },
        { name: "E2", value: "v,w" },
      ],
    });
    assert.deepEqual(eventCreateOps(event), [
      { op: "set_event_filter_pattern", value: "T-ev,a,b" },
      { op: "set_event_script_path", value: "T-ev,/usr/bin/true" },
      { op: "set_event_script_arguments", value: "T-ev,x, y" },
      { op: "set_event_script_environment_value", value: "T-ev,E1," },
      { op: "set_event_script_environment_value", value: "T-ev,E2,v,w" },
    ]);
  });
});

describe("update", () => {
  it("emits nothing for an untouched edit, valueless variables included", () => {
    assert.deepEqual(edit({}), []);
  });

  it("replaces the required leaves with a set and never deletes them", () => {
    assert.deepEqual(edit({ pattern: " new ", path: "/bin/x" }), [
      { op: "set_event_filter_pattern", value: "wan-down,new" },
      { op: "set_event_script_path", value: "wan-down,/bin/x" },
    ]);
    assert.deepEqual(edit({ pattern: "", path: " " }), []);
  });

  it("deletes a cleared optional leaf and sets a changed one", () => {
    assert.deepEqual(edit({ syslogIdentifier: " ", arguments: "--later" }), [
      { op: "delete_event_filter_syslog_identifier", value: "wan-down" },
      { op: "set_event_script_arguments", value: "wan-down,--later" },
    ]);
    assert.deepEqual(edit({ syslogIdentifier: " netlink " }), []);
  });

  it("deletes only removed variables and sets only new or changed ones", () => {
    const environment = [
      { name: "A", value: "2" },
      { name: "BARE", value: null },
      { name: "NEW", value: "" },
    ];
    assert.deepEqual(edit({ environment }), [
      { op: "delete_event_script_environment", value: "wan-down,EMPTY" },
      { op: "set_event_script_environment_value", value: "wan-down,A,2" },
      { op: "set_event_script_environment_value", value: "wan-down,NEW," },
    ]);
  });

  it("drops the whole environment node when every variable is removed", () => {
    assert.deepEqual(edit({ environment: [] }), [
      { op: "delete_event_script_environments", value: "wan-down" },
    ]);
  });

  it("never deletes and re-creates the event", () => {
    const ops = edit({ pattern: "x", syslogIdentifier: "", arguments: "", environment: [] });
    assert.ok(ops.every((op) => op.op !== "delete_event"));
  });
});

describe("delete", () => {
  it("deletes one event, or the service through its root", () => {
    assert.deepEqual(eventDeleteOps("wan-down"), [{ op: "delete_event", value: "wan-down" }]);
    assert.deepEqual(eventHandlerDeleteOps(), [{ op: "delete_event_handler" }]);
  });
});

describe("save check", () => {
  const key = (patch: Partial<EventDraft>, existing: string[] = []) =>
    eventProblem({ ...draft(patch), name: patch.name ?? "T-new" }, existing)?.problem ?? null;

  it("requires a name without whitespace or commas, not already configured", () => {
    assert.equal(key({ name: " " }), "nameRequired");
    assert.equal(key({ name: "a b" }), "nameInvalid");
    assert.equal(key({ name: "a,b" }), "nameInvalid");
    assert.equal(key({ name: " wan-down " }, ["wan-down"]), "nameExists");
    assert.equal(key({ name: " T-new " }, ["wan-down"]), null);
  });

  it("keeps a stored free-text name on edit, refusing only a comma the batch would split", () => {
    assert.equal(eventProblem(draft({ name: "has space" }), null), null);
    assert.equal(eventProblem(draft({ name: "a,b" }), null)?.problem, "nameInvalid");
  });

  it("requires the filter pattern and the script path verify requires", () => {
    assert.equal(key({ pattern: " " }), "patternRequired");
    assert.equal(key({ path: "" }), "pathRequired");
    assert.equal(eventProblem(draft({ path: " " }), null)?.problem, "pathRequired");
  });

  it("does not block a save on a stored variable whose name the add check would refuse", () => {
    assert.equal(eventProblem(draft({ environment: [{ name: "has space", value: "1" }] }), null), null);
  });

  it("checks a new variable against the list it joins", () => {
    const env = STORED.script.environment;
    assert.equal(envVarProblem(env, " ")?.problem, "envNameRequired");
    assert.equal(envVarProblem(env, "X Y")?.problem, "envNameInvalid");
    assert.equal(envVarProblem(env, "X,Y")?.problem, "envNameInvalid");
    assert.deepEqual(envVarProblem(env, " A "), { problem: "envExists", params: { name: "A" } });
    assert.equal(envVarProblem(env, "B"), null);
  });
});

type Post = (path: string, body?: unknown) => Promise<unknown>;

function stubPost(result: unknown): { calls: [string, unknown][]; restore: () => void } {
  const calls: [string, unknown][] = [];
  const client = apiClient as unknown as { post: Post };
  const original = client.post;
  client.post = async (path: string, body?: unknown) => {
    calls.push([path, body]);
    return result;
  };
  return { calls, restore: () => (client.post = original) };
}

describe("client", () => {
  it("posts the update ops and skips an empty batch", async () => {
    const stub = stubPost({ success: true });
    try {
      await eventHandlerService.updateEvent(STORED, normalizeEventDraft(draft({ arguments: "" })));
      assert.deepEqual(stub.calls, [
        ["/vyos/event-handler/batch", { operations: [{ op: "delete_event_script_arguments", value: "wan-down" }] }],
      ]);
      const result = await eventHandlerService.updateEvent(STORED, normalizeEventDraft(draft()));
      assert.deepEqual(result, { success: true });
      assert.equal(stub.calls.length, 1);
    } finally {
      stub.restore();
    }
  });

  it("emits the create, event delete and service delete ops", async () => {
    const stub = stubPost({ success: true });
    try {
      await eventHandlerService.createEvent(normalizeEventDraft({ ...draft(), name: "T2", environment: [] }));
      await eventHandlerService.deleteEvent("wan-down");
      await eventHandlerService.deleteService();
      assert.deepEqual(
        stub.calls.map(([, body]) => (body as { operations: BatchOperation[] }).operations),
        [
          [
            { op: "set_event_filter_pattern", value: "T2,link down" },
            { op: "set_event_filter_syslog_identifier", value: "T2,netlink" },
            { op: "set_event_script_path", value: "T2,/config/scripts/notify.sh" },
            { op: "set_event_script_arguments", value: "T2,--now" },
          ],
          [{ op: "delete_event", value: "wan-down" }],
          [{ op: "delete_event_handler" }],
        ],
      );
    } finally {
      stub.restore();
    }
  });

  it("throws an ApiError with the device text on a rejected commit", async () => {
    const stub = stubPost({ success: false, error: "Commit failed" });
    try {
      await assert.rejects(eventHandlerService.deleteService(), (err: unknown) => {
        assert.ok(!(err instanceof Error));
        assert.deepEqual(err, { message: "Commit failed", status: 200, details: { detail: "Commit failed" } });
        return true;
      });
    } finally {
      stub.restore();
    }
    const empty = stubPost({ success: false, error: null });
    try {
      await assert.rejects(eventHandlerService.deleteEvent("x"), (err: unknown) => {
        assert.deepEqual(err, { message: "", status: 200, details: { detail: "" } });
        return true;
      });
    } finally {
      empty.restore();
    }
  });
});
