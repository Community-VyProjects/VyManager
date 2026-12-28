"use client";

import { useTranslations } from "next-intl";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useDashboardData } from "@/contexts/DashboardDataContext";

/** A card's live/paused switch. It spins while the dashboard stream is connected. */
export function CardLiveButton({
  live,
  onLiveChange,
  showLabel = true,
}: {
  live: boolean;
  onLiveChange: (live: boolean) => void;
  showLabel?: boolean;
}) {
  const t = useTranslations("dashboard");
  const { status } = useDashboardData();
  return (
    <Button
      variant={live ? "default" : "outline"}
      size="sm"
      onClick={() => onLiveChange(!live)}
      title={live ? t("stream.liveVia", { status: t(`stream.status.${status}`) }) : t("stream.paused")}
    >
      <RefreshCw className={`h-4 w-4 ${showLabel ? "mr-1" : ""} ${live && status === "connected" ? "animate-spin" : ""}`} />
      {showLabel ? (live ? t("stream.live") : t("stream.paused")) : null}
    </Button>
  );
}
