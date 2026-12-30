"use client";

import { useTranslations } from "next-intl";
import { EntityGroupSpec, FieldSpec, SectionSpec } from "./types";
import { fieldSegment, groupScope, sectionSegment } from "./messageKeys";

type GroupText = "label" | "plural" | "empty" | "idPlaceholder";

/**
 * Translates schema labels at render time (see messageKeys.ts for the key
 * layout). Every lookup falls back to the English text from the schema.
 */
export function useSchemaText() {
  const t = useTranslations("vrfProtocols");
  type Key = Parameters<typeof t>[0];
  const lookup = (keys: string[], fallback: string): string => {
    for (const k of keys) {
      if (t.has(k as Key)) return t(k as Key);
    }
    return fallback;
  };

  return {
    field: (scope: string | undefined, f: FieldSpec<string>): string => {
      const seg = fieldSegment(f);
      return lookup(
        [...(scope ? [`schema.${scope}.${seg}.label`] : []), `schema.fields.${seg}.label`],
        f.label
      );
    },
    section: (s: SectionSpec<string>): string => lookup([`schema.sections.${sectionSegment(s)}`], s.title),
    group: (g: EntityGroupSpec<string>, part: GroupText, fallback: string): string =>
      lookup([`schema.${groupScope(g)}.group.${part}`], fallback),
  };
}
