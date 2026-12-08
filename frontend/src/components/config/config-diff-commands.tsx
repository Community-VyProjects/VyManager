import type { ReactNode } from "react";

// Shared rendering of a config diff (ConfigDiffModal and the commit-archive restore view).

/** A CLI word, single-quoted (with `'\''` for an inner quote) when the shell would split or expand it. */
function formatCLIValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  // An empty value is a word of its own, not a valueless node.
  if (str === "") return "''";
  if (/[\s'"\\;&|$`<>(){}[\]*?#!~]/.test(str)) return `'${str.replace(/'/g, "'\\''")}'`;
  return str;
}

function command(op: "set" | "delete", pathParts: string[], value?: unknown): string {
  const valStr = formatCLIValue(value);
  return `${op} ${pathParts.join(" ")}${valStr ? " " + valStr : ""}`;
}

function isNode(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function expandSetCommands(pathParts: string[], value: unknown): string[] {
  if (isNode(value)) {
    const entries = Object.entries(value);
    // A valueless node (`{}`) is set by its path alone.
    if (entries.length === 0) return [command("set", pathParts)];
    return entries.flatMap(([k, v]) => expandSetCommands([...pathParts, k], v));
  }
  // A multi-value leaf is one `set` per value.
  if (Array.isArray(value)) return value.map((item) => command("set", pathParts, item));
  return [command("set", pathParts, value)];
}

function expandDeleteCommands(pathParts: string[], value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => command("delete", pathParts, item));
  return [command("delete", pathParts)];
}

function expandModifiedCommands(pathParts: string[], change: { old: unknown; new: unknown }): string[] {
  const { old: before, new: after } = change;
  if (!Array.isArray(before) && !Array.isArray(after)) {
    // A multi-value leaf with one value parses as a plain value too, so drop the old value by
    // name before setting the new one; a set alone would keep both on such a leaf.
    if (!isNode(before) && !isNode(after)) {
      return [command("delete", pathParts, before), ...expandSetCommands(pathParts, after)];
    }
    return [command("delete", pathParts), ...expandSetCommands(pathParts, after)];
  }
  // A multi-value leaf: set the values added, delete the values dropped. When that would not
  // give the new order (a reorder, or an added value before a kept one), rewrite the whole list.
  const values = (side: unknown) => (Array.isArray(side) ? side : [side]).map(String);
  const oldValues = values(before);
  const newValues = values(after);
  const kept = oldValues.filter((item) => newValues.includes(item));
  const added = newValues.filter((item) => !oldValues.includes(item));
  if ([...kept, ...added].join("\u0000") !== newValues.join("\u0000")) {
    return [command("delete", pathParts), ...newValues.map((item) => command("set", pathParts, item))];
  }
  return [
    ...oldValues.filter((item) => !newValues.includes(item)).map((item) => command("delete", pathParts, item)),
    ...added.map((item) => command("set", pathParts, item)),
  ];
}

/** The `set` / `delete` lines of one diff section, keyed by dotted path. */
export function generateCommands(section: Record<string, unknown>, type: "added" | "removed" | "modified"): string[] {
  return Object.entries(section).flatMap(([dotPath, value]) => {
    const pathParts = dotPath.split(".");
    if (type === "modified") return expandModifiedCommands(pathParts, value as { old: unknown; new: unknown });
    if (type === "added") return expandSetCommands(pathParts, value);
    return expandDeleteCommands(pathParts, value);
  });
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
