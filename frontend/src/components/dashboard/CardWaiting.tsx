"use client";

import { useTranslations } from "next-intl";

/** In place of a card's readings before its first payload. Under a stream error the error says enough. */
export function CardWaiting({ live, error }: { live: boolean; error: string | null }) {
  const t = useTranslations("dashboard");
  if (error !== null) return null;
  return (
    <div className="px-4 py-6 text-center text-muted-foreground text-sm">
      {live ? t("stream.loading") : t("stream.noData")}
    </div>
  );
}
