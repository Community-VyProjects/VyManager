"use client";

import { useState, type FormEvent } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { useTranslations } from "next-intl";
import {
  POLICY_LIST_SERVICES,
  type PolicyList,
  type PolicyListCapabilities,
  type PolicyListKind,
} from "@/lib/api/policy-list";
import {
  listFormFrom,
  policyListProblem,
  type PolicyListForm,
  type PolicyListProblemKey,
} from "@/lib/api/policy-list-save-ops";
import { caughtMessage } from "@/lib/api-error";
import type { SaveIssue } from "@/lib/save-issue";
import { isDescriptionProblem } from "@/lib/validators/description";
import { KIND_MESSAGES } from "./policy-list-kinds";

interface EditPolicyListModalProps {
  kind: PolicyListKind;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  list: PolicyList;
  capabilities: PolicyListCapabilities;
}

/** Edit the description of a list; its name is its identity and its rules have their own dialog. */
export function EditPolicyListModal({ kind, open, onOpenChange, onSuccess, list, capabilities }: EditPolicyListModalProps) {
  const t = useTranslations("policyList");
  const tc = useTranslations("common");
  const family = KIND_MESSAGES[kind];
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issue, setIssue] = useState<SaveIssue<PolicyListProblemKey> | null>(null);
  const [form, setForm] = useState<PolicyListForm>(() => listFormFrom(list));

  const issueText = !issue
    ? null
    : isDescriptionProblem(issue.problem) ? tc(issue.problem, issue.params) : t(`errors.${issue.problem}`, issue.params);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const problem = policyListProblem(form, null, capabilities);
    setIssue(problem);
    setError(null);
    if (problem) return;
    setSaving(true);
    try {
      await POLICY_LIST_SERVICES[kind].updateList(list, form);
    } catch (err) {
      setError(caughtMessage(err, t(`kinds.${family}.updateFailed`)));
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
          <DialogTitle>{t(`kinds.${family}.editList`)}</DialogTitle>
          <DialogDescription>{t(`kinds.${family}.editDescription`, { name: list.name })}</DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="min-w-0 space-y-4">
          <fieldset disabled={saving} className="min-w-0 space-y-2">
            <Label htmlFor="policy-list-edit-description">{tc("description")}</Label>
            <Input
              id="policy-list-edit-description"
              value={form.description}
              maxLength={capabilities.description_max_length}
              onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
            />
            <FormErrorLine message={issueText} />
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
