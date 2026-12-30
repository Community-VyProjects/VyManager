import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { JSDOM } from "jsdom";
import type { LinkedSection } from "@/lib/query-tabs";

const dom = new JSDOM("<!doctype html><html><body><div id=\"root\"></div></html>", { url: "http://localhost:3000" });
Object.defineProperty(globalThis, "window", { value: dom.window, configurable: true });
Object.defineProperty(globalThis, "document", { value: dom.window.document, configurable: true });
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true });

let query = "";
mock.module("next/navigation", { namedExports: { useSearchParams: () => new URLSearchParams(query) } });

const TABS = ["overview", "areas", "advanced"] as const;

/** A screen on the hook: `at` opens a link and says which tab is shown, `pick` clicks one. */
async function screen(linked?: LinkedSection) {
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { useLinkedSection } = await import("./useLinkedSection");
  const view: { shown: string; choose: (section: string) => void } = { shown: "", choose: () => {} };
  const Screen = ({ show }: { show: (shown: string, choose: (section: string) => void) => void }) => {
    const [shown, choose] = useLinkedSection(TABS, linked);
    show(shown, choose);
    return null;
  };
  const show = (shown: string, choose: (section: string) => void) => Object.assign(view, { shown, choose });
  const root = createRoot(dom.window.document.createElement("div") as unknown as Element);
  const at = async (link: string) => {
    query = link;
    await React.act(async () => root.render(React.createElement(Screen, { show })));
    return view.shown;
  };
  const pick = async (tab: string) => {
    await React.act(async () => view.choose(tab));
    return view.shown;
  };
  return { at, pick };
}

describe("useLinkedSection", () => {
  it("shows the tab the link names, and the first when it names none or one the screen does not have", async () => {
    const { at } = await screen();
    assert.equal(await at("tab=areas"), "areas");
    assert.equal(await at(""), "overview");
    assert.equal(await at("tab=watchdog"), "overview");
  });

  it("holds a click until any part of the link changes", async () => {
    const { at, pick } = await screen();
    await at("tab=areas&field=a");
    assert.equal(await pick("advanced"), "advanced");
    assert.equal(await at("tab=areas&field=a"), "advanced");
    assert.equal(await at("tab=areas&field=b"), "areas");
  });

  it("opens what an earlier link names when it is opened again, not the click made there", async () => {
    const { at, pick } = await screen();
    await at("tab=areas");
    await pick("advanced");
    assert.equal(await at("tab=overview"), "overview");
    assert.equal(await at("tab=areas"), "areas");
  });

  it("takes only a tab of the screen from a click", async () => {
    const { at, pick } = await screen();
    await at("tab=areas");
    assert.equal(await pick("elsewhere"), "areas");
  });

  it("leaves a tab that is named for another screen alone", async () => {
    const { at } = await screen({ of: { protocol: "ospf" } });
    assert.equal(await at("protocol=ospf&tab=areas"), "areas");
    assert.equal(await at("protocol=rip&tab=areas"), "overview");
    // A VRF's own tab parameter, on a page that hosts the OSPF screen.
    assert.equal(await at("vrf=red&tab=advanced"), "overview");
  });

  it("reads the parameter it is told to", async () => {
    const { at } = await screen({ param: "type" });
    assert.equal(await at("type=advanced&tab=areas"), "advanced");
  });
});

describe("useSectionFilter", () => {
  it("is emptied when another section is shown, and stays empty on the way back", async () => {
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { useSectionFilter } = await import("./useSectionFilter");
    const view: { text: string; type: (text: string) => void } = { text: "", type: () => {} };
    const show = (text: string, type: (text: string) => void) => Object.assign(view, { text, type });
    const List = ({ section, show }: { section: string; show: (text: string, type: (text: string) => void) => void }) => {
      const [text, setText] = useSectionFilter(section);
      show(text, setText);
      return null;
    };
    const root = createRoot(dom.window.document.createElement("div") as unknown as Element);
    const on = async (section: string) => {
      await React.act(async () => root.render(React.createElement(List, { section, show })));
      return view.text;
    };
    await on("source");
    await React.act(async () => view.type("lan"));
    assert.equal(await on("source"), "lan");
    assert.equal(await on("destination"), "");
    assert.equal(await on("source"), "");
  });
});
