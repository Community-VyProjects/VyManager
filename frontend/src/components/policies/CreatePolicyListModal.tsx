"use client";

import { useState, type FormEvent } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { useTranslations } from "next-intl";
import { POLICY_LIST_SERVICES, type PolicyListCapabilities, type PolicyListKind } from "@/lib/api/policy-list";
import {
  LIST_PROBLEM_FIELD,
  normalizeListForm,
  policyListProblem,
  policyListRuleProblem,
  type PolicyListForm,
  type PolicyListProblemKey,
  type PolicyListRuleForm,
  type PolicyListRuleProblemKey,
} from "@/lib/api/policy-list-save-ops";
import { caughtMessage } from "@/lib/api-error";
import type { SaveIssue } from "@/lib/save-issue";
import { isDescriptionProblem } from "@/lib/validators/description";
import { PolicyListRuleFields } from "./PolicyListRuleFields";
import { KIND_MESSAGES, startingRuleForm } from "./policy-list-kinds";

interface CreatePolicyListModalProps {
  kind: PolicyListKind;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called with the name of the list the device now has. */
  onSuccess: (name: string) => void;
  /** Names this family already has. */
  existingNames: string[];
  capabilities: PolicyListCapabilities;
}

/** Create a list and its first rule in one commit. */
export function CreatePolicyListModal({
  kind,
  open,
  onOpenChange,
  onSuccess,
  existingNames,
  capabilities,
}: CreatePolicyListModalProps) {
  const t = useTranslations("policyList");
  const tc = useTranslations("common");
  const family = KIND_MESSAGES[kind];
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listIssue, setListIssue] = useState<SaveIssue<PolicyListProblemKey> | null>(null);
  const [ruleIssue, setRuleIssue] = useState<SaveIssue<PolicyListRuleProblemKey> | null>(null);
  const [listForm, setListForm] = useState<PolicyListForm>({ name: "", description: "" });
  const [ruleForm, setRuleForm] = useState<PolicyListRuleForm>(() => startingRuleForm([], capabilities));

  const fieldError = (field: keyof PolicyListForm) => {
    if (!listIssue || LIST_PROBLEM_FIELD[listIssue.problem] !== field) return null;
    const { problem: key, params } = listIssue;
    return isDescriptionProblem(key) ? tc(key, params) : t(`errors.${key}`, params);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const listProblem = policyListProblem(listForm, existingNames, capabilities);
    const ruleProblem = policyListRuleProblem(null, ruleForm, capabilities, []);
    setListIssue(listProblem);
    setRuleIssue(ruleProblem);
    setError(null);
    if (listProblem || ruleProblem) return;
    setSaving(true);
    try {
      await POLICY_LIST_SERVICES[kind].createList(listForm, ruleForm);
    } catch (err) {
      setError(caughtMessage(err, t(`kinds.${family}.createFailed`)));
      return;
    } finally {
      setSaving(false);
    }
    onOpenChange(false);
    onSuccess(normalizeListForm(listForm).name);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t(`kinds.${family}.createList`)}</DialogTitle>
          <DialogDescription>{t(`kinds.${family}.createDescription`)}</DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="min-w-0 space-y-4">
          <fieldset disabled={saving} className="min-w-0 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="policy-list-name">{t("listName")} <span className="text-destructive">*</span></Label>
              <Input
                id="policy-list-name"
                value={listForm.name}
                onChange={(e) => setListForm((prev) => ({ ...prev, name: e.target.value }))}
                className="font-mono"
              />
              <FormErrorLine message={fieldError("name")} />
            </div>

            <div className="space-y-2">
              <Label htmlFor="policy-list-description">{tc("description")}</Label>
              <Input
                id="policy-list-description"
                value={listForm.description}
                maxLength={capabilities.description_max_length}
                onChange={(e) => setListForm((prev) => ({ ...prev, description: e.target.value }))}
              />
              <FormErrorLine message={fieldError("description")} />
            </div>

            <p className="text-sm font-medium text-foreground">{t("firstRule")}</p>
            <PolicyListRuleFields
              idPrefix="policy-list-create"
              kind={kind}
              form={ruleForm}
              onChange={setRuleForm}
              ruleNumberLocked={false}
              saving={saving}
              capabilities={capabilities}
              issue={ruleIssue}
            />
          </fieldset>

          <FormErrorLine message={error} />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? tc("creating") : t(`kinds.${family}.createList`)}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
