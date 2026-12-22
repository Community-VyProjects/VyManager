"use client";

import { useState, type FormEvent } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { useTranslations } from "next-intl";
import {
  POLICY_LIST_SERVICES,
  type PolicyList,
  type PolicyListCapabilities,
  type PolicyListKind,
  type PolicyListRule,
} from "@/lib/api/policy-list";
import {
  emptyRuleForm,
  policyListRuleProblem,
  ruleFormFrom,
  type PolicyListRuleForm,
  type PolicyListRuleProblemKey,
} from "@/lib/api/policy-list-save-ops";
import { caughtMessage } from "@/lib/api-error";
import type { SaveIssue } from "@/lib/save-issue";
import { lockedIdentity, modalIsEdit, modalWriteKind } from "@/lib/modal-mode";
import { PolicyListRuleFields } from "./PolicyListRuleFields";
import { nextRuleNumber } from "./route-rule-form";

interface PolicyListRuleModalProps {
  kind: PolicyListKind;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  list: PolicyList;
  existing?: PolicyListRule | null;
  capabilities: PolicyListCapabilities;
}

export function PolicyListRuleModal({
  kind,
  open,
  onOpenChange,
  onSuccess,
  list,
  existing,
  capabilities,
}: PolicyListRuleModalProps) {
  const t = useTranslations("policyList");
  const tc = useTranslations("common");
  const isEdit = modalIsEdit(existing);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issue, setIssue] = useState<SaveIssue<PolicyListRuleProblemKey> | null>(null);
  const [form, setForm] = useState<PolicyListRuleForm>(() =>
    existing
      ? ruleFormFrom(existing)
      : emptyRuleForm(
          nextRuleNumber(
            list.rules.map((r) => r.rule_number),
            capabilities.ranges.rule,
          ),
          capabilities.values.rule_actions[0],
        ),
  );
  const ruleNumber = lockedIdentity(existing, (r) => String(r.rule_number), form.rule_number);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const problem = policyListRuleProblem(existing ?? null, form, capabilities, list.rules);
    setIssue(problem);
    setError(null);
    if (problem) return;
    // The write target is the stored rule number on edit, never the form.
    const write = modalWriteKind(existing ? { name: String(existing.rule_number) } : null);
    const target = write.kind === "update" ? Number(write.name) : Number(form.rule_number.trim());
    setSaving(true);
    try {
      await POLICY_LIST_SERVICES[kind].saveRule(list.name, target, existing ?? null, form);
    } catch (err) {
      setError(caughtMessage(err, isEdit ? t("ruleModal.updateFailed") : t("ruleModal.addFailed")));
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
          <DialogTitle>{isEdit ? t("ruleModal.editTitle", { number: ruleNumber.value }) : t("addRule")}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? t("ruleModal.editDescription", { number: ruleNumber.value, name: list.name })
              : t("ruleModal.addDescription", { name: list.name })}
          </DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="min-w-0 space-y-4">
          <fieldset disabled={saving} className="min-w-0">
            <PolicyListRuleFields
              idPrefix="policy-list-rule"
              kind={kind}
              form={{ ...form, rule_number: ruleNumber.value }}
              onChange={setForm}
              ruleNumberLocked={ruleNumber.disabled}
              saving={saving}
              capabilities={capabilities}
              issue={issue}
            />
          </fieldset>

          <FormErrorLine message={error} />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? tc("saving") : isEdit ? tc("saveChanges") : t("addRule")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
