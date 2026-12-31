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
import { NumberField } from "@/components/ui/number-field";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { InterfaceMultiSelect } from "@/components/ui/interface-multi-select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { listEditor } from "@/lib/multi-value-drafts";
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { dhcpRelayService, DHCPRelayCapabilities, DHCPRelayConfig } from "@/lib/api/dhcp-relay";
import {
  DHCP_RELAY_LOOPBACK,
  dhcpRelayDraft,
  dhcpRelaySaveOps,
  dhcpRelayTypedCheck,
  normalizeDhcpRelayDraft,
  type DHCPRelayDraft,
} from "@/lib/api/dhcp-relay-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { isFieldRange } from "@/lib/save-issue";

interface DHCPRelayModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: DHCPRelayConfig;
  capabilities: DHCPRelayCapabilities;
  onSuccess: () => void;
}

export function DHCPRelayModal({ open, onOpenChange, config, capabilities, onSuccess }: DHCPRelayModalProps) {
  const t = useTranslations("dhcpRelay");
  const tc = useTranslations("common");
  const rangeLabels = {
    hopCountRange: t("content.hopCount"),
    maxSizeRange: t("content.maxPacketSize"),
  };
  const { hop_count: hopCount, max_size: maxSize, relay_agents_packets: policy } = capabilities.features;
  const [draft, setDraft] = useState<DHCPRelayDraft>(() => dhcpRelayDraft(config));
  // A server typed into the add box but not added is saved too.
  const [serverDraft, setServerDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editList = listEditor(() => setError(null));

  const update = (patch: Partial<DHCPRelayDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  // The server still in the add box is saved too; an error only its unfinished text causes waits for Save.
  const { submitted, onSave, shown: problem } = dhcpRelayTypedCheck(config, draft, serverDraft, capabilities);
  const hasChanges = dhcpRelaySaveOps(config, normalizeDhcpRelayDraft(submitted)).length > 0;

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const problemText = (p: NonNullable<typeof problem | typeof onSave>) =>
    isFieldRange(rangeLabels, p.problem)
      ? tc("rangeError", { field: rangeLabels[p.problem], ...p.params })
      : t(`modal.errors.${p.problem}`, p.params);

  const handleSubmit = async () => {
    if (problem || !hasChanges) return;
    if (onSave) {
      setError(problemText(onSave));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await dhcpRelayService.updateConfig(config, normalizeDhcpRelayDraft(submitted));
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, t("modal.errors.updateFailed")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{config.configured ? t("modal.editTitle") : t("content.configureRelay")}</DialogTitle>
          <DialogDescription>
            {config.configured ? t("modal.editDescription") : t("modal.createDescription")}
          </DialogDescription>
        </DialogHeader>

        <fieldset disabled={saving} className="space-y-6 py-1 min-w-0">
          <div className="flex items-center gap-3">
            <Checkbox
              id="dhcpr-disabled"
              checked={draft.disabled}
              onCheckedChange={(checked) => update({ disabled: checked === true })}
            />
            <Label htmlFor="dhcpr-disabled" className="cursor-pointer">
              {t("modal.disableService")}
            </Label>
          </div>

          <Separator />

          <MultiValueInput
            label={t("content.dhcpServers")}
            values={draft.servers}
            onChange={(servers) => update({ servers })}
            draft={serverDraft}
            onDraftChange={editList(setServerDraft)}
            placeholder={t("modal.examplePlaceholder", { example: "192.0.2.1" })}
          />

          <div className="space-y-2">
            <Label htmlFor="dhcpr-listen">{t("content.listenInterfaces")}</Label>
            <InterfaceMultiSelect
              id="dhcpr-listen"
              values={draft.listenInterfaces}
              onChange={(listenInterfaces) => update({ listenInterfaces })}
              placeholder={t("modal.selectInterface")}
              disabled={saving}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="dhcpr-upstream">{t("content.upstreamInterfaces")}</Label>
            <InterfaceMultiSelect
              id="dhcpr-upstream"
              values={draft.upstreamInterfaces}
              onChange={(upstreamInterfaces) => update({ upstreamInterfaces })}
              placeholder={t("modal.selectInterface")}
              disabled={saving}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="dhcpr-broadcast">{t("content.broadcastInterfaces")}</Label>
            <InterfaceMultiSelect
              id="dhcpr-broadcast"
              values={draft.interfaces}
              onChange={(interfaces) => update({ interfaces })}
              filter={(iface) => iface.name !== DHCP_RELAY_LOOPBACK}
              placeholder={t("modal.selectInterface")}
              disabled={saving}
            />
          </div>

          <Separator />

          <div className="space-y-4">
            <h3 className="text-sm font-semibold">{t("content.relayOptions")}</h3>

            <NumberField
              id="dhcpr-hop-count"
              label={t("content.hopCount")}
              value={draft.hopCount}
              onChange={(hopCount) => update({ hopCount })}
              range={capabilities.ranges.hop_count}
              placeholder={tc("defaultPlaceholder", { value: String(hopCount.default) })}
              mono
            />

            <NumberField
              id="dhcpr-max-size"
              label={t("content.maxPacketSize")}
              value={draft.maxSize}
              onChange={(maxSize) => update({ maxSize })}
              range={capabilities.ranges.max_size}
              placeholder={tc("defaultPlaceholder", { value: String(maxSize.default) })}
              mono
            />

            <div className="space-y-2">
              <Label htmlFor="dhcpr-relay-agents-policy">{t("content.relayAgentsPolicy")}</Label>
              <NamedListSelect
                id="dhcpr-relay-agents-policy"
                value={draft.relayAgentsPackets}
                names={policy.options || []}
                onValueChange={(relayAgentsPackets) => update({ relayAgentsPackets })}
                noneLabel={tc("defaultPlaceholder", { value: policy.default })}
                disabled={saving}
              />
            </div>
          </div>
        </fieldset>

        <FormErrorLine message={problem ? problemText(problem) : error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={saving || !!problem || !hasChanges}>
            {saving ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {tc("saving")}
              </>
            ) : (
              t("modal.saveConfiguration")
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
