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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2 } from "lucide-react";
import {
  dhcpv6ServerService,
  type DHCPv6ServerCapabilities,
  type DHCPv6ServerConfig,
  type DHCPv6SharedNetwork,
  type DHCPv6Subnet,
} from "@/lib/api/dhcpv6-server";
import {
  nextSubnetId,
  scopeOptionLeaves,
  subnetDraftFromConfig,
  subnetProblem,
  type SubnetDraft,
  type OptionsEdit,
} from "@/lib/api/dhcpv6-server-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { SubnetBasicFields, useProblemText } from "./DHCPv6ServerFields";
import { DHCPv6ServerOptionsEditor } from "./DHCPv6ServerOptionsEditor";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The network the subnet belongs to. */
  network: DHCPv6SharedNetwork;
  /** The stored subnet being edited; null adds one. */
  subnet: DHCPv6Subnet | null;
  config: DHCPv6ServerConfig;
  capabilities: DHCPv6ServerCapabilities;
  onSuccess: () => void;
}

function initialDraft(
  subnet: DHCPv6Subnet | null,
  config: DHCPv6ServerConfig,
  capabilities: DHCPv6ServerCapabilities,
): SubnetDraft {
  const draft = subnetDraftFromConfig(subnet, capabilities);
  if (!subnet && capabilities.features.subnet_id?.supported === true) draft.subnetId = nextSubnetId(config, capabilities.ranges.subnet_id);
  return draft;
}

export function DHCPv6ServerSubnetModal({ open, onOpenChange, network, subnet, config, capabilities, onSuccess }: Props) {
  const t = useTranslations("dhcpv6Server");
  const tc = useTranslations("common");
  const problemText = useProblemText();
  const isEdit = subnet !== null;
  const [draft, setDraft] = useState<SubnetDraft>(() => initialDraft(subnet, config, capabilities));
  const [tab, setTab] = useState("basic");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasOptions = scopeOptionLeaves(capabilities, "subnet").length > 0;

  const update = (patch: Partial<SubnetDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };
  const updateOptions = (edit: OptionsEdit) => {
    setDraft((prev) => ({ ...prev, options: edit(prev.options) }));
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const problem = subnetProblem(config, network, subnet, draft, capabilities);
    if (problem) {
      setTab(problem.tab ?? "basic");
      setError(problemText(problem));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await dhcpv6ServerService.saveSubnet(config, network.name, subnet, draft, capabilities);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError(caughtMessage(err, t("subnet.saveFailed")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{isEdit ? t("subnet.editTitle") : t("subnet.addTitle")}</DialogTitle>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="space-y-4">
          <Tabs value={tab} onValueChange={setTab}>
            {hasOptions && (
              <TabsList>
                <TabsTrigger value="basic">{t("tabs.basic")}</TabsTrigger>
                <TabsTrigger value="options">{t("tabs.options")}</TabsTrigger>
              </TabsList>
            )}
            <TabsContent value="basic" className="pt-2">
              <SubnetBasicFields
                idPrefix="dhcpv6-subnet"
                draft={draft}
                onChange={update}
                capabilities={capabilities}
                cidrLocked={isEdit}
              />
            </TabsContent>
            {hasOptions && (
              <TabsContent value="options" className="pt-2">
                <DHCPv6ServerOptionsEditor
                  scope="subnet"
                  capabilities={capabilities}
                  value={draft.options}
                  onChange={updateOptions}
                  idPrefix="dhcpv6-subnet-option"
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
