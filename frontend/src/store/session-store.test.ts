import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import { sessionService } from "@/lib/api/session";
import { useSessionStore } from "./session-store";

// The store keeps what the backend said about a failed call, or the key of a translated text:
// never the API client's own English.

const original = {
  connect: sessionService.connect,
  connectLocal: sessionService.connectLocal,
  disconnect: sessionService.disconnect,
};

afterEach(() => {
  Object.assign(sessionService, original);
  useSessionStore.setState({ activeSession: null, isLoading: false, error: null, errorKey: null, appliance: false });
});

const ACTIONS = [
  ["connect", () => useSessionStore.getState().connectToInstance("one"), "session.connectInstanceFailed"],
  ["connectLocal", () => useSessionStore.getState().connectLocal(), "session.connectRouterFailed"],
  ["disconnect", () => useSessionStore.getState().disconnectFromInstance(), "session.disconnectFailed"],
] as const;

describe("a failed session call", () => {
  for (const [method, act, key] of ACTIONS) {
    it(`${method} keeps the backend's own text`, async () => {
      const failure = { message: "Failed to connect", status: 503, details: { detail: "Failed to connect to 192.0.2.1" } };
      sessionService[method] = async () => { throw failure; };
      // The caller still gets the failure itself.
      await assert.rejects(act(), (err: unknown) => err === failure);
      const { error, errorKey, isLoading } = useSessionStore.getState();
      assert.deepEqual({ error, errorKey, isLoading }, { error: "Failed to connect to 192.0.2.1", errorKey: null, isLoading: false });
    });

    it(`${method} keeps the key for a failure the backend did not word`, async () => {
      for (const failure of [
        { message: "HTTP error! status: 502", status: 502 },
        { message: "Network error occurred" },
        { message: "Failed to proxy request to backend", status: 500, details: { error: "Failed to proxy request to backend" } },
      ]) {
        sessionService[method] = async () => { throw failure; };
        await assert.rejects(act());
        const { error, errorKey } = useSessionStore.getState();
        assert.deepEqual({ error, errorKey }, { error: null, errorKey: key });
      }
    });
  }

  it("has a text for every key in both languages", () => {
    for (const locale of ["en", "zh-CN"]) {
      const { session } = JSON.parse(readFileSync(`messages/${locale}/miscLib.json`, "utf8"));
      for (const key of ["connectRouterFailed", "loadFailed", "connectInstanceFailed", "disconnectFailed"]) {
        assert.ok(session[key], `${locale} ${key}`);
      }
    }
  });
});
