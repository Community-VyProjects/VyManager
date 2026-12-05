"use client";

import { useRef, useState } from "react";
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
import { MultiValueInput } from "@/components/service/webproxy/MultiValueInput";
import { AlertCircle, Loader2, Plus, Trash2 } from "lucide-react";
import { snmpService, SNMPv3View } from "@/lib/api/snmp";
import {
  normalizeV3ViewDraft,
  snmpV3ViewDraft,
  snmpV3ViewProblem,
  snmpV3ViewSaveOps,
  type SNMPv3ViewDraft,
  type SNMPv3ViewOidDraft,
} from "@/lib/api/snmp-save-ops";
import { thrownMessage } from "@/lib/api-error";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null for Add. */
  entry: SNMPv3View | null;
  /** The configured view names (Add rejects a taken one). */
  existingNames: string[];
  onSuccess: () => void;
}

const BLANK_ROW: SNMPv3ViewOidDraft = { oid: "", mask: "", exclude: [] };

export function SNMPv3ViewModal({ open, onOpenChange, entry, existingNames, onSuccess }: Props) {
  const t = useTranslations("snmp");
  const tc = useTranslations("common");
  const isEdit = entry !== null;
  // A view needs at least one OID: Add starts with one row.
  const [draft, setDraft] = useState<SNMPv3ViewDraft>(() => {
    const initial = snmpV3ViewDraft(entry);
    return entry ? initial : { ...initial, oids: [{ ...BLANK_ROW }] };
  });
  // A stable React key per row (never reused), so a removed row's inputs do not
  // pass their own typed text to the row that takes its place.
  const nextRowId = useRef(0);
  const [rowIds, setRowIds] = useState<number[]>(() => draft.oids.map(() => nextRowId.current++));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<SNMPv3ViewDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const updateRow = (index: number, patch: Partial<SNMPv3ViewOidDraft>) => {
    setDraft((prev) => ({ ...prev, oids: prev.oids.map((row, i) => (i === index ? { ...row, ...patch } : row)) }));
    setError(null);
  };

  const addRow = () => {
    const id = nextRowId.current++;
    setDraft((prev) => ({ ...prev, oids: [...prev.oids, { ...BLANK_ROW }] }));
    setRowIds((prev) => [...prev, id]);
    setError(null);
  };

  const removeRow = (index: number) => {
    setDraft((prev) => ({ ...prev, oids: prev.oids.filter((_, i) => i !== index) }));
    setRowIds((prev) => prev.filter((_, i) => i !== index));
    setError(null);
  };

  const problem = snmpV3ViewProblem(entry, draft, existingNames);
  const hasChanges = snmpV3ViewSaveOps(entry, normalizeV3ViewDraft(draft)).length > 0;

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    if (problem || !hasChanges) return;
    setSaving(true);
    setError(null);
    try {
      await snmpService.saveV3View(entry, normalizeV3ViewDraft(draft));
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(thrownMessage(err, t("view.saveFailed")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("view.editTitle") : t("view.addTitle")}</DialogTitle>
          <DialogDescription>{t("view.description")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-1">
          <div className="space-y-1.5">
            <Label htmlFor="view-name">{t("view.name")}</Label>
            <Input
              id="view-name"
              placeholder={t("view.namePlaceholder")}
              value={draft.name}
              onChange={(e) => update({ name: e.target.value })}
              disabled={isEdit}
              className={isEdit ? "font-mono bg-muted" : "font-mono"}
            />
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">{t("content.oidSubtrees")}</span>
              <Button type="button" size="sm" variant="outline" onClick={addRow}>
                <Plus className="h-4 w-4 mr-1" />
                {t("view.addOid")}
              </Button>
            </div>

            {draft.oids.map((row, index) => {
              const rowId = rowIds[index];
              return (
                <div key={rowId} className="space-y-3 rounded-md border border-border p-3">
                  <div className="flex items-end gap-2">
                    <div className="flex-1 space-y-1.5">
                      <Label htmlFor={`view-oid-${rowId}`} className="text-xs font-medium">
                        {t("view.oid")}
                      </Label>
                      <Input
                        id={`view-oid-${rowId}`}
                        placeholder={t("view.oidPlaceholder")}
                        value={row.oid}
                        onChange={(e) => updateRow(index, { oid: e.target.value })}
                        className="font-mono"
                      />
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-9 w-9 text-destructive hover:text-destructive"
                      aria-label={t("view.removeOid")}
                      title={t("view.removeOid")}
                      onClick={() => removeRow(index)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor={`view-mask-${rowId}`} className="text-xs font-medium">
                      {t("view.mask")}
                    </Label>
                    <Input
                      id={`view-mask-${rowId}`}
                      placeholder={t("view.maskPlaceholder")}
                      value={row.mask}
                      onChange={(e) => updateRow(index, { mask: e.target.value })}
                      className="font-mono"
                    />
                  </div>

                  <MultiValueInput
                    label={t("view.excludedOids")}
                    values={row.exclude}
                    onChange={(exclude) => updateRow(index, { exclude })}
                    placeholder={t("view.excludedPlaceholder")}
                  />
                </div>
              );
            })}
          </div>
        </div>

        {(problem || error) && (
          <div className="flex items-start gap-2 rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <span className="whitespace-pre-wrap">
              {problem ? t(`view.errors.${problem.key}`, problem.values) : error}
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
