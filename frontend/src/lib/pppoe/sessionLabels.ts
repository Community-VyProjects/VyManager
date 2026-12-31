import {
  DEFAULT_LABEL_FACTOR,
  DEFAULT_LABEL_PRIORITY,
  labelPriorityValid,
  PPPOE_LABEL_LIMITS,
  type PPPoESession,
  type PPPoESessionLabelDefinition,
  type PPPoESessionLabelRule,
} from "@/lib/api/pppoe-server";
import { saveIssue, type SaveIssue } from "@/lib/save-issue";
import { decimalInRange, type NumberRange } from "@/lib/validators/number-range";
import { firstDuplicate, textOrNull } from "@/lib/save-ops";

/** A ratio factor the backend accepts: any finite number of 0 or more. */
const FACTOR_RANGE: NumberRange = { min: 0, max: Number.MAX_VALUE };

export type SessionWithRates = PPPoESession & {
  rxRate?: number;
  txRate?: number;
  rxPps?: number;
  txPps?: number;
};

export function sessionMetricValue(session: SessionWithRates, field?: string): number {
  if (field === "tx_bytes") return session.tx_bytes ?? 0;
  if (field === "rx_bytes") return session.rx_bytes ?? 0;
  if (field === "txRate") return session.txRate ?? 0;
  if (field === "rxRate") return session.rxRate ?? 0;
  return 0;
}

export function sessionLabelMatches(session: SessionWithRates, label: PPPoESessionLabelDefinition): boolean {
  const rules = label.rules;
  if (!rules || rules.type !== "ratio") return false;

  const lhs = sessionMetricValue(session, rules.numerator);
  const rhs = sessionMetricValue(session, rules.denominator);
  // A stored factor the editor would reject (a row saved before the backend check) matches nothing.
  const factor = rules.factor ?? DEFAULT_LABEL_FACTOR;
  if (!decimalInRange(plainNumber(factor), FACTOR_RANGE)) return false;
  if (rhs === 0) return false;

  const ratio = lhs / rhs;
  if (rules.operator === ">") return ratio > factor;
  if (rules.operator === ">=") return ratio >= factor;
  if (rules.operator === "<") return ratio < factor;
  if (rules.operator === "<=") return ratio <= factor;
  return false;
}

export function sessionRecognizedLabels(
  session: SessionWithRates,
  labels: PPPoESessionLabelDefinition[],
): PPPoESessionLabelDefinition[] {
  return labels
    .filter((label) => label.enabled !== false)
    .filter((label) => sessionLabelMatches(session, label));
}

export function sessionKey(session: SessionWithRates): string {
  return `${session.interface}:${session.username}:${session.calling_sid ?? ""}`;
}

/** One label in the registry editor: priority and factor stay the typed text until the save check reads them. */
export interface SessionLabelDraft extends Omit<PPPoESessionLabelDefinition, "priority" | "rules"> {
  priority: string;
  rules: Omit<PPPoESessionLabelRule, "factor"> & { factor: string };
}

/**
 * A number as plain decimal text: `String()` writes 1e-7 and 1e+22 in exponent form, which the
 * editor's decimal check refuses, so a stored factor would block every later save.
 */
export function plainNumber(value: number): string {
  const shown = String(value);
  const match = /^(-?)(\d+)(?:\.(\d+))?e([+-]\d+)$/.exec(shown);
  if (!match) return shown;
  const [, sign, whole, fraction = "", exponent] = match;
  const digits = whole + fraction;
  const point = whole.length + Number(exponent);
  if (point <= 0) return `${sign}0.${"0".repeat(-point)}${digits}`;
  if (point >= digits.length) return `${sign}${digits}${"0".repeat(point - digits.length)}`;
  return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`;
}

/** The editor row of a stored label; a label without a priority or factor shows the default it uses. */
export function sessionLabelDraft(label: PPPoESessionLabelDefinition): SessionLabelDraft {
  const rules = label.rules ?? {};
  return {
    ...label,
    priority: String(label.priority ?? DEFAULT_LABEL_PRIORITY),
    rules: { ...rules, factor: plainNumber(rules.factor ?? DEFAULT_LABEL_FACTOR) },
  };
}

export type SessionLabelProblem =
  | "labelIncomplete"
  | "labelUnnamed"
  | "labelDuplicateCode"
  | "labelFactor"
  | "labelPriority";

/** Typed text of a whole number (an optional minus sign and digits). */
const WHOLE = /^-?\d+$/;

/**
 * The first row the backend would refuse, as a keyed issue naming the label. A row with a cleared
 * code or name is an error, never dropped: removing a label goes through its remove action.
 */
export function sessionLabelsProblem(drafts: SessionLabelDraft[]): SaveIssue<SessionLabelProblem> | null {
  const incomplete = drafts.find((label) => !label.code.trim() || !label.name.trim());
  if (incomplete) {
    const named = incomplete.code.trim() || incomplete.name.trim();
    return named ? saveIssue("labelIncomplete", { label: named }) : saveIssue("labelUnnamed");
  }
  const codes = drafts.map((label) => label.code.trim());
  const duplicate = firstDuplicate(codes);
  if (duplicate) return saveIssue("labelDuplicateCode", { code: duplicate });
  const badFactor = drafts.find((label) => {
    const factor = label.rules.factor.trim();
    return !factor || !decimalInRange(factor, FACTOR_RANGE);
  });
  if (badFactor) return saveIssue("labelFactor", { label: badFactor.code.trim() });
  const badPriority = drafts.find((label) => {
    const priority = label.priority.trim();
    return !WHOLE.test(priority) || !labelPriorityValid(Number(priority));
  });
  if (badPriority) {
    return saveIssue("labelPriority", {
      label: badPriority.code.trim(),
      min: String(PPPOE_LABEL_LIMITS.priorityMin),
      max: String(PPPOE_LABEL_LIMITS.priorityMax),
    });
  }
  return null;
}

/** The catalog a checked editor saves: trimmed text, no description as null, numbers read from the typed text. */
export function sessionLabelDefinitions(drafts: SessionLabelDraft[]): PPPoESessionLabelDefinition[] {
  return drafts.map((label) => ({
    ...label,
    code: label.code.trim(),
    name: label.name.trim(),
    description: textOrNull(label.description),
    severity: label.severity || "info",
    priority: Number(label.priority.trim()),
    enabled: label.enabled !== false,
    rules: { ...label.rules, factor: Number(label.rules.factor.trim()) },
  }));
}
