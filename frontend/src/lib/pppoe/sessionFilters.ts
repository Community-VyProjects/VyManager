import { inRange, parseWhole, wholeText, type NumberRange } from "@/lib/validators/number-range";
import type { SessionWithRates } from "./sessionLabels";

/** The number boxes of the session table's filter row, as typed; blank is no filter. */
export interface SessionNumberFilters {
  minPps: string;
  maxPps: string;
  mtu: string;
  minRxBytes: string;
  maxRxBytes: string;
  minTxBytes: string;
  maxTxBytes: string;
}

/** Any whole number: a byte counter has more digits than a u32. */
const WHOLE: NumberRange = { min: 0, max: Number.POSITIVE_INFINITY };

/** The first filter that is not a whole number, or null. */
export function sessionFilterProblem(filters: SessionNumberFilters): keyof SessionNumberFilters | null {
  const fields = Object.keys(filters) as (keyof SessionNumberFilters)[];
  return fields.find((field) => !inRange(wholeText(filters[field]), WHOLE)) ?? null;
}

/** Whether a session passes every number filter. While one of them is not a number, none does. */
export function sessionInNumberFilters(session: SessionWithRates, filters: SessionNumberFilters): boolean {
  if (sessionFilterProblem(filters)) return false;
  const pps = Math.max(session.rxPps ?? 0, session.txPps ?? 0);
  const atLeast = (value: number, typed: string) => {
    const bound = parseWhole(typed);
    return bound === null || value >= bound;
  };
  const atMost = (value: number, typed: string) => {
    const bound = parseWhole(typed);
    return bound === null || value <= bound;
  };
  return atLeast(pps, filters.minPps) && atMost(pps, filters.maxPps)
    && atLeast(session.rx_bytes, filters.minRxBytes) && atMost(session.rx_bytes, filters.maxRxBytes)
    && atLeast(session.tx_bytes, filters.minTxBytes) && atMost(session.tx_bytes, filters.maxTxBytes)
    && (!wholeText(filters.mtu) || wholeText(session.mtu) === wholeText(filters.mtu));
}
