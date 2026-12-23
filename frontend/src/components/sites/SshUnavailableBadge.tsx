"use client";

import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";

interface SshUnavailableBadgeProps {
  /** Opens the instance's SSH settings. Without it the badge is only a mark: the user may not edit the instance. */
  onOpen?: () => void;
  disabled?: boolean;
}

const TONE = "border-yellow-500/50 text-yellow-700 dark:text-yellow-400";

/** Marks an instance in the list whose SSH login has not worked yet. */
export function SshUnavailableBadge({ onOpen, disabled }: SshUnavailableBadgeProps) {
  const t = useTranslations("sites");
  const label = t("routerAccess.sshUnavailable");
  if (!onOpen) {
    return (
      <Badge variant="outline" className={TONE}>
        {label}
      </Badge>
    );
  }
  return (
    <Badge asChild variant="outline" className={`${TONE} hover:bg-accent disabled:opacity-50`}>
      <button type="button" onClick={onOpen} disabled={disabled}>
        {label}
      </button>
    </Badge>
  );
}
