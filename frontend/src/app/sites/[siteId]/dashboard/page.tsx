"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ArrowLeft, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RouterHealthCard } from "@/components/sites/dashboard/RouterHealthCard";
import { SiteSummaryTiles } from "@/components/sites/dashboard/SiteSummaryTiles";
import { VrrpOverview } from "@/components/sites/dashboard/VrrpOverview";
import { useSiteDashboard } from "@/hooks/useSiteDashboard";
import { sessionService } from "@/lib/api/session";
import { siteSummary, vrrpGroups } from "@/lib/site-dashboard";
import type { ApiError } from "@/lib/types/api";
import { cn } from "@/lib/utils";
import { useSessionStore } from "@/store/session-store";

export default function SiteDashboardPage() {
  const t = useTranslations("siteDashboard");
  const router = useRouter();
  const { siteId } = useParams<{ siteId: string }>();
  const { routers, status } = useSiteDashboard(siteId ?? null);
  const connectToInstance = useSessionStore((s) => s.connectToInstance);
  const [siteName, setSiteName] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);

  useEffect(() => {
    sessionService
      .listSites()
      .then((sites) => setSiteName(sites.find((s) => s.id === siteId)?.name ?? null))
      .catch(() => setSiteName(null));
  }, [siteId]);

  const summary = useMemo(() => siteSummary(routers), [routers]);
  const groups = useMemo(() => vrrpGroups(routers), [routers]);

  const openRouter = async (instanceId: string) => {
    setOpening(instanceId);
    setOpenError(null);
    try {
      await connectToInstance(instanceId);
      router.push("/");
    } catch (err) {
      setOpenError((err as ApiError).message || t("openFailed"));
      setOpening(null);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-[1800px] space-y-4 p-4 md:p-6">
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="ghost" size="sm" className="gap-2" onClick={() => router.push("/sites")}>
            <ArrowLeft className="h-4 w-4" />
            {t("back")}
          </Button>
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-bold break-words">{siteName ?? t("title")}</h1>
            <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
          </div>
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            <span
              className={cn(
                "h-2 w-2 rounded-full",
                status === "connected" ? "bg-green-500" : "bg-yellow-500 animate-pulse",
              )}
            />
            {t(`stream.${status}`)}
          </span>
        </div>

        {openError && (
          <p className="rounded-md border border-destructive/30 bg-destructive/10 p-2 text-sm text-destructive">
            {openError}
          </p>
        )}

        {routers.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-24 text-sm text-muted-foreground">
            {status === "connected" ? (
              t("empty")
            ) : (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                {t("loading")}
              </>
            )}
          </div>
        ) : (
          <>
            <SiteSummaryTiles summary={summary} />
            <VrrpOverview groups={groups} />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {routers.map((r) => (
                <RouterHealthCard
                  key={r.instance_id}
                  router={r}
                  opening={opening === r.instance_id}
                  onOpen={() => openRouter(r.instance_id)}
                />
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
