import { firstRangeIssue, type FieldRangeIssue } from "../save-issue";
import { wholeText } from "../validators/number-range";

// Lab val_help bounds for RIP numeric leaves (the same on VyOS 1.4 and 1.5).
export const DISTANCE_RANGE = { min: 1, max: 255 };
export const METRIC_RANGE = { min: 1, max: 16 };
export const TIMER_RANGE = { min: 5, max: 2147483647 };

const OVERVIEW_RANGES = {
  default_distance: DISTANCE_RANGE,
  default_metric: METRIC_RANGE,
  update: TIMER_RANGE,
  timeout: TIMER_RANGE,
  garbage_collection: TIMER_RANGE,
};

export type RipOverviewField = keyof typeof OVERVIEW_RANGES;

/** The first overview number outside its range, with the field it is in. */
export function overviewProblem(values: Record<RipOverviewField, string>): FieldRangeIssue<RipOverviewField> | null {
  const whole = {
    default_distance: wholeText(values.default_distance),
    default_metric: wholeText(values.default_metric),
    update: wholeText(values.update),
    timeout: wholeText(values.timeout),
    garbage_collection: wholeText(values.garbage_collection),
  };
  return firstRangeIssue(whole, OVERVIEW_RANGES);
}
