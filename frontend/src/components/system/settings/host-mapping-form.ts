// Pure draft logic of the static host mapping dialog, kept free of React
// so it can be unit-tested (host-mapping-form.test.ts).

import { isValidIPv4, isValidIPv6 } from "@/lib/validators/firewall";
import { listWithDraft } from "./settings-lists";

export interface HostMappingDraft {
  hostname: string;
  inet: string[];
  /** The IP field: typed, not yet added with "+" or Enter. */
  inetInput: string;
  aliases: string[];
  /** The alias field: typed, not yet added with "+" or Enter. */
  aliasInput: string;
}

/** Keys under `hostModal` in the systemGeneral messages; `exists` is the shared "already configured". */
export type HostMappingProblem = "hostnameRequired" | "exists" | "ipRequired" | "ipInvalid";

export interface HostMappingCreate {
  hostname: string;
  inet: string[];
  aliases: string[];
}

/** What the dialog would save, with the values still in its two fields. */
export function buildHostMappingCreate(draft: HostMappingDraft): HostMappingCreate {
  return {
    hostname: draft.hostname.trim(),
    inet: listWithDraft(draft.inet, draft.inetInput),
    aliases: listWithDraft(draft.aliases, draft.aliasInput),
  };
}

/**
 * `existing` holds the configured host names when adding (null when editing): an Add of a
 * configured name would merge into it. The lab needs at least one address on every host, so an
 * edit cannot remove the last one (Delete removes the host).
 */
export function hostMappingProblem(draft: HostMappingDraft, existing: string[] | null = null): HostMappingProblem | null {
  const create = buildHostMappingCreate(draft);
  if (!create.hostname) return "hostnameRequired";
  if (existing && existing.includes(create.hostname)) return "exists";
  if (create.inet.length === 0) return "ipRequired";
  if (invalidHostAddress(draft) !== null) return "ipInvalid";
  return null;
}

/** The first address in the dialog's IP list (typed value included) that is not an IPv4 or IPv6 address. */
export function invalidHostAddress(draft: HostMappingDraft): string | null {
  return buildHostMappingCreate(draft).inet.find((ip) => !(isValidIPv4(ip) || isValidIPv6(ip))) ?? null;
}
