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
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2 } from "lucide-react";
import {
  dhcpv6ServerService,
  type DHCPv6AddressRange,
  type DHCPv6ServerCapabilities,
  type DHCPv6ServerConfig,
  type DHCPv6SharedNetwork,
} from "@/lib/api/dhcpv6-server";
import {
  addressRangeDraftFromConfig,
  addressRangeProblem,
  scopeOptionLeaves,
  type AddressRangeDraft,
  type ClassicRangeKind,
  type OptionsEdit,
} from "@/lib/api/dhcpv6-server-save-ops";
import type { ApiError } from "@/lib/types/api";
import { SubnetPicker, TextField, useProblemText } from "./DHCPv6ServerFields";
import { DHCPv6ServerOptionsEditor } from "./DHCPv6ServerOptionsEditor";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  network: DHCPv6SharedNetwork;
  /** The subnet of the edited range, or the one an Add starts with ("" = pick). */
  subnet: string;
  /** The stored range being edited; null adds one. */
  range: DHCPv6AddressRange | null;
  config: DHCPv6ServerConfig;
  capabilities: DHCPv6ServerCapabilities;
  onSuccess: () => void;
}

export function DHCPv6ServerAddressRangeModal({
  open,
  onOpenChange,
  network,
  subnet,
  range,
  config,
  capabilities,
  onSuccess,
}: Props) {
  const t = useTranslations("dhcpv6Server");
  const tc = useTranslations("common");
  const problemText = useProblemText();
  const isEdit = range !== null;
  const named = capabilities.features.address_ranges_named?.supported === true;
  const classic = capabilities.features.address_ranges_classic?.supported === true;
  const [draft, setDraft] = useState<AddressRangeDraft>(() =>
    addressRangeDraftFromConfig(subnet, range, capabilities),
  );
  const [tab, setTab] = useState("basic");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasOptions = named && scopeOptionLeaves(capabilities, "range").length > 0;
  const storedSubnet = network.subnets.find((s) => s.subnet === draft.subnet) ?? null;

  const update = (patch: Partial<AddressRangeDraft>) => {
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
    const problem = addressRangeProblem(config, storedSubnet, range, draft, capabilities);
    if (problem) {
      setTab(problem.tab ?? "basic");
      setError(problemText(problem));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await dhcpv6ServerService.saveAddressRange(network.name, range, draft, capabilities);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError((err as ApiError).message || t("addressRange.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  const basic = (
    <div className="space-y-4">
      <SubnetPicker
        id="dhcpv6-range-subnet"
        value={draft.subnet}
        subnets={network.subnets}
        onChange={(value) => update({ subnet: value })}
        locked={isEdit}
      />
      {named ? (
        <div className="grid grid-cols-2 gap-4">
          <div className="col-span-2">
            <TextField
              id="dhcpv6-range-name"
              label={t("labels.rangeName")}
              value={draft.rangeId}
              onChange={(rangeId) => update({ rangeId })}
              disabled={isEdit}
            />
          </div>
          <TextField
            id="dhcpv6-range-start"
            label={t("labels.start")}
            value={draft.start}
            onChange={(start) => update({ start })}
          />
          <TextField
            id="dhcpv6-range-stop"
            label={t("labels.stop")}
            value={draft.stop}
            onChange={(stop) => update({ stop })}
          />
          <div className="col-span-2">
            <TextField
              id="dhcpv6-range-prefix"
              label={t("labels.prefix")}
              value={draft.prefix}
              onChange={(prefix) => update({ prefix })}
            />
          </div>
        </div>
      ) : classic ? (
        <>
          {!isEdit && (
            <RadioGroup
              value={draft.kind}
              onValueChange={(kind) => update({ kind: kind as ClassicRangeKind })}
              className="flex gap-6"
            >
              <div className="flex items-center gap-2">
                <RadioGroupItem id="dhcpv6-range-kind-start" value="start" />
                <Label htmlFor="dhcpv6-range-kind-start">{t("addressRange.kindStart")}</Label>
              </div>
              <div className="flex items-center gap-2">
                <RadioGroupItem id="dhcpv6-range-kind-prefix" value="prefix" />
                <Label htmlFor="dhcpv6-range-kind-prefix">{t("labels.prefix")}</Label>
              </div>
            </RadioGroup>
          )}
          {draft.kind === "start" ? (
            <div className="grid grid-cols-2 gap-4">
              <TextField
                id="dhcpv6-range-start"
                label={t("labels.start")}
                value={draft.start}
                onChange={(start) => update({ start })}
                disabled={isEdit}
              />
              <TextField
                id="dhcpv6-range-stop"
                label={t("labels.stop")}
                value={draft.stop}
                onChange={(stop) => update({ stop })}
              />
            </div>
          ) : (
            <div className="space-y-4">
              <TextField
                id="dhcpv6-range-prefix"
                label={t("labels.prefix")}
                value={draft.prefix}
                onChange={(prefix) => update({ prefix })}
                disabled={isEdit}
              />
              <div className="flex items-center gap-2">
                <Checkbox
                  id="dhcpv6-range-temporary"
                  checked={draft.temporary}
                  onCheckedChange={(checked) => update({ temporary: checked === true })}
                />
                <Label htmlFor="dhcpv6-range-temporary">{t("labels.temporary")}</Label>
              </div>
            </div>
          )}
        </>
      ) : null}
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{isEdit ? t("addressRange.editTitle") : t("addressRange.addTitle")}</DialogTitle>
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
                  scope="range"
                  capabilities={capabilities}
                  value={draft.options}
                  onChange={updateOptions}
                  idPrefix="dhcpv6-range-option"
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
