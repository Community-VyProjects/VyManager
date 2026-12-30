import { readFileSync } from "node:fs";
import { join } from "node:path";

const SRC = join(import.meta.dirname, "..");

/**
 * For tests that read a source file under `src`: its code without block comments and without
 * lines that are only a `//` comment. A `//` comment after code on the same line stays.
 */
export function sourceCode(path: string): string {
  return readFileSync(join(SRC, path), "utf8")
    .replace(/\{?\/\*[\s\S]*?\*\/\}?/g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

/**
 * The problem keys a screen shows with `common.rangeError`: the keys of the label tables it passes
 * to `isFieldRange`. They have a label instead of a message.
 */
export function rangeLabelKeys(source: string): Set<string> {
  const names = new Set([...source.matchAll(/isFieldRange\((\w+),/g)].map(([, name]) => name));
  return new Set(
    [...names].flatMap((name) => {
      const rows = new RegExp(`const ${name} = \\{\\n([\\s\\S]*?)\\n {2}\\};`).exec(source)?.[1] ?? "";
      return [...rows.matchAll(/^ {4}(\w+): /gm)].map(([, key]) => key);
    }),
  );
}
