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
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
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
                {" "}{t("delete.alsoRemove", { items: counts.join(t("shared.separator")) })}
              </>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <FormErrorLine message={error} />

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
