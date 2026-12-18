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
import { VrfSelect } from "@/components/ui/vrf-select";
import { Button } from "@/components/ui/button";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NumberField } from "@/components/ui/number-field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { Loader2 } from "lucide-react";
import { snmpService, SNMPConfig, SNMPCapabilities } from "@/lib/api/snmp";
import {
  normalizeGeneralDraft,
  snmpEngineIdRekeyed,
  snmpGeneralDraft,
  snmpGeneralProblem,
  snmpGeneralSaveOps,
  type SNMPGeneralDraft,
  type SNMPUserRekeyDraft,
} from "@/lib/api/snmp-save-ops";
import { withPendingValue } from "@/lib/multi-value-pending";
import { caughtMessage } from "@/lib/api-error";
import { SNMPSecretField } from "./SNMPv3CredentialFields";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: SNMPConfig;
  capabilities: SNMPCapabilities;
  onSuccess: () => void;
}

type ListKey = "oidEnable" | "mibInterfaces";

export function SNMPGeneralSettingsModal({ open, onOpenChange, config, capabilities, onSuccess }: Props) {
  const t = useTranslations("snmp");
  const tc = useTranslations("common");
  const { features } = capabilities;
  const minLength = features.v3.password_min_length;
  const protocolLabels = Object.fromEntries((features.protocol.values || []).map((p) => [p, p.toUpperCase()]));
  const [draft, setDraft] = useState<SNMPGeneralDraft>(() => snmpGeneralDraft(config));
  // A SMUX peer typed into the add box but not added is saved too.
  const [pendingSmuxPeer, setPendingSmuxPeer] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<SNMPGeneralDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const toggle = (key: ListKey, value: string, checked: boolean) => {
    setDraft((prev) => ({
      ...prev,
      [key]: checked ? [...prev[key], value] : prev[key].filter((item) => item !== value),
    }));
    setError(null);
  };

  const updateRekey = (index: number, patch: Partial<SNMPUserRekeyDraft>) => {
    setDraft((prev) => ({
      ...prev,
      rekeys: prev.rekeys.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    }));
    setError(null);
  };

  // The check and the save read the SMUX peers with the add-box text joined.
  const submitted: SNMPGeneralDraft = { ...draft, smuxPeers: withPendingValue(draft.smuxPeers, pendingSmuxPeer) };
  const normalized = normalizeGeneralDraft(submitted);
  const problem = snmpGeneralProblem(config, submitted, capabilities);
  const hasChanges = snmpGeneralSaveOps(config, normalized).length > 0;
  const rekeyed = snmpEngineIdRekeyed(config, normalized.engineid);

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    if (problem || !hasChanges) return;
    setSaving(true);
    setError(null);
    try {
      await snmpService.saveGeneral(config, normalized);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, t("general.saveFailed")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("general.title")}</DialogTitle>
          <DialogDescription>{t("general.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={saving} className="space-y-5 py-1 min-w-0">
          <div className="space-y-1.5">
            <Label htmlFor="snmp-contact">{t("content.contact")}</Label>
            <Input
              id="snmp-contact"
              placeholder={t("general.contactPlaceholder")}
              value={draft.contact}
              onChange={(e) => update({ contact: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="snmp-location">{t("content.location")}</Label>
            <Input
              id="snmp-location"
              placeholder={t("general.locationPlaceholder")}
              value={draft.location}
              onChange={(e) => update({ location: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="snmp-description">{tc("description")}</Label>
            <Input
              id="snmp-description"
              placeholder={t("general.descriptionPlaceholder")}
              value={draft.description}
              onChange={(e) => update({ description: e.target.value })}
            />
          </div>

          <Separator />

          <div className="space-y-1.5">
            <Label htmlFor="snmp-protocol">{t("general.transportProtocol")}</Label>
            <NamedListSelect
              id="snmp-protocol"
              value={draft.protocol}
              names={features.protocol.values || []}
              labels={protocolLabels}
              onValueChange={(protocol) => update({ protocol })}
              noneLabel={t("general.defaultValue", { value: features.protocol.default.toUpperCase() })}
              disabled={saving}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="snmp-trap-source">{t("general.trapSourceAddress")}</Label>
            <Input
              id="snmp-trap-source"
              placeholder={t("general.trapSourcePlaceholder")}
              value={draft.trapSource}
              onChange={(e) => update({ trapSource: e.target.value })}
              className="font-mono"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="snmp-vrf">{t("general.vrfInstance")}</Label>
            <VrfSelect
              id="snmp-vrf"
              noneLabel={t("general.defaultRoutingTable")}
              value={draft.vrf}
              onValueChange={(vrf) => update({ vrf })}
              extraOptions={[{ label: tc("default"), value: "default" }]}
              disabled={saving}
            />
          </div>

          <Separator />

          <div className="space-y-1.5">
            <Label htmlFor="snmp-engineid">{t("content.engineId")}</Label>
            <Input
              id="snmp-engineid"
              placeholder={t("general.engineIdPlaceholder")}
              value={draft.engineid}
              onChange={(e) => update({ engineid: e.target.value })}
              className="font-mono"
            />
          </div>

          {rekeyed && (
            <div className="space-y-3 rounded-md border border-border p-3">
              <p className="text-sm font-medium">{t("general.rekeyTitle")}</p>
              {draft.rekeys.map((row, index) => (
                <fieldset key={row.name} className="space-y-3 rounded-md border border-border p-3">
                  <legend className="px-1 text-sm font-mono">{row.name}</legend>
                  <SNMPSecretField
                    id={`rekey-${index}-auth`}
                    label={t("credential.authTitle")}
                    value={row.auth}
                    onChange={(auth) => updateRekey(index, { auth })}
                    stored={false}
                    minLength={minLength}
                    disabled={saving}
                  />
                  <SNMPSecretField
                    id={`rekey-${index}-privacy`}
                    label={t("credential.privacyTitle")}
                    value={row.privacy}
                    onChange={(privacy) => updateRekey(index, { privacy })}
                    stored={false}
                    minLength={minLength}
                    disabled={saving}
                  />
                </fieldset>
              ))}
            </div>
          )}

          <Separator />

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{t("general.enableOids")}</legend>
            <div className="grid grid-cols-1 gap-2">
              {(features.oid_enable.values || []).map((oid) => (
                <div key={oid} className="flex items-center gap-2">
                  <Checkbox
                    id={`oid-${oid}`}
                    checked={draft.oidEnable.includes(oid)}
                    onCheckedChange={(checked) => toggle("oidEnable", oid, checked === true)}
                  />
                  <Label htmlFor={`oid-${oid}`} className="cursor-pointer font-mono text-xs">
                    {oid}
                  </Label>
                </div>
              ))}
            </div>
          </fieldset>

          <Separator />

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{t("general.ifMibPrefixes")}</legend>
            <div className="grid grid-cols-3 gap-2">
              {(features.mib.interface_prefixes || []).map((prefix) => (
                <div key={prefix} className="flex items-center gap-2">
                  <Checkbox
                    id={`mib-${prefix}`}
                    checked={draft.mibInterfaces.includes(prefix)}
                    onCheckedChange={(checked) => toggle("mibInterfaces", prefix, checked === true)}
                  />
                  <Label htmlFor={`mib-${prefix}`} className="cursor-pointer font-mono text-xs">
                    {prefix}
                  </Label>
                </div>
              ))}
            </div>
          </fieldset>

          <NumberField
            id="snmp-mib-max"
            className="space-y-1.5"
            label={t("content.maxIfMibInterfaces")}
            range={features.mib.interface_max_range}
            placeholder={t("general.maxIfMibPlaceholder")}
            value={draft.mibInterfaceMax}
            onChange={(mibInterfaceMax) => update({ mibInterfaceMax })}
          />

          <Separator />

          <MultiValueInput
            label={t("content.smuxPeers")}
            values={draft.smuxPeers}
            onChange={(smuxPeers) => update({ smuxPeers })}
            draft={pendingSmuxPeer}
            onDraftChange={(text) => {
              setPendingSmuxPeer(text);
              setError(null);
            }}
            placeholder={t("general.smuxPeersPlaceholder")}
            disabled={saving}
          />
        </fieldset>

        <FormErrorLine message={problem ? t(`general.errors.${problem.key}`, problem.values) : error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={saving || !!problem || !hasChanges}>
            {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {tc("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
