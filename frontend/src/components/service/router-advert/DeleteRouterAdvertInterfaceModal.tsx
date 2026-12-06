"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { AlertCircle, Loader2 } from "lucide-react";
import { routerAdvertService } from "@/lib/api/router-advert";
import { thrownMessage } from "@/lib/api-error";

interface DeleteRouterAdvertInterfaceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  interfaceName: string;
  /** Every configured RA interface; deleting the only one removes the whole service. */
  configuredNames: string[];
  prefixCount: number;
  routeCount: number;
  nat64Count: number;
  onSuccess: () => void;
}

export function DeleteRouterAdvertInterfaceModal({
  open,
  onOpenChange,
  interfaceName,
  configuredNames,
  prefixCount,
  routeCount,
  nat64Count,
  onSuccess,
}: DeleteRouterAdvertInterfaceModalProps) {
  const t = useTranslations("routerAdvert");
  const tc = useTranslations("common");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const handleDelete = async () => {
    setLoading(true);
    setError(null);
    try {
      await routerAdvertService.deleteInterface(interfaceName, configuredNames);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(thrownMessage(err, tc("operationFailed")));
    } finally {
      setLoading(false);
    }
  };

  const counts: string[] = [];
  if (prefixCount > 0) counts.push(t("delete.prefixCount", { count: prefixCount }));
  if (routeCount > 0) counts.push(t("delete.routeCount", { count: routeCount }));
  if (nat64Count > 0) counts.push(t("delete.nat64Count", { count: nat64Count }));

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("delete.title")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t.rich("delete.description", {
              name: interfaceName,
              mono: (chunks) => <span className="font-mono font-semibold">{chunks}</span>,
            })}
            {counts.length > 0 && (
              <>
                {" "}{t("delete.alsoRemove", { items: counts.join(t("delete.separator")) })}
              </>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {error && (
          <div className="flex items-start gap-2 rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <span className="whitespace-pre-wrap">{error}</span>
          </div>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel disabled={loading}>{tc("cancel")}</AlertDialogCancel>
          <AlertDialogAction
            onClick={(e) => {
              e.preventDefault();
              void handleDelete();
            }}
            disabled={loading}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {t("delete.remove")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
