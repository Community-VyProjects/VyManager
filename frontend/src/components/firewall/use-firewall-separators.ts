"use client";

import { useCallback, useState } from "react";
import { useTranslations } from "next-intl";
import type { PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { answeredRun, caughtMessage } from "@/lib/api-error";
import {
  firewallSeparatorsService,
  type FirewallSeparator,
  type SeparatorFamily,
  type SeparatorUpsert,
} from "@/lib/api/firewall-separators";
import { SeparatorList } from "@/lib/firewall-separator-list";
import { isRefused } from "@/lib/refused-reads";
import type { RuleMove } from "@/lib/rule-list";

/** Separators of the instance, with the writes the policies and zones pages share. */
export function useFirewallSeparators(onError: (message: string) => void) {
  const t = useTranslations("firewallCommon");
  const tc = useTranslations("common");
  const [separators, setShown] = useState<FirewallSeparator[]>([]);
  const [list] = useState(() => new SeparatorList(setShown));

  const save = (separator: SeparatorUpsert) => list.write(() => firewallSeparatorsService.save(separator));

  const load = useCallback(async () => {
    try {
      await list.read(() => firewallSeparatorsService.list());
    } catch (err) {
      if (!isRefused(err)) onError(caughtMessage(err, t("separators.loadFailed")));
    }
  }, [onError, t, list]);

  /** Shows the new place at once; a refused move goes back to what is stored. */
  const move = async (id: string, position: number) => {
    const separator = separators.find((entry) => entry.id === id);
    if (!separator || separator.position === position) return;
    setShown((current) => current.map((entry) => (entry.id === id ? { ...entry, position } : entry)));
    try {
      await save({ ...separator, position });
    } catch (err) {
      list.restore();
      onError(caughtMessage(err, t("separators.moveFailed")));
    }
  };

  /** Keeps each bar above its rule after a renumber; a failure is returned, since the rules are already saved. */
  const renumber = async (family: SeparatorFamily, chain: string, moves: RuleMove[]): Promise<string | null> => {
    try {
      await list.write(() => firewallSeparatorsService.applyRenumber(family, chain, moves));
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
      () => list.write(() => firewallSeparatorsService.delete(separator.id)),
      t("separators.deleteFailed"),
    ),
  });

  return { separators, save, load, move, renumber, deleteAction };
}
