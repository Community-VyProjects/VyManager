"use client";

import { useState, type FormEvent } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { useTranslations } from "next-intl";
import { accessListService, type AccessList, type AccessListCapabilitiesResponse } from "@/lib/api/access-list";
import { listFormFrom, accessListProblem, type AccessListForm } from "@/lib/api/access-list-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { isDescriptionProblem } from "@/lib/validators/description";
import { familyLabel } from "@/lib/rule-list";

interface EditAccessListModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  accessList: AccessList;
  capabilities: AccessListCapabilitiesResponse;
}

/** Edit the description of a list; its name is its identity and its rules have their own dialog. */
export function EditAccessListModal({ open, onOpenChange, onSuccess, accessList, capabilities }: EditAccessListModalProps) {
  const t = useTranslations("accessList");
  const tc = useTranslations("common");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<AccessListForm>(() => listFormFrom(accessList));

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const issue = accessListProblem(accessList.list_type, form, null, capabilities);
    if (issue) {
      const { problem: key, params } = issue;
      setError(isDescriptionProblem(key) ? tc(key, params) : t(`errors.${key}`, params));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await accessListService.updateAccessList(accessList, form);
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
            {t("edit.description", { type: familyLabel(accessList.list_type), name: accessList.number })}
          </DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="min-w-0 space-y-4">
          <fieldset disabled={saving} className="min-w-0 space-y-2">
            <Label htmlFor="access-list-edit-description">{tc("description")}</Label>
            <Input
              id="access-list-edit-description"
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
