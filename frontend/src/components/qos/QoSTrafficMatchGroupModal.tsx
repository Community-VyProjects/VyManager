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
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Loader2, Plus } from "lucide-react";
import { qosService, type QoSCapabilities, type QoSTrafficMatchGroup } from "@/lib/api/qos";
import {
  qosMatchDraft,
  qosTmgDraft,
  qosTmgHasChanges,
  qosTmgProblem,
  type QoSTmgDraft,
} from "@/lib/api/qos-save-ops";
import { thrownMessage } from "@/lib/api-error";
import { QoSMatchRuleEditor } from "./QoSMatchRuleEditor";
import { MatchGroupSelect } from "./MatchGroupSelect";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { useQoSText } from "./QoSFieldForm";

interface QoSTrafficMatchGroupModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  capabilities: QoSCapabilities;
  /** null for Add. */
  existing: QoSTrafficMatchGroup | null;
  /** Every configured traffic-match-group. */
  groups: QoSTrafficMatchGroup[];
  onSuccess: () => void;
}

export function QoSTrafficMatchGroupModal({
  open,
  onOpenChange,
  capabilities: caps,
  existing,
  groups,
  onSuccess,
}: QoSTrafficMatchGroupModalProps) {
  const t = useTranslations("qos");
  const tc = useTranslations("common");
  const { problemText } = useQoSText();
  const isEdit = existing !== null;
  const [draft, setDraft] = useState<QoSTmgDraft>(() => qosTmgDraft(existing));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const problem = qosTmgProblem(existing, draft, caps, groups);
  const hasChanges = qosTmgHasChanges(existing, draft, caps);
  // A group never references itself.
  const self = existing?.name ?? draft.name.trim();
  const groupNames = groups.map((g) => g.name).filter((name) => name !== self);

  const update = (fn: (d: QoSTmgDraft) => QoSTmgDraft) => {
    setDraft(fn);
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
      await qosService.saveTmg(existing, draft, caps);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(thrownMessage(err, t("errors.saveGroup")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("tmgModal.editTitle") : t("tmgModal.addTitle")}</DialogTitle>
        </DialogHeader>

        <div className="space-y-5 py-1">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="qos-tmg-name">{tc("name")}</Label>
              <Input
                id="qos-tmg-name"
                placeholder={t("example", { value: "voip" })}
                value={isEdit ? existing.name : draft.name}
                onChange={(e) => update((d) => ({ ...d, name: e.target.value }))}
                disabled={isEdit || saving}
                className="font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="qos-tmg-description">{tc("description")}</Label>
              <Input
                id="qos-tmg-description"
                value={draft.description}
                onChange={(e) => update((d) => ({ ...d, description: e.target.value }))}
                disabled={saving}
              />
            </div>
          </div>

          <Separator />

          <MatchGroupSelect
            id="qos-tmg-match-groups"
            label={t("tmgModal.nestedMatchGroups")}
            names={groupNames}
            selected={draft.matchGroups}
            onChange={(matchGroups) => update((d) => ({ ...d, matchGroups }))}
            disabled={saving}
          />

          <Separator />

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">{t("matchRules")}</p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => update((d) => ({ ...d, matches: [...d.matches, qosMatchDraft(null)] }))}
                disabled={saving}
              >
                <Plus className="h-4 w-4 mr-1" />
                {t("addMatch")}
              </Button>
            </div>
            {draft.matches.map((m, i) => (
              <QoSMatchRuleEditor
                key={i}
                rule={m}
                onChange={(rule) => update((d) => ({ ...d, matches: d.matches.map((x, idx) => (idx === i ? rule : x)) }))}
                onRemove={() => update((d) => ({ ...d, matches: d.matches.filter((_, idx) => idx !== i) }))}
                table={caps.leaves.tmg_match}
                flags={caps.leaves.tmg_match_flags}
                capabilities={caps}
                idPrefix={`qos-tmg-m${i}`}
                disabled={saving}
              />
            ))}
          </div>
        </div>

        <FormErrorLine message={problem ? problemText(problem) : error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={saving || !!problem || !hasChanges}>
            {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {isEdit ? tc("save") : t("create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
