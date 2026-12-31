import type { Announcements, ScreenReaderInstructions, UniqueIdentifier } from "@dnd-kit/core";

type RuleDragKey = "instructions" | "start" | "over" | "overNone" | "end" | "endNone" | "cancel" | "rule";

/** The `common` translator, as far as the rule drag texts read it. */
type RuleDragTranslator = (key: `ruleDrag.${RuleDragKey}`, values?: Record<string, string>) => string;

/**
 * Screen-reader text for a keyboard or pointer reorder of numbered rules, for
 * the `accessibility` prop of a `DndContext` whose sortable ids are the rule
 * numbers. Without it dnd-kit speaks its built-in English. A list with other ids, or
 * with rows that are not rules, passes `nameOf`.
 */
export function ruleDragAccessibility(
  tc: RuleDragTranslator,
  nameOf: (id: UniqueIdentifier) => string = (id) => tc("ruleDrag.rule", { number: String(id) }),
): {
  screenReaderInstructions: ScreenReaderInstructions;
  announcements: Announcements;
} {
  return {
    screenReaderInstructions: { draggable: tc("ruleDrag.instructions") },
    announcements: {
      onDragStart: ({ active }) => tc("ruleDrag.start", { item: nameOf(active.id) }),
      onDragOver: ({ active, over }) =>
        over
          ? tc("ruleDrag.over", { item: nameOf(active.id), target: nameOf(over.id) })
          : tc("ruleDrag.overNone", { item: nameOf(active.id) }),
      onDragEnd: ({ active, over }) =>
        over
          ? tc("ruleDrag.end", { item: nameOf(active.id), target: nameOf(over.id) })
          : tc("ruleDrag.endNone", { item: nameOf(active.id) }),
      onDragCancel: ({ active }) => tc("ruleDrag.cancel", { item: nameOf(active.id) }),
    },
  };
}
