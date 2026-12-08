import type { ReactNode } from "react";

// Shared rendering of a config diff (ConfigDiffModal and the commit-archive restore view).

function formatCLIValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "";
  const str = String(value);
  if (/\s|'/.test(str)) return `'${str.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
  return str;
}

function expandSetCommands(pathParts: string[], value: unknown): string[] {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return Object.entries(value).flatMap(([k, v]) => expandSetCommands([...pathParts, k], v));
  }
  const pathStr = pathParts.join(" ");
  const valStr = formatCLIValue(value);
  return [`set ${pathStr}${valStr ? " " + valStr : ""}`];
}

function expandDeleteCommands(pathParts: string[], value: unknown): string[] {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return [`delete ${pathParts.join(" ")}`];
  }
  const pathStr = pathParts.join(" ");
  const valStr = formatCLIValue(value);
  return [`delete ${pathStr}${valStr ? " " + valStr : ""}`];
}

/** The `set` / `delete` lines of one diff section, keyed by dotted path. */
export function generateCommands(section: Record<string, unknown>, type: "added" | "removed" | "modified"): string[] {
  return Object.entries(section).flatMap(([dotPath, value]) => {
    const pathParts = dotPath.split(".");
    if (type === "modified") return expandSetCommands(pathParts, (value as { old: unknown; new: unknown }).new);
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
