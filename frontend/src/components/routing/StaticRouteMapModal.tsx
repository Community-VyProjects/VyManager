"use client";

import { useState } from "react";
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
import { staticRoutesService } from "@/lib/api/static-routes";
import { caughtMessage } from "@/lib/api-error";
import { usePickLists } from "@/hooks/usePickLists";

const PICKS = ["routeMaps"] as const;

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
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { lists, error: namesError } = usePickLists(PICKS, open);

  const seedKey = open ? current : null;
  const [seed, setSeed] = useState(seedKey);
  if (seedKey !== seed) {
    setSeed(seedKey);
    setValue(current);
    setError(null);
  }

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
          <div className="space-y-2">
            <Label htmlFor="static-route-map">{t("routeMap.label")}</Label>
            <NamedListSelect id="static-route-map" value={value} names={lists.routeMaps} disabled={saving} onValueChange={setValue} />
          </div>
        </div>

        <FormErrorLine message={error} />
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
