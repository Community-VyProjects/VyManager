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
import { snmpService, SNMPScriptExtension } from "@/lib/api/snmp";
import {
  normalizeScriptExtensionDraft,
  snmpScriptExtensionDraft,
  snmpScriptExtensionProblem,
  snmpScriptExtensionSaveOps,
  type SNMPScriptExtensionDraft,
} from "@/lib/api/snmp-save-ops";
import { thrownMessage } from "@/lib/api-error";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null for Add. */
  entry: SNMPScriptExtension | null;
  /** The configured extension names (Add rejects a taken one). */
  existingNames: string[];
  onSuccess: () => void;
}

export function SNMPScriptExtensionModal({ open, onOpenChange, entry, existingNames, onSuccess }: Props) {
  const t = useTranslations("snmp");
  const tc = useTranslations("common");
  const isEdit = entry !== null;
  const [draft, setDraft] = useState<SNMPScriptExtensionDraft>(() => snmpScriptExtensionDraft(entry));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<SNMPScriptExtensionDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const problem = snmpScriptExtensionProblem(entry, draft, existingNames);
  const hasChanges = snmpScriptExtensionSaveOps(entry, normalizeScriptExtensionDraft(draft)).length > 0;

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    if (problem || !hasChanges) return;
    setSaving(true);
    setError(null);
    try {
      await snmpService.saveScriptExtension(entry, normalizeScriptExtensionDraft(draft));
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(thrownMessage(err, t("extension.saveFailed")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("extension.editTitle") : t("extension.addTitle")}</DialogTitle>
          <DialogDescription>{t("extension.description")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div className="space-y-1.5">
            <Label htmlFor="ext-name">{t("extension.name")}</Label>
            <Input
              id="ext-name"
              placeholder={t("extension.namePlaceholder")}
              value={draft.name}
              onChange={(e) => update({ name: e.target.value })}
              disabled={isEdit}
              className={isEdit ? "font-mono bg-muted" : "font-mono"}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ext-script">{t("content.script")}</Label>
            <Input
              id="ext-script"
              placeholder={t("extension.scriptPlaceholder")}
              value={draft.script}
              onChange={(e) => update({ script: e.target.value })}
              className="font-mono"
            />
            <p className="text-xs text-muted-foreground">
              {t.rich("extension.scriptHelp", {
                code: (chunks) => <span className="font-mono">{chunks}</span>,
              })}
            </p>
          </div>
        </div>

        {(problem || error) && (
          <div className="flex items-start gap-2 rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <span className="whitespace-pre-wrap">
              {problem ? t(`extension.errors.${problem.key}`, problem.values) : error}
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
