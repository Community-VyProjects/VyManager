"use client";

import { useTranslations } from "next-intl";
import type { SSHProblem } from "@/lib/api/ssh-save-ops";

/** The translated text of an SSH save check. */
export function useSSHProblemMessage(): (problem: SSHProblem) => string {
  const t = useTranslations("ssh");
  return (problem) =>
    "values" in problem ? t(`problem.${problem.key}`, problem.values) : t(`problem.${problem.key}`);
}

/** A multi-value list plus the text typed in its add box but not added yet. */
export function withPending(values: string[], pending: string): string[] {
  const text = pending.trim();
  return text ? [...values, text] : values;
}
