"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { Plus, Trash2 } from "lucide-react";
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
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NumberField } from "@/components/ui/number-field";
import { natService, type CGNATExternalPool, type CGNATRanges } from "@/lib/api/nat";
import { caughtMessage } from "@/lib/api-error";
import {
  externalPoolProblem,
  type CGNATExternalPoolFields,
  type CGNATExternalRangeRow,
} from "@/lib/api/cgnat-save-ops";
import { useCgnatProblemText } from "./useCgnatProblemText";

interface CGNATExternalPoolDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The edited pool, null to create one. */
  pool: CGNATExternalPool | null;
  /** Configured external pool names, for the create name check. */
  existingNames: string[];
  /** Numeric bounds, from capabilities. */
  ranges: CGNATRanges;
  onSuccess: () => void;
}

const BLANK_ROW: CGNATExternalRangeRow = { range: "", seq: "" };

function initialFields(pool: CGNATExternalPool | null): CGNATExternalPoolFields {
  return {
    name: pool?.name ?? "",
    portRange: pool?.external_port_range ?? "",
    perUserLimitPort: pool?.per_user_limit_port ?? "",
    ranges: pool && pool.ranges.length > 0
      ? pool.ranges.map((row) => ({ range: row.range, seq: row.seq ?? "" }))
      : [BLANK_ROW],
  };
}

/** Create or edit `nat cgnat pool external <name>`. The page remounts it (key) on every open. */
export function CGNATExternalPoolDialog({
  open,
  onOpenChange,
  pool,
  existingNames,
  ranges,
  onSuccess,
}: CGNATExternalPoolDialogProps) {
  const t = useTranslations("nat");
  const tc = useTranslations("common");
  const problemText = useCgnatProblemText();
  const [fields, setFields] = useState<CGNATExternalPoolFields>(() => initialFields(pool));
  // A stable id per range row, so removing a row does not hand its inputs to the next one.
  const [rowIds, setRowIds] = useState<number[]>(() => fields.ranges.map((_, i) => i));
  const [nextRowId, setNextRowId] = useState(fields.ranges.length);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setRow = (index: number, patch: Partial<CGNATExternalRangeRow>) =>
    setFields((f) => ({ ...f, ranges: f.ranges.map((row, i) => (i === index ? { ...row, ...patch } : row)) }));

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    const problem = externalPoolProblem(fields, ranges, pool ? null : existingNames);
    if (problem) {
      setError(problemText(problem));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await natService.saveCGNATExternalPool(pool, fields);
    } catch (err) {
      setError(caughtMessage(err, tc("operationFailed")));
      return;
    } finally {
      setSaving(false);
    }
    onOpenChange(false);
    onSuccess();
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] flex flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle>{pool ? t("cgnat.editExternalPool") : t("cgnat.createExternalPool")}</DialogTitle>
          <DialogDescription>{t("cgnat.externalPoolDescription")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSave} noValidate className="flex flex-col flex-1 min-h-0 gap-4">
          <div className="flex-1 min-h-0 overflow-y-auto pr-4">
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="cgnat-ext-name">{t("cgnat.poolName")}</Label>
                <Input
                  id="cgnat-ext-name"
                  value={fields.name}
                  onChange={(e) => setFields((f) => ({ ...f, name: e.target.value }))}
                  placeholder={t("form.example", { value: "CGN-EXT" })}
                  disabled={!!pool || saving}
                  className="font-mono"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="cgnat-ext-port-range">{t("cgnat.externalPortRange")}</Label>
                  <Input
                    id="cgnat-ext-port-range"
                    value={fields.portRange}
                    onChange={(e) => setFields((f) => ({ ...f, portRange: e.target.value }))}
                    placeholder="1024-65535"
                    disabled={saving}
                    className="font-mono"
                  />
                </div>
                <NumberField
                  id="cgnat-ext-per-user"
                  label={t("cgnat.perUserPortLimit")}
                  value={fields.perUserLimitPort}
                  onChange={(perUserLimitPort) => setFields((f) => ({ ...f, perUserLimitPort }))}
                  range={ranges.cgnat_per_user_limit_port}
                  disabled={saving}
                  mono
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>{t("cgnat.ipRanges")}</Label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={saving}
                    onClick={() => {
                      setFields((f) => ({ ...f, ranges: [...f.ranges, BLANK_ROW] }));
                      setRowIds((ids) => [...ids, nextRowId]);
                      setNextRowId((id) => id + 1);
                    }}
                  >
                    <Plus className="h-3.5 w-3.5 mr-1" />
                    {t("cgnat.addRange")}
                  </Button>
                </div>
                <div className="space-y-2">
                  {fields.ranges.map((row, index) => (
                    <div key={rowIds[index]} className="flex items-center gap-2">
                      <Input
                        value={row.range}
                        onChange={(e) => setRow(index, { range: e.target.value })}
                        placeholder={t("cgnat.externalRangePlaceholder")}
                        aria-label={t("cgnat.rangeLabel", { number: index + 1 })}
                        disabled={saving}
                        className="font-mono text-sm"
                      />
                      <NumberField
                        id={`cgnat-ext-seq-${rowIds[index]}`}
                        label={t("cgnat.seqLabel", { number: index + 1 })}
                        value={row.seq}
                        onChange={(seq) => setRow(index, { seq })}
                        range={ranges.cgnat_range_seq}
                        disabled={saving}
                        className="w-32 shrink-0"
                        labelClassName="sr-only"
                        inputClassName="text-sm"
                        mono
                      />
                      {fields.ranges.length > 1 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 shrink-0 text-destructive hover:text-destructive hover:bg-destructive/10"
                          aria-label={t("cgnat.removeRangeRow", { number: index + 1 })}
                          disabled={saving}
                          onClick={() => {
                            setFields((f) => ({ ...f, ranges: f.ranges.filter((_, i) => i !== index) }));
                            setRowIds((ids) => ids.filter((_, i) => i !== index));
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <FormErrorLine message={error} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? tc("saving") : tc("save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
