"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2 } from "lucide-react";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { mplsService, type MplsLdpConfig, type MplsRanges } from "@/lib/api/mpls";
import {
  FAMILY_LABELS,
  MPLS_FAMILIES,
  mplsLdpTargetedDraft,
  mplsLdpTargetedProblem,
  mplsLdpTargetedSaveOps,
  mplsLdpTargetedWithPending,
  NO_TARGETED_PENDING,
  normalizeLdpTargetedDraft,
  type MplsFamily,
  type MplsLdpTargetedDraft,
  type MplsLdpTargetedPending,
  type MplsTargetedDraft,
} from "@/lib/api/mpls-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NumberField } from "@/components/ui/number-field";
import { listEditor } from "@/lib/multi-value-pending";
import { canonicalPrefix } from "@/lib/validators/ip-address";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ldp: MplsLdpConfig;
  ranges: MplsRanges;
  onSuccess: () => void;
}

/** `ldp targeted-neighbor ipv4` and `ipv6` in one save. */
export function MplsLdpTargetedModal({ open, onOpenChange, ldp, ranges, onSuccess }: Props) {
  const t = useTranslations("mpls");
  const tc = useTranslations("common");
  const [draft, setDraft] = useState<MplsLdpTargetedDraft>(() => mplsLdpTargetedDraft(ldp));
  const [pending, setPending] = useState<MplsLdpTargetedPending>(NO_TARGETED_PENDING);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // An address typed but not added is checked and saved too.
  const saved = mplsLdpTargetedWithPending(draft, pending);
  const problem = mplsLdpTargetedProblem(ldp, saved, ranges);
  const hasChanges = mplsLdpTargetedSaveOps(ldp, normalizeLdpTargetedDraft(saved)).length > 0;
  const editList = listEditor(() => setError(null));

  const update = (family: MplsFamily, patch: Partial<MplsTargetedDraft>) => {
    setDraft((prev) => ({ ...prev, [family]: { ...prev[family], ...patch } }));
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    if (problem || !hasChanges) return;
    setSaving(true);
    setError(null);
    try {
      await mplsService.saveLdpTargeted(ldp, normalizeLdpTargetedDraft(saved));
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, t("errors.saveLdpTargeted")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("targetedModal.title")}</DialogTitle>
        </DialogHeader>

        <div className="space-y-6 py-2">
          {MPLS_FAMILIES.map((family) => {
            const label = FAMILY_LABELS[family];
            const value = draft[family];
            return (
              <fieldset key={family} className="space-y-4" disabled={saving}>
                <div className="flex items-center gap-3">
                  <Checkbox
                    id={`targeted-enable-${family}`}
                    checked={value.enable}
                    onCheckedChange={(checked) => update(family, { enable: checked === true })}
                  />
                  <Label htmlFor={`targeted-enable-${family}`} className="cursor-pointer">
                    {t("targetedModal.enable", { family: label })}
                  </Label>
                </div>

                <MultiValueInput
                  label={t("targetedModal.addresses", { family: label })}
                  values={value.addresses}
                  onChange={(addresses) => update(family, { addresses })}
                  draft={pending[family]}
                  onDraftChange={editList((text: string) => setPending((prev) => ({ ...prev, [family]: text })))}
                  compareKey={canonicalPrefix}
                  placeholder={family === "ipv4" ? t("general.ipv4Placeholder") : t("general.ipv6Placeholder")}
                />

                <div className="grid grid-cols-2 gap-4">
                  <NumberField
                    className="space-y-1.5"
                    id={`targeted-holdtime-${family}`}
                    label={t("targeted.helloHoldtime")}
                    value={value.hello_holdtime}
                    onChange={(hello_holdtime) => update(family, { hello_holdtime })}
                    range={ranges.hello_timer}
                    placeholder={tc("default")}
                  />
                  <NumberField
                    className="space-y-1.5"
                    id={`targeted-interval-${family}`}
                    label={t("targeted.helloInterval")}
                    value={value.hello_interval}
                    onChange={(hello_interval) => update(family, { hello_interval })}
                    range={ranges.hello_timer}
                    placeholder={tc("default")}
                  />
                </div>
              </fieldset>
            );
          })}
        </div>

        <FormErrorLine message={problem ? t(`problems.${problem.key}`, problem.values) : error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={saving || !!problem || !hasChanges}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {tc("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
