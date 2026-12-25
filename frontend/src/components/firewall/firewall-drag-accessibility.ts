import type { Announcements, ScreenReaderInstructions, UniqueIdentifier } from "@dnd-kit/core";

type DragKey = "instructions" | "start" | "over" | "overNone" | "end" | "endNone" | "cancel" | "rule" | "separator";

/** The `firewallCommon` translator, as far as the drag texts read it. */
type DragTranslator = (key: `drag.${DragKey}`, values?: Record<string, string>) => string;

/** What is dragged or passed over: a rule by its number, or a separator by its label. */
export type DragItem = { rule: number } | { separator: string };

/**
 * Screen-reader text for a rule list that also holds separators, for the `accessibility` prop of
 * its `DndContext`; `itemOf` reads the item behind a sortable id. Lists of rules only use
 * `ruleDragAccessibility`.
 */
export function firewallDragAccessibility(
  t: DragTranslator,
  itemOf: (id: UniqueIdentifier) => DragItem | null,
): { screenReaderInstructions: ScreenReaderInstructions; announcements: Announcements } {
  const name = (id: UniqueIdentifier): string => {
    const item = itemOf(id);
    if (!item) return "";
    return "rule" in item ? t("drag.rule", { number: String(item.rule) }) : t("drag.separator", { label: item.separator });
  };
  return {
    screenReaderInstructions: { draggable: t("drag.instructions") },
    announcements: {
      onDragStart: ({ active }) => t("drag.start", { item: name(active.id) }),
      onDragOver: ({ active, over }) =>
        over
          ? t("drag.over", { item: name(active.id), target: name(over.id) })
          : t("drag.overNone", { item: name(active.id) }),
      onDragEnd: ({ active, over }) =>
        over
          ? t("drag.end", { item: name(active.id), target: name(over.id) })
          : t("drag.endNone", { item: name(active.id) }),
      onDragCancel: ({ active }) => t("drag.cancel", { item: name(active.id) }),
    },
  };
}
