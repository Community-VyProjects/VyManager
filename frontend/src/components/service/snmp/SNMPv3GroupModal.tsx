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
import { NamedListSelect } from "@/components/ui/named-list-select";
import { AlertCircle, Loader2 } from "lucide-react";
import { snmpService, SNMPCapabilities, SNMPv3Group } from "@/lib/api/snmp";
import {
  normalizeV3GroupDraft,
  snmpV3GroupDraft,
  snmpV3GroupProblem,
  snmpV3GroupSaveOps,
  type SNMPv3GroupDraft,
} from "@/lib/api/snmp-save-ops";
import { thrownMessage } from "@/lib/api-error";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null for Add. */
  entry: SNMPv3Group | null;
  /** The configured group names (Add rejects a taken one). */
  existingNames: string[];
  /** The configured view names (a group needs an existing view). */
  viewNames: string[];
  capabilities: SNMPCapabilities;
  onSuccess: () => void;
}

export function SNMPv3GroupModal({
  open,
  onOpenChange,
  entry,
  existingNames,
  viewNames,
  capabilities,
  onSuccess,
}: Props) {
  const t = useTranslations("snmp");
  const tc = useTranslations("common");
  const isEdit = entry !== null;
  const v3 = capabilities.features.v3;
  const accessLabels: Record<string, string> = { ro: t("values.ro"), rw: t("values.rw") };
  const seclevelLabels: Record<string, string> = {
    noauth: t("values.noauth"),
    auth: t("values.auth"),
    priv: t("values.priv"),
  };
  const [draft, setDraft] = useState<SNMPv3GroupDraft>(() => snmpV3GroupDraft(entry));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<SNMPv3GroupDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const problem = snmpV3GroupProblem(entry, draft, existingNames);
  const hasChanges = snmpV3GroupSaveOps(entry, normalizeV3GroupDraft(draft)).length > 0;

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    if (problem || !hasChanges) return;
    setSaving(true);
    setError(null);
    try {
      await snmpService.saveV3Group(entry, normalizeV3GroupDraft(draft));
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(thrownMessage(err, t("group.saveFailed")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("group.editTitle") : t("group.addTitle")}</DialogTitle>
          <DialogDescription>{t("group.description")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div className="space-y-1.5">
            <Label htmlFor="group-name">{t("group.name")}</Label>
            <Input
              id="group-name"
              placeholder={t("group.namePlaceholder")}
              value={draft.name}
              onChange={(e) => update({ name: e.target.value })}
              disabled={isEdit}
              className={isEdit ? "font-mono bg-muted" : "font-mono"}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="group-mode">{t("group.accessMode")}</Label>
            <NamedListSelect
              id="group-mode"
              value={draft.mode}
              names={v3.mode_values || []}
              labels={accessLabels}
              onValueChange={(mode) => update({ mode })}
              noneLabel={t("general.defaultValue", { value: accessLabels[v3.default_mode] ?? v3.default_mode })}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="group-seclevel">{t("content.securityLevel")}</Label>
            <NamedListSelect
              id="group-seclevel"
              value={draft.seclevel}
              names={v3.seclevel_values || []}
              labels={seclevelLabels}
              onValueChange={(seclevel) => update({ seclevel })}
              noneLabel={t("general.defaultValue", {
                value: seclevelLabels[v3.default_seclevel] ?? v3.default_seclevel,
              })}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="group-view">{t("content.view")}</Label>
            <NamedListSelect
              id="group-view"
              value={draft.view}
              names={viewNames}
              onValueChange={(view) => update({ view })}
              noneLabel={t("group.selectView")}
            />
          </div>
        </div>

        {(problem || error) && (
          <div className="flex items-start gap-2 rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <span className="whitespace-pre-wrap">
              {problem ? t(`group.errors.${problem.key}`, problem.values) : error}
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
