"use client";

import { Lock, RefreshCw, Unplug } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { useSessionStore } from "@/store/session-store";

const CENTERED = "flex items-center justify-center h-[calc(100vh-200px)]";

/** A page with nothing to show yet. The read gate and a screen's first load show this same view, so one runs into the other. */
export function PageLoading() {
  const tc = useTranslations("common");
  return (
    <div className={CENTERED}>
      <LoadingSpinner message={tc("loading")} size="lg" />
    </div>
  );
}

/** The way to ask again, under a view that has nothing to show. */
function RetryButton({ onRetry }: { onRetry: () => void }) {
  const tc = useTranslations("common");
  return (
    <Button onClick={onRetry}>
      <RefreshCw className="h-4 w-4 mr-2" /> {tc("retry")}
    </Button>
  );
}

/** A page whose first read failed: the message, and a way to ask again. */
export function PageLoadFailed({ message, onRetry }: { message: string | null; onRetry: () => void }) {
  return (
    <div className={CENTERED}>
      <div className="flex flex-col items-center gap-4">
        <FormErrorLine message={message} />
        <RetryButton onRetry={onRetry} />
      </div>
    </div>
  );
}

/** A page with no router to show: no router session exists, so nothing was refused. Says so, with a way to ask again. */
export function PageNoSession({ onRetry }: { onRetry: () => void }) {
  const ts = useTranslations("sharedMisc");
  // An appliance has one router, so no session means it did not answer; elsewhere none was picked.
  const appliance = useSessionStore((state) => state.appliance);
  return (
    <div className={CENTERED}>
      <div className="text-center space-y-4">
        <Unplug className="h-12 w-12 text-muted-foreground mx-auto" />
        <p className="text-lg font-medium">{ts("noInstance.title")}</p>
        <p className="text-sm text-muted-foreground">{appliance ? ts("noInstance.unreachable") : ts("noInstance.message")}</p>
        <RetryButton onRetry={onRetry} />
      </div>
    </div>
  );
}

/** A page the user may not read: the shared title over the shared sentence, which names the page. */
export function PageDenied({ page }: { page: string }) {
  const tc = useTranslations("common");
  return (
    <div className={CENTERED}>
      <div className="text-center space-y-4">
        <Lock className="h-12 w-12 text-muted-foreground mx-auto" />
        <p className="text-lg font-medium">{tc("accessDenied")}</p>
        <p className="text-sm text-muted-foreground">{tc("noReadPermission", { page })}</p>
      </div>
    </div>
  );
}
