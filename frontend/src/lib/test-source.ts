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
 * The problem keys a screen shows with `common.rangeError`: the keys of its `rangeLabels` table and of
 * the tables beside it for one section (`totpLabels`). They have a label instead of a message.
 */
export function rangeLabelKeys(source: string): Set<string> {
  const tables = [...source.matchAll(/const \w+Labels = \{\n([\s\S]*?)\n {2}\};/g)].map(([, rows]) => rows);
  return new Set(tables.flatMap((rows) => [...rows.matchAll(/^ {4}(\w+): /gm)].map(([, key]) => key)));
}
