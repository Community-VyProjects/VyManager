import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { lastSitesView, pickedWan, rememberSitesView, rememberWan } from "./site-overview-choices";

const globals = globalThis as { window?: unknown };
afterEach(() => {
  delete globals.window;
});

it("a choice is kept in the browser, and for the page where storage is refused", () => {
  const stored = new Map([["site-overview-wan:a", "eth1"]]);
  globals.window = { localStorage: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  } };
  assert.equal(lastSitesView(), "instances");
  assert.equal(pickedWan("a"), "eth1");
  rememberWan("a", null);
  rememberSitesView("overview");
  assert.deepEqual([...stored], [["sites-view", "overview"]]);
  assert.equal(pickedWan("a"), null);

  globals.window = { get localStorage() { throw new Error("refused"); } };
  assert.equal(pickedWan("b"), null);
  rememberWan("b", "eth2");
  assert.equal(pickedWan("b"), "eth2");
  assert.equal(lastSitesView(), "overview");
});
