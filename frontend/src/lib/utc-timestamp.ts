/**
 * Backend timestamps of the administration panels (API tokens, users) are stored without a time
 * zone and hold UTC, so they arrive without a `Z` or an offset. JavaScript reads such a text as
 * local time; these read it as the UTC it is.
 */

const HAS_ZONE = /(?:Z|[+-]\d{2}:?\d{2})$/i;

/** The moment a backend timestamp names. One that carries its own zone is read as written. */
export function utcDate(value: string): Date {
  const text = value.trim();
  // A date without a time is already read as UTC.
  return new Date(HAS_ZONE.test(text) || !text.includes("T") ? text : `${text}Z`);
}

/** The same moment in milliseconds. */
export function utcTime(value: string): number {
  return utcDate(value).getTime();
}
