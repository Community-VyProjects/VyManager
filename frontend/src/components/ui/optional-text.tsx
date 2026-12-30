"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";

const muted = (chunks: ReactNode) => <span className="text-muted-foreground text-xs font-normal">{chunks}</span>;

/** For a placeholder or an accessible name, which take a string: `tc.markup("optionalField", { label, muted: plainText })`. */
export const plainText = (chunks: string) => chunks;

/** The name of a field that may stay empty. `NumberField` and `MultiValueInput` take `optional` instead. */
export function OptionalText({ label }: { label: string }) {
  const tc = useTranslations("common");
  return tc.rich("optionalField", { label, muted });
}
