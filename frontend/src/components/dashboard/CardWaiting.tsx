"use client";

import { useTranslations } from "next-intl";
import { useDashboardData } from "@/contexts/DashboardDataContext";

/** In place of a card's readings while there are none. Under a stream error the error says enough. */
export function CardWaiting({ live, error }: { live: boolean; error: string | null }) {
  const t = useTranslations("dashboard");
  const tc = useTranslations("common");
  const { status } = useDashboardData();
  if (error !== null) return null;
  return (
    <div className="px-4 py-6 text-center text-muted-foreground text-sm">
      {!live ? t("stream.noData") : status === "error" ? t("stream.status.error") : tc("loading")}
    </div>
  );
}
