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
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NumberField } from "@/components/ui/number-field";
import { Loader2 } from "lucide-react";
import { ndpProxyService, NdpProxyCapabilities, NdpProxyConfig } from "@/lib/api/ndp-proxy";
import { routeRefreshProblem } from "@/lib/api/ndp-proxy-save-ops";
import { parseWhole } from "@/lib/validators/number-range";
import { caughtMessage } from "@/lib/api-error";

interface NdpProxyGlobalModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: NdpProxyConfig;
  capabilities: NdpProxyCapabilities;
  onSuccess: () => void;
}

export function NdpProxyGlobalModal({
  open,
  onOpenChange,
  config,
  capabilities,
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
    const problem = routeRefreshProblem(routeRefresh, capabilities.ranges.route_refresh);
    if (problem) {
      setError(tc("rangeError", { field: t("global.routeRefresh"), ...problem.values }));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await ndpProxyService.setRouteRefresh(config, parseWhole(routeRefresh));
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, tc("operationFailed")));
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

        <fieldset disabled={submitting} className="space-y-4 py-1 min-w-0">
          <NumberField
            id="route-refresh"
            className="space-y-1.5"
            label={t("global.routeRefresh")}
            range={capabilities.ranges.route_refresh}
            placeholder={tc("defaultPlaceholder", { value: String(capabilities.features.route_refresh.default) })}
            value={routeRefresh}
            onChange={(value) => {
              setRouteRefresh(value);
              setError(null);
            }}
          />
        </fieldset>

        <FormErrorLine message={error} />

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
