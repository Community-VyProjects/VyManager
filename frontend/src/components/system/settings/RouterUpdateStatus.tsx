"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LoadFailedLine } from "@/components/ui/load-failed-line";
import { UpdateStatusBadge } from "@/components/system/UpdateStatusBadge";
import { systemUpdatesService, type SystemUpdatesInfo } from "@/lib/api/system-updates";
import { answeredMessage } from "@/lib/api-error";
import { Loads } from "@/lib/overlapping-reads";
import { cn } from "@/lib/utils";

/**
 * The router's own update check of `url`, the one the page's config names: asked when shown, and again
 * on request. When the router checks another one, that config is read again. If it names the same URL
 * then, that one is staged and has no result yet: nothing is shown.
 */
export function RouterUpdateStatus({ url, onUrlChanged }: { url: string; onUrlChanged: () => Promise<void> }) {
  const t = useTranslations("systemAdvanced");
  const ts = useTranslations("sites");
  const tm = useTranslations("miscLib");
  const [info, setInfo] = useState<SystemUpdatesInfo | null>(null);
  // The backend's message as-is, or the key of the built-in one, translated on render.
  const [failure, setFailure] = useState<string | { key: "checkFailed" } | null>(null);
  const [checking, setChecking] = useState(true);
  const [loads] = useState(() => new Loads());

  const read = useCallback(async () => {
    const overtaken = loads.begin();
    try {
      const answer = await systemUpdatesService.getActiveInstanceUpdates();
      if (overtaken()) return;
      setInfo(answer);
      setFailure(null);
      if (answer.check_url !== url) void onUrlChanged();
    } catch (err) {
      if (overtaken()) return;
      setInfo(null);
      setFailure(answeredMessage(err, "") || { key: "checkFailed" });
    } finally {
      if (!overtaken()) setChecking(false);
    }
  }, [loads, url, onUrlChanged]);

  useEffect(() => {
    void read();
    return () => {
      loads.begin(); // an answer still on its way is for a card that is gone
    };
  }, [read, loads]);

  const checkAgain = () => {
    setChecking(true);
    void read();
  };

  if (failure) {
    const message = typeof failure === "string" ? failure : tm(`siteUpdates.${failure.key}`);
    return <LoadFailedLine message={message} onRetry={checkAgain} busy={checking} />;
  }
  if (!info) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        {ts("updates.checking")}
      </div>
    );
  }
  if (info.check_url !== url) return null;
  // The image URL comes from the update server's list: shown, never made a link.
  const details = [
    { label: t("uc.currentVersion"), value: info.current_version },
    { label: t("uc.availableVersion"), value: info.available_version },
    { label: t("uc.imageUrl"), value: info.update_url },
  ];
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <UpdateStatusBadge update={{ ...info, available_version: null }} />
        <Button type="button" variant="ghost" size="sm" onClick={checkAgain} disabled={checking}>
          <RefreshCw className={cn("h-4 w-4", checking && "animate-spin")} />
          {t("uc.checkAgain")}
        </Button>
      </div>
      {details.map(({ label, value }) =>
        value ? (
          <div key={label} className="space-y-1.5">
            <p className="text-xs font-medium">{label}</p>
            <p className="text-sm font-medium font-mono break-all">{value}</p>
          </div>
        ) : null,
      )}
    </div>
  );
}
