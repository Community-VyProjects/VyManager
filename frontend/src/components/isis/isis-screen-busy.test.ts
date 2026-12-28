import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const read = (name: string) => readFileSync(`src/components/isis/${name}`, "utf8");
const content = read("IsisContent.tsx");

describe("the IS-IS screen's one busy state", () => {
  it("counts every commit of the page", () => {
    for (const handler of ["openConfirm", "submitInterface", "submitRedistribute", "submitDefaultInfo"]) {
      const start = content.indexOf(`const ${handler} = `);
      const body = content.slice(start, content.indexOf("\n  };\n", start));
      assert.ok(start > 0 && body.includes("screen.run("), handler);
    }
    // Every confirm goes through openConfirm, the fast-reroute card's too.
    assert.equal(content.match(/setConfirm\(/g)?.length, 1);
    assert.match(content, /<IsisFrrCard[\s\S]*?onConfirm=\{openConfirm\}\n\s*busy=\{screen\.busy\}/);
  });

  it("reaches every section card", () => {
    for (const name of ["IsisTimersCards.tsx", "IsisAdvancedCards.tsx"]) {
      const text = read(name);
      const sections = text.match(/<SectionCard\b/g)?.length ?? 0;
      assert.ok(sections > 0, name);
      assert.equal(text.match(/busy=\{section\.busy\}/g)?.length, sections, name);
      assert.equal(text.match(/useIsisSection<\w+>\(t\("[^"]+"\), screen\)/g)?.length, sections, name);
    }
  });

  it("locks the tabs, so a card with a refused save is not unmounted", () => {
    const tabs = content.match(/<TabsTrigger\b[^>]*>/g) ?? [];
    assert.ok(tabs.length > 0);
    for (const tab of tabs) assert.match(tab, /disabled=\{screen\.busy\}/);
  });

  it("locks each dialog's fields while it saves", () => {
    for (const name of ["IsisInterfaceModal.tsx", "IsisRedistributeModal.tsx", "IsisDefaultInfoModal.tsx"]) {
      const text = read(name);
      assert.match(text, /<fieldset disabled=\{saving\}/, name);
      // A Radix select opens inside a disabled fieldset, so each picker is told too.
      const pickers = text.match(/<(?:Select|InterfaceSelect|InterfaceMultiSelect|NamedListSelect)\n?\s[\s\S]*?(?:\/>|>\n)/g) ?? [];
      assert.ok(pickers.length > 0, name);
      for (const picker of pickers) assert.match(picker, /disabled=\{[^}]*\bsaving\b/, `${name}: ${picker.slice(0, 80)}`);
    }
  });
});
