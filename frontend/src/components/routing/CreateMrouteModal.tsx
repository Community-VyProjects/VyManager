"use client";

import { useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { useTranslations } from "next-intl";
import { staticRoutesService, type MulticastRoute } from "@/lib/api/static-routes";
import {
  DISTANCE_RANGE,
  emptyMrouteTarget,
  mrouteFields,
  mrouteProblem,
  type MrouteFeatures,
  type MrouteFields,
  type MrouteProblem,
  type MrouteTargetFields,
} from "@/lib/api/static-routes-save-ops";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { caughtMessage } from "@/lib/api-error";
import { lockedIdentity, modalIsEdit } from "@/lib/modal-mode";

interface CreateMrouteModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  existing?: MulticastRoute | null;
  features: MrouteFeatures;
  /** Prefixes the device already has. */
  configured: string[];
}

type TargetList = "nextHops" | "interfaces";

export function CreateMrouteModal({
  open,
  onOpenChange,
  onSuccess,
  existing,
  features,
  configured,
}: CreateMrouteModalProps) {
  const t = useTranslations("routingExtras");
  const ts = useTranslations("staticRoutes");
  const tc = useTranslations("common");
  const isEdit = modalIsEdit(existing);
  const initial = useMemo(() => mrouteFields(existing), [existing]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<MrouteFields>(initial);

  const seedKey = open ? JSON.stringify(initial) : "";
  const [seed, setSeed] = useState(seedKey);
  if (seedKey !== seed) {
    setSeed(seedKey);
    setDraft(initial);
    setError(null);
  }

  const handleOpenChange = (next: boolean) => {
    if (!next && loading) return;
    onOpenChange(next);
  };

  const lockedPrefix = lockedIdentity(existing, (route) => route.prefix, draft.prefix);

  const addTarget = (list: TargetList) =>
    setDraft((d) => ({ ...d, [list]: [...d[list], emptyMrouteTarget()] }));
  const removeTarget = (list: TargetList, index: number) =>
    setDraft((d) => ({ ...d, [list]: d[list].filter((_, i) => i !== index) }));
  const updateTarget = (list: TargetList, index: number, fields: Partial<MrouteTargetFields>) =>
    setDraft((d) => ({ ...d, [list]: d[list].map((row, i) => (i === index ? { ...row, ...fields } : row)) }));

  const problemMessage = (problem: MrouteProblem): string => {
    switch (problem.key) {
      case "range":
        return problem.name
          ? t("validation.distanceRangeNamed", { min: problem.min, max: problem.max, name: problem.name })
          : t("validation.distanceRange", { min: problem.min, max: problem.max });
      case "nextHopDuplicate":
      case "interfaceDuplicate":
        return t(`validation.${problem.key}`, { name: problem.name });
      case "nextHopAddressRequired":
        return t("validation.nextHopAddressRequired");
      case "mrouteExists":
      case "nextHopAddressInvalid":
        return t(`mrouteModal.${problem.key}`, { name: problem.name });
      case "prefixRequired":
        return t("mrouteModal.prefixRequired");
      case "prefixInvalid":
        return t("mrouteModal.invalidPrefix");
      case "targetRequired":
        return t("mrouteModal.nextHopOrInterfaceRequired");
      default:
        return t("mrouteModal.interfaceRequired");
    }
  };

  const handleSubmit = async () => {
    const problem = mrouteProblem(isEdit ? initial : null, draft, configured, features);
    if (problem) {
      setError(problemMessage(problem));
      return;
    }
    const failed = isEdit ? t("mrouteModal.updateFailed") : t("mrouteModal.createFailed");
    setError(null);
    setLoading(true);
    try {
      await staticRoutesService.saveMroute(isEdit ? existing : null, draft, features);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, failed));
    } finally {
      setLoading(false);
    }
  };

  const disableToggle = (list: TargetList, index: number, row: MrouteTargetFields) =>
    features.mroute && (
      <div className="flex items-center gap-2">
        <Checkbox
          id={`${list}-disable-${index}`}
          checked={row.disable}
          onCheckedChange={(checked) => updateTarget(list, index, { disable: checked === true })}
        />
        <Label htmlFor={`${list}-disable-${index}`} className="text-sm">{t("shared.disable")}</Label>
      </div>
    );

  const distanceInput = (list: TargetList, index: number, row: MrouteTargetFields) => (
    <div className="flex items-center gap-1">
      <Label htmlFor={`${list}-distance-${index}`} className="text-xs text-muted-foreground">
        {t("shared.distance")}
      </Label>
      <Input
        id={`${list}-distance-${index}`}
        type="number"
        min={DISTANCE_RANGE.min}
        max={DISTANCE_RANGE.max}
        placeholder={tc("rangePlaceholder", { min: DISTANCE_RANGE.min, max: DISTANCE_RANGE.max })}
        value={row.distance}
        onChange={(e) => updateTarget(list, index, { distance: e.target.value })}
        className="w-20"
      />
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("mrouteModal.editTitle") : t("mrouteModal.title")}</DialogTitle>
          <DialogDescription>
            {isEdit ? t("mrouteModal.editDescription", { prefix: existing.prefix }) : t("mrouteModal.description")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          <FormErrorLine message={error} />

          <div className="space-y-2">
            <Label htmlFor="prefix">{t("mrouteModal.prefixCidr")}</Label>
            <Input
              id="prefix"
              placeholder={ts("modal.example", { value: "224.0.0.0/4" })}
              value={lockedPrefix.value}
              disabled={lockedPrefix.disabled}
              className={lockedPrefix.disabled ? "bg-muted" : undefined}
              onChange={(e) => setDraft((d) => ({ ...d, prefix: e.target.value }))}
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">{t("shared.nextHops")}</p>
              <Button type="button" variant="outline" size="sm" onClick={() => addTarget("nextHops")}>
                <Plus className="h-4 w-4 mr-1" />
                {tc("add")}
              </Button>
            </div>
            {draft.nextHops.map((nh, index) => (
              <div key={index} className="border rounded-lg p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <Input
                    aria-label={t("shared.nextHopAddress")}
                    placeholder={ts("modal.example", { value: "192.0.2.1" })}
                    value={nh.name}
                    onChange={(e) => updateTarget("nextHops", index, { name: e.target.value })}
                    className="flex-1"
                  />
                  {distanceInput("nextHops", index, nh)}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={tc("delete")}
                    onClick={() => removeTarget("nextHops", index)}
                  >
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </div>
                {disableToggle("nextHops", index, nh)}
              </div>
            ))}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">{t("shared.interfaces")}</p>
              <Button type="button" variant="outline" size="sm" onClick={() => addTarget("interfaces")}>
                <Plus className="h-4 w-4 mr-1" />
                {tc("add")}
              </Button>
            </div>
            {draft.interfaces.map((iface, index) => (
              <div key={index} className="border rounded-lg p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <Label htmlFor={`mroute-iface-${index}`} className="sr-only">
                    {t("shared.interface")}
                  </Label>
                  <InterfaceSelect
                    id={`mroute-iface-${index}`}
                    value={iface.name}
                    onValueChange={(value) => updateTarget("interfaces", index, { name: value })}
                    className="flex-1"
                    placeholder={tc("selectInterface")}
                  />
                  {distanceInput("interfaces", index, iface)}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={tc("delete")}
                    onClick={() => removeTarget("interfaces", index)}
                  >
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </div>
                {disableToggle("interfaces", index, iface)}
              </div>
            ))}
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {isEdit ? tc("saveChanges") : t("shared.createRoute")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
