"use client";

import { useCallback, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import type { PageConfirmAction } from "@/components/ui/page-confirm-dialog";
import { answeredRun, caughtMessage } from "@/lib/api-error";
import {
  firewallSeparatorsService,
  type FirewallSeparator,
  type RuleRenumber,
  type SeparatorFamily,
  type SeparatorUpsert,
} from "@/lib/api/firewall-separators";
import { Answers, InOrder } from "@/lib/overlapping-reads";
import { isRefused } from "@/lib/refused-reads";

/** Separators of the instance, with the writes the policies and zones pages share. */
export function useFirewallSeparators(onError: (message: string) => void) {
  const t = useTranslations("firewallCommon");
  const tc = useTranslations("common");
  const [separators, setShown] = useState<FirewallSeparator[]>([]);
  const [answers] = useState(() => new Answers());
  // The list the backend last answered with: what a refused move goes back to.
  const stored = useRef<FirewallSeparator[]>([]);
  const [writes] = useState(() => new InOrder());

  const show = useCallback((list: FirewallSeparator[]) => {
    stored.current = list;
    setShown(list);
  }, []);

  /** Every write goes through here: a read begun before its answer is older than the list it answers with. */
  const write = async (send: () => Promise<FirewallSeparator[]>) => {
    const list = await writes.run(send);
    answers.supersede();
    show(list);
  };

  const save = (separator: SeparatorUpsert) => write(() => firewallSeparatorsService.save(separator));

  const load = useCallback(async () => {
    const read = answers.begin();
    try {
      const list = await firewallSeparatorsService.list();
      if (read.answered()) show(list);
    } catch (err) {
      if (!isRefused(err) && read.newest()) onError(caughtMessage(err, t("separators.loadFailed")));
    }
  }, [onError, t, answers, show]);

  /** Shows the new place at once; a refused move goes back to what is stored. */
  const move = async (id: string, position: number) => {
    const separator = separators.find((entry) => entry.id === id);
    if (!separator || separator.position === position) return;
    setShown((current) => current.map((entry) => (entry.id === id ? { ...entry, position } : entry)));
    try {
      await save({ ...separator, position });
    } catch (err) {
      setShown(stored.current);
      onError(caughtMessage(err, t("separators.moveFailed")));
    }
  };

  /** Keeps each bar above its rule after a renumber; a failure is returned, since the rules are already saved. */
  const renumber = async (family: SeparatorFamily, chain: string, moves: RuleRenumber[]): Promise<string | null> => {
    try {
      await write(() => firewallSeparatorsService.applyRenumber(family, chain, moves));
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
      () => write(() => firewallSeparatorsService.delete(separator.id)),
      t("separators.deleteFailed"),
    ),
  });

  return { separators, save, load, move, renumber, deleteAction };
}
