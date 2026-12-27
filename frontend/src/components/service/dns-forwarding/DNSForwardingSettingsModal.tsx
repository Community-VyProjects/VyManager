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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { InterfaceMultiSelect } from "@/components/ui/interface-multi-select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { listEditor } from "@/lib/multi-value-pending";
import { Loader2 } from "lucide-react";
import {
  dnsForwardingService,
  type DNSForwardingCapabilities,
  type DNSForwardingConfig,
} from "@/lib/api/dns-forwarding";
import {
  settingsDraftFromConfig,
  settingsProblem,
  type SettingsDraft,
  type SettingsListKey,
  addressKey,
} from "@/lib/api/dns-forwarding-save-ops";
import type { ApiError } from "@/lib/types/api";
import { NumberField } from "@/components/ui/number-field";
import { useProblemText } from "./DNSForwardingFields";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: DNSForwardingConfig;
  capabilities: DNSForwardingCapabilities;
  onSuccess: () => void;
}

export function DNSForwardingSettingsModal({ open, onOpenChange, config, capabilities, onSuccess }: Props) {
  const t = useTranslations("dnsForwarding");
  const tc = useTranslations("common");
  const problemText = useProblemText();
  const [draft, setDraft] = useState<SettingsDraft>(() => settingsDraftFromConfig(config));
  const [pending, setPending] = useState<Partial<Record<SettingsListKey, string>>>({});
  const [tab, setTab] = useState("listener");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editList = listEditor(() => setError(null));

  const { features, ranges, values } = capabilities;

  const update = (patch: Partial<SettingsDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const problem = settingsProblem(config, draft, capabilities, pending);
    if (problem) {
      if (problem.tab) setTab(problem.tab);
      setError(problemText(problem));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await dnsForwardingService.saveSettings(config, draft, capabilities, pending);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError((err as ApiError).message || t("settings.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  const listField = (key: SettingsListKey, id: string) => (
    <MultiValueInput
      id={id}
      label={t(`labels.${key}`)}
      values={draft[key]}
      onChange={(next) => update({ [key]: next } as Partial<SettingsDraft>)}
      draft={pending[key] ?? ""}
      onDraftChange={editList((text: string) => setPending((prev) => ({ ...prev, [key]: text })))}
      compareKey={addressKey}
      addLabel={tc("addValue", { label: t(`labels.${key}`) })}
      removeLabel={(value) => tc("removeValue", { value })}
    />
  );

  const checkbox = (id: string, key: "system" | "ignoreHostsFile" | "noServeRfc1918") => (
    <div className="flex items-center gap-2">
      <Checkbox id={id} checked={draft[key]} onCheckedChange={(c) => update({ [key]: c === true })} />
      <Label htmlFor={id} className="cursor-pointer">{t(`labels.${key}`)}</Label>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{t("settings.title")}</DialogTitle>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="space-y-4">
          <FormErrorLine message={error} />

          <Tabs value={tab} onValueChange={setTab}>
            <TabsList className="w-full">
              <TabsTrigger value="listener" className="flex-1">{t("settings.tabListener")}</TabsTrigger>
              <TabsTrigger value="resolver" className="flex-1">{t("settings.tabResolver")}</TabsTrigger>
              <TabsTrigger value="routing" className="flex-1">{t("content.routing")}</TabsTrigger>
              <TabsTrigger value="ecs" className="flex-1">{t("content.ecsOptions")}</TabsTrigger>
            </TabsList>

            <TabsContent value="listener" className="space-y-5 pt-2">
              {listField("listenAddresses", "dnsf-listen")}
              {listField("allowFrom", "dnsf-allow-from")}
              <NumberField
                mono
                id="dnsf-port"
                label={t("labels.port")}
                value={draft.port}
                onChange={(port) => update({ port })}
                range={ranges.port}
              />
            </TabsContent>

            <TabsContent value="resolver" className="space-y-5 pt-2">
              <div className="grid grid-cols-2 gap-4">
                <NumberField
                  mono
                  id="dnsf-cache-size"
                  label={t("labels.cacheSize")}
                  value={draft.cacheSize}
                  onChange={(cacheSize) => update({ cacheSize })}
                  range={ranges.cache_size}
                />
                <div className="space-y-2">
                  <Label htmlFor="dnsf-dnssec">{t("labels.dnssec")}</Label>
                  <NamedListSelect
                    id="dnsf-dnssec"
                    value={draft.dnssec}
                    names={values.dnssec}
                    onValueChange={(dnssec) => update({ dnssec })}
                    noneLabel={tc("default")}
                  />
                </div>
                <NumberField
                  mono
                  id="dnsf-negative-ttl"
                  label={t("labels.negativeTtl")}
                  value={draft.negativeTtl}
                  onChange={(negativeTtl) => update({ negativeTtl })}
                  range={ranges.negative_ttl}
                />
                <NumberField
                  mono
                  id="dnsf-timeout"
                  label={t("labels.timeout")}
                  value={draft.timeout}
                  onChange={(timeout) => update({ timeout })}
                  range={ranges.timeout}
                />
                <NumberField
                  mono
                  id="dnsf-serve-stale"
                  label={t("labels.serveStaleExtension")}
                  value={draft.serveStaleExtension}
                  onChange={(serveStaleExtension) => update({ serveStaleExtension })}
                  range={ranges.serve_stale_extension}
                />
                {features.minimum_ttl_override.supported && (
                  <NumberField
                    mono
                    id="dnsf-minimum-ttl"
                    label={t("labels.minimumTtlOverride")}
                    value={draft.minimumTtlOverride}
                    onChange={(minimumTtlOverride) => update({ minimumTtlOverride })}
                    range={ranges.minimum_ttl_override}
                  />
                )}
                {features.ttl_percent.supported && (
                  <NumberField
                    mono
                    id="dnsf-ttl-percent"
                    label={t("labels.ttlPercent")}
                    value={draft.ttlPercent}
                    onChange={(ttlPercent) => update({ ttlPercent })}
                    range={ranges.ttl_percent}
                  />
                )}
                {features.nothing_below_nxdomain.supported && (
                  <div className="space-y-2">
                    <Label htmlFor="dnsf-nbn">{t("labels.nothingBelowNxdomain")}</Label>
                    <NamedListSelect
                      id="dnsf-nbn"
                      value={draft.nothingBelowNxdomain}
                      names={values.nothing_below_nxdomain}
                      onValueChange={(nothingBelowNxdomain) => update({ nothingBelowNxdomain })}
                      noneLabel={tc("default")}
                    />
                  </div>
                )}
              </div>
              <div className="space-y-3">
                {checkbox("dnsf-system", "system")}
                {checkbox("dnsf-ignore-hosts", "ignoreHostsFile")}
                {checkbox("dnsf-no-rfc1918", "noServeRfc1918")}
              </div>
            </TabsContent>

            <TabsContent value="routing" className="space-y-5 pt-2">
              {listField("sourceAddresses", "dnsf-source")}
              <div className="space-y-2">
                <Label htmlFor="dnsf-dhcp">{t("labels.dhcpInterfaces")}</Label>
                <InterfaceMultiSelect
                  id="dnsf-dhcp"
                  values={draft.dhcpInterfaces}
                  onChange={(dhcpInterfaces) => update({ dhcpInterfaces })}
                />
              </div>
              {listField("excludeThrottleAddresses", "dnsf-throttle")}
              {features.recursion_exclude_address.supported &&
                listField("recursionExcludeAddresses", "dnsf-recursion-exclude")}
              <div className="space-y-2">
                <Label htmlFor="dnsf-dns64">{t("labels.dns64Prefix")}</Label>
                <Input
                  id="dnsf-dns64"
                  value={draft.dns64Prefix}
                  onChange={(e) => update({ dns64Prefix: e.target.value })}
                  className="font-mono"
                />
              </div>
            </TabsContent>

            <TabsContent value="ecs" className="space-y-5 pt-2">
              {listField("ecsAddFor", "dnsf-ecs-add-for")}
              <NumberField
                mono
                id="dnsf-ecs-bits"
                label={t("labels.ecsIpv4Bits")}
                value={draft.ecsIpv4Bits}
                onChange={(ecsIpv4Bits) => update({ ecsIpv4Bits })}
                range={ranges.ecs_ipv4_bits}
              />
              {listField("ednsSubnetAllowList", "dnsf-edns-allow")}
            </TabsContent>
          </Tabs>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {tc("saveChanges")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
