"use client";

import { useTranslations } from "next-intl";
import type { SSHProblem } from "@/lib/api/ssh-save-ops";

/** The translated text of an SSH save check. */
export function useSSHProblemMessage(): (problem: SSHProblem) => string {
  const t = useTranslations("ssh");
  return (problem) =>
    "values" in problem ? t(`problem.${problem.key}`, problem.values) : t(`problem.${problem.key}`);
}
