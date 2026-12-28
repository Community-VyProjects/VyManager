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
