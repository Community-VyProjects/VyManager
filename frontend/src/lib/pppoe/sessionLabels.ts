import {
  DEFAULT_LABEL_FACTOR,
  labelFactorValid,
  type PPPoESession,
  type PPPoESessionLabelDefinition,
} from "@/lib/api/pppoe-server";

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
  if (!labelFactorValid(rules.factor)) return false;
  const factor = rules.factor ?? DEFAULT_LABEL_FACTOR;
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
