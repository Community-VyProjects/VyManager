"use client";

import { useTranslations } from "next-intl";
import { useSectionEditor, type ScreenBusy } from "@/components/ui/section-editor";
import { bgpProblemText, type BgpProblem } from "./bgp-problem-text";

/** The shared section editor with the BGP save-check texts; `screen` is the page's one busy state. */
export function useBgpSection<F>(failedText: string, screen: ScreenBusy) {
  const t = useTranslations("bgp");
  const tc = useTranslations("common");
  return useSectionEditor<F, BgpProblem>(failedText, (problem) => bgpProblemText(t, tc, problem), screen);
}
