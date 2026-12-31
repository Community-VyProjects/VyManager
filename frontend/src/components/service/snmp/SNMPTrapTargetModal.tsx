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
import { Input } from "@/components/ui/input";
import { SecretInput } from "@/components/ui/secret-input";
import { Label } from "@/components/ui/label";
import { Loader2 } from "lucide-react";
import { snmpService, SNMPCapabilities, SNMPTrapTarget } from "@/lib/api/snmp";
import {
  isSnmpMaskProblem,
  isSnmpSharedProblem,
  normalizeTrapTargetDraft,
  snmpTrapTargetDraft,
  snmpTrapTargetProblem,
  snmpTrapTargetSaveOps,
  type SNMPTrapTargetDraft,
} from "@/lib/api/snmp-save-ops";
import { useSnmpMaskText } from "./useSnmpMaskText";
import { caughtMessage } from "@/lib/api-error";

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
  const maskText = useSnmpMaskText();
  const isEdit = entry !== null;
  const { default_port } = capabilities.features.trap_target;
  const stored = !!entry?.community;
  const [draft, setDraft] = useState<SNMPTrapTargetDraft>(() => snmpTrapTargetDraft(entry));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<SNMPTrapTargetDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const issue = snmpTrapTargetProblem(entry, draft, existingAddresses, capabilities);
  const problemText = issue && (isSnmpMaskProblem(issue)
    ? maskText(issue)
    : issue.problem === "portRange" ? tc("rangeError", { field: tc("port"), ...issue.params })
    : t(isSnmpSharedProblem(issue.problem) ? `errors.${issue.problem}` : `trap.errors.${issue.problem}`, issue.params));
  const hasChanges = snmpTrapTargetSaveOps(entry, normalizeTrapTargetDraft(draft)).length > 0;

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    if (issue || !hasChanges) return;
    setSaving(true);
    setError(null);
    try {
      await snmpService.saveTrapTarget(entry, normalizeTrapTargetDraft(draft));
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, t("trap.saveFailed")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("trap.editTitle") : t("trap.addTitle")}</DialogTitle>
          <DialogDescription>{t("trap.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={saving} className="space-y-4 py-1 min-w-0">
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
            <SecretInput
              id="trap-community"
              placeholder={stored ? t("trap.communityKeep") : t("trap.communityPlaceholder")}
              value={draft.community}
              onChange={(e) => update({ community: e.target.value })}
            />
          </div>
          <NumberField
            id="trap-port"
            className="space-y-1.5"
            label={tc("port")}
            range={capabilities.ranges.trap_port}
            placeholder={tc("defaultPlaceholder", { value: default_port })}
            value={draft.port}
            onChange={(port) => update({ port })}
          />
        </fieldset>

        <FormErrorLine message={problemText ?? error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={saving || !!issue || !hasChanges}>
            {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {isEdit ? tc("save") : tc("add")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
