"use client";

import { useState, type FormEvent } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { PolicyInterfacesField } from "./PolicyInterfacesField";
import { routeService, type PolicyRoute, type RouteCapabilitiesResponse } from "@/lib/api/route";
import { policyFormFrom, policyProblem, policyUpdateOps, policyWithDraft } from "@/lib/api/route-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { isDescriptionProblem } from "@/lib/validators/description";
import { useTranslations } from "next-intl";

interface ManagePolicyInterfacesModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  policy: PolicyRoute;
  onSuccess: () => void;
  capabilities: RouteCapabilitiesResponse;
}

export function ManagePolicyInterfacesModal({
  open,
  onOpenChange,
  policy,
  onSuccess,
  capabilities,
}: ManagePolicyInterfacesModalProps) {
  const t = useTranslations("routePolicy");
  const tc = useTranslations("common");
  const [interfaces, setInterfaces] = useState<string[]>(() => [...policy.interfaces]);
  const [patternDraft, setPatternDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A pattern still in the box counts as added, so Save sees it.
  const saved = policyWithDraft({ ...policyFormFrom(policy), interfaces }, patternDraft);
  const hasChanges = policyUpdateOps(policy, saved).length > 0;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const issue = policyProblem(saved, null, capabilities, policy.interfaces);
    if (issue) {
      const { problem: key, params } = issue;
      setError(isDescriptionProblem(key) ? tc(key, params) : t(`policyErrors.${key}`, params));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await routeService.updatePolicy(policy, saved);
    } catch (err) {
      setError(caughtMessage(err, t("manageInterfaces.updateFailed")));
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
          <DialogTitle>{t("manageInterfaces.title")}</DialogTitle>
          <DialogDescription>{t("manageInterfaces.description", { name: policy.name })}</DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="min-w-0 space-y-4">
          <fieldset disabled={saving} className="min-w-0">
            <PolicyInterfacesField
              id="route-policy-manage-interfaces"
              values={interfaces}
              onChange={setInterfaces}
              patternDraft={patternDraft}
              onPatternDraftChange={setPatternDraft}
              saving={saving}
            />
          </fieldset>

          <FormErrorLine message={error} />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={saving || !hasChanges}>
              {saving ? tc("saving") : tc("saveChanges")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
