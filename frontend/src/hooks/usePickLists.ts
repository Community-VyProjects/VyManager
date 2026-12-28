"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { emptyPickLists, readPickLists, type PickListKind, type PickLists, type PickListsAnswer } from "@/lib/pick-lists";

/** The text of a list that could not be read, for `readPickLists`. */
export function usePickListText(): (kind: PickListKind) => string {
  const t = useTranslations("common");
  return useCallback((kind: PickListKind) => t(`pickLists.${kind}`), [t]);
}

/**
 * The lists a dialog or a picker offers, read each time `enabled` turns true (the dialog opens).
 * `kinds` is a constant outside the component: another array is another read.
 */
export function usePickLists<Kind extends PickListKind>(
  kinds: readonly Kind[],
  enabled = true,
): { lists: Pick<PickLists, Kind>; loading: boolean; error: string | null } {
  const text = usePickListText();
  const [answer, setAnswer] = useState<PickListsAnswer<Kind> | null>(null);

  // A new opening starts from nothing: the last one's failure is not this one's.
  const [wasEnabled, setWasEnabled] = useState(enabled);
  if (enabled !== wasEnabled) {
    setWasEnabled(enabled);
    if (enabled) setAnswer(null);
  }

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void readPickLists(kinds, text).then((read) => {
      if (active) setAnswer(read);
    });
    return () => {
      active = false;
    };
  }, [enabled, kinds, text]);

  return {
    lists: answer?.lists ?? emptyPickLists(kinds),
    loading: enabled && answer === null,
    error: answer?.errors.join("\n") || null,
  };
}
