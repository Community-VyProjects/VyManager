import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

// No catch in the VRF and BGP screens tests `instanceof Error` inline.
function tsxFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return tsxFiles(path);
    return entry.name.endsWith(".tsx") ? [path] : [];
  });
}

const sources = [...tsxFiles("src/components/vrf"), ...tsxFiles("src/components/bgp")];

/** The text inside the `{...}` that opens at `start` (the index of the `{`). */
function braced(source: string, start: number): string {
  let depth = 0;
  for (let i = start; i < source.length; i += 1) {
    if (source[i] === "{") depth += 1;
    else if (source[i] === "}" && --depth === 0) return source.slice(start + 1, i);
  }
  throw new Error(`unclosed brace at ${start}`);
}

/** The state that marks a running save, delete, create or apply. */
const BUSY = /\b(saving|deleting|busy|childBusy|loading|applying|clearing)\b/;
/** A read-only raw-config viewer: nothing to lose on close. */
const VIEWER_SETTER = /^setRaw\w*Open$/;

/**
 * The `onOpenChange={...}` of the JSX tag opening at `start`: its value, or
 * null when the tag has none. `>` inside a `{...}` attribute (a comparison, an
 * arrow) or a string does not end the tag.
 */
function tagOnOpenChange(source: string, start: number): string | null {
  let i = start + 1;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "{") {
      const value = braced(source, i);
      if (source.slice(Math.max(start, i - "onOpenChange=".length), i) === "onOpenChange=") return value.trim();
      i += value.length + 2;
    } else if (ch === "\"" || ch === "'") {
      const close = source.indexOf(ch, i + 1);
      if (close < 0) throw new Error(`unclosed string at ${i}`);
      i = close + 1;
    } else if (ch === ">") {
      return null;
    } else {
      i += 1;
    }
  }
  throw new Error(`unclosed tag at ${start}`);
}

/** `onOpenChange` handlers of every `<Dialog>` in `source` that may close it mid-save. */
function unguardedDialogCloses(path: string, source: string): string[] {
  const found: string[] = [];
  for (const match of source.matchAll(/<Dialog\b/g)) {
    const line = `${path}:${source.slice(0, match.index).split("\n").length}`;
    const handler = tagOnOpenChange(source, match.index);
    if (handler === null) {
      found.push(`${line} (no onOpenChange found)`);
      continue;
    }
    const where = `${line} ${handler}`;
    if (/^[A-Za-z_$][\w$]*$/.test(handler)) {
      if (VIEWER_SETTER.test(handler)) continue;
      const definition = new RegExp(`const ${handler} = \\([^)]*\\) => \\{`).exec(source);
      if (!definition) {
        found.push(`${where} (not a handler defined in this file)`);
        continue;
      }
      if (!BUSY.test(braced(source, definition.index + definition[0].length - 1))) found.push(where);
    } else if (!BUSY.test(handler)) {
      found.push(where);
    }
  }
  return found;
}

describe("the VRF and BGP screens' catches", () => {
  it("cover the schema editors too", () => {
    assert.ok(sources.includes(join("src/components/vrf/schema", "EntityListEditor.tsx")));
  });

  it("do not test for an Error inline", () => {
    const inline: string[] = [];
    for (const path of sources) {
      const source = readFileSync(path, "utf8");
      for (const match of source.matchAll(/\binstanceof\s+Error\b/g)) {
        inline.push(`${path}:${source.slice(0, match.index).split("\n").length}`);
      }
    }
    assert.deepEqual(inline, []);
  });

  it("do not show the API client's own message through an ApiError cast", () => {
    const cast: string[] = [];
    for (const path of sources) {
      const source = readFileSync(path, "utf8");
      for (const match of source.matchAll(/\bas\s+ApiError\s*\)\s*\.message\b/g)) {
        cast.push(`${path}:${source.slice(0, match.index).split("\n").length}`);
      }
    }
    assert.deepEqual(cast, []);
  });
});

describe("the VRF and BGP dialogs", () => {
  it("never close while they save, delete or create", () => {
    const unguarded = sources.flatMap((path) => unguardedDialogCloses(path, readFileSync(path, "utf8")));
    assert.deepEqual(unguarded, []);
  });

  it("find an unguarded close in every form", () => {
    const check = (source: string) => unguardedDialogCloses("x.tsx", source);
    assert.equal(check("<Dialog open={open} onOpenChange={onOpenChange}>").length, 1);
    assert.equal(check("<Dialog open onOpenChange={(o) => !o && setChildCtx(null)}>").length, 1);
    assert.equal(check("const close = (o: boolean) => {\n  if (!o) setX(null);\n};\n<Dialog\n  open\n  onOpenChange={close}\n>").length, 1);
    assert.deepEqual(check("const close = (o: boolean) => {\n  if (o || saving) return;\n  setX(null);\n};\n<Dialog open onOpenChange={close}>"), []);
    assert.deepEqual(check("<Dialog open={rawOpen} onOpenChange={setRawOpen}>"), []);
    // A `>` inside an attribute does not end the tag.
    assert.equal(check("<Dialog open={n > 0} onOpenChange={(o) => !o && setX(null)}>").length, 1);
    assert.deepEqual(check("<Dialog open={n > 0} onOpenChange={(o) => { if (!o && !saving) setX(null); }}>"), []);
    assert.equal(check('<Dialog open={list.some((x) => x > 1)} title="a > b" onOpenChange={onOpenChange}>').length, 1);
    // A Dialog whose onOpenChange cannot be found fails instead of passing.
    assert.deepEqual(check("<Dialog open={open}>"), ["x.tsx:1 (no onOpenChange found)"]);
  });

  it("keep the VRF dialogs open while they save or delete", () => {
    const read = (name: string) => readFileSync(`src/components/vrf/${name}`, "utf8");
    assert.match(read("CreateVrfModal.tsx"), /const handleClose = \(isOpen: boolean\) => \{\n\s*if \(!isOpen && saving\) return;/);
    assert.match(read("DeleteVrfModal.tsx"), /const handleClose = \(isOpen: boolean\) => \{\n\s*if \(!isOpen && deleting\) return;/);
    const failover = read("FailoverRouteModal.tsx");
    assert.match(failover, /const handleOpenChange = \(next: boolean\) => \{\n\s*if \(!next && saving\) return;/);
    assert.match(failover, /<Dialog open=\{open\} onOpenChange=\{handleOpenChange\}>/);
  });

  it("keep the nested entity list open while it deletes", () => {
    const source = readFileSync("src/components/vrf/schema/EntityListEditor.tsx", "utf8");
    assert.match(source, /<Dialog open onOpenChange=\{closeChild\}>/);
    assert.match(source, /const closeChild = \(open: boolean\) => \{\n\s*if \(open \|\| childBusy\) return;/);
    assert.match(source, /onBusyChange=\{handleChildBusy\}/);
    // Told where busy changes, not from an effect.
    assert.doesNotMatch(source, /useEffect/);
    assert.match(source, /onBusyChange\?\.\(next \|\| childBusyRef\.current\)/);
    assert.match(source, /onBusyChange\?\.\(busyRef\.current \|\| next\)/);
    // Delete is the only list action that commits; it marks busy on entry and exit.
    assert.equal(source.match(/markBusy\((true|false)\)/g)?.length, 2);
  });
});
