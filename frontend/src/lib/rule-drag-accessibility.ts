import type { Announcements, ScreenReaderInstructions } from "@dnd-kit/core";

type RuleDragKey = "instructions" | "start" | "over" | "overNone" | "end" | "endNone" | "cancel";

/** The `common` translator, as far as the rule drag texts read it. */
type RuleDragTranslator = (key: `ruleDrag.${RuleDragKey}`, values?: Record<string, string>) => string;

/**
 * Screen-reader text for a keyboard or pointer reorder of numbered rules, for
 * the `accessibility` prop of a `DndContext` whose sortable ids are the rule
 * numbers. Without it dnd-kit speaks its built-in English.
 */
export function ruleDragAccessibility(tc: RuleDragTranslator): {
  screenReaderInstructions: ScreenReaderInstructions;
  announcements: Announcements;
} {
  return {
    screenReaderInstructions: { draggable: tc("ruleDrag.instructions") },
    announcements: {
      onDragStart: ({ active }) => tc("ruleDrag.start", { number: String(active.id) }),
      onDragOver: ({ active, over }) =>
        over
          ? tc("ruleDrag.over", { number: String(active.id), target: String(over.id) })
          : tc("ruleDrag.overNone", { number: String(active.id) }),
      onDragEnd: ({ active, over }) =>
        over
          ? tc("ruleDrag.end", { number: String(active.id), target: String(over.id) })
          : tc("ruleDrag.endNone", { number: String(active.id) }),
      onDragCancel: ({ active }) => tc("ruleDrag.cancel", { number: String(active.id) }),
    },
  };
}
