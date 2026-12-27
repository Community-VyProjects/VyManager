import type { LogEntry } from "./parsers";

const HEADERS = ["Timestamp", "Severity", "Hostname", "Process", "PID", "Message"];

/**
 * One CSV field: always quoted, quotes doubled. Log text comes from the network, so a value a
 * spreadsheet would run as a formula (`=`, `+`, `-`, `@`, tab or carriage return first) gets a
 * leading apostrophe.
 */
function field(value: string): string {
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${text.replace(/"/g, '""')}"`;
}

/** The log entries as CSV text, header row first. */
export function logCsv(entries: LogEntry[]): string {
  const rows = entries.map((e) =>
    [e.timestamp, e.severity, e.hostname, e.process, e.pid, e.message].map(field).join(","),
  );
  return [HEADERS.join(","), ...rows].join("\n");
}
