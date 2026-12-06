import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const dir = dirname(fileURLToPath(import.meta.url));
const screens = readdirSync(dir).filter((file) => file.endsWith(".tsx"));
const read = (file: string) => readFileSync(join(dir, file), "utf8");

describe("router advertisement dialogs", () => {
  it("finds the screens", () => {
    assert.ok(screens.includes("RouterAdvertContent.tsx"));
    assert.ok(screens.includes("RouterAdvertInterfaceModal.tsx"));
    assert.ok(screens.includes("DeleteRouterAdvertInterfaceModal.tsx"));
  });

  for (const file of screens) {
    it(`${file} shows the backend error detail`, () => {
      const source = read(file);
      assert.doesNotMatch(source, /instanceof Error/);
      assert.doesNotMatch(source, /onOpenChange=\{onOpenChange\}/);
    });
  }

  for (const file of screens.filter((name) => name.endsWith("Modal.tsx"))) {
    it(`${file} ignores close while saving`, () => {
      assert.match(read(file), /if \(!next && loading\) return;/);
    });
  }

  it("the interface modal scrolls inside its height cap and renders one error above the tabs", () => {
    const source = read("RouterAdvertInterfaceModal.tsx");
    assert.match(source, /<DialogContent className="[^"]*max-h-\[85vh\] overflow-y-auto"/);
    const modal = source.slice(0, source.indexOf("// ---- Module-level pieces"));
    const errorBlock = modal.indexOf("{error && (");
    const tabs = modal.indexOf("<Tabs ");
    assert.notEqual(errorBlock, -1);
    assert.notEqual(tabs, -1);
    assert.ok(errorBlock < tabs);
    assert.equal(modal.split("{error && (").length, 2);
  });

  it("the page removes the whole service through a confirm dialog", () => {
    const source = read("RouterAdvertContent.tsx");
    assert.match(source, /hasWrite && config\.configured && \(/);
    assert.match(source, /routerAdvertService\.deleteService\(\)/);
    assert.match(source, /if \(!next && removeSaving\) return;/);
  });
});
