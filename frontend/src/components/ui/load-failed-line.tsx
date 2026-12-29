"use client";

import { RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { cn } from "@/lib/utils";

/**
 * A failed read of one part of a page or dialog whose rest stays on screen: the message, with the
 * way to ask again beside it. It stays while the asking runs, so the part does not flash back to
 * its spinner. Renders nothing without a message.
 */
export function LoadFailedLine({ message, onRetry, busy }: { message: string | null; onRetry: () => void; busy?: boolean }) {
  const tc = useTranslations("common");
  if (!message) return null;
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0 flex-1">
        <FormErrorLine message={message} />
      </div>
      <Button type="button" variant="ghost" size="sm" onClick={onRetry} disabled={busy}>
        <RefreshCw className={cn("h-4 w-4", busy && "animate-spin")} />
        {tc("retry")}
      </Button>
    </div>
  );
}
