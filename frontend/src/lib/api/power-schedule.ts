import { inRange, wholeText, type NumberRange } from "../validators/number-range";
import type { PowerActionRequest } from "./power";

// Same checks as backend/routers/power/power.py: powerctrl reads 'at' as HH:MM
// (24-hour) and 'in' as a whole number of minutes, here 1 to 9999999
// (leading zeros dropped). Whether the date has passed depends on the router's clock,
// so only the backend checks that.
const AT_TIME = /^(?:[01]?[0-9]|2[0-3]):[0-5]?[0-9]$/;
const AT_DATE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
export const SCHEDULE_MINUTES_RANGE: NumberRange = { min: 1, max: 9999999 };

export type ScheduleProblem = "enterTime" | "invalidTime" | "invalidDate" | "enterMinutes" | "invalidMinutes";

export type ScheduleCheck =
  | { request: PowerActionRequest; problem?: undefined }
  | { request?: undefined; problem: ScheduleProblem };

export interface ScheduleFields {
  action: "now" | "at" | "in";
  time: string;
  date: string;
  minutes: string;
}

/** Request for a reboot/poweroff modal, or the problem key that blocks it. */
export function scheduleRequest({ action, time, date, minutes }: ScheduleFields): ScheduleCheck {
  if (action === "at") {
    const value = time.trim();
    if (!value) return { problem: "enterTime" };
    if (!AT_TIME.test(value)) return { problem: "invalidTime" };
    if (!date) return { request: { action, value } };
    if (!AT_DATE.test(date)) return { problem: "invalidDate" };
    return { request: { action, value, date } };
  }
  if (action === "in") {
    const value = wholeText(minutes);
    if (!value) return { problem: "enterMinutes" };
    if (!inRange(value, SCHEDULE_MINUTES_RANGE)) return { problem: "invalidMinutes" };
    return { request: { action, value } };
  }
  return { request: { action } };
}

export type CountdownKey = "countdownDays" | "countdownHours" | "countdownMinutes" | "countdownSeconds";

/** The banner's message key and numbers for the time left, or null once it has run out. */
export function countdownParts(leftMs: number) {
  if (leftMs <= 0) return null;
  const total = Math.floor(leftMs / 1000);
  const values = {
    days: Math.floor(total / 86400),
    hours: Math.floor((total % 86400) / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
  };
  const key: CountdownKey =
    values.days > 0
      ? "countdownDays"
      : values.hours > 0
        ? "countdownHours"
        : values.minutes > 0
          ? "countdownMinutes"
          : "countdownSeconds";
  return { key, values };
}
