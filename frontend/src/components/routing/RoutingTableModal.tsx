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
import { NumberField } from "@/components/ui/number-field";
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { useTranslations } from "next-intl";
import { staticRoutesService, type RoutingTable, type StaticRouteRanges } from "@/lib/api/static-routes";
import {
  routingTableProblem,
  type RoutingTableFields,
  type RoutingTableProblem,
} from "@/lib/api/static-routes-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { lockedIdentity, modalIsEdit } from "@/lib/modal-mode";
import { OptionalText } from "@/components/ui/optional-text";

interface RoutingTableModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  existing?: RoutingTable | null;
  /** Table ids the device already has. */
  configured: number[];
  /** Numeric bounds, from capabilities. */
  ranges: StaticRouteRanges;
}

function tableFields(table: RoutingTable | null | undefined): RoutingTableFields {
  return { tableId: table ? String(table.table_id) : "", description: table?.description ?? "" };
}

export function RoutingTableModal({
  open,
  onOpenChange,
  onSuccess,
  existing,
  configured,
  ranges,
}: RoutingTableModalProps) {
  const t = useTranslations("routingExtras");
  const tc = useTranslations("common");
  const isEdit = modalIsEdit(existing);
  const initial = useMemo(() => tableFields(existing), [existing]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<RoutingTableFields>(initial);

  const seedKey = open ? JSON.stringify(initial) : "";
  const [seed, setSeed] = useState(seedKey);
  if (seedKey !== seed) {
    setSeed(seedKey);
    setDraft(initial);
    setError(null);
  }

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const patch = (fields: Partial<RoutingTableFields>) => setDraft((d) => ({ ...d, ...fields }));
  const lockedTableId = lockedIdentity(existing, (table) => table.table_id.toString(), draft.tableId);

  const problemMessage = (issue: RoutingTableProblem): string => {
    switch (issue.problem) {
      case "tableIdRange":
        return tc("rangeError", { field: t("routingTableModal.tableId"), min: issue.params.min, max: issue.params.max });
      case "tableExists":
        return t("validation.tableExists", { name: issue.params.name });
      case "descriptionQuote":
      case "descriptionTooLong":
      case "descriptionMultiline":
        return tc(issue.problem, issue.params);
      default:
        return t("validation.tableIdRequired");
    }
  };

  const handleSubmit = async () => {
    const original = isEdit ? initial : null;
    const problem = routingTableProblem(original, draft, configured, ranges);
    if (problem) {
      setError(problemMessage(problem));
      return;
    }
    const failed = isEdit ? t("routingTableModal.updateFailed") : t("routingTableModal.createFailed");
    setSaving(true);
    setError(null);
    try {
      await staticRoutesService.saveRoutingTable(original, draft);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, failed));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {isEdit ? t("routingTableModal.editTitle", { id: String(existing.table_id) }) : t("routingTableModal.createTitle")}
          </DialogTitle>
          <DialogDescription>
            {isEdit
              ? t("routingTableModal.editDescription")
              : t("routingTableModal.createDescription")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          <NumberField
            id="table-id"
            label={t("routingTableModal.tableId")}
            value={lockedTableId.value}
            onChange={(v) => patch({ tableId: v })}
            range={ranges.table}
            disabled={lockedTableId.disabled}
            inputClassName={lockedTableId.disabled ? "bg-muted" : undefined}
          />

          <div className="space-y-2">
            <Label htmlFor="description"><OptionalText label={tc("description")} /></Label>
            <Input
              id="description"
              placeholder={t("routingTableModal.descriptionPlaceholder")}
              value={draft.description}
              onChange={(e) => patch({ description: e.target.value })}
            />
          </div>

          {isEdit && (
            <div className="bg-muted/50 rounded-lg p-3 space-y-1">
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">{tc("inlineLabel", { label: t("routingTableModal.ipv4Routes") })}</span>
                <span className="font-mono">{existing.ipv4_routes.length}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">{tc("inlineLabel", { label: t("routingTableModal.ipv6Routes") })}</span>
                <span className="font-mono">{existing.ipv6_routes.length}</span>
              </div>
            </div>
          )}
        </div>

        <FormErrorLine message={error} />
        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {isEdit ? tc("saveChanges") : t("routingTableModal.createTable")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
