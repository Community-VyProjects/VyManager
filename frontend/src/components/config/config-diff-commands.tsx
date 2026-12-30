import type { ReactNode } from "react";
import type { ConfigDiff } from "@/lib/api/config";
import { MASK, operationText } from "./pending-changes";

// Shared rendering of a config diff (ConfigDiffModal and the commit-archive restore view).

type Op = "set" | "delete";

/** The command for a node, or for one value of a leaf. */
function command(op: Op, path: string[], value?: unknown): string {
  return operationText({ op, path: value === undefined || value === null ? path : [...path, String(value)] });
}

function isNode(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function setCommands(path: string[], value: unknown): string[] {
  if (isNode(value)) {
    const entries = Object.entries(value);
    // A valueless node (`{}`) is set by its path alone.
    if (entries.length === 0) return [command("set", path)];
    return entries.flatMap(([name, child]) => setCommands([...path, name], child));
  }
  // A multi-value leaf is one `set` per value; a block that is twice in a backup file is a list of nodes.
  if (Array.isArray(value)) return value.flatMap((item) => setCommands(path, item));
  return [command("set", path, value)];
}

function deleteCommands(path: string[], value: unknown): string[] {
  if (Array.isArray(value) && !value.some(isNode)) return value.map((item) => command("delete", path, item));
  return [command("delete", path)];
}

function changeCommands(path: string[], before: unknown, after: unknown): string[] {
  const rewritten = () => [command("delete", path), ...setCommands(path, after)];
  if (!Array.isArray(before) && !Array.isArray(after)) {
    // A multi-value leaf with one value parses as a plain value too, so drop the old value by
    // name before setting the new one; a set alone would keep both on such a leaf.
    if (!isNode(before) && !isNode(after)) return [command("delete", path, before), ...setCommands(path, after)];
    return rewritten();
  }
  // A multi-value leaf: set the values added, delete the values dropped. When that would not
  // give the new order (a reorder, or an added value before a kept one), rewrite the whole list.
  const values = (side: unknown): unknown[] => (Array.isArray(side) ? side : [side]);
  const both = [...values(before), ...values(after)];
  // Two hidden values read the same, so which of them changed cannot be told.
  if (both.some((item) => isNode(item) || String(item).includes(MASK))) return rewritten();
  const oldValues = values(before).map(String);
  const newValues = values(after).map(String);
  const kept = oldValues.filter((item) => newValues.includes(item));
  const added = newValues.filter((item) => !oldValues.includes(item));
  if ([...kept, ...added].join("\u0000") !== newValues.join("\u0000")) return rewritten();
  return [
    ...oldValues.filter((item) => !newValues.includes(item)).map((item) => command("delete", path, item)),
    ...added.map((item) => command("set", path, item)),
  ];
}

/** The `set` / `delete` lines of a config diff: what was added, then modified, then removed. */
export function diffCommands({ added, modified, removed }: Pick<ConfigDiff, "added" | "modified" | "removed">): string[] {
  return [
    ...added.flatMap((node) => setCommands(node.path, node.value)),
    ...modified.flatMap((change) => changeCommands(change.path, change.old, change.new)),
    ...removed.flatMap((node) => deleteCommands(node.path, node.value)),
  ];
}

/** A diff value as an indented key tree. */
export function renderValue(value: unknown, depth = 0): ReactNode {
  const indent = depth * 16;
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return (
      <div style={{ marginLeft: `${indent}px` }}>
        {Object.entries(value).map(([key, val]) => (
          <div key={key} className="my-1">
            <span className="text-blue-600 dark:text-blue-400 font-mono">{key}:</span>
            {typeof val === "object" && val !== null ? (
              renderValue(val, depth + 1)
            ) : (
              <span className="ml-2 text-foreground font-mono">{String(val)}</span>
            )}
          </div>
        ))}
      </div>
    );
  }
  if (Array.isArray(value)) {
    return (
      <div style={{ marginLeft: `${indent}px` }} className="text-foreground font-mono">
        [{value.map((v) => (typeof v === "object" ? JSON.stringify(v) : String(v))).join(", ")}]
      </div>
    );
  }
  return <span className="text-foreground font-mono">{String(value)}</span>;
}
