"use client";

import { useState, type FormEvent } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { useTranslations } from "next-intl";
import { prefixListService, type PrefixList, type PrefixListCapabilitiesResponse } from "@/lib/api/prefix-list";
import { listFormFrom, prefixListProblem, type PrefixListForm } from "@/lib/api/prefix-list-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { isDescriptionProblem } from "@/lib/validators/description";
import { familyLabel } from "@/lib/rule-list";

interface EditPrefixListModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  prefixList: PrefixList;
  capabilities: PrefixListCapabilitiesResponse;
}

/** Edit the description of a list; its name is its identity and its rules have their own dialog. */
export function EditPrefixListModal({ open, onOpenChange, onSuccess, prefixList, capabilities }: EditPrefixListModalProps) {
  const t = useTranslations("prefixList");
  const tc = useTranslations("common");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<PrefixListForm>(() => listFormFrom(prefixList));

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const issue = prefixListProblem(form, null, capabilities);
    if (issue) {
      const { problem: key, params } = issue;
      setError(isDescriptionProblem(key) ? tc(key, params) : t(`errors.${key}`, params));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await prefixListService.updatePrefixList(prefixList, form);
    } catch (err) {
      setError(caughtMessage(err, t("edit.failed")));
      return;
    } finally {
      setSaving(false);
    }
    onOpenChange(false);
    onSuccess();
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("edit.title")}</DialogTitle>
          <DialogDescription>
            {t("edit.description", { type: familyLabel(prefixList.list_type), name: prefixList.name })}
          </DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="min-w-0 space-y-4">
          <fieldset disabled={saving} className="min-w-0 space-y-2">
            <Label htmlFor="prefix-list-edit-description">{tc("description")}</Label>
            <Input
              id="prefix-list-edit-description"
              value={form.description}
              maxLength={capabilities.description_max_length}
              onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
            />
          </fieldset>

          <FormErrorLine message={error} />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? tc("saving") : tc("saveChanges")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
