"use client";

import { useState } from "react";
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
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NumberField } from "@/components/ui/number-field";
import { Loader2 } from "lucide-react";
import { vrfService, type VrfCapabilities, type VrfInstance } from "@/lib/api/vrf";
import { vrfInstanceForm, vrfInstanceProblem, type VrfInstanceForm } from "@/lib/api/vrf-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { useVrfProblemText } from "./useVrfProblemText";

interface CreateVrfModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
  /** Every configured instance (name, table and VNI are unique). */
  instances: VrfInstance[];
  capabilities: VrfCapabilities;
}

/** The page passes a `key` that changes per open, so the form starts empty here. */
export function CreateVrfModal({ open, onOpenChange, onCreated, instances, capabilities }: CreateVrfModalProps) {
  const t = useTranslations("vrf");
  const tc = useTranslations("common");
  const problemText = useVrfProblemText();
  const [form, setForm] = useState<VrfInstanceForm>(() => vrfInstanceForm(null));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const patch = (next: Partial<VrfInstanceForm>) => setForm((prev) => ({ ...prev, ...next }));

  const handleClose = (isOpen: boolean) => {
    if (!isOpen && saving) return;
    onOpenChange(isOpen);
  };

  const handleCreate = async () => {
    const problem = vrfInstanceProblem(null, form, instances, capabilities);
    if (problem) {
      setError(problemText(problem));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await vrfService.createVrf(form);
      onOpenChange(false);
      onCreated();
    } catch (err) {
      setError(caughtMessage(err, t("create.createFailed")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("create.title")}</DialogTitle>
          <DialogDescription>{t("create.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={saving} className="space-y-4 min-w-0">
          <div className="space-y-2">
            <Label htmlFor="vrf-name">{tc("name")} <span className="text-destructive">*</span></Label>
            <Input
              id="vrf-name"
              placeholder={t("example", { value: "MGMT, CUSTOMER" })}
              value={form.name}
              onChange={(e) => patch({ name: e.target.value })}
            />
          </div>

          <NumberField
            id="vrf-table"
            label={t("tableId")}
            required
            value={form.table}
            onChange={(table) => patch({ table })}
            range={capabilities.ranges.table}
          />

          <div className="space-y-2">
            <Label htmlFor="vrf-desc">{tc("description")}</Label>
            <Input
              id="vrf-desc"
              placeholder={tc("optionalDescription")}
              value={form.description}
              onChange={(e) => patch({ description: e.target.value })}
            />
          </div>

          <NumberField
            id="vrf-vni"
            label="VNI"
            value={form.vni}
            onChange={(vni) => patch({ vni })}
            range={capabilities.ranges.vni}
          />

          <div className="flex items-center gap-2">
            <Checkbox
              id="vrf-disabled"
              checked={form.disabled}
              onCheckedChange={(checked) => patch({ disabled: checked === true })}
            />
            <Label htmlFor="vrf-disabled" className="text-sm font-normal">
              {t("create.createDisabled")}
            </Label>
          </div>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleClose(false)} disabled={saving}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleCreate} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {t("createVrf")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
