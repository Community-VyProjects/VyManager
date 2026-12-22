"use client";

import { useState, type FormEvent } from "react";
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
import { FormErrorLine } from "@/components/ui/form-error-line";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { natService, type CGNATInternalPool } from "@/lib/api/nat";
import { caughtMessage } from "@/lib/api-error";
import { internalPoolProblem, type CGNATInternalPoolFields } from "@/lib/api/cgnat-save-ops";

interface CGNATInternalPoolDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The edited pool, null to create one. */
  pool: CGNATInternalPool | null;
  /** Configured internal pool names, for the create name check. */
  existingNames: string[];
  onSuccess: () => void;
}

/** Create or edit `nat cgnat pool internal <name>`. The page remounts it (key) on every open. */
export function CGNATInternalPoolDialog({
  open,
  onOpenChange,
  pool,
  existingNames,
  onSuccess,
}: CGNATInternalPoolDialogProps) {
  const t = useTranslations("nat");
  const tc = useTranslations("common");
  const [name, setName] = useState(pool?.name ?? "");
  const [ranges, setRanges] = useState<string[]>(() => [...(pool?.ranges ?? [])]);
  // Text typed in the add box but not added yet is saved too.
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    const pending = draft.trim();
    const fields: CGNATInternalPoolFields = { name, ranges: pending ? [...ranges, pending] : ranges };
    const problem = internalPoolProblem(fields, pool ? null : existingNames);
    if (problem) {
      setError(t(`cgnat.problems.${problem.key}`, problem.values));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await natService.saveCGNATInternalPool(pool, fields);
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
          <DialogTitle>{pool ? t("cgnat.editInternalPool") : t("cgnat.createInternalPool")}</DialogTitle>
          <DialogDescription>{t("cgnat.internalPoolDescription")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSave} noValidate className="flex flex-col flex-1 min-h-0 gap-4">
          <div className="flex-1 min-h-0 overflow-y-auto pr-4">
            <div className="space-y-4">
              <FormErrorLine message={error} />

              <div className="space-y-2">
                <Label htmlFor="cgnat-int-name">{t("cgnat.poolName")}</Label>
                <Input
                  id="cgnat-int-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t("form.example", { value: "CGN-INT" })}
                  disabled={!!pool || saving}
                  className="font-mono"
                />
              </div>

              <MultiValueInput
                id="cgnat-int-ranges"
                label={t("cgnat.ipRanges")}
                values={ranges}
                onChange={setRanges}
                draft={draft}
                onDraftChange={setDraft}
                placeholder={t("cgnat.internalRangePlaceholder")}
                addLabel={t("cgnat.addRange")}
                removeLabel={(range) => t("cgnat.removeRange", { range })}
                disabled={saving}
              />
            </div>
          </div>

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
