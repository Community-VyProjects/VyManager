"use client";

import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { useTranslations } from "next-intl";
import { routeMapService } from "@/lib/api/route-map";
import { staticRoutesService } from "@/lib/api/static-routes";
import { caughtMessage } from "@/lib/api-error";
import { isRefused } from "@/lib/refused-reads";

interface StaticRouteMapModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  /** `protocols static route-map` as loaded ("" when unset). */
  current: string;
}

export function StaticRouteMapModal({ open, onOpenChange, onSuccess, current }: StaticRouteMapModalProps) {
  const t = useTranslations("staticRoutes");
  const tc = useTranslations("common");
  const [value, setValue] = useState(current);
  const [names, setNames] = useState<string[]>([]);
  const [namesError, setNamesError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const seedKey = open ? current : null;
  const [seed, setSeed] = useState(seedKey);
  if (seedKey !== seed) {
    setSeed(seedKey);
    setValue(current);
    setError(null);
    setNamesError(null);
  }

  useEffect(() => {
    if (!open) return;
    let live = true;
    // Route-maps are their own feature: a 403 leaves the picker empty, any other failure says so.
    routeMapService
      .getConfig()
      .then((config) => {
        if (!live) return;
        setNames(config.route_maps.map((routeMap) => routeMap.name));
        setNamesError(null);
      })
      .catch((err: unknown) => {
        if (!live) return;
        setNames([]);
        setNamesError(isRefused(err) ? null : t("routeMap.loadRouteMapsFailed"));
      });
    return () => {
      live = false;
    };
  }, [open, t]);

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      await staticRoutesService.saveRouteMap(current, value);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("routeMap.saveFailed")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("routeMap.title")}</DialogTitle>
          <DialogDescription>{t("routeMap.description")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          <FormErrorLine message={namesError} />
          <FormErrorLine message={error} />
          <div className="space-y-2">
            <Label htmlFor="static-route-map">{t("routeMap.label")}</Label>
            <NamedListSelect id="static-route-map" value={value} names={names} onValueChange={setValue} />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {tc("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
