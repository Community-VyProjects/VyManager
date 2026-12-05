"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { AlertCircle, Loader2 } from "lucide-react";
import { ndpProxyService, NdpProxyConfig, NumericLeafFlag } from "@/lib/api/ndp-proxy";
import { parseWhole, routeRefreshProblem } from "@/lib/api/ndp-proxy-save-ops";
import type { ApiError } from "@/lib/types/api";

interface NdpProxyGlobalModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: NdpProxyConfig;
  routeRefresh: NumericLeafFlag;
  onSuccess: () => void;
}

export function NdpProxyGlobalModal({
  open,
  onOpenChange,
  config,
  routeRefresh: routeRefreshFlag,
  onSuccess,
}: NdpProxyGlobalModalProps) {
  const t = useTranslations("ndpProxy");
  const tc = useTranslations("common");
  const [routeRefresh, setRouteRefresh] = useState(
    config.route_refresh !== null ? String(config.route_refresh) : ""
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOpenChange = (next: boolean) => {
    if (!next && submitting) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    const problem = routeRefreshProblem(routeRefresh, routeRefreshFlag.range);
    if (problem) {
      setError(t(`global.${problem.key}`, problem.values));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await ndpProxyService.setRouteRefresh(config, parseWhole(routeRefresh));
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError((err as ApiError).message || tc("operationFailed"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("global.title")}</DialogTitle>
          <DialogDescription>
            {t("global.description")}
          </DialogDescription>
        </DialogHeader>

        <ScrollArea className="max-h-[60vh] pr-4">
          <div className="space-y-4 py-1">
            <div className="space-y-1.5">
              <Label htmlFor="route-refresh">{t("global.routeRefresh")}</Label>
              <Input
                id="route-refresh"
                type="number"
                min={routeRefreshFlag.range.min}
                max={routeRefreshFlag.range.max}
                placeholder={t("content.defaultValue", { value: String(routeRefreshFlag.default) })}
                value={routeRefresh}
                onChange={(e) => {
                  setRouteRefresh(e.target.value);
                  setError(null);
                }}
              />
            </div>
          </div>
        </ScrollArea>

        {error && (
          <div className="flex items-start gap-2 rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <span className="whitespace-pre-wrap">{error}</span>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={submitting}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {tc("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
