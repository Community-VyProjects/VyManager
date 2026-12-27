import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

// A screen laid out as side panels beside one content column: the menu beside every page, and a
// page's own list beside its detail. The content column never grows past the room it is given,
// so what is wider than it (a table, a long name) scrolls or wraps inside it. It never gets
// narrower than the smallest layout the screens are built for either: when the window cannot
// fit the panels and that width, the row scrolls sideways as a whole. What a screen puts in the
// column still has to fit that smallest width: a row of buttons wraps, a table scrolls in its box.

/** The row. A side panel given a width keeps it; the content column takes the rest. */
export function SplitPage({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="split-page" className={cn("flex h-full overflow-x-auto", className)} {...props} />;
}

/** A side panel. The caller gives the width. */
export function SplitPageSide({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="split-page-side"
      className={cn("flex shrink-0 flex-col border-r border-border", className)}
      {...props}
    />
  );
}

/** The content column. */
export function SplitPageContent({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="split-page-content" className={cn("min-w-80 flex-1", className)} {...props} />;
}
