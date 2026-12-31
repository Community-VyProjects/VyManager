"use client";

import { useSectionEditor, type ScreenBusy } from "@/components/ui/section-editor";
import type { IsisProblem } from "@/lib/api/isis-save-ops";
import { useIsisProblemText } from "./useIsisProblemText";

/** The shared section editor with the IS-IS save-check texts; `screen` is the page's one busy state. */
export function useIsisSection<F>(failedText: string, screen: ScreenBusy) {
  return useSectionEditor<F, IsisProblem>(failedText, useIsisProblemText(), screen);
}
