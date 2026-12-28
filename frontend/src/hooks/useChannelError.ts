"use client";

import { useTranslations } from "next-intl";
import { useDashboardData } from "@/contexts/DashboardDataContext";
import type { DashboardChannel } from "@/hooks/useDashboardSSE";

/** Why the last read of a card's channel failed, with the router's own text; null once a read is good again. */
export function useChannelError(channel: DashboardChannel): string | null {
  const t = useTranslations("dashboard");
  const { channelErrors } = useDashboardData();
  const detail = channelErrors[channel];
  if (detail === undefined) return null;
  return [t("stream.readFailed"), detail].filter(Boolean).join("\n");
}
