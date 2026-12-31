import type { useTranslations } from "next-intl";

/** How long ago a WireGuard handshake was, in its two largest units. */
export function handshakeAge(seconds: number, t: ReturnType<typeof useTranslations<"wireguard">>): string {
  if (seconds < 60) return t("page.handshake.seconds", { count: seconds });

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    const rest = seconds % 60;
    return rest ? t("page.handshake.minutesSeconds", { minutes, seconds: rest }) : t("page.handshake.minutes", { count: minutes });
  }

  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const rest = minutes % 60;
    return rest ? t("page.handshake.hoursMinutes", { hours, minutes: rest }) : t("page.handshake.hours", { count: hours });
  }

  const days = Math.floor(hours / 24);
  const rest = hours % 24;
  return rest ? t("page.handshake.daysHours", { days, hours: rest }) : t("page.handshake.days", { count: days });
}
