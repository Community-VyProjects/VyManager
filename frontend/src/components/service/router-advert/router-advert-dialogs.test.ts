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
    assert.ok(!screens.includes("DeleteRouterAdvertInterfaceModal.tsx"));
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

  it("the interface modal scrolls inside its height cap and renders one shared error line between the fields and the buttons", () => {
    const source = read("RouterAdvertInterfaceModal.tsx");
    assert.match(source, /<DialogContent className="[^"]*max-h-\[85vh\] overflow-y-auto"/);
    assert.match(source, /<form onSubmit=\{handleSubmit\} noValidate /);
    const modal = source.slice(0, source.indexOf("// ---- Module-level pieces"));
    const errorLine = modal.indexOf("<FormErrorLine message={error} />");
    const tabsEnd = modal.indexOf("</Tabs>");
    const footer = modal.indexOf("<DialogFooter>");
    assert.notEqual(errorLine, -1);
    assert.notEqual(tabsEnd, -1);
    assert.ok(tabsEnd < errorLine && errorLine < footer);
    assert.equal(modal.split("<FormErrorLine").length, 2);
  });

  for (const file of screens) {
    it(`${file} uses the shared FormErrorLine, not a hand copy`, () => {
      assert.doesNotMatch(read(file), /AlertCircle/);
    });
  }


  it("the page's load and refresh error banner renders the shared error line", () => {
    const source = read("RouterAdvertContent.tsx");
    assert.match(source, /\{error && \(\s*<div className="mt-3">\s*<FormErrorLine message=\{error\} \/>/);
    assert.doesNotMatch(source, /AlertTriangle/);
  });

  for (const file of screens) {
    it(`${file} has no number input (unparseable text would read as a cleared leaf)`, () => {
      assert.doesNotMatch(read(file), /type="number"/);
    });
  }

  it("the interface modal's numeric fields are text inputs with a numeric keypad", () => {
    const source = read("RouterAdvertInterfaceModal.tsx");
    assert.ok(source.includes('import { NumberField } from "@/components/ui/number-field";'));
    assert.doesNotMatch(source, /function \w*NumberField\b/);
    assert.match(source, /<NumberField\s+id="ra-nat64-valid"/);
  });

  it("joins lists with the catalog separator", () => {
    for (const file of screens) assert.doesNotMatch(read(file), /\.join\(", "\)/);
  });

  it("keys tag rows by their tag text", () => {
    const source = read("RouterAdvertInterfaceModal.tsx");
    assert.doesNotMatch(source, /key=\{idx\}/);
    for (const tag of ["p.prefix", "r.route", "n.prefix"]) assert.match(source, new RegExp(`key=\\{${tag.replace(".", "\\.")}\\}`));
  });

  it("the page removes an interface or the whole service through the shared page confirm", () => {
    const source = read("RouterAdvertContent.tsx");
    assert.match(source, /hasWrite && config\.configured && \(/);
    assert.match(source, /run: \(\) => routerAdvertService\.deleteService\(\),/);
    // Deleting the only interface removes the service, so the delete reads the names on screen each render.
    assert.match(source, /run: \(\) => routerAdvertService\.deleteInterface\(subject\.name, configuredNames\),/);
    assert.match(source, /action=\{confirmSubject && pageConfirm\(confirmSubject\)\}/);
    assert.match(source, /\? configuredNames\.includes\(confirmSubject\.name\)\n\s*: config\.configured;/);
    assert.match(source, /if \(confirmOpen && !subjectPresent\) setConfirmOpen\(false\);/);
  });

  it("the interface modal locks its fields while it saves", () => {
    const source = read("RouterAdvertInterfaceModal.tsx");
    assert.match(source, /<fieldset disabled=\{loading\} className="min-w-0">\n\s*<Tabs /);
    assert.match(source, /<\/Tabs>\n\s*<\/fieldset>/);
  });
});
