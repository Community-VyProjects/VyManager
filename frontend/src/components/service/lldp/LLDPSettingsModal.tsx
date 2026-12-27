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
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { lldpService, type LLDPCapabilities, type LLDPConfig } from "@/lib/api/lldp";
import {
  lldpSettingsProblem,
  settingsDraftFromConfig,
  type LLDPSettingsDraft,
} from "@/lib/api/lldp-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { listEditor, withPendingValue } from "@/lib/multi-value-pending";
import { canonicalAddress } from "@/lib/validators/ip-address";

interface LLDPSettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: LLDPConfig;
  capabilities: LLDPCapabilities;
  onSuccess: () => void;
}

export function LLDPSettingsModal({
  open,
  onOpenChange,
  config,
  capabilities,
  onSuccess,
}: LLDPSettingsModalProps) {
  const t = useTranslations("lldp");
  const tc = useTranslations("common");
  const [draft, setDraft] = useState<LLDPSettingsDraft>(() => settingsDraftFromConfig(config));
  const [addressDraft, setAddressDraft] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editList = listEditor(() => setError(null));

  const protocolNames: Record<string, string> = {
    cdp: t("settings.legacyProtocolNames.cdp"),
    edp: t("settings.legacyProtocolNames.edp"),
    fdp: t("settings.legacyProtocolNames.fdp"),
    sonmp: t("settings.legacyProtocolNames.sonmp"),
  };

  const update = (patch: Partial<LLDPSettingsDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && submitting) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    const next = {
      ...draft,
      // Compared by the key the save check's duplicate test uses.
      managementAddresses: withPendingValue(draft.managementAddresses, addressDraft, canonicalAddress),
    };
    const problem = lldpSettingsProblem(next);
    if (problem) {
      setError(t(`settings.${problem.key}`, problem.values));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await lldpService.updateSettings(config, next);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, t("settings.saveFailed")));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("settings.title")}</DialogTitle>
          <DialogDescription>{t("settings.description")}</DialogDescription>
        </DialogHeader>

        <fieldset disabled={submitting} className="space-y-6 py-1 min-w-0">
          <MultiValueInput
            id="lldp-management-address"
            label={t("content.managementAddresses")}
            placeholder={t("settings.addressPlaceholder")}
            values={draft.managementAddresses}
            onChange={(managementAddresses) => update({ managementAddresses })}
            draft={addressDraft}
            onDraftChange={editList(setAddressDraft)}
            compareKey={canonicalAddress}
            addLabel={tc("addValue", { label: t("content.managementAddresses") })}
            removeLabel={(value) => tc("removeValue", { value })}
          />

          <Separator />

          <div className="flex items-center gap-3">
            <Checkbox
              id="lldp-snmp"
              checked={draft.snmpEnabled}
              onCheckedChange={(checked) => update({ snmpEnabled: checked === true })}
            />
            <Label htmlFor="lldp-snmp" className="cursor-pointer">
              {t("settings.snmp")}
            </Label>
          </div>

          <Separator />

          <div className="space-y-3">
            <Label className="text-sm font-medium">{t("content.legacyDiscoveryProtocols")}</Label>
            <div className="grid grid-cols-2 gap-3">
              {capabilities.values.legacy_protocols.map((protocol) => (
                <div key={protocol} className="flex items-center gap-2">
                  <Checkbox
                    id={`lldp-legacy-${protocol}`}
                    checked={Boolean(draft.legacyProtocols[protocol])}
                    onCheckedChange={(checked) =>
                      update({
                        legacyProtocols: { ...draft.legacyProtocols, [protocol]: checked === true },
                      })
                    }
                  />
                  <Label htmlFor={`lldp-legacy-${protocol}`} className="cursor-pointer">
                    <span className="font-mono font-medium">{protocol}</span>
                    {protocolNames[protocol] && (
                      <span className="block text-xs text-muted-foreground">
                        {protocolNames[protocol]}
                      </span>
                    )}
                  </Label>
                </div>
              ))}
            </div>
          </div>
        </fieldset>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={submitting}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {tc("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
