"use client";

import { useTranslations } from "next-intl";
import { type AccelPppConfig, type AccelPppDeleteSubject, deleteProblem } from "@/lib/api/accel-ppp-rules";

/**
 * The `run` of a page delete on an accel-ppp service: it sends the delete unless the router would
 * refuse it, and then the confirm stays open with the reason.
 */
export function useCheckedAccelPppDelete() {
  const t = useTranslations("accelPpp");
  return (config: AccelPppConfig, subject: AccelPppDeleteSubject, send: () => Promise<unknown>) => () => {
    const issue = deleteProblem(config, subject);
    return issue ? Promise.reject(new Error(t(issue.problem, issue.params))) : send();
  };
}
