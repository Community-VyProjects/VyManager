import { inRange, wholeText } from "../validators/number-range";

// Lab val_help bounds for RIP numeric leaves (the same on VyOS 1.4 and 1.5).
export const DISTANCE_RANGE = { min: 1, max: 255 };
export const METRIC_RANGE = { min: 1, max: 16 };
export const TIMER_RANGE = { min: 5, max: 2147483647 };

/** First out-of-range overview value, as a `validation.*` message key. */
export function overviewProblem(
  distance: string,
  metric: string,
  timers: string[],
): "distanceRange" | "metricRange" | "timerRange" | null {
  if (!inRange(wholeText(distance), DISTANCE_RANGE)) return "distanceRange";
  if (!inRange(wholeText(metric), METRIC_RANGE)) return "metricRange";
  if (!timers.every((v) => inRange(wholeText(v), TIMER_RANGE))) return "timerRange";
  return null;
}
