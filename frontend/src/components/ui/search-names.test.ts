import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

// A search box has no visible label, and a placeholder is not a name every screen reader reads.

const SRC = fileURLToPath(new URL("../..", import.meta.url));

/** The attributes of every `<Input>` that stands right after or right before a `<Search>` icon. */
function searchInputs(source: string): string[] {
  const input = "<Input\\b((?:(?!\\/>)[\\s\\S])*)\\/>";
  const icon = "<Search(?:Icon)?\\b[^>]*\\/>";
  const between = "(?:\\s|\\{\\/\\*[\\s\\S]*?\\*\\/\\})*";
  return [`${icon}${between}${input}`, `${input}${between}${icon}`]
    .flatMap((pattern) => [...source.matchAll(new RegExp(pattern, "g"))].map((match) => match[1]));
}

/** The attributes of every `<Input>` whose placeholder text is a search or filter one, with an icon or without. */
function filterInputs(source: string): string[] {
  return [...source.matchAll(/<Input\b((?:(?!\/>)[\s\S])*)\/>/g)]
    .map((match) => match[1])
    .filter((attributes) => /placeholder=\{\w+\("[^"]*(?:search|filter)[^"]*"/i.test(attributes));
}

/** By an aria-label, or by the `id` a `<Label>` names. */
const isNamed = (attributes: string) => /\b(?:aria-label(?:ledby)?|id)=/.test(attributes);

describe("search boxes", () => {
  it("each have an accessible name", () => {
    const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".tsx"));
    const found = files.flatMap((file) => {
      const source = readFileSync(join(SRC, file), "utf8");
      return [...searchInputs(source), ...filterInputs(source)].map((attributes) => ({ file, attributes }));
    });
    assert.ok(found.length > 40, `only ${found.length} search boxes found`);
    assert.deepEqual(found.filter(({ attributes }) => !isNamed(attributes)).map(({ file }) => file), []);
  });

  it("are found by their placeholder where they have no icon", () => {
    assert.deepEqual(filterInputs('<Input placeholder={t("card.filterPlaceholder")} />\n<Input placeholder={t("name")} />').map(isNamed), [false]);
  });

  it("are found on either side of the icon, and an unnamed one is told apart", () => {
    const unnamed = '<Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("search")} />';
    for (const source of [`<Search className="h-4" />\n  ${unnamed}`, `${unnamed}\n<Search className="h-4" />`]) {
      assert.deepEqual(searchInputs(source).map(isNamed), [false]);
    }
    assert.deepEqual(searchInputs('<Search />{/* box */}<Input aria-label={t("search")} />').map(isNamed), [true]);
  });
});
