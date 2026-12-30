"use client";

import { useTranslations } from "next-intl";
import { AlertTriangle, ArrowUpCircle, CheckCircle2, MinusCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { InstanceUpdateStatus } from "@/lib/api/system-updates";

interface UpdateStatusBadgeProps {
  update: Pick<InstanceUpdateStatus, "status" | "update_available" | "available_version">;
}

/** What a router's update check said, in the site's list and on the router's own settings. */
export function UpdateStatusBadge({ update }: UpdateStatusBadgeProps) {
  const t = useTranslations("sites");
  const tc = useTranslations("common");
  switch (update.status) {
    case "ok":
      return update.update_available ? (
        <Badge variant="secondary" className="bg-amber-500/15 text-amber-600 dark:text-amber-400">
          <ArrowUpCircle className="h-3 w-3" />
          {update.available_version ?? t("updates.updateAvailable")}
        </Badge>
      ) : (
        <Badge variant="secondary" className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="h-3 w-3" />
          {t("updates.upToDate")}
        </Badge>
      );
    case "not_configured":
      return (
        <Badge variant="outline" className="text-muted-foreground">
          <MinusCircle className="h-3 w-3" />
          {tc("notConfigured")}
        </Badge>
      );
    case "inactive":
      return (
        <Badge variant="outline" className="text-muted-foreground">
          <MinusCircle className="h-3 w-3" />
          {t("reachability.inactive")}
        </Badge>
      );
    case "check_failed":
    case "error":
      return (
        <Badge variant="secondary" className="bg-destructive/15 text-destructive">
          <AlertTriangle className="h-3 w-3" />
          {t("updates.checkFailed")}
        </Badge>
      );
    case "unreachable":
      return (
        <Badge variant="secondary" className="bg-destructive/15 text-destructive">
          <AlertTriangle className="h-3 w-3" />
          {t("reachability.unreachable")}
        </Badge>
      );
  }
}
