"use client";

import { useState, type FormEvent } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PolicyInterfacesField } from "./PolicyInterfacesField";
import { routeService, type RouteCapabilitiesResponse, type RoutePolicyType } from "@/lib/api/route";
import { normalizePolicyForm, policyProblem, policyWithDraft, type PolicyForm } from "@/lib/api/route-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { isDescriptionProblem } from "@/lib/validators/description";
import { useTranslations } from "next-intl";
import { familyLabel } from "@/lib/rule-list";

const NAME_EXAMPLE = "MY-POLICY";

interface CreateRoutePolicyModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called with the name of the policy the device now has. */
  onSuccess: (name: string) => void;
  policyType: RoutePolicyType;
  /** Names the family already has. */
  existingNames: string[];
  capabilities: RouteCapabilitiesResponse;
}

export function CreateRoutePolicyModal({
  open,
  onOpenChange,
  onSuccess,
  policyType,
  existingNames,
  capabilities,
}: CreateRoutePolicyModalProps) {
  const t = useTranslations("routePolicy");
  const tr = useTranslations("routeRuleModal");
  const tc = useTranslations("common");
  const [form, setForm] = useState<PolicyForm>({ name: "", description: "", default_log: false, interfaces: [] });
  const [patternDraft, setPatternDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const family = familyLabel(policyType);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    // A pattern still in the box counts as added, so the save sees it.
    const saved = policyWithDraft(form, patternDraft);
    const issue = policyProblem(saved, existingNames, capabilities);
    if (issue) {
      const { problem: key, params } = issue;
      setError(isDescriptionProblem(key) ? tc(key, params) : t(`policyErrors.${key}`, params));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await routeService.createPolicy(policyType, saved);
    } catch (err) {
      setError(caughtMessage(err, t("createPolicy.createFailed")));
      return;
    } finally {
      setSaving(false);
    }
    onOpenChange(false);
    onSuccess(normalizePolicyForm(saved).name);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("createPolicy.title", { family })}</DialogTitle>
          <DialogDescription>{t("createPolicy.description", { family })}</DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="min-w-0 space-y-4">
          <fieldset disabled={saving} className="min-w-0 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="route-policy-name">{t("createPolicy.nameLabel")} <span className="text-destructive">*</span></Label>
              <Input
                id="route-policy-name"
                placeholder={tr("examplePlaceholder", { example: NAME_EXAMPLE })}
                value={form.name}
                onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                className="font-mono"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="route-policy-description">{tc("description")}</Label>
              <Input
                id="route-policy-description"
                value={form.description}
                maxLength={capabilities.description_max_length}
                onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
              />
            </div>

            <PolicyInterfacesField
              id="route-policy-interfaces"
              values={form.interfaces}
              onChange={(interfaces) => setForm((prev) => ({ ...prev, interfaces }))}
              patternDraft={patternDraft}
              onPatternDraftChange={setPatternDraft}
              saving={saving}
            />

            <div className="flex items-center space-x-2">
              <Checkbox
                id="route-policy-default-log"
                checked={form.default_log}
                onCheckedChange={(checked) => setForm((prev) => ({ ...prev, default_log: checked === true }))}
                disabled={saving}
              />
              <Label htmlFor="route-policy-default-log" className="text-sm font-normal cursor-pointer">
                {t("defaultLog")}
              </Label>
            </div>
          </fieldset>

          <FormErrorLine message={error} />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? tc("creating") : t("page.createList")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
