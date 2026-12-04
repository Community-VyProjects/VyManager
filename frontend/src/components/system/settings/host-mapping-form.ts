// Pure draft logic of the Add Static Host Mapping dialog, kept free of React
// so it can be unit-tested (host-mapping-form.test.ts).

export interface HostMappingDraft {
  hostname: string;
  inet: string[];
  /** The IP field: typed, not yet added with "+" or Enter. */
  inetInput: string;
  aliases: string[];
  /** The alias field: typed, not yet added with "+" or Enter. */
  aliasInput: string;
}

/** Keys under `hostModal` in the systemGeneral messages. */
export type HostMappingProblem = "hostnameRequired" | "ipRequired";

export interface HostMappingCreate {
  hostname: string;
  inet: string[];
  aliases: string[];
}

/**
 * Fold a typed-but-not-added value into the list. A blank draft, or one
 * already in the list, leaves the list as is.
 */
export function staticHostListWithDraft(items: string[], draft: string): string[] {
  const text = draft.trim();
  return text && !items.includes(text) ? [...items, text] : items;
}

/** What the dialog would create, with the values still in its two fields. */
export function buildHostMappingCreate(draft: HostMappingDraft): HostMappingCreate {
  return {
    hostname: draft.hostname.trim(),
    inet: staticHostListWithDraft(draft.inet, draft.inetInput),
    aliases: staticHostListWithDraft(draft.aliases, draft.aliasInput),
  };
}

export function hostMappingProblem(draft: HostMappingDraft): HostMappingProblem | null {
  const create = buildHostMappingCreate(draft);
  if (!create.hostname) return "hostnameRequired";
  if (create.inet.length === 0) return "ipRequired";
  return null;
}
