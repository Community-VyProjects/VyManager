import type { BatchOperation, EventEnvironmentVar, EventHandlerEntry } from "./event-handler";

/** The event modal's raw field values. */
export interface EventDraft {
  name: string;
  pattern: string;
  syslogIdentifier: string;
  path: string;
  arguments: string;
  environment: EventEnvironmentVar[];
}

export function draftFromEvent(event: EventHandlerEntry | null): EventDraft {
  return {
    name: event?.name ?? "",
    pattern: event?.filter.pattern ?? "",
    syslogIdentifier: event?.filter.syslog_identifier ?? "",
    path: event?.script.path ?? "",
    arguments: event?.script.arguments ?? "",
    environment: (event?.script.environment ?? []).map((env) => ({ ...env })),
  };
}

function text(value: string | null | undefined): string {
  return (value ?? "").trim();
}

/**
 * Event and environment names are the first parts of a comma-split batch value,
 * so a comma would move the rest onto another node; whitespace is refused too.
 */
function badName(name: string): boolean {
  return /[\s,]/.test(name);
}

/**
 * The one normalizer the save check and the emit both read: trimmed names and
 * leaves, blank optional leaves as null. Environment values are kept as typed
 * (an empty value commits on both labs), and a loaded valueless variable stays null.
 */
export function normalizeEventDraft(draft: EventDraft): EventHandlerEntry {
  return {
    name: text(draft.name),
    filter: {
      pattern: text(draft.pattern) || null,
      syslog_identifier: text(draft.syslogIdentifier) || null,
    },
    script: {
      path: text(draft.path) || null,
      arguments: text(draft.arguments) || null,
      environment: draft.environment.map((env) => ({ name: text(env.name), value: env.value ?? null })),
    },
  };
}

export type EnvVarProblem =
  | { key: "envNameRequired"; values: Record<string, never> }
  | { key: "envNameInvalid"; values: { name: string } }
  | { key: "envExists"; values: { name: string } };

/** Why a new environment variable `name` cannot join `environment`, or null. */
export function envVarProblem(environment: readonly EventEnvironmentVar[], name: string): EnvVarProblem | null {
  const trimmed = text(name);
  if (!trimmed) return { key: "envNameRequired", values: {} };
  if (badName(trimmed)) return { key: "envNameInvalid", values: { name: trimmed } };
  if (environment.some((env) => text(env.name) === trimmed)) {
    return { key: "envExists", values: { name: trimmed } };
  }
  return null;
}

export type EventProblem =
  | { key: "nameRequired"; values: Record<string, never> }
  | { key: "nameInvalid"; values: Record<string, never> }
  | { key: "nameExists"; values: { name: string } }
  | { key: "patternRequired"; values: Record<string, never> }
  | { key: "pathRequired"; values: Record<string, never> };

/**
 * The first reason the lab would reject this event, or null. Lab verify (both
 * versions): an event needs both `filter pattern` and `script path`.
 * `existingNames` are the configured events on create; null on edit, where the
 * stored name is kept (the lab tag is free text) unless a comma would split
 * every op's first part. Variables are checked by `envVarProblem` when added.
 */
export function eventProblem(draft: EventDraft, existingNames: readonly string[] | null): EventProblem | null {
  const event = normalizeEventDraft(draft);
  if (existingNames === null) {
    if (event.name.includes(",")) return { key: "nameInvalid", values: {} };
  } else {
    if (!event.name) return { key: "nameRequired", values: {} };
    if (badName(event.name)) return { key: "nameInvalid", values: {} };
    if (existingNames.includes(event.name)) return { key: "nameExists", values: { name: event.name } };
  }
  if (!event.filter.pattern) return { key: "patternRequired", values: {} };
  if (!event.script.path) return { key: "pathRequired", values: {} };
  return null;
}

function envSet(name: string, env: EventEnvironmentVar): BatchOperation {
  return { op: "set_event_script_environment_value", value: `${name},${env.name},${env.value ?? ""}` };
}

/** Every op for a new event. */
export function eventCreateOps(event: EventHandlerEntry): BatchOperation[] {
  const name = event.name;
  const ops: BatchOperation[] = [];
  if (event.filter.pattern) ops.push({ op: "set_event_filter_pattern", value: `${name},${event.filter.pattern}` });
  if (event.filter.syslog_identifier) {
    ops.push({ op: "set_event_filter_syslog_identifier", value: `${name},${event.filter.syslog_identifier}` });
  }
  if (event.script.path) ops.push({ op: "set_event_script_path", value: `${name},${event.script.path}` });
  if (event.script.arguments) {
    ops.push({ op: "set_event_script_arguments", value: `${name},${event.script.arguments}` });
  }
  for (const env of event.script.environment) {
    if (env.value != null) ops.push(envSet(name, env));
  }
  return ops;
}

/**
 * One single-value leaf: a set replaces the stored value, so the delete is
 * emitted only when the field is cleared.
 */
function leaf(
  ops: BatchOperation[],
  setOp: string,
  deleteOp: string,
  name: string,
  before: string | null,
  after: string | null,
): void {
  if (before === after) return;
  if (after) ops.push({ op: setOp, value: `${name},${after}` });
  else ops.push({ op: deleteOp, value: name });
}

/**
 * A leaf verify requires (`filter pattern`, `script path`): it is only ever
 * replaced by a set; the event delete removes it.
 */
function required(
  ops: BatchOperation[],
  setOp: string,
  name: string,
  before: string | null,
  after: string | null,
): void {
  if (after && after !== before) ops.push({ op: setOp, value: `${name},${after}` });
}

/**
 * The ops that turn `original` into `updated`; empty when nothing changed. Only
 * changed leaves are set and only removed variables deleted, so nothing the
 * screen did not touch is dropped.
 */
export function eventUpdateOps(original: EventHandlerEntry, updated: EventHandlerEntry): BatchOperation[] {
  const name = original.name;
  const ops: BatchOperation[] = [];
  required(
    ops,
    "set_event_filter_pattern",
    name,
    text(original.filter.pattern) || null,
    updated.filter.pattern ?? null,
  );
  leaf(
    ops,
    "set_event_filter_syslog_identifier",
    "delete_event_filter_syslog_identifier",
    name,
    text(original.filter.syslog_identifier) || null,
    updated.filter.syslog_identifier ?? null,
  );
  required(ops, "set_event_script_path", name, text(original.script.path) || null, updated.script.path ?? null);
  leaf(
    ops,
    "set_event_script_arguments",
    "delete_event_script_arguments",
    name,
    text(original.script.arguments) || null,
    updated.script.arguments ?? null,
  );

  const before = new Map(original.script.environment.map((env) => [env.name, env.value ?? null]));
  const after = new Map(updated.script.environment.map((env) => [env.name, env.value ?? null]));
  if (after.size === 0 && before.size > 0) {
    ops.push({ op: "delete_event_script_environments", value: name });
  } else {
    for (const envName of before.keys()) {
      if (!after.has(envName)) ops.push({ op: "delete_event_script_environment", value: `${name},${envName}` });
    }
  }
  for (const [envName, value] of after) {
    if (value === null) continue;
    if (!before.has(envName) || before.get(envName) !== value) ops.push(envSet(name, { name: envName, value }));
  }
  return ops;
}

export function eventDeleteOps(name: string): BatchOperation[] {
  return [{ op: "delete_event", value: name }];
}

/**
 * `delete service event-handler`. Deleting the last event (or `event` itself,
 * the service's only child) leaves the bare service node on both labs, so the
 * page removes the service through its root.
 */
export function eventHandlerDeleteOps(): BatchOperation[] {
  return [{ op: "delete_event_handler" }];
}
