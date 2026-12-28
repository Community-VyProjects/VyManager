import assert from "node:assert/strict";
import { afterEach, before, beforeEach, describe, it } from "node:test";
import { JSDOM } from "jsdom";
import { NextIntlClientProvider } from "next-intl";
import { apiClient } from "@/lib/api/client";
import common from "../../messages/en/common.json";
import type { usePickLists as UsePickLists } from "./usePickLists";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost:3000" });
for (const [name, value] of Object.entries({
  window: dom.window,
  document: dom.window.document,
  navigator: dom.window.navigator,
  HTMLElement: dom.window.HTMLElement,
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, name, { value, configurable: true });
}

const KINDS = ["routeMaps"] as const;
/** One object for every render, as the app's provider holds it. */
const MESSAGES = { common };
const realGet = apiClient.get;
/** The reads under way, each answered by the test. */
let reads: { resolve: (answer: unknown) => void; reject: (failure: unknown) => void }[] = [];

describe("usePickLists", () => {
  let react: typeof import("react");
  let render: (enabled: boolean) => Promise<void>;
  let close: () => Promise<void>;
  let shown: ReturnType<typeof UsePickLists<"routeMaps">>;

  before(async () => {
    react = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { usePickLists } = await import("./usePickLists");
    function Probe({ enabled }: { enabled: boolean }) {
      const answer = usePickLists(KINDS, enabled);
      react.useEffect(() => {
        shown = answer;
      });
      return null;
    }
    let root: import("react-dom/client").Root | null = null;
    render = async (enabled) => {
      root ??= createRoot(document.createElement("div"));
      const mounted = root;
      await react.act(async () => {
        mounted.render(
          react.createElement(NextIntlClientProvider, {
            locale: "en",
            messages: MESSAGES,
            children: react.createElement(Probe, { enabled }),
          }),
        );
      });
    };
    close = async () => {
      await react.act(async () => root?.unmount());
      root = null;
    };
  });

  beforeEach(() => {
    reads = [];
    apiClient.get = (() => new Promise((resolve, reject) => reads.push({ resolve, reject }))) as typeof apiClient.get;
  });
  afterEach(async () => {
    await close();
    apiClient.get = realGet;
  });

  const answer = (read: number, name: string) =>
    react.act(async () => reads[read].resolve({ route_maps: [{ name }] }));
  const fail = (read: number) =>
    react.act(async () => reads[read].reject({ message: "x", status: 503, details: { detail: "VyOS timed out" } }));

  it("reads nothing while it is disabled", async () => {
    await render(false);
    assert.deepEqual(shown, { lists: { routeMaps: [] }, loading: false, error: null });
    assert.equal(reads.length, 0);
  });

  it("is loading until the list answers, and reads it once", async () => {
    await render(true);
    assert.equal(shown.loading, true);
    await answer(0, "RM");
    assert.deepEqual(shown, { lists: { routeMaps: ["RM"] }, loading: false, error: null });
    await render(true);
    assert.equal(reads.length, 1);
  });

  it("names the list that failed, with the backend's reason", async () => {
    await render(true);
    await fail(0);
    assert.deepEqual(shown, { lists: { routeMaps: [] }, loading: false, error: "Failed to load route maps\nVyOS timed out" });
  });

  it("starts each opening from nothing, and drops the answer to an earlier one", async () => {
    await render(true);
    await fail(0);
    // While it closes the dialog keeps what it showed.
    await render(false);
    assert.match(shown.error ?? "", /^Failed/);
    await render(true);
    assert.deepEqual(shown, { lists: { routeMaps: [] }, loading: true, error: null });
    await render(false);
    await render(true);
    await answer(2, "NEW");
    await answer(1, "LATE");
    assert.deepEqual(shown.lists, { routeMaps: ["NEW"] });
  });
});
