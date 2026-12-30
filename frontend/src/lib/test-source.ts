import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

const SRC = join(import.meta.dirname, "..");

function lineEnd(text: string, from: number): number {
  const end = text.indexOf("\n", from);
  return end < 0 ? text.length : end;
}

/** The deepest node around a position, the white space and comments before a node counted as its own. */
function nodeAt(node: ts.Node, at: number): ts.Node {
  const child = ts.forEachChild(node, (inner) => (inner.pos <= at && at < inner.end ? inner : undefined));
  return child ? nodeAt(child, at) : node;
}

/**
 * Source text without its comments, a JSX comment's braces included. A `//` or `/*` in a string, a
 * regex or JSX text is no comment and stays. Every line break stays, so line numbers are the file's.
 * `path` tells TypeScript from TSX.
 */
export function withoutComments(text: string, path = "source.tsx"): string {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  let code = "";
  let kept = 0;
  for (const { index } of text.matchAll(/\/(?=[/*])/g)) {
    if (index < kept) continue;
    const node = nodeAt(file, index);
    const jsx = ts.isJsxExpression(node) && !node.expression;
    // Inside a node without children (a string, a regex, JSX text) it is the node's own text.
    if (node.getChildCount(file) === 0 && index >= node.getStart(file)) continue;
    const start = jsx ? node.getStart(file) : index;
    const end = jsx ? node.end : text[index + 1] === "/" ? lineEnd(text, index) : text.indexOf("*/", index) + 2;
    const before = text.slice(kept, start);
    // A comment that ends its line goes with the spaces before it.
    code += text.slice(end, lineEnd(text, end)).trim() ? before : before.replace(/[ \t]+$/, "");
    code += text.slice(start, end).replace(/[^\r\n]/g, "");
    kept = end;
  }
  return code + text.slice(kept);
}

/** For tests that read a source file under `src`: its code, without comments. */
export function sourceCode(path: string): string {
  return withoutComments(readFileSync(join(SRC, path), "utf8"), path);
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
