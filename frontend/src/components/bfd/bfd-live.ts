// Live BFD session text from FRR (`show bfd peers`), mapped to message keys.

/** FRR's fixed diagnostic texts (bfd diag2str) and their `content.diagnostics.*` key. */
const DIAGNOSTICS = {
  ok: "ok",
  "control detection time expired": "detectionTimeExpired",
  "echo function failed": "echoFailed",
  "neighbor signaled session down": "neighborDown",
  "forwarding plane reset": "forwardingReset",
  "path down": "pathDown",
  "concatenated path down": "concatenatedPathDown",
  "administratively down": "adminDown",
  "reverse concatenated path down": "reverseConcatenatedPathDown",
} as const;

export type BfdDiagnosticKey = (typeof DIAGNOSTICS)[keyof typeof DIAGNOSTICS];

/** The message key of a known diagnostic, or null for text FRR may add later (shown raw). */
export function bfdDiagnosticKey(text: string): BfdDiagnosticKey | null {
  const key = text.trim().toLowerCase();
  return Object.hasOwn(DIAGNOSTICS, key) ? DIAGNOSTICS[key as keyof typeof DIAGNOSTICS] : null;
}

export type BfdDurationUnit = "day" | "hour" | "minute" | "second";

export interface BfdDurationPart {
  unit: BfdDurationUnit;
  count: number;
}

/**
 * FRR's uptime/downtime text ("1 day(s), 2 hour(s), 3 minute(s), 4 second(s)")
 * as parts, or null when any part is not in that form (shown raw).
 */
export function bfdDurationParts(text: string): BfdDurationPart[] | null {
  const parts = text.split(",").map((part) => part.trim());
  const out: BfdDurationPart[] = [];
  for (const part of parts) {
    const match = /^(\d+) (day|hour|minute|second)\(s\)$/.exec(part);
    if (!match) return null;
    out.push({ unit: match[2] as BfdDurationUnit, count: Number(match[1]) });
  }
  return out.length > 0 ? out : null;
}
