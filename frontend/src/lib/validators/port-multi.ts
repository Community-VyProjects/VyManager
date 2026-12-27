import { inRange, type NumberRange } from "./number-range";

/** Lab `val_help` bounds of a port number. */
export const PORT_RANGE: NumberRange = { min: 1, max: 65535 };

/** A port number or an `a-b` port range with `a` not above `b`, as given (no spaces). */
export function isPortOrRange(value: string): boolean {
  const parts = value.split("-");
  if (parts.length > 2 || parts.some((part) => !/^[1-9]\d{0,4}$/.test(part) || !inRange(part, PORT_RANGE))) return false;
  return parts.length === 1 || Number(parts[0]) <= Number(parts[1]);
}

/** A service name from `/etc/services` (`http`, `ssh`): a letter, then letters, digits, `-` and `_`. */
export function isServiceName(value: string): boolean {
  return /^[A-Za-z][\w-]*$/.test(value);
}

/**
 * A `port-multi` value: a comma list of port numbers, `a-b` ranges and service names, the whole list
 * optionally inverted with a leading `!` (`!22,telnet,http,1001-1005`). Checked as given: a space
 * anywhere is refused, so pass the trimmed text the emit sends.
 */
export function isPortMulti(value: string): boolean {
  const list = value.startsWith("!") ? value.slice(1) : value;
  if (!list) return false;
  return list.split(",").every((entry) => isPortOrRange(entry) || isServiceName(entry));
}
