import { inRange, wholeText, type NumberRange } from "../validators/number-range";
import type { PowerActionRequest } from "./power";

// Same checks as backend/routers/power/power.py: powerctrl reads 'at' as HH:MM
// (24-hour) and 'in' as a whole number of minutes, here 1 to 9999999
// (leading zeros dropped).
const AT_TIME = /^(?:[01]?[0-9]|2[0-3]):[0-5]?[0-9]$/;
export const SCHEDULE_MINUTES_RANGE: NumberRange = { min: 1, max: 9999999 };

export type ScheduleProblem = "enterTime" | "invalidTime" | "enterMinutes" | "invalidMinutes";

export type ScheduleCheck =
  | { request: PowerActionRequest; problem?: undefined }
  | { request?: undefined; problem: ScheduleProblem };

/** Request for a reboot/poweroff modal, or the message key that blocks it. */
export function scheduleRequest(
  action: "now" | "at" | "in",
  timeValue: string,
  minutesValue: string,
): ScheduleCheck {
  if (action === "at") {
    const value = timeValue.trim();
    if (!value) return { problem: "enterTime" };
    if (!AT_TIME.test(value)) return { problem: "invalidTime" };
    return { request: { action, value } };
  }
  if (action === "in") {
    const minutes = wholeText(minutesValue);
    if (!minutes) return { problem: "enterMinutes" };
    if (!inRange(minutes, SCHEDULE_MINUTES_RANGE)) return { problem: "invalidMinutes" };
    return { request: { action, value: minutes } };
  }
  return { request: { action } };
}
