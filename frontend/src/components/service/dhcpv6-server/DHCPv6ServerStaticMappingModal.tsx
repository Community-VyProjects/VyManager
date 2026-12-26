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
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { Loader2 } from "lucide-react";
import {
  dhcpv6ServerService,
  type DHCPv6ServerCapabilities,
  type DHCPv6ServerConfig,
  type DHCPv6SharedNetwork,
  type DHCPv6StaticMapping,
} from "@/lib/api/dhcpv6-server";
import {
  scopeOptionLeaves,
  staticMappingDraftFromConfig,
  staticMappingProblem,
  type MappingIdentity,
  type StaticMappingDraft,
  valueKey,
  type OptionsEdit,
} from "@/lib/api/dhcpv6-server-save-ops";
import type { ApiError } from "@/lib/types/api";
import { SubnetPicker, TextField, useProblemText } from "./DHCPv6ServerFields";
import { DHCPv6ServerOptionsEditor } from "./DHCPv6ServerOptionsEditor";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  network: DHCPv6SharedNetwork;
  /** The subnet of the edited mapping, or the one an Add starts with ("" = pick). */
  subnet: string;
  /** The stored mapping being edited; null adds one. */
  mapping: DHCPv6StaticMapping | null;
  config: DHCPv6ServerConfig;
  capabilities: DHCPv6ServerCapabilities;
  onSuccess: () => void;
}

export function DHCPv6ServerStaticMappingModal({
  open,
  onOpenChange,
  network,
  subnet,
  mapping,
  config,
  capabilities,
  onSuccess,
}: Props) {
  const t = useTranslations("dhcpv6Server");
  const tc = useTranslations("common");
  const problemText = useProblemText();
  const isEdit = mapping !== null;
  const hasMac = capabilities.features.static_mapping_mac?.supported === true;
  const multiIpv6 = capabilities.features.static_mapping_multi_ipv6?.supported === true;
  const [draft, setDraft] = useState<StaticMappingDraft>(() =>
    staticMappingDraftFromConfig(subnet, mapping, capabilities),
  );
  const [tab, setTab] = useState("basic");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasOptions = scopeOptionLeaves(capabilities, "static_mapping").length > 0;
  const storedSubnet = network.subnets.find((s) => s.subnet === draft.subnet) ?? null;

  const update = (patch: Partial<StaticMappingDraft>) => {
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
    const problem = staticMappingProblem(config, storedSubnet, mapping, draft, capabilities);
    if (problem) {
      setTab(problem.tab ?? "basic");
      setError(problemText(problem));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await dhcpv6ServerService.saveStaticMapping(network.name, mapping, draft, capabilities);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError((err as ApiError).message || t("mapping.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  const addressesLabel = t("labels.ipv6Addresses");
  const prefixesLabel = t("labels.ipv6Prefixes");

  const basic = (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <SubnetPicker
          id="dhcpv6-mapping-subnet"
          value={draft.subnet}
          subnets={network.subnets}
          onChange={(value) => update({ subnet: value })}
          locked={isEdit}
        />
        <TextField
          id="dhcpv6-mapping-name"
          label={t("labels.mappingName")}
          value={draft.name}
          onChange={(name) => update({ name })}
          disabled={isEdit}
        />
      </div>

      {hasMac ? (
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="dhcpv6-mapping-identify-by">{t("labels.identifyBy")}</Label>
            <Select
              value={draft.identifyBy}
              onValueChange={(identifyBy) => update({ identifyBy: identifyBy as MappingIdentity })}
            >
              <SelectTrigger id="dhcpv6-mapping-identify-by">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="mac">{t("labels.mac")}</SelectItem>
                <SelectItem value="duid">{t("labels.duid")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {draft.identifyBy === "mac" ? (
            <TextField
              id="dhcpv6-mapping-mac"
              label={t("labels.mac")}
              value={draft.mac}
              onChange={(mac) => update({ mac })}
            />
          ) : (
            <TextField
              id="dhcpv6-mapping-duid"
              label={t("labels.duid")}
              value={draft.duid}
              onChange={(duid) => update({ duid })}
            />
          )}
        </div>
      ) : (
        <TextField
          id="dhcpv6-mapping-identifier"
          label={t("labels.identifier")}
          value={draft.duid}
          onChange={(duid) => update({ duid })}
        />
      )}

      {multiIpv6 ? (
        <>
          <MultiValueInput
            id="dhcpv6-mapping-addresses"
            label={addressesLabel}
            values={draft.ipv6Addresses}
            onChange={(ipv6Addresses) => update({ ipv6Addresses })}
            draft={draft.pendingAddress}
            onDraftChange={(pendingAddress) => update({ pendingAddress })}
            compareKey={valueKey}
            addLabel={tc("addValue", { label: addressesLabel })}
            removeLabel={(v) => tc("removeValue", { value: v })}
          />
          <MultiValueInput
            id="dhcpv6-mapping-prefixes"
            label={prefixesLabel}
            values={draft.ipv6Prefixes}
            onChange={(ipv6Prefixes) => update({ ipv6Prefixes })}
            draft={draft.pendingPrefix}
            onDraftChange={(pendingPrefix) => update({ pendingPrefix })}
            compareKey={valueKey}
            addLabel={tc("addValue", { label: prefixesLabel })}
            removeLabel={(v) => tc("removeValue", { value: v })}
          />
        </>
      ) : (
        <div className="grid grid-cols-2 gap-4">
          <TextField
            id="dhcpv6-mapping-address"
            label={t("labels.ipv6Address")}
            value={draft.ipv6Addresses[0] ?? ""}
            onChange={(value) => update({ ipv6Addresses: [value] })}
          />
          <TextField
            id="dhcpv6-mapping-prefix"
            label={t("labels.ipv6Prefix")}
            value={draft.ipv6Prefixes[0] ?? ""}
            onChange={(value) => update({ ipv6Prefixes: [value] })}
          />
        </div>
      )}

      <div className="flex items-center gap-2">
        <Checkbox
          id="dhcpv6-mapping-disable"
          checked={draft.disabled}
          onCheckedChange={(checked) => update({ disabled: checked === true })}
        />
        <Label htmlFor="dhcpv6-mapping-disable">{t("labels.disableMapping")}</Label>
      </div>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{isEdit ? t("mapping.editTitle") : t("mapping.addTitle")}</DialogTitle>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="space-y-4">
          <FormErrorLine message={error} />

          {hasOptions ? (
            <Tabs value={tab} onValueChange={setTab}>
              <TabsList>
                <TabsTrigger value="basic">{t("tabs.basic")}</TabsTrigger>
                <TabsTrigger value="options">{t("tabs.options")}</TabsTrigger>
              </TabsList>
              <TabsContent value="basic" className="pt-2">
                {basic}
              </TabsContent>
              <TabsContent value="options" className="pt-2">
                <DHCPv6ServerOptionsEditor
                  scope="static_mapping"
                  capabilities={capabilities}
                  value={draft.options}
                  onChange={updateOptions}
                  idPrefix="dhcpv6-mapping-option"
                />
              </TabsContent>
            </Tabs>
          ) : (
            basic
          )}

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
