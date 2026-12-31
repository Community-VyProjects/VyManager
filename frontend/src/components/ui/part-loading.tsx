"use client";

import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";

/**
 * One part of a page or dialog with nothing to show yet, while the rest stays on screen: it stands
 * where the part's list, table or form will. A read that fails shows `LoadFailedLine` in its place.
 */
export function PartLoading({ message }: { message?: string }) {
  const tc = useTranslations("common");
  return (
    <div role="status" className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
      {message ?? tc("loading")}
    </div>
  );
}

/** One line or one value with nothing to show yet: a table cell, a field's place, a note beside a control. */
export function LineLoading({ message }: { message?: string }) {
  const tc = useTranslations("common");
  return (
    <span className="flex items-center gap-2 text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
      {message ?? tc("loading")}
    </span>
  );
}
