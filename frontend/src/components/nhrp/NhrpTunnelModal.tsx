"use client";

import { useEffect, useState, type FormEvent } from "react";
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
import { InterfaceSelect } from "@/components/ui/interface-select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2 } from "lucide-react";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { MultiValueInput } from "@/components/service/webproxy/MultiValueInput";
import { OpenfabricNumberField } from "@/components/openfabric/OpenfabricFormFields";
import { nhrpService, type NhrpCapabilities, type NhrpConfig, type NhrpTunnel } from "@/lib/api/nhrp";
import { showService, type InterfaceName } from "@/lib/api/show";
import {
  MASKED_SECRET,
  nhrpTunnelDraft,
  nhrpTunnelProblem,
  type NhrpTunnelDraft,
} from "@/lib/api/nhrp-save-ops";
import type { ApiError } from "@/lib/types/api";
import { nhrpProblemArgs } from "./nhrp-form";

type FlagKey = "redirect" | "shortcut" | "nonCaching" | "shortcutDestination" | "registrationNoUnique";

interface NhrpTunnelModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The stored tunnel for an edit, null for an Add. */
  existing: NhrpTunnel | null;
  config: NhrpConfig;
  capabilities: NhrpCapabilities;
  onSuccess: () => void;
}

export function NhrpTunnelModal({
  open,
  onOpenChange,
  existing,
  config,
  capabilities,
  onSuccess,
}: NhrpTunnelModalProps) {
  const t = useTranslations("nhrp");
  const tc = useTranslations("common");
  const isEdit = existing !== null;
  const { features, ranges } = capabilities;

  const [draft, setDraft] = useState<NhrpTunnelDraft>(() => nhrpTunnelDraft(existing));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The served bounds as the hint of a number field; none where the lab does not check.
  const rangeHint = (range: { min: number; max: number } | undefined) =>
    range ? t("rangePlaceholder", { min: range.min, max: range.max }) : undefined;

  // An Add offers only tunnel interfaces NHRP does not use yet.
  const configuredTunnels = config.tunnels.map((tunnel) => tunnel.name);

  // The Add picker's list is loaded here, so a failed load shows as one and not as an empty list.
  const [interfaces, setInterfaces] = useState<InterfaceName[] | null>(null);
  const [interfacesError, setInterfacesError] = useState<string | null>(null);

  useEffect(() => {
    if (isEdit) return;
    let active = true;
    showService
      .getAllInterfaces()
      .then((res) => {
        if (active) setInterfaces(res.interfaces);
      })
      .catch((err) => {
        if (active) setInterfacesError((err as ApiError).message || t("tunnelModal.interfacesFailed"));
      });
    return () => {
      active = false;
    };
  }, [isEdit, t]);

  const update = <K extends keyof NhrpTunnelDraft>(key: K, value: NhrpTunnelDraft[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && submitting) return;
    onOpenChange(next);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const problem = nhrpTunnelProblem(existing, draft, capabilities);
    if (problem) {
      setError(t(`validation.${problem.key}`, nhrpProblemArgs(problem, t("listSeparator"))));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await nhrpService.saveTunnel(existing, draft, capabilities);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError((err as ApiError).message || t("tunnelModal.saveFailed"));
    } finally {
      setSubmitting(false);
    }
  };

  const flags: { key: FlagKey; id: string; label: string; supported: boolean }[] = [
    { key: "redirect", id: "tunnel-redirect", label: t("shared.redirect"), supported: true },
    { key: "shortcut", id: "tunnel-shortcut", label: t("shared.shortcut"), supported: true },
    {
      key: "nonCaching",
      id: "tunnel-non-caching",
      label: t("shared.nonCaching"),
      supported: features.non_caching.supported,
    },
    {
      key: "shortcutDestination",
      id: "tunnel-shortcut-dest",
      label: t("shared.shortcutDestination"),
      supported: features.shortcut_destination.supported,
    },
    {
      key: "registrationNoUnique",
      id: "tunnel-reg-no-unique",
      label: t("shared.registrationNoUnique"),
      supported: features.registration_no_unique.supported,
    },
  ];

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t("tunnelModal.editTitle") : t("tunnelModal.addTitle")}</DialogTitle>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="space-y-4">
          <FormErrorLine message={error ?? interfacesError} />

          <div className="space-y-2">
            <Label htmlFor="tunnel-name">{t("shared.tunnel")}</Label>
            {/* The tunnel is the tag id, so an edit cannot rename it. */}
            {!isEdit ? (
              <InterfaceSelect
                id="tunnel-name"
                value={draft.name}
                onValueChange={(v) => update("name", v)}
                interfaces={interfaces ?? []}
                disabled={interfaces === null}
                placeholder={interfaces === null && !interfacesError ? tc("loading") : undefined}
                filter={(iface) => /^tun\d+$/.test(iface.name) && !configuredTunnels.includes(iface.name)}
              />
            ) : (
              <Input id="tunnel-name" value={draft.name} disabled className="font-mono" />
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="tunnel-pass-phrase">{t("shared.passPhrase")}</Label>
            <Input
              id="tunnel-pass-phrase"
              type="password"
              autoComplete="new-password"
              value={draft.authentication}
              onFocus={(e) => {
                // Typing or pasting over the mask replaces it.
                if (e.target.value === MASKED_SECRET) e.target.select();
              }}
              onChange={(e) => update("authentication", e.target.value)}
            />
          </div>

          <OpenfabricNumberField
            id="tunnel-holding-time"
            label={t("shared.holdingTime")}
            value={draft.holdingTime}
            range={ranges.holding_time}
            placeholder={rangeHint(ranges.holding_time)}
            onChange={(value) => update("holdingTime", value)}
          />

          {features.mtu.supported && (
            <OpenfabricNumberField
              id="tunnel-mtu"
              label={t("shared.mtu")}
              value={draft.mtu}
              range={ranges.mtu}
              placeholder={rangeHint(ranges.mtu)}
              onChange={(value) => update("mtu", value)}
            />
          )}

          {features.network_id.supported && (
            <OpenfabricNumberField
              id="tunnel-network-id"
              label={t("shared.networkId")}
              value={draft.networkId}
              range={ranges.network_id}
              placeholder={rangeHint(ranges.network_id)}
              onChange={(value) => update("networkId", value)}
            />
          )}

          {capabilities.multicast_multi ? (
            <MultiValueInput
              id="tunnel-multicast"
              label={t("shared.multicast")}
              values={draft.multicast}
              onChange={(values) => update("multicast", values)}
              draft={draft.multicastPending}
              onDraftChange={(pending) => update("multicastPending", pending)}
              suggestions={capabilities.values.multicast}
              placeholder={capabilities.multicast_address ? t("eg", { value: "192.0.2.1" }) : undefined}
              addLabel={tc("addValue", { label: t("shared.multicast") })}
              removeLabel={(value) => tc("removeValue", { value })}
              disabled={submitting}
            />
          ) : (
            <div className="space-y-2">
              <Label htmlFor="tunnel-multicast">{t("shared.multicast")}</Label>
              <NamedListSelect
                id="tunnel-multicast"
                value={draft.multicast[0] ?? ""}
                names={capabilities.values.multicast}
                onValueChange={(value) => update("multicast", value ? [value] : [])}
              />
            </div>
          )}

          <div className="space-y-3">
            {flags
              .filter((item) => item.supported)
              .map((item) => (
                <div key={item.key} className="flex items-center gap-3">
                  <Checkbox
                    id={item.id}
                    checked={draft[item.key]}
                    onCheckedChange={(checked) => update(item.key, checked === true)}
                  />
                  <Label htmlFor={item.id} className="cursor-pointer">
                    {item.label}
                  </Label>
                </div>
              ))}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={submitting}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {isEdit ? tc("saveChanges") : t("shared.addTunnel")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
