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
import { Checkbox } from "@/components/ui/checkbox";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { Textarea } from "@/components/ui/textarea";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { FIRST_RULE } from "@/lib/rule-list";
import { natService } from "@/lib/api/nat";
import type { NATCapabilities, StaticNATRule } from "@/lib/api/nat";
import {
  staticRuleFields,
  staticRuleProblem,
  type StaticRuleFields,
} from "@/lib/api/nat-save-ops";
import { isDescriptionProblem } from "@/lib/validators/description";
import { caughtMessage } from "@/lib/api-error";
import { keywordOptions } from "@/lib/keyword-options";

interface StaticNATModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existing?: StaticNATRule | null;
  /** The number a new rule gets; null when none is free. */
  ruleNumber: string | null;
  capabilities: NATCapabilities;
  onSuccess: () => void;
}

/** Create (no `existing`) or edit a static NAT rule; every leaf is set, changed or cleared in one batch. */
export function StaticNATModal({ open, onOpenChange, existing, ruleNumber, capabilities, onSuccess }: StaticNATModalProps) {
  const t = useTranslations("nat");
  const tc = useTranslations("common");
  const isEdit = !!existing;
  const original = existing ?? null;
  // Seeded once per open: the page remounts the modal with a new key.
  const [fields, setFields] = useState<StaticRuleFields>(() => staticRuleFields(original));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<StaticRuleFields>) => setFields((current) => ({ ...current, ...patch }));

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const target = original ? original.rule_number : ruleNumber;
    if (target === null) {
      setError(t("problems.ruleNumbersExhausted", { min: FIRST_RULE, max: capabilities.ranges.rule_number.max }));
      return;
    }
    const issue = staticRuleProblem(original, fields);
    if (issue) {
      setError(isDescriptionProblem(issue.problem) ? tc(issue.problem, issue.params) : t(`problems.${issue.problem}`, issue.params));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await natService.saveStaticRule(original, target, fields);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, isEdit ? t("staticModal.updateFailed") : t("staticModal.createFailed")));
    } finally {
      setSaving(false);
    }
  };

  /** Esc or an overlay click does not close the dialog while a save is still running. */
  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle>
            {original ? t("staticModal.editTitle", { number: original.rule_number }) : t("staticModal.createTitle")}
          </DialogTitle>
          <DialogDescription>
            {isEdit ? t("staticModal.editDescription") : t("staticModal.createDescription")}
          </DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 gap-4">
          <div className="flex-1 min-h-0 overflow-y-auto pr-4">
            <fieldset disabled={saving} className="space-y-4">
              <div className="flex items-center gap-2 bg-muted/30 border border-muted rounded-md px-3 py-2">
                <span className="text-xs text-muted-foreground">
                  {tc("inlineLabel", { label: isEdit ? t("fields.ruleNumber") : t("form.ruleNumberAuto") })}
                </span>
                <span className="font-mono font-semibold text-sm text-primary">
                  {original ? original.rule_number : ruleNumber ?? "—"}
                </span>
              </div>

              <div className="space-y-2">
                <Label htmlFor="static-description">{tc("description")}</Label>
                <Textarea
                  id="static-description"
                  value={fields.description}
                  onChange={(e) => update({ description: e.target.value })}
                  placeholder={t("form.descriptionPlaceholder")}
                  rows={2}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="static-destination-address">{t("fields.destinationAddress")}</Label>
                <Input
                  id="static-destination-address"
                  value={fields.destinationAddress}
                  onChange={(e) => update({ destinationAddress: e.target.value })}
                  placeholder={t("form.example", { value: "203.0.113.10" })}
                  className="font-mono"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="static-inbound-interface">{t("fields.inboundInterface")}</Label>
                <InterfaceSelect
                  id="static-inbound-interface"
                  value={fields.inboundInterface}
                  onValueChange={(inboundInterface) => update({ inboundInterface })}
                  placeholder={tc("selectInterface")}
                  extraOptions={keywordOptions(capabilities.values.static_inbound_interface_keywords, { any: tc("shown.any") })}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="static-translation-address">{t("fields.translationAddress")}</Label>
                <Input
                  id="static-translation-address"
                  value={fields.translationAddress}
                  onChange={(e) => update({ translationAddress: e.target.value })}
                  placeholder={t("form.example", { value: "192.168.1.10" })}
                  className="font-mono"
                />
              </div>

              <div className="flex items-center space-x-2">
                <Checkbox
                  id="static-log"
                  checked={fields.log}
                  onCheckedChange={(checked) => update({ log: checked === true })}
                />
                <Label htmlFor="static-log" className="text-sm font-normal">{t("form.enableLogging")}</Label>
              </div>
            </fieldset>
          </div>

          <FormErrorLine message={error} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? (isEdit ? tc("saving") : tc("creating")) : isEdit ? tc("save") : t("form.createRule")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
