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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Separator } from "@/components/ui/separator";
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import {
  openfabricService,
  type OpenfabricCapabilities,
  type OpenfabricConfig,
  type OpenfabricDomainConfig,
} from "@/lib/api/openfabric";
import {
  domainDraftFromConfig,
  openfabricDomainProblem,
  openfabricNeedsNet,
  type OpenfabricDomainDraft,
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
import { domainProblemTab, type DomainTab } from "./openfabric-form";

interface OpenfabricDomainModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The stored domain for an edit, null for an Add. */
  existing: OpenfabricDomainConfig | null;
  config: OpenfabricConfig;
  capabilities: OpenfabricCapabilities;
  onSuccess: () => void;
}

export function OpenfabricDomainModal({
  open,
  onOpenChange,
  existing,
  config,
  capabilities,
  onSuccess,
}: OpenfabricDomainModalProps) {
  const t = useTranslations("openfabric");
  const tc = useTranslations("common");
  const isEdit = existing !== null;
  const needsNet = !isEdit && openfabricNeedsNet(config);
  const features = capabilities.features;
  const ranges = capabilities.ranges;

  const [draft, setDraft] = useState<OpenfabricDomainDraft>(() => domainDraftFromConfig(existing));
  const [tab, setTab] = useState<DomainTab>("general");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const usedInterfaces = config.domains.flatMap((d) => d.interfaces.map((i) => i.name));
  const { interfaces, loadError } = useFreeInterfaces(open && !isEdit, usedInterfaces);

  const update = (patch: Partial<OpenfabricDomainDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const updateInterface = (patch: Partial<OpenfabricInterfaceDraft>) => {
    setDraft((prev) => ({ ...prev, firstInterface: { ...prev.firstInterface, ...patch } }));
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && submitting) return;
    onOpenChange(next);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const problem = openfabricDomainProblem(config, existing, draft, capabilities);
    if (problem) {
      setTab(domainProblemTab(problem.key));
      setError(t(`validation.${problem.key}`, pimProblemArgs(problem)));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await openfabricService.saveDomain(config, existing, draft, capabilities);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError((err as ApiError).message || t("domainModal.saveFailed"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("domainModal.editTitle") : t("domainModal.addTitle")}</DialogTitle>
          <DialogDescription>{t("domainModal.description")}</DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="space-y-4">
          <FormErrorLine message={error ?? loadError} />

          <Tabs value={tab} onValueChange={(value) => setTab(value as DomainTab)}>
            <TabsList className="w-full">
              <TabsTrigger value="general" className="flex-1">{t("modal.general")}</TabsTrigger>
              <TabsTrigger value="options" className="flex-1">{t("domainModal.options")}</TabsTrigger>
              {features.domain_password.supported && (
                <TabsTrigger value="auth" className="flex-1">{t("modal.authentication")}</TabsTrigger>
              )}
            </TabsList>

            <TabsContent value="general" className="space-y-4 mt-4">
              <div className="space-y-2">
                <Label htmlFor="of-domain-name">{t("domainModal.domainName")}</Label>
                <Input
                  id="of-domain-name"
                  value={draft.name}
                  disabled={isEdit}
                  onChange={(e) => update({ name: e.target.value })}
                  placeholder={t("eg", { value: "my-fabric" })}
                />
              </div>

              {needsNet && (
                <div className="space-y-2">
                  <Label htmlFor="of-domain-net">{t("shared.netAddress")}</Label>
                  <Input
                    id="of-domain-net"
                    value={draft.net}
                    onChange={(e) => update({ net: e.target.value })}
                    placeholder={t("eg", { value: "49.0001.1921.6800.1001.00" })}
                    className="font-mono"
                  />
                </div>
              )}

              {features.fabric_tier.supported && (
                <OpenfabricNumberField
                  id="of-domain-tier"
                  label={t("shared.fabricTier")}
                  value={draft.fabricTier}
                  range={ranges.fabric_tier}
                  placeholder={t("domainModal.autoDetect")}
                  onChange={(fabricTier) => update({ fabricTier })}
                />
              )}

              {!isEdit && (
                <>
                  <Separator />
                  <h4 className="text-sm font-medium">{t("domainModal.firstInterface")}</h4>
                  <OpenfabricInterfacePick
                    idPrefix="of-domain-iface"
                    isEdit={false}
                    draft={draft.firstInterface}
                    interfaces={interfaces}
                    showAddressFamily={features.interface_address_family.supported}
                    onChange={updateInterface}
                  />
                </>
              )}
            </TabsContent>

            <TabsContent value="options" className="space-y-4 mt-4">
              <div className="space-y-3">
                <h4 className="text-sm font-medium">{t("shared.flags")}</h4>
                <div className="grid grid-cols-1 gap-3 pl-2">
                  <div className="flex items-center gap-2">
                    <Checkbox
                      id="of-log-adj"
                      checked={draft.logAdjacencyChanges}
                      onCheckedChange={(c) => update({ logAdjacencyChanges: c === true })}
                    />
                    <Label htmlFor="of-log-adj">{t("domainModal.logAdjChanges")}</Label>
                  </div>
                  <div className="flex items-center gap-2">
                    <Checkbox
                      id="of-purge-orig"
                      checked={draft.purgeOriginator}
                      onCheckedChange={(c) => update({ purgeOriginator: c === true })}
                    />
                    <Label htmlFor="of-purge-orig">{t("domainModal.purgeOriginator")}</Label>
                  </div>
                  <div className="flex items-center gap-2">
                    <Checkbox
                      id="of-overload-bit"
                      checked={draft.setOverloadBit}
                      onCheckedChange={(c) => update({ setOverloadBit: c === true })}
                    />
                    <Label htmlFor="of-overload-bit">{t("domainModal.setOverloadBit")}</Label>
                  </div>
                </div>
              </div>

              <Separator />

              <div className="space-y-3">
                <h4 className="text-sm font-medium">{t("modal.timers")}</h4>
                <div className="grid grid-cols-2 gap-4">
                  <OpenfabricNumberField
                    id="of-lsp-gen"
                    label={t("domainModal.lspGenInterval")}
                    value={draft.lspGenInterval}
                    range={ranges.lsp_gen_interval}
                    onChange={(lspGenInterval) => update({ lspGenInterval })}
                  />
                  <OpenfabricNumberField
                    id="of-lsp-refresh"
                    label={t("domainModal.lspRefreshInterval")}
                    value={draft.lspRefreshInterval}
                    range={ranges.lsp_refresh_interval}
                    onChange={(lspRefreshInterval) => update({ lspRefreshInterval })}
                  />
                  <OpenfabricNumberField
                    id="of-max-lsp"
                    label={t("domainModal.maxLspLifetime")}
                    value={draft.maxLspLifetime}
                    range={ranges.max_lsp_lifetime}
                    onChange={(maxLspLifetime) => update({ maxLspLifetime })}
                  />
                  <OpenfabricNumberField
                    id="of-spf"
                    label={t("domainModal.spfInterval")}
                    value={draft.spfInterval}
                    range={ranges.spf_interval}
                    onChange={(spfInterval) => update({ spfInterval })}
                  />
                </div>
              </div>
            </TabsContent>

            {features.domain_password.supported && (
              <TabsContent value="auth" className="space-y-4 mt-4">
                <OpenfabricPasswordFields
                  idPrefix="of-domain"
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
              {isEdit ? tc("saveChanges") : t("shared.addDomain")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
