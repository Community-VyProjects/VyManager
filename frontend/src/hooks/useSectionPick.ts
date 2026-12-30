"use client";

import { useState } from "react";
import type { SectionPick } from "@/lib/query-tabs";

/**
 * The section picked by hand on a page whose link can name one. It is dropped as soon as the link
 * changes, so coming back to an earlier link opens what that link names, not the old click.
 */
export function useSectionPick<T extends string>(link: string): [SectionPick<T> | null, (pick: SectionPick<T>) => void] {
  const [pick, setPick] = useState<SectionPick<T> | null>(null);
  if (pick && pick.link !== link) setPick(null);
  return [pick, setPick];
}
