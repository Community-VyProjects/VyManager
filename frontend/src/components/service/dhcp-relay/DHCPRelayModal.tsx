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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { InterfaceMultiSelect } from "@/components/ui/interface-multi-select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { dhcpRelayService, DHCPRelayCapabilities, DHCPRelayConfig } from "@/lib/api/dhcp-relay";
import {
  DHCP_RELAY_LOOPBACK,
  dhcpRelayDraft,
  dhcpRelayProblem,
  dhcpRelaySaveOps,
  normalizeDhcpRelayDraft,
  type DHCPRelayDraft,
} from "@/lib/api/dhcp-relay-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { withPendingValue } from "@/lib/multi-value-pending";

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
  const { hop_count: hopCount, max_size: maxSize, relay_agents_packets: policy } = capabilities.features;
  const [draft, setDraft] = useState<DHCPRelayDraft>(() => dhcpRelayDraft(config));
  // A server typed into the add box but not added is saved too.
  const [pendingServer, setPendingServer] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<DHCPRelayDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  // The add-box text joins the check only on Save, so a half-typed address shows no error.
  const submitted: DHCPRelayDraft = { ...draft, servers: withPendingValue(draft.servers, pendingServer) };
  const problem = dhcpRelayProblem(config, draft, capabilities);
  const hasChanges = dhcpRelaySaveOps(config, normalizeDhcpRelayDraft(submitted)).length > 0;

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    if (problem || !hasChanges) return;
    const submittedProblem = dhcpRelayProblem(config, submitted, capabilities);
    if (submittedProblem) {
      setError(t(`modal.errors.${submittedProblem.key}`, submittedProblem.values));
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
            draft={pendingServer}
            onDraftChange={(text) => {
              setPendingServer(text);
              setError(null);
            }}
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

            <div className="space-y-2">
              <Label htmlFor="dhcpr-hop-count">{t("content.hopCount")}</Label>
              <Input
                id="dhcpr-hop-count"
                type="number"
                inputMode="numeric"
                value={draft.hopCount}
                onChange={(e) => update({ hopCount: e.target.value })}
                min={hopCount.range.min}
                max={hopCount.range.max}
                placeholder={t("modal.defaultValue", { value: String(hopCount.default) })}
                className="font-mono"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="dhcpr-max-size">{t("content.maxPacketSize")}</Label>
              <Input
                id="dhcpr-max-size"
                type="number"
                inputMode="numeric"
                value={draft.maxSize}
                onChange={(e) => update({ maxSize: e.target.value })}
                min={maxSize.range.min}
                max={maxSize.range.max}
                placeholder={t("modal.defaultValue", { value: String(maxSize.default) })}
                className="font-mono"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="dhcpr-relay-agents-policy">{t("content.relayAgentsPolicy")}</Label>
              <NamedListSelect
                id="dhcpr-relay-agents-policy"
                value={draft.relayAgentsPackets}
                names={policy.options || []}
                onValueChange={(relayAgentsPackets) => update({ relayAgentsPackets })}
                noneLabel={t("modal.defaultValue", { value: policy.default })}
                disabled={saving}
              />
            </div>
          </div>
        </fieldset>

        <FormErrorLine message={problem ? t(`modal.errors.${problem.key}`, problem.values) : error} />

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
