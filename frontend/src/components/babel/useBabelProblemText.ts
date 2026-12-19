"use client";

import { useTranslations } from "next-intl";
import { babelProblemArgs, type BabelProblem } from "@/lib/api/babel-save-ops";

/** Translate a Babel save-check problem; an interface already under Babel uses the shared message. */
export function useBabelProblemText(): (problem: BabelProblem) => string {
  const t = useTranslations("babel");
  const tc = useTranslations("common");
  return (problem) =>
    problem.key === "interfaceExists"
      ? tc("alreadyConfigured", { name: problem.value ?? "" })
      : t(`validation.${problem.key}`, babelProblemArgs(problem));
}
