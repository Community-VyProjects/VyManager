"use client";

import { useState, type FormEvent } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { routeService, type PolicyRoute, type RouteCapabilitiesResponse } from "@/lib/api/route";
import { policyFormFrom, policyProblem, type PolicyForm } from "@/lib/api/route-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { isDescriptionProblem } from "@/lib/validators/description";
import { useTranslations } from "next-intl";

interface EditRoutePolicyModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  policy: PolicyRoute;
  capabilities: RouteCapabilitiesResponse;
}

/** The policy's description and default log; its interfaces and rules have their own dialogs. */
export function EditRoutePolicyModal({ open, onOpenChange, onSuccess, policy, capabilities }: EditRoutePolicyModalProps) {
  const t = useTranslations("routePolicy");
  const tc = useTranslations("common");
  const [form, setForm] = useState<PolicyForm>(() => policyFormFrom(policy));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const issue = policyProblem(form, null, capabilities, policy.interfaces);
    if (issue) {
      const { problem: key, params } = issue;
      setError(isDescriptionProblem(key) ? tc(key, params) : t(`policyErrors.${key}`, params));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await routeService.updatePolicy(policy, form);
    } catch (err) {
      setError(caughtMessage(err, t("editPolicy.updateFailed")));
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
          <DialogTitle>{t("editPolicy.title")}</DialogTitle>
          <DialogDescription>{t("editPolicy.description", { name: policy.name })}</DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="min-w-0 space-y-4">
          <fieldset disabled={saving} className="min-w-0 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="route-policy-edit-description">{tc("description")}</Label>
              <Input
                id="route-policy-edit-description"
                value={form.description}
                maxLength={capabilities.description_max_length}
                onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
              />
            </div>

            <div className="flex items-center space-x-2">
              <Checkbox
                id="route-policy-edit-default-log"
                checked={form.default_log}
                onCheckedChange={(checked) => setForm((prev) => ({ ...prev, default_log: checked === true }))}
                disabled={saving}
              />
              <Label htmlFor="route-policy-edit-default-log" className="text-sm font-normal cursor-pointer">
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
              {saving ? tc("saving") : tc("saveChanges")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
