"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { InterfaceMultiSelect } from "@/components/ui/interface-multi-select";
import { flowtablesService, type Flowtable } from "@/lib/api/firewall-flowtables";
import {
  flowtableDraft,
  flowtableProblem,
  type FlowtableDraft,
} from "@/lib/api/firewall-flowtables-save-ops";
import { caughtMessage } from "@/lib/api-error";

interface FlowtableModalProps {
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  existingFlowtables: Flowtable[];
  existing?: Flowtable | null;
  /** Offload values from capabilities (`offload_types`). */
  offloadTypes: string[];
}

/** Mount with a key per flowtable: the form is seeded from props once. */
export function FlowtableModal({
  onOpenChange,
  onSuccess,
  existingFlowtables,
  existing,
  offloadTypes,
}: FlowtableModalProps) {
  const t = useTranslations("firewallFlowtables");
  const tc = useTranslations("common");
  const isEdit = !!existing;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<FlowtableDraft>(() => flowtableDraft(existing));

  const set = <K extends keyof FlowtableDraft>(key: K) => (value: FlowtableDraft[K]) =>
    setDraft((prev) => ({ ...prev, [key]: value }));

  const close = (open: boolean) => {
    if (!loading) onOpenChange(open);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const problem = flowtableProblem(
      existing ?? null,
      draft,
      existingFlowtables.map((ft) => ft.name)
    );
    if (problem) {
      const { problem: key, params } = problem;
      setError(key === "alreadyConfigured" ? tc(key, params) : t(`modal.${key}`, params));
      return;
    }
    setLoading(true);
    try {
      await flowtablesService.saveFlowtable(existing ?? null, draft);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, isEdit ? t("modal.updateFailed") : t("modal.createFailed")));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open onOpenChange={close}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {isEdit ? t("modal.editTitle", { name: existing.name }) : t("createFlowtable")}
          </DialogTitle>
          <DialogDescription>
            {isEdit ? t("modal.editDescription") : t("modal.createDescription")}
          </DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit}>
          <fieldset disabled={loading} className="min-w-0 space-y-4 py-4">
            <FormErrorLine message={error} />

            <div className="space-y-2">
              <Label htmlFor="name">
                {tc("name")} {isEdit ? null : <span className="text-destructive">*</span>}
              </Label>
              <Input
                id="name"
                value={draft.name}
                onChange={(e) => set("name")(e.target.value)}
                placeholder={t("modal.namePlaceholder")}
                className={isEdit ? "font-mono bg-muted" : "font-mono"}
                disabled={isEdit}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="description">{tc("description")}</Label>
              <Input
                id="description"
                value={draft.description}
                onChange={(e) => set("description")(e.target.value)}
                placeholder={tc("optionalDescription")}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="interfaces">
                {t("interfaces")} <span className="text-destructive">*</span>
              </Label>
              <InterfaceMultiSelect
                id="interfaces"
                values={draft.interfaces}
                onChange={set("interfaces")}
                placeholder={tc("selectInterface")}
                disabled={loading}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="offload">{t("offloadType")}</Label>
              <NamedListSelect
                id="offload"
                value={draft.offload}
                names={offloadTypes}
                noneLabel={tc("default")}
                onValueChange={set("offload")}
                disabled={loading}
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => close(false)}>
                {tc("cancel")}
              </Button>
              <Button type="submit">
                {loading
                  ? isEdit
                    ? tc("saving")
                    : tc("creating")
                  : isEdit
                    ? tc("saveChanges")
                    : t("createFlowtable")}
              </Button>
            </DialogFooter>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  );
}
