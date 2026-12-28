"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2 } from "lucide-react";
import {
  dhcpv6ServerService,
  type DHCPv6ServerCapabilities,
  type DHCPv6ServerConfig,
  type DHCPv6SharedNetwork,
} from "@/lib/api/dhcpv6-server";
import {
  networkCreateDraft,
  networkCreateProblem,
  networkDraftFromConfig,
  networkProblem,
  nextSubnetId,
  scopeOptionLeaves,
  type NetworkCreateDraft,
  type SubnetDraft,
  type OptionsEdit,
} from "@/lib/api/dhcpv6-server-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { SubnetBasicFields, TextField, useProblemText } from "./DHCPv6ServerFields";
import { DHCPv6ServerOptionsEditor } from "./DHCPv6ServerOptionsEditor";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The stored network being edited; null adds one with its first subnet. */
  network: DHCPv6SharedNetwork | null;
  config: DHCPv6ServerConfig;
  capabilities: DHCPv6ServerCapabilities;
  onSuccess: (name: string) => void;
}

function initialDraft(
  network: DHCPv6SharedNetwork | null,
  config: DHCPv6ServerConfig,
  capabilities: DHCPv6ServerCapabilities,
): NetworkCreateDraft {
  if (network) return { ...networkCreateDraft(capabilities), ...networkDraftFromConfig(network, capabilities) };
  const draft = networkCreateDraft(capabilities);
  if (capabilities.features.subnet_id?.supported === true) draft.subnet.subnetId = nextSubnetId(config, capabilities.ranges.subnet_id);
  return draft;
}

export function DHCPv6ServerNetworkModal({ open, onOpenChange, network, config, capabilities, onSuccess }: Props) {
  const t = useTranslations("dhcpv6Server");
  const tc = useTranslations("common");
  const problemText = useProblemText();
  const isEdit = network !== null;
  const [draft, setDraft] = useState<NetworkCreateDraft>(() => initialDraft(network, config, capabilities));
  const [tab, setTab] = useState("basic");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasOptions = scopeOptionLeaves(capabilities, "shared_network").length > 0;

  const update = (patch: Partial<NetworkCreateDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };
  const updateOptions = (edit: OptionsEdit) => {
    setDraft((prev) => ({ ...prev, options: edit(prev.options) }));
    setError(null);
  };
  const updateSubnet = (patch: Partial<SubnetDraft>) => {
    setDraft((prev) => ({ ...prev, subnet: { ...prev.subnet, ...patch } }));
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const problem = network ? networkProblem(draft, capabilities) : networkCreateProblem(config, draft, capabilities);
    if (problem) {
      setTab(problem.tab ?? "basic");
      setError(problemText(problem));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (network) await dhcpv6ServerService.saveNetwork(network, draft, capabilities);
      else await dhcpv6ServerService.createNetwork(config, draft, capabilities);
      onOpenChange(false);
      onSuccess(network?.name ?? draft.name.trim());
    } catch (err) {
      setError(caughtMessage(err, t(isEdit ? "network.saveFailed" : "network.createFailed")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{isEdit ? t("network.editTitle") : t("network.addTitle")}</DialogTitle>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="space-y-4">
          <Tabs value={tab} onValueChange={setTab}>
            {hasOptions && (
              <TabsList>
                <TabsTrigger value="basic">{t("tabs.basic")}</TabsTrigger>
                <TabsTrigger value="options">{t("tabs.options")}</TabsTrigger>
              </TabsList>
            )}

            <TabsContent value="basic" className="space-y-4 pt-2">
              <div className="grid grid-cols-2 gap-4">
                <TextField
                  id="dhcpv6-network-name"
                  label={t("labels.networkName")}
                  value={draft.name}
                  onChange={(name) => update({ name })}
                  disabled={isEdit}
                />
                <TextField
                  id="dhcpv6-network-description"
                  label={tc("description")}
                  value={draft.description}
                  onChange={(description) => update({ description })}
                />
                {capabilities.features.shared_network_interface?.supported === true && (
                  <div className="space-y-2 col-span-2">
                    <Label htmlFor="dhcpv6-network-interface">{t("labels.interface")}</Label>
                    <InterfaceSelect
                      id="dhcpv6-network-interface"
                      value={draft.interface}
                      onValueChange={(value) => update({ interface: value })}
                      noneOption={{ label: tc("none"), value: "" }}
                    />
                  </div>
                )}
              </div>

              {!isEdit && (
                <div className="space-y-3 border-t pt-4">
                  <h3 className="text-sm font-semibold">{t("network.firstSubnet")}</h3>
                  <SubnetBasicFields
                    idPrefix="dhcpv6-network-subnet"
                    draft={draft.subnet}
                    onChange={updateSubnet}
                    capabilities={capabilities}
                    cidrLocked={false}
                  />
                </div>
              )}
            </TabsContent>

            {hasOptions && (
              <TabsContent value="options" className="pt-2">
                <DHCPv6ServerOptionsEditor
                  scope="shared_network"
                  capabilities={capabilities}
                  value={draft.options}
                  onChange={updateOptions}
                  idPrefix="dhcpv6-network-option"
                />
              </TabsContent>
            )}
          </Tabs>

          <FormErrorLine message={error} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {isEdit ? tc("saveChanges") : tc("add")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
