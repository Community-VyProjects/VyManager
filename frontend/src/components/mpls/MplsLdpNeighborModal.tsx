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
import { Input } from "@/components/ui/input";
import { SecretInput } from "@/components/ui/secret-input";
import { Label } from "@/components/ui/label";
import { Loader2 } from "lucide-react";
import { mplsService, type MplsLdpNeighbor, type MplsRanges } from "@/lib/api/mpls";
import {
  mplsLdpNeighborDraft,
  mplsLdpNeighborProblem,
  mplsLdpNeighborSaveOps,
  normalizeLdpNeighborDraft,
  type MplsLdpNeighborDraft,
} from "@/lib/api/mpls-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { isSecretMaskProblem } from "@/lib/save-ops";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NumberField } from "@/components/ui/number-field";
import { MplsReadOnlyValue } from "./MplsFields";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null for Add. */
  entry: MplsLdpNeighbor | null;
  /** The configured neighbor addresses (Add rejects a taken one). */
  existingAddresses: string[];
  ranges: MplsRanges;
  onSuccess: () => void;
}

export function MplsLdpNeighborModal({ open, onOpenChange, entry, existingAddresses, ranges, onSuccess }: Props) {
  const t = useTranslations("mpls");
  const tc = useTranslations("common");
  const isEdit = entry !== null;
  const [draft, setDraft] = useState<MplsLdpNeighborDraft>(() => mplsLdpNeighborDraft(entry));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const problem = mplsLdpNeighborProblem(entry, draft, existingAddresses, ranges);
  const hasChanges = mplsLdpNeighborSaveOps(entry, normalizeLdpNeighborDraft(draft)).length > 0;

  const update = (patch: Partial<MplsLdpNeighborDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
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
      await mplsService.saveLdpNeighbor(entry, normalizeLdpNeighborDraft(draft));
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, t("errors.saveLdpNeighbor")));
    } finally {
      setSaving(false);
    }
  };

  const problemText = problem && (isSecretMaskProblem(problem.key)
    ? tc(problem.key, { field: t("neighbors.password") })
    : t(`problems.${problem.key}`, problem.values));

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("neighborModal.editTitle") : t("neighborModal.addTitle")}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {isEdit ? (
            <MplsReadOnlyValue label={t("neighborModal.peerIpv4Address")} value={entry.address} />
          ) : (
            <div className="space-y-1.5">
              <Label htmlFor="ldp-neighbor-addr">{t("neighborModal.peerIpv4Address")}</Label>
              <Input
                id="ldp-neighbor-addr"
                value={draft.address}
                onChange={(e) => update({ address: e.target.value })}
                placeholder={t("general.ipv4Placeholder")}
                className="font-mono"
                disabled={saving}
              />
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="ldp-neighbor-pw">{t("neighbors.password")}</Label>
            <SecretInput
              id="ldp-neighbor-pw"
              value={draft.password}
              onChange={(e) => update({ password: e.target.value })}
              disabled={saving}
            />
          </div>

          <NumberField
            className="space-y-1.5"
            id="ldp-neighbor-holdtime"
            label={t("neighborModal.sessionHoldtimeSeconds")}
            value={draft.session_holdtime}
            onChange={(value) => update({ session_holdtime: value })}
            range={ranges.session_holdtime}
            placeholder={tc("default")}
            disabled={saving}
          />

          <NumberField
            className="space-y-1.5"
            id="ldp-neighbor-ttl"
            label={t("neighborModal.ttlSecurityHops")}
            value={draft.ttl_security}
            onChange={(value) => update({ ttl_security: value })}
            range={ranges.ttl_security_hops}
            disabled={saving}
          />
        </div>

        <FormErrorLine message={problemText ?? error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={saving || !!problem || !hasChanges}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {isEdit ? tc("save") : tc("add")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
