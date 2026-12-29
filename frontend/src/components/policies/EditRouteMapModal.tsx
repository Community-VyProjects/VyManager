"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { routeMapService, type RouteMap, type RouteMapCapabilities } from "@/lib/api/route-map";
import { mapFormFrom, routeMapProblem, type RouteMapForm } from "@/lib/api/route-map-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { isDescriptionProblem } from "@/lib/validators/description";

interface EditRouteMapModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  routeMap: RouteMap;
  capabilities: RouteMapCapabilities;
}

/** The route-map's own leaves (its description); rules are edited from the table. */
export function EditRouteMapModal({ open, onOpenChange, onSuccess, routeMap, capabilities }: EditRouteMapModalProps) {
  const t = useTranslations("routeMap");
  const tc = useTranslations("common");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<RouteMapForm>(() => mapFormFrom(routeMap));

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const issue = routeMapProblem(form, null, capabilities);
    if (issue) {
      const { problem: key, params } = issue;
      setError(isDescriptionProblem(key) ? tc(key, params) : t(`mapErrors.${key}`, params));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await routeMapService.updateRouteMap(routeMap, form);
    } catch (err) {
      setError(caughtMessage(err, t("edit.failed")));
      return;
    } finally {
      setSaving(false);
    }
    onOpenChange(false);
    onSuccess();
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("edit.title")}</DialogTitle>
          <DialogDescription>{t("edit.description", { name: routeMap.name })}</DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="min-w-0 space-y-4">
          <fieldset disabled={saving} className="min-w-0 space-y-2">
            <Label htmlFor="route-map-edit-description">{tc("description")}</Label>
            <Input
              id="route-map-edit-description"
              value={form.description}
              maxLength={capabilities.description_max_length}
              onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
            />
          </fieldset>

          <FormErrorLine message={error} />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? tc("saving") : tc("saveChanges")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
