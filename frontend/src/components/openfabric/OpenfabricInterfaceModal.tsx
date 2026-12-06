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
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import {
  openfabricService,
  type OpenfabricCapabilities,
  type OpenfabricConfig,
  type OpenfabricInterfaceConfig,
} from "@/lib/api/openfabric";
import {
  interfaceDraftFromConfig,
  openfabricInterfaceProblem,
  type OpenfabricInterfaceDraft,
} from "@/lib/api/openfabric-save-ops";
import { pimProblemArgs } from "@/lib/api/pim-save-ops";
import type { ApiError } from "@/lib/types/api";
import {
  OpenfabricInterfacePick,
  OpenfabricNumberField,
  OpenfabricPasswordFields,
  useFreeInterfaces,
} from "./OpenfabricFormFields";
import { interfaceProblemTab, type InterfaceTab } from "./openfabric-form";

interface OpenfabricInterfaceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The domain the interface belongs to. */
  domain: string;
  /** The stored interface for an edit, null for an Add. */
  existing: OpenfabricInterfaceConfig | null;
  config: OpenfabricConfig;
  capabilities: OpenfabricCapabilities;
  onSuccess: () => void;
}

export function OpenfabricInterfaceModal({
  open,
  onOpenChange,
  domain,
  existing,
  config,
  capabilities,
  onSuccess,
}: OpenfabricInterfaceModalProps) {
  const t = useTranslations("openfabric");
  const tc = useTranslations("common");
  const isEdit = existing !== null;
  const features = capabilities.features;
  const ranges = capabilities.ranges;

  const [draft, setDraft] = useState<OpenfabricInterfaceDraft>(() => interfaceDraftFromConfig(existing));
  const [tab, setTab] = useState<InterfaceTab>("general");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // An interface can be in one domain only, so an Add offers none that any domain uses.
  const usedInterfaces = config.domains.flatMap((d) => d.interfaces.map((i) => i.name));
  const { interfaces, loadError } = useFreeInterfaces(open && !isEdit, usedInterfaces);

  const update = (patch: Partial<OpenfabricInterfaceDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && submitting) return;
    onOpenChange(next);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const problem = openfabricInterfaceProblem(existing, draft, capabilities);
    if (problem) {
      setTab(interfaceProblemTab(problem.key));
      setError(t(`validation.${problem.key}`, pimProblemArgs(problem)));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await openfabricService.saveInterface(domain, existing, draft, capabilities);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError((err as ApiError).message || t("interfaceModal.saveFailed"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("interfaceModal.editTitle") : t("interfaceModal.addTitle")}</DialogTitle>
          <DialogDescription>{t("interfaceModal.description", { domain })}</DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="space-y-4">
          <FormErrorLine message={error ?? loadError} />

          <Tabs value={tab} onValueChange={(value) => setTab(value as InterfaceTab)}>
            <TabsList className="w-full">
              <TabsTrigger value="general" className="flex-1">{t("modal.general")}</TabsTrigger>
              <TabsTrigger value="timers" className="flex-1">{t("modal.timers")}</TabsTrigger>
              {features.interface_password.supported && (
                <TabsTrigger value="auth" className="flex-1">{t("modal.authentication")}</TabsTrigger>
              )}
            </TabsList>

            <TabsContent value="general" className="space-y-4 mt-4">
              <OpenfabricInterfacePick
                idPrefix="of-iface"
                isEdit={isEdit}
                draft={draft}
                interfaces={interfaces}
                showAddressFamily={features.interface_address_family.supported}
                onChange={update}
              />

              <OpenfabricNumberField
                id="of-iface-metric"
                label={t("shared.metric")}
                value={draft.metric}
                range={ranges.metric}
                onChange={(metric) => update({ metric })}
              />

              <div className="flex items-center gap-2">
                <Checkbox
                  id="of-iface-passive"
                  checked={draft.passive}
                  onCheckedChange={(c) => update({ passive: c === true })}
                />
                <Label htmlFor="of-iface-passive">{t("interfaceModal.passive")}</Label>
              </div>
            </TabsContent>

            <TabsContent value="timers" className="space-y-4 mt-4">
              <div className="grid grid-cols-2 gap-4">
                <OpenfabricNumberField
                  id="of-iface-csnp"
                  label={t("interfaceModal.csnpInterval")}
                  value={draft.csnpInterval}
                  range={ranges.csnp_interval}
                  onChange={(csnpInterval) => update({ csnpInterval })}
                />
                <OpenfabricNumberField
                  id="of-iface-hello"
                  label={t("interfaceModal.helloInterval")}
                  value={draft.helloInterval}
                  range={ranges.hello_interval}
                  onChange={(helloInterval) => update({ helloInterval })}
                />
                <OpenfabricNumberField
                  id="of-iface-multiplier"
                  label={t("interfaceModal.helloMultiplier")}
                  value={draft.helloMultiplier}
                  range={ranges.hello_multiplier}
                  onChange={(helloMultiplier) => update({ helloMultiplier })}
                />
                <OpenfabricNumberField
                  id="of-iface-psnp"
                  label={t("interfaceModal.psnpInterval")}
                  value={draft.psnpInterval}
                  range={ranges.psnp_interval}
                  onChange={(psnpInterval) => update({ psnpInterval })}
                />
              </div>
            </TabsContent>

            {features.interface_password.supported && (
              <TabsContent value="auth" className="space-y-4 mt-4">
                <OpenfabricPasswordFields
                  idPrefix="of-iface"
                  passwordType={draft.passwordType}
                  password={draft.password}
                  onChange={update}
                />
              </TabsContent>
            )}
          </Tabs>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={submitting}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {isEdit ? tc("saveChanges") : tc("addInterface")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
