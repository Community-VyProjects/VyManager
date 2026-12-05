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
import { AlertCircle, Loader2 } from "lucide-react";
import { snmpService, SNMPCapabilities, SNMPTrapTarget } from "@/lib/api/snmp";
import {
  MASKED_SECRET,
  normalizeTrapTargetDraft,
  snmpTrapTargetDraft,
  snmpTrapTargetProblem,
  snmpTrapTargetSaveOps,
  type SNMPTrapTargetDraft,
} from "@/lib/api/snmp-save-ops";
import { thrownMessage } from "@/lib/api-error";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null for Add. */
  entry: SNMPTrapTarget | null;
  /** The configured v1/v2c trap targets (Add rejects a taken one). */
  existingAddresses: string[];
  capabilities: SNMPCapabilities;
  onSuccess: () => void;
}

export function SNMPTrapTargetModal({ open, onOpenChange, entry, existingAddresses, capabilities, onSuccess }: Props) {
  const t = useTranslations("snmp");
  const tc = useTranslations("common");
  const isEdit = entry !== null;
  const { default_port, port_range } = capabilities.features.trap_target;
  const stored = entry?.community === MASKED_SECRET;
  const [draft, setDraft] = useState<SNMPTrapTargetDraft>(() => snmpTrapTargetDraft(entry));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<SNMPTrapTargetDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const problem = snmpTrapTargetProblem(entry, draft, existingAddresses, capabilities);
  const hasChanges = snmpTrapTargetSaveOps(entry, normalizeTrapTargetDraft(draft)).length > 0;

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    if (problem || !hasChanges) return;
    setSaving(true);
    setError(null);
    try {
      await snmpService.saveTrapTarget(entry, normalizeTrapTargetDraft(draft));
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(thrownMessage(err, t("trap.saveFailed")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("trap.editTitle") : t("trap.addTitle")}</DialogTitle>
          <DialogDescription>{t("trap.description")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div className="space-y-1.5">
            <Label htmlFor="trap-address">{t("trap.targetAddress")}</Label>
            <Input
              id="trap-address"
              placeholder={t("trap.addressPlaceholder")}
              value={draft.address}
              onChange={(e) => update({ address: e.target.value })}
              disabled={isEdit}
              className={isEdit ? "font-mono bg-muted" : "font-mono"}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="trap-community">{t("content.community")}</Label>
            <Input
              id="trap-community"
              type="password"
              autoComplete="new-password"
              placeholder={stored ? t("trap.communityKeep") : t("trap.communityPlaceholder")}
              value={draft.community}
              onChange={(e) => update({ community: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="trap-port">{t("content.port")}</Label>
            <Input
              id="trap-port"
              type="number"
              inputMode="numeric"
              min={port_range.min}
              max={port_range.max}
              placeholder={t("general.defaultValue", { value: default_port })}
              value={draft.port}
              onChange={(e) => update({ port: e.target.value })}
            />
          </div>
        </div>

        {(problem || error) && (
          <div className="flex items-start gap-2 rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <span className="whitespace-pre-wrap">
              {problem ? t(`trap.errors.${problem.key}`, problem.values) : error}
            </span>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={saving || !!problem || !hasChanges}>
            {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {isEdit ? tc("save") : tc("add")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
