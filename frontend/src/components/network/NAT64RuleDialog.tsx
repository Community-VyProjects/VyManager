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
import { NumberField } from "@/components/ui/number-field";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { FIRST_RULE } from "@/lib/rule-list";
import { nat64Service, type NAT64Ranges, type NAT64SourceRule } from "@/lib/api/nat64";
import {
  nat64RuleProblem,
  type NAT64RuleFields,
} from "@/lib/api/nat64-save-ops";
import { caughtMessage } from "@/lib/api-error";

interface NAT64RuleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rule: NAT64SourceRule | null;
  /** First free rule number; null when every number is in use. */
  nextRuleNumber: string | null;
  /** Numeric bounds, from capabilities. */
  ranges: NAT64Ranges;
  onSuccess: () => void;
}

/** Create or edit a NAT64 source rule; the page remounts it with a new key on every open. */
export function NAT64RuleDialog({
  open,
  onOpenChange,
  rule,
  nextRuleNumber,
  ranges,
  onSuccess,
}: NAT64RuleDialogProps) {
  const t = useTranslations("nat64");
  const tc = useTranslations("common");
  const isEditing = !!rule;
  const [fields, setFields] = useState<NAT64RuleFields>(() => ({
    description: rule?.description ?? "",
    sourcePrefix: rule?.source_prefix ?? "",
    matchMark: rule?.match_mark ?? "",
    disable: rule?.disable ?? false,
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<NAT64RuleFields>) => setFields((current) => ({ ...current, ...patch }));

  /** Esc or an overlay click does not close the dialog while a save is still running. */
  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    const target = rule ? rule.rule_number : nextRuleNumber;
    if (target === null) {
      setError(t("page.ruleNumbersExhausted", { min: FIRST_RULE, max: ranges.rule_number.max }));
      return;
    }
    const problem = nat64RuleProblem(fields, ranges, rule);
    if (problem) {
      setError(
        problem === "matchMarkRange"
          ? tc("rangeError", { field: t("page.matchMark"), ...ranges.match_mark })
          : typeof problem === "string"
            ? t(`ruleDialog.${problem}`)
            : tc(problem.problem, problem.params),
      );
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (rule) {
        await nat64Service.updateRule(rule, fields);
      } else {
        await nat64Service.createRule(target, fields);
      }
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, tc("operationFailed")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md max-h-[85vh] flex flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle>
            {rule ? t("ruleDialog.editTitle", { number: rule.rule_number }) : t("ruleDialog.createTitle")}
          </DialogTitle>
          <DialogDescription>{t("ruleDialog.description")}</DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSave} className="flex flex-col flex-1 min-h-0 gap-4">
          <div className="flex-1 min-h-0 overflow-y-auto pr-4">
            <fieldset disabled={saving} className="space-y-4">
              <div className="space-y-2">
                <p className="text-sm font-medium">{t("ruleDialog.ruleNumber")}</p>
                <div className="flex items-center h-10 px-3 rounded-md border bg-muted/50 font-mono text-sm">
                  {rule ? rule.rule_number : nextRuleNumber ?? "—"}
                  {!isEditing && <span className="ml-2 text-muted-foreground text-xs">{t("ruleDialog.autoAssigned")}</span>}
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="nat64-rule-desc">{tc("description")}</Label>
                <Input
                  id="nat64-rule-desc"
                  value={fields.description}
                  onChange={(e) => update({ description: e.target.value })}
                  placeholder={t("ruleDialog.descriptionPlaceholder")}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="nat64-rule-prefix">{t("page.sourcePrefix")}</Label>
                <Input
                  id="nat64-rule-prefix"
                  value={fields.sourcePrefix}
                  onChange={(e) => update({ sourcePrefix: e.target.value })}
                  placeholder="64:ff9b::/96"
                  className="font-mono"
                />
              </div>

              <NumberField
                id="nat64-rule-mark"
                label={t("page.matchMark")}
                value={fields.matchMark}
                onChange={(matchMark) => update({ matchMark })}
                range={ranges.match_mark}
                mono
              />

              <div className="flex items-center gap-2">
                <Checkbox
                  id="nat64-rule-disable"
                  checked={fields.disable}
                  onCheckedChange={(checked) => update({ disable: checked === true })}
                />
                <Label htmlFor="nat64-rule-disable" className="cursor-pointer">
                  {t("ruleDialog.disableRule")}
                </Label>
              </div>
            </fieldset>
          </div>

          <FormErrorLine message={error} />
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
