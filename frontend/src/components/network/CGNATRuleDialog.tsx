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
import { Label } from "@/components/ui/label";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { firstFreeRuleNumber } from "@/lib/rule-list";
import { natService, type CGNATConfig, type CGNATRanges, type CGNATRule } from "@/lib/api/nat";
import { caughtMessage } from "@/lib/api-error";
import {
  poolsUsedByOtherRules,
  ruleProblem,
  type CGNATRuleFields,
} from "@/lib/api/cgnat-save-ops";
import { useCgnatProblemText } from "./useCgnatProblemText";

interface CGNATRuleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The edited rule, null to create one. */
  rule: CGNATRule | null;
  config: CGNATConfig;
  /** Numeric bounds, from capabilities. */
  ranges: CGNATRanges;
  onSuccess: () => void;
}

/** Create or re-point `nat cgnat rule <n>`. The page remounts it (key) on every open. */
export function CGNATRuleDialog({ open, onOpenChange, rule, config, ranges, onSuccess }: CGNATRuleDialogProps) {
  const t = useTranslations("nat");
  const tc = useTranslations("common");
  const problemText = useCgnatProblemText();
  const [fields, setFields] = useState<CGNATRuleFields>({
    sourcePool: rule?.source_pool ?? "",
    translationPool: rule?.translation_pool ?? "",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ruleNumber = rule ? rule.rule_number : firstFreeRuleNumber(config.rules, ranges.cgnat_rule_number);
  // A pool can back one rule only; the edited rule's own pools stay listed.
  const used = poolsUsedByOtherRules(config.rules, rule?.rule_number ?? null);
  const internalNames = config.internal_pools.map((pool) => pool.name).filter((name) => !used.internal.has(name));
  const externalNames = config.external_pools.map((pool) => pool.name).filter((name) => !used.external.has(name));

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    const problem = ruleProblem(fields, ranges, ruleNumber);
    if (problem || ruleNumber === null) {
      if (problem) setError(problemText(problem));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await natService.saveCGNATRule(rule, ruleNumber, fields);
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
      <DialogContent className="max-w-md max-h-[85vh] flex flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle>{rule ? t("cgnat.editRule") : t("cgnat.createRule")}</DialogTitle>
          <DialogDescription>{t("cgnat.ruleDescription")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSave} noValidate className="flex flex-col flex-1 min-h-0 gap-4">
          <div className="flex-1 min-h-0 overflow-y-auto pr-4">
            <div className="space-y-4">
              <div className="space-y-2">
                <Label>{t("fields.ruleNumber")}</Label>
                <div className="flex items-center h-10 px-3 rounded-md border bg-muted/50 font-mono text-sm">
                  {ruleNumber ?? "—"}
                  {!rule && <span className="ml-2 text-muted-foreground text-xs">{t("cgnat.autoAssigned")}</span>}
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="cgnat-rule-source-pool">{t("cgnat.sourcePoolInternal")}</Label>
                <NamedListSelect
                  id="cgnat-rule-source-pool"
                  value={fields.sourcePool}
                  names={internalNames}
                  onValueChange={(sourcePool) => setFields((f) => ({ ...f, sourcePool }))}
                  noneLabel={t("cgnat.selectInternalPool")}
                  disabled={saving}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="cgnat-rule-translation-pool">{t("cgnat.translationPoolExternal")}</Label>
                <NamedListSelect
                  id="cgnat-rule-translation-pool"
                  value={fields.translationPool}
                  names={externalNames}
                  onValueChange={(translationPool) => setFields((f) => ({ ...f, translationPool }))}
                  noneLabel={t("cgnat.selectExternalPool")}
                  disabled={saving}
                />
              </div>
            </div>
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
