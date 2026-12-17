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
import { FormErrorLine } from "@/components/ui/form-error-line";
import { Loader2 } from "lucide-react";
import {
  dhcpv6ServerService,
  type DHCPv6PrefixDelegation,
  type DHCPv6ServerCapabilities,
  type DHCPv6ServerConfig,
  type DHCPv6SharedNetwork,
} from "@/lib/api/dhcpv6-server";
import {
  prefixDelegationDraftFromConfig,
  prefixDelegationProblem,
  type PrefixDelegationDraft,
} from "@/lib/api/dhcpv6-server-save-ops";
import type { ApiError } from "@/lib/types/api";
import { NumberField } from "@/components/ui/number-field";
import { SubnetPicker, TextField, useProblemText } from "./DHCPv6ServerFields";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  network: DHCPv6SharedNetwork;
  /** The subnet of the edited entry, or the one an Add starts with ("" = pick). */
  subnet: string;
  /** The stored entry being edited; null adds one. */
  entry: DHCPv6PrefixDelegation | null;
  config: DHCPv6ServerConfig;
  capabilities: DHCPv6ServerCapabilities;
  onSuccess: () => void;
}

export function DHCPv6ServerPrefixDelegationModal({
  open,
  onOpenChange,
  network,
  subnet,
  entry,
  config,
  capabilities,
  onSuccess,
}: Props) {
  const t = useTranslations("dhcpv6Server");
  const tc = useTranslations("common");
  const problemText = useProblemText();
  const isEdit = entry !== null;
  const byPrefix = capabilities.features.prefix_delegation_v15?.supported === true;
  const byStart = capabilities.features.prefix_delegation_v14?.supported === true;
  const { ranges } = capabilities;
  const [draft, setDraft] = useState<PrefixDelegationDraft>(() => prefixDelegationDraftFromConfig(subnet, entry));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const storedSubnet = network.subnets.find((s) => s.subnet === draft.subnet) ?? null;

  const update = (patch: Partial<PrefixDelegationDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const problem = prefixDelegationProblem(config, storedSubnet, entry, draft, capabilities);
    if (problem) {
      setError(problemText(problem));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await dhcpv6ServerService.savePrefixDelegation(network.name, entry, draft, capabilities);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError((err as ApiError).message || t("pd.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{isEdit ? t("pd.editTitle") : t("pd.addTitle")}</DialogTitle>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="space-y-4">
          <FormErrorLine message={error} />

          <SubnetPicker
            id="dhcpv6-pd-subnet"
            value={draft.subnet}
            subnets={network.subnets}
            onChange={(value) => update({ subnet: value })}
            locked={isEdit}
          />

          {byPrefix ? (
            <div className="grid grid-cols-2 gap-4">
              <div className="col-span-2">
                <TextField
                  id="dhcpv6-pd-prefix"
                  label={t("labels.prefix")}
                  value={draft.prefix}
                  onChange={(prefix) => update({ prefix })}
                  disabled={isEdit}
                />
              </div>
              <NumberField
                mono
                id="dhcpv6-pd-delegated-length"
                label={t("labels.delegatedLength")}
                value={draft.delegatedLength}
                onChange={(delegatedLength) => update({ delegatedLength })}
                range={ranges.pd_delegated_length}
              />
              <NumberField
                mono
                id="dhcpv6-pd-prefix-length"
                label={t("labels.prefixLength")}
                value={draft.prefixLength}
                onChange={(prefixLength) => update({ prefixLength })}
                range={ranges.pd_prefix_length}
              />
              <TextField
                id="dhcpv6-pd-excluded-prefix"
                label={t("labels.excludedPrefix")}
                value={draft.excludedPrefix}
                onChange={(excludedPrefix) => update({ excludedPrefix })}
              />
              <NumberField
                mono
                id="dhcpv6-pd-excluded-prefix-length"
                label={t("labels.excludedPrefixLength")}
                value={draft.excludedPrefixLength}
                onChange={(excludedPrefixLength) => update({ excludedPrefixLength })}
                range={ranges.pd_excluded_prefix_length}
              />
            </div>
          ) : byStart ? (
            <div className="grid grid-cols-2 gap-4">
              <TextField
                id="dhcpv6-pd-start"
                label={t("labels.start")}
                value={draft.start}
                onChange={(start) => update({ start })}
                disabled={isEdit}
              />
              <TextField
                id="dhcpv6-pd-stop"
                label={t("labels.stop")}
                value={draft.stop}
                onChange={(stop) => update({ stop })}
              />
              <NumberField
                mono
                id="dhcpv6-pd-start-prefix-length"
                label={t("labels.prefixLength")}
                value={draft.prefixLength}
                onChange={(prefixLength) => update({ prefixLength })}
                range={ranges.pd_start_prefix_length}
              />
            </div>
          ) : null}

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
