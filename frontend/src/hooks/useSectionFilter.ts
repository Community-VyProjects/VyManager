"use client";

import { useState } from "react";

/** The filter text of a list that has sections: emptied when another section is shown, by a click or by a link. */
export function useSectionFilter(section: string): [string, (text: string) => void] {
  const [filter, setFilter] = useState({ section, text: "" });
  if (filter.section !== section) setFilter({ section, text: "" });
  return [filter.section === section ? filter.text : "", (text) => setFilter({ section, text })];
}
