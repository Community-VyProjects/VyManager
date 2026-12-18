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
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { Loader2, X } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { dhcpv6RelayService, DHCPv6RelayCapabilities, DHCPv6RelayConfig } from "@/lib/api/dhcpv6-relay";
import {
  dhcpv6RelayDraft,
  dhcpv6RelayProblem,
  dhcpv6RelaySaveOps,
  normalizeDhcpv6RelayDraft,
  type DHCPv6ListenDraft,
  type DHCPv6RelayDraft,
  type DHCPv6UpstreamDraft,
} from "@/lib/api/dhcpv6-relay-save-ops";
import { caughtMessage } from "@/lib/api-error";
import { withPendingValue } from "@/lib/multi-value-pending";

interface DHCPv6RelayModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: DHCPv6RelayConfig;
  capabilities: DHCPv6RelayCapabilities;
  onSuccess: () => void;
}

const EXAMPLE_ADDRESS = "2001:db8::1";

export function DHCPv6RelayModal({ open, onOpenChange, config, capabilities, onSuccess }: DHCPv6RelayModalProps) {
  const t = useTranslations("dhcpv6Relay");
  const tc = useTranslations("common");
  const maxHopCount = capabilities.features.max_hop_count;
  const [draft, setDraft] = useState<DHCPv6RelayDraft>(() => dhcpv6RelayDraft(config));
  // Server addresses typed into an upstream row's add box but not added, by interface; saved too.
  const [pendingServers, setPendingServers] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (patch: Partial<DHCPv6RelayDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const updateListen = (iface: string, patch: Partial<DHCPv6ListenDraft>) =>
    update({ listen: draft.listen.map((row) => (row.interface === iface ? { ...row, ...patch } : row)) });

  const updateUpstream = (iface: string, patch: Partial<DHCPv6UpstreamDraft>) =>
    update({ upstream: draft.upstream.map((row) => (row.interface === iface ? { ...row, ...patch } : row)) });

  const listenNames = draft.listen.map((row) => row.interface);
  const upstreamNames = draft.upstream.map((row) => row.interface);

  // The add-box text joins the check only on Save, so a half-typed address shows no error.
  const submitted: DHCPv6RelayDraft = {
    ...draft,
    upstream: draft.upstream.map((row) => ({
      ...row,
      addresses: withPendingValue(row.addresses, pendingServers[row.interface] ?? ""),
    })),
  };
  const problem = dhcpv6RelayProblem(config, draft, capabilities);
  const hasChanges = dhcpv6RelaySaveOps(config, normalizeDhcpv6RelayDraft(submitted)).length > 0;

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    if (problem || !hasChanges) return;
    const submittedProblem = dhcpv6RelayProblem(config, submitted, capabilities);
    if (submittedProblem) {
      setError(t(`modal.errors.${submittedProblem.key}`, submittedProblem.values));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await dhcpv6RelayService.updateConfig(config, normalizeDhcpv6RelayDraft(submitted));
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
              id="dhcpv6r-disabled"
              checked={draft.disabled}
              onCheckedChange={(checked) => update({ disabled: checked === true })}
            />
            <Label htmlFor="dhcpv6r-disabled" className="cursor-pointer">
              {t("modal.disableService")}
            </Label>
          </div>

          <Separator />

          {/* Listen interfaces: one optional address each */}
          <div className="space-y-3">
            <Label htmlFor="dhcpv6r-listen-add" className="text-sm font-semibold">
              {t("content.listenInterfaces")}
            </Label>
            {draft.listen.map((row) => (
              <div key={row.interface} className="flex items-center gap-2">
                <Badge variant="secondary" className="font-mono shrink-0">{row.interface}</Badge>
                <Input
                  value={row.address}
                  onChange={(e) => updateListen(row.interface, { address: e.target.value })}
                  placeholder={t("modal.examplePlaceholder", { example: EXAMPLE_ADDRESS })}
                  aria-label={t("modal.listenAddress", { iface: row.interface })}
                  className="font-mono text-sm flex-1"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
                  onClick={() => update({ listen: draft.listen.filter((r) => r.interface !== row.interface) })}
                  aria-label={tc("removeValue", { value: row.interface })}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ))}
            <InterfaceSelect
              id="dhcpv6r-listen-add"
              value=""
              onValueChange={(iface) => {
                if (iface && !listenNames.includes(iface)) {
                  update({ listen: [...draft.listen, { interface: iface, address: "" }] });
                }
              }}
              filter={(iface) => !listenNames.includes(iface.name)}
              placeholder={t("modal.selectListenInterface")}
              disabled={saving}
            />
          </div>

          <Separator />

          {/* Upstream interfaces: server addresses each */}
          <div className="space-y-3">
            <Label htmlFor="dhcpv6r-upstream-add" className="text-sm font-semibold">
              {t("content.upstreamInterfaces")}
            </Label>
            {draft.upstream.map((row) => (
              <div key={row.interface} className="rounded-md border border-border p-3 space-y-2 bg-muted/30">
                <div className="flex items-center justify-between">
                  <Badge variant="secondary" className="font-mono">{row.interface}</Badge>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-muted-foreground hover:text-destructive"
                    onClick={() => {
                      update({ upstream: draft.upstream.filter((r) => r.interface !== row.interface) });
                      // Text typed for a removed row must not come back when the interface is added again.
                      setPendingServers((prev) => {
                        const rest = { ...prev };
                        delete rest[row.interface];
                        return rest;
                      });
                    }}
                    aria-label={tc("removeValue", { value: row.interface })}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
                <MultiValueInput
                  label={t("modal.serverIpv6Address")}
                  values={row.addresses}
                  onChange={(addresses) => updateUpstream(row.interface, { addresses })}
                  draft={pendingServers[row.interface] ?? ""}
                  onDraftChange={(text) => {
                    setPendingServers((prev) => ({ ...prev, [row.interface]: text }));
                    setError(null);
                  }}
                  placeholder={t("modal.examplePlaceholder", { example: EXAMPLE_ADDRESS })}
                />
              </div>
            ))}
            <InterfaceSelect
              id="dhcpv6r-upstream-add"
              value=""
              onValueChange={(iface) => {
                if (iface && !upstreamNames.includes(iface)) {
                  update({ upstream: [...draft.upstream, { interface: iface, addresses: [] }] });
                }
              }}
              filter={(iface) => !upstreamNames.includes(iface.name)}
              placeholder={t("modal.selectUpstreamInterface")}
              disabled={saving}
            />
          </div>

          <Separator />

          <div className="space-y-4">
            <h3 className="text-sm font-semibold">{t("content.globalOptions")}</h3>

            <div className="space-y-2">
              <Label htmlFor="dhcpv6r-hop-count">{t("content.maxHopCount")}</Label>
              <Input
                id="dhcpv6r-hop-count"
                type="number"
                inputMode="numeric"
                value={draft.maxHopCount}
                onChange={(e) => update({ maxHopCount: e.target.value })}
                min={maxHopCount.range.min}
                max={maxHopCount.range.max}
                placeholder={t("defaultValue", { value: String(maxHopCount.default) })}
                className="font-mono"
              />
            </div>

            <div className="flex items-center gap-2.5">
              <Checkbox
                id="dhcpv6r-interface-id"
                checked={draft.useInterfaceIdOption}
                onCheckedChange={(checked) => update({ useInterfaceIdOption: checked === true })}
              />
              <Label htmlFor="dhcpv6r-interface-id" className="cursor-pointer font-normal">
                {t("modal.useInterfaceIdOption")}
              </Label>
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
