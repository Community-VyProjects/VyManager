"use client";

import { useState, type FormEvent } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { useTranslations } from "next-intl";
import {
  prefixListService,
  type PrefixList,
  type PrefixListCapabilitiesResponse,
  type PrefixListRule,
} from "@/lib/api/prefix-list";
import {
  normalizeRuleForm,
  prefixListRuleProblem,
  ruleFormFrom,
  type PrefixListRuleForm,
} from "@/lib/api/prefix-list-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { isDescriptionProblem } from "@/lib/validators/description";
import { lockedIdentity, modalIsEdit, modalWriteKind } from "@/lib/modal-mode";
import { PrefixListRuleFields } from "./PrefixListRuleFields";
import { startingRuleForm } from "./prefix-list-rule-form";

interface PrefixListRuleModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  prefixList: PrefixList;
  existing?: PrefixListRule | null;
  capabilities: PrefixListCapabilitiesResponse;
}

export function PrefixListRuleModal({
  open,
  onOpenChange,
  onSuccess,
  prefixList,
  existing,
  capabilities,
}: PrefixListRuleModalProps) {
  const t = useTranslations("prefixList");
  const tc = useTranslations("common");
  const isEdit = modalIsEdit(existing);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<PrefixListRuleForm>(() =>
    existing ? ruleFormFrom(existing) : startingRuleForm(prefixList.rules, capabilities),
  );
  const ruleNumber = lockedIdentity(existing, (r) => String(r.rule_number), form.rule_number);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const issue = prefixListRuleProblem(prefixList.list_type, existing ?? null, form, capabilities, prefixList.rules);
    if (issue) {
      const { problem: key, params } = issue;
      setError(isDescriptionProblem(key) ? tc(key, params) : t(`errors.${key}`, params));
      return;
    }
    // The write target is the stored rule number on edit, never the form.
    const write = modalWriteKind(existing ? { name: String(existing.rule_number) } : null);
    const target = write.kind === "update" ? Number(write.name) : Number(normalizeRuleForm(form).rule_number);
    setSaving(true);
    setError(null);
    try {
      await prefixListService.saveRule(prefixList.list_type, prefixList.name, target, existing ?? null, form);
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
              ? t("ruleModal.editDescription", { number: ruleNumber.value, name: prefixList.name })
              : t("ruleModal.addDescription", { name: prefixList.name })}
          </DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="min-w-0 space-y-4">
          <fieldset disabled={saving} className="min-w-0">
            <PrefixListRuleFields
              idPrefix="prefix-list-rule"
              listType={prefixList.list_type}
              form={{ ...form, rule_number: ruleNumber.value }}
              onChange={setForm}
              ruleNumberLocked={ruleNumber.disabled}
              saving={saving}
              capabilities={capabilities}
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
