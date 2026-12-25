"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { routeMapService, type RouteMap, type RouteMapCapabilities, type RouteMapRule } from "@/lib/api/route-map";
import {
  NO_DRAFTS,
  normalizeRuleForm,
  routeMapRuleProblem,
  ruleFormFrom,
  withDrafts,
  type RouteMapRuleDrafts,
  type RouteMapRuleForm,
} from "@/lib/api/route-map-save-ops";
import { isDescriptionProblem } from "@/lib/validators/description";
import { caughtMessage } from "@/lib/api-error";
import { lockedIdentity, modalIsEdit, modalWriteKind } from "@/lib/modal-mode";
import { RouteMapRuleFields } from "./RouteMapRuleFields";
import {
  PICKED_NAME_LABEL,
  problemTab,
  ruleProblemArgs,
  startingRuleForm,
  type RouteMapPickers,
  type RouteMapRuleTab,
} from "./route-map-rule-form";

interface RouteMapRuleModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  routeMap: RouteMap;
  /** The stored rule on edit; null on create. */
  existing?: RouteMapRule | null;
  capabilities: RouteMapCapabilities;
  pickers: RouteMapPickers;
  /** One message per picker list the page could not load. */
  pickerErrors: string[];
}

export function RouteMapRuleModal({
  open,
  onOpenChange,
  onSuccess,
  routeMap,
  existing,
  capabilities,
  pickers,
  pickerErrors,
}: RouteMapRuleModalProps) {
  const t = useTranslations("routeMapRuleModal");
  const tm = useTranslations("routeMap");
  const tc = useTranslations("common");
  const isEdit = modalIsEdit(existing);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<RouteMapRuleTab>("basic");
  const [form, setForm] = useState<RouteMapRuleForm>(() =>
    existing ? ruleFormFrom(existing) : startingRuleForm(routeMap.rules, capabilities),
  );
  const [drafts, setDrafts] = useState<RouteMapRuleDrafts>(NO_DRAFTS);
  const ruleNumber = lockedIdentity(existing, (r) => String(r.rule_number), form.rule_number);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const saved = withDrafts(form, drafts);
    const problem = routeMapRuleProblem(
      existing ?? null,
      saved,
      capabilities,
      routeMap.rules.map((r) => r.rule_number),
    );
    if (problem) {
      const args = ruleProblemArgs(problem, problem.field ? t(PICKED_NAME_LABEL[problem.field]) : "");
      setError(isDescriptionProblem(problem.key) ? tm(`mapErrors.${problem.key}`, args) : t(`errors.${problem.key}`, args));
      setTab(problemTab(problem));
      return;
    }
    // The write target is the stored rule number on edit, never the form.
    const write = modalWriteKind(existing ? { name: String(existing.rule_number) } : null);
    const target = write.kind === "update" ? Number(write.name) : Number(normalizeRuleForm(saved).rule_number);
    setSaving(true);
    setError(null);
    try {
      await routeMapService.saveRule(routeMap.name, target, existing ?? null, saved, capabilities);
    } catch (err) {
      setError(caughtMessage(err, isEdit ? t("updateFailed") : t("addFailed")));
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
      <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("titleEdit", { number: ruleNumber.value }) : tm("page.addRule")}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? t("descriptionEdit", { number: ruleNumber.value, name: routeMap.name })
              : t("descriptionAdd", { name: routeMap.name })}
          </DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="min-w-0 space-y-4">
          <FormErrorLine message={pickerErrors.length > 0 ? pickerErrors.join("\n") : null} />

          <RouteMapRuleFields
            idPrefix="route-map-rule"
            form={{ ...form, rule_number: ruleNumber.value }}
            onChange={setForm}
            drafts={drafts}
            onDraftsChange={setDrafts}
            ruleNumberLocked={ruleNumber.disabled}
            saving={saving}
            capabilities={capabilities}
            pickers={pickers}
            tab={tab}
            onTabChange={setTab}
          />

          <FormErrorLine message={error} />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? tc("saving") : isEdit ? tc("saveChanges") : tm("page.addRule")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
