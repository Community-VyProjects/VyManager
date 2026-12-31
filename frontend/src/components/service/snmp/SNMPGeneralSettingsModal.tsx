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
import { Separator } from "@/components/ui/separator";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { ValueChecks } from "@/components/network/ValueFieldControls";
import { Loader2 } from "lucide-react";
import { snmpService, SNMPConfig, SNMPCapabilities } from "@/lib/api/snmp";
import {
  isSnmpMaskProblem,
  normalizeGeneralDraft,
  snmpEngineIdRekeyed,
  snmpGeneralDraft,
  snmpGeneralProblem,
  snmpGeneralSaveOps,
  type SNMPGeneralDraft,
  type SNMPUserRekeyDraft,
} from "@/lib/api/snmp-save-ops";
import { useSnmpMaskText } from "./useSnmpMaskText";
import { listEditor, withDraftValue } from "@/lib/multi-value-drafts";
import { isDescriptionProblem } from "@/lib/validators/description";
import { caughtMessage } from "@/lib/api-error";
import { keywordOptions } from "@/lib/keyword-options";
import { SNMPSecretField } from "./SNMPv3CredentialFields";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: SNMPConfig;
  capabilities: SNMPCapabilities;
  onSuccess: () => void;
}

export function SNMPGeneralSettingsModal({ open, onOpenChange, config, capabilities, onSuccess }: Props) {
  const t = useTranslations("snmp");
  const tc = useTranslations("common");
  const maskText = useSnmpMaskText();
  const { features } = capabilities;
  const minLength = features.v3.password_min_length;
  const protocolLabels = Object.fromEntries((features.protocol.values || []).map((p) => [p, p.toUpperCase()]));
  const [draft, setDraft] = useState<SNMPGeneralDraft>(() => snmpGeneralDraft(config));
  // A SMUX peer typed into the add box but not added is saved too.
  const [smuxPeerDraft, setSmuxPeerDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editList = listEditor(() => setError(null));

  const update = (patch: Partial<SNMPGeneralDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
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
  const submitted: SNMPGeneralDraft = { ...draft, smuxPeers: withDraftValue(draft.smuxPeers, smuxPeerDraft) };
  const normalized = normalizeGeneralDraft(submitted);
  const issue = snmpGeneralProblem(config, submitted, capabilities);
  const problemText = issue && (isSnmpMaskProblem(issue)
    ? maskText(issue)
    : isDescriptionProblem(issue.problem)
      ? tc(issue.problem, issue.params)
      : issue.problem === "mibInterfaceMaxRange" ? tc("rangeError", { field: t("content.maxIfMibInterfaces"), ...issue.params })
      : t(`general.errors.${issue.problem}`, issue.params));
  const hasChanges = snmpGeneralSaveOps(config, normalized).length > 0;
  const rekeyed = snmpEngineIdRekeyed(config, normalized.engineid);

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    if (issue || !hasChanges) return;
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
              noneLabel={tc("defaultPlaceholder", { value: features.protocol.default.toUpperCase() })}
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
              extraOptions={keywordOptions(capabilities.values.vrf_keywords, { default: tc("default") })}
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

          {/* ValueChecks keeps a stored value missing from the served list, so it can be removed. */}
          <ValueChecks
            id="snmp-oid"
            label={t("general.enableOids")}
            values={features.oid_enable.values}
            selected={draft.oidEnable}
            onChange={(oidEnable) => update({ oidEnable })}
            disabled={saving}
          />

          <Separator />

          <ValueChecks
            id="snmp-mib"
            label={t("general.ifMibPrefixes")}
            values={features.mib.interface_prefixes}
            selected={draft.mibInterfaces}
            onChange={(mibInterfaces) => update({ mibInterfaces })}
            disabled={saving}
          />

          <NumberField
            id="snmp-mib-max"
            className="space-y-1.5"
            label={t("content.maxIfMibInterfaces")}
            range={capabilities.ranges.mib_interface_max}
            placeholder={t("general.maxIfMibPlaceholder")}
            value={draft.mibInterfaceMax}
            onChange={(mibInterfaceMax) => update({ mibInterfaceMax })}
          />

          <Separator />

          <MultiValueInput
            label={t("content.smuxPeers")}
            values={draft.smuxPeers}
            onChange={(smuxPeers) => update({ smuxPeers })}
            draft={smuxPeerDraft}
            onDraftChange={editList(setSmuxPeerDraft)}
            placeholder={t("general.smuxPeersPlaceholder")}
            disabled={saving}
          />
        </fieldset>

        <FormErrorLine message={problemText ?? error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={saving || !!issue || !hasChanges}>
            {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {tc("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
