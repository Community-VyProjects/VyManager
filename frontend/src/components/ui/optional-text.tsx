"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";

const muted = (chunks: ReactNode) => <span className="text-muted-foreground text-xs font-normal">{chunks}</span>;

/** The name of a field that may stay empty. `NumberField` and `MultiValueInput` take `optional` instead. */
export function OptionalText({ label }: { label: string }) {
  const tc = useTranslations("common");
  return tc.rich("optionalField", { label, muted });
}

/** The same name as a string, for a placeholder, an accessible name or a select item. */
export function useOptionalText(): (label: string) => string {
  const tc = useTranslations("common");
  return (label) => tc.markup("optionalField", { label, muted: (chunks) => chunks });
}
