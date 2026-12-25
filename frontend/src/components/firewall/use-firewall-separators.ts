"use client";

import { useCallback, useState } from "react";
import { useTranslations } from "next-intl";
import type { PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { answeredRun, caughtMessage } from "@/lib/api-error";
import {
  firewallSeparatorsService,
  type FirewallSeparator,
  type RuleRenumber,
  type SeparatorFamily,
} from "@/lib/api/firewall-separators";
import { isRefused } from "@/lib/refused-reads";

/** Separators of the instance, with the writes the policies and zones pages share. */
export function useFirewallSeparators(onError: (message: string) => void) {
  const t = useTranslations("firewallCommon");
  const tc = useTranslations("common");
  const [separators, setSeparators] = useState<FirewallSeparator[]>([]);

  const load = useCallback(async () => {
    try {
      setSeparators(await firewallSeparatorsService.list());
    } catch (err) {
      if (!isRefused(err)) onError(caughtMessage(err, t("separators.loadFailed")));
    }
  }, [onError, t]);

  /** Shows the new place at once; a refused move puts the bar back. */
  const move = async (id: string, position: number) => {
    const separator = separators.find((entry) => entry.id === id);
    if (!separator || separator.position === position) return;
    const place = (at: number) =>
      setSeparators((current) => current.map((entry) => (entry.id === id ? { ...entry, position: at } : entry)));
    place(position);
    try {
      setSeparators(await firewallSeparatorsService.save({ ...separator, position }));
    } catch (err) {
      place(separator.position);
      onError(caughtMessage(err, t("separators.moveFailed")));
    }
  };

  /** Keeps each bar above its rule after a renumber; a failure is returned, since the rules are already saved. */
  const renumber = async (family: SeparatorFamily, chain: string, moves: RuleRenumber[]): Promise<string | null> => {
    try {
      setSeparators(await firewallSeparatorsService.applyRenumber(family, chain, moves));
      return null;
    } catch (err) {
      return t("separators.renumberFailed", { error: caughtMessage(err, tc("operationFailed")) });
    }
  };

  const deleteAction = (separator: FirewallSeparator): PageConfirmAction => ({
    title: t("separators.deleteTitle"),
    description: t("separators.deleteQuestion", { label: separator.label }),
    confirmLabel: tc("delete"),
    failedMessage: t("separators.deleteFailed"),
    destructive: true,
    run: answeredRun(
      async () => setSeparators(await firewallSeparatorsService.delete(separator.id)),
      t("separators.deleteFailed"),
    ),
  });

  return { separators, setSeparators, load, move, renumber, deleteAction };
}
