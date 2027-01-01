import { first, saveIssue, type SaveIssue } from "../save-issue";
import { text } from "../save-ops";
import { quoteIn } from "../validators/config-value";

// What the 1.5 commit wants of the DHCP client classes, for the global dialog and the VRF tab.

const PROBLEM_KEYS = [
  "catalog.valueInvalid",
  "clientClass.matchRequired",
  "clientClass.lastEnabled",
  "clientClass.inUse",
] as const;

/** Keys of the `dhcpServer` catalog. */
export type ClientClassProblemKey = (typeof PROBLEM_KEYS)[number];

export function isClientClassProblem(problem: string): problem is ClientClassProblemKey {
  return (PROBLEM_KEYS as readonly string[]).includes(problem);
}

export type ClientClassRelayField = "circuit_id" | "remote_id";

export type ClientClassIssue = SaveIssue<ClientClassProblemKey> & {
  /** The field `catalog.valueInvalid` is about. */
  field?: ClientClassRelayField;
};

interface ClientClassLeaves {
  disable: boolean;
  circuit_id?: string | null;
  remote_id?: string | null;
}

/** Hex after a leading `0x`, any other text as it is; no value takes a quote. */
function isRelayValue(value: string): boolean {
  return quoteIn(value) === null && (!value.startsWith("0x") || /^0x[0-9A-Fa-f]+$/.test(value));
}

/** Kea refuses an empty class list, which is what the router writes when every class is disabled. */
function lastEnabledIssue(classes: { disable: boolean }[]): ClientClassIssue | null {
  return classes.length > 0 && classes.every((item) => item.disable) ? saveIssue("clientClass.lastEnabled") : null;
}

/** Why the commit would refuse a client class, or null; `others` are the classes beside it. */
export function clientClassProblem(edited: ClientClassLeaves, others: { disable: boolean }[]): ClientClassIssue | null {
  for (const field of ["circuit_id", "remote_id"] as const) {
    const value = text(edited[field]);
    if (!isRelayValue(value)) return { ...saveIssue("catalog.valueInvalid", { value }), field };
  }
  // A disabled class is left out of the Kea config, so only an enabled one needs a match.
  if (!edited.disable && !text(edited.circuit_id) && !text(edited.remote_id)) return saveIssue("clientClass.matchRequired");
  return lastEnabledIssue([edited, ...others]);
}

/** The commit refuses a subnet or range whose class is gone; `users` names those that have this one. */
export function clientClassInUse(name: string, users: string[]): ClientClassIssue | null {
  return users.length > 0 ? saveIssue("clientClass.inUse", { name, users: users.join(", ") }) : null;
}

/** Why the commit would refuse a delete of this class, or null; `others` are the classes that stay. */
export function clientClassDeleteProblem(
  deleted: { name: string; disable: boolean },
  others: { disable: boolean }[],
  users: string[],
): ClientClassIssue | null {
  // Deleting a disabled class never takes away the last enabled one.
  return first(clientClassInUse(deleted.name, users), deleted.disable ? null : lastEnabledIssue(others));
}

/** A subnet or range as the `clientClass.inUse` text lists it. */
export function clientClassUser(subnet: string, range?: string): string {
  return range === undefined ? subnet : `${subnet} (${range})`;
}
