"use client";

import { useSearchParams } from "next/navigation";
import { askedSection, shownSection, type LinkedSection } from "@/lib/query-tabs";
import { useSectionPick } from "./useSectionPick";

/**
 * The tab a screen shows, and the click that picks another. A link (a search hit, a menu entry)
 * names one with a query parameter; a click holds until any part of the link changes, so the next
 * hit with another link opens its own tab also on a page that is already open. The first tab when
 * none is named.
 */
export function useLinkedSection<T extends string>(
  sections: readonly [T, ...T[]],
  linked?: LinkedSection,
): [T, (section: string) => void] {
  const searchParams = useSearchParams();
  const link = searchParams.toString();
  const [pick, setPick] = useSectionPick<T>(link);
  const shown = shownSection(sections, askedSection((key) => searchParams.get(key), linked), link, pick) ?? sections[0];
  const choose = (section: string) => {
    const id = sections.find((known) => known === section);
    if (id) setPick({ link, id });
  };
  return [shown, choose];
}
