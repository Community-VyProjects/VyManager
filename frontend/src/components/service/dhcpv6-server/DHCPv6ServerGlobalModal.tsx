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
import { InterfaceMultiSelect } from "@/components/ui/interface-multi-select";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { Loader2 } from "lucide-react";
import {
  dhcpv6ServerService,
  type DHCPv6ServerCapabilities,
  type DHCPv6ServerConfig,
} from "@/lib/api/dhcpv6-server";
import {
  globalDraftFromConfig,
  globalProblem,
  type GlobalDraft,
  valueKey,
} from "@/lib/api/dhcpv6-server-save-ops";
import type { ApiError } from "@/lib/types/api";
import { NumberField } from "@/components/ui/number-field";
import { useProblemText } from "./DHCPv6ServerFields";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: DHCPv6ServerConfig;
  capabilities: DHCPv6ServerCapabilities;
  onSuccess: () => void;
}

export function DHCPv6ServerGlobalModal({ open, onOpenChange, config, capabilities, onSuccess }: Props) {
  const t = useTranslations("dhcpv6Server");
  const tc = useTranslations("common");
  const problemText = useProblemText();
  const [draft, setDraft] = useState<GlobalDraft>(() => globalDraftFromConfig(config));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const features = capabilities.features;

  const update = (patch: Partial<GlobalDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const problem = globalProblem(config, draft, capabilities);
    if (problem) {
      setError(problemText(problem));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await dhcpv6ServerService.saveGlobal(config, draft, capabilities);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      setError((err as ApiError).message || t("global.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  const nameServersLabel = t("labels.globalNameServers");

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{t("global.title")}</DialogTitle>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="space-y-4">
          <FormErrorLine message={error} />

          <NumberField
            mono
            id="dhcpv6-global-preference"
            label={t("labels.preference")}
            value={draft.preference}
            onChange={(preference) => update({ preference })}
            range={capabilities.ranges.preference}
          />

          <MultiValueInput
            id="dhcpv6-global-name-servers"
            label={nameServersLabel}
            values={draft.nameServers}
            onChange={(nameServers) => update({ nameServers })}
            draft={draft.pendingNameServer}
            onDraftChange={(pendingNameServer) => update({ pendingNameServer })}
            compareKey={valueKey}
            addLabel={tc("addValue", { label: nameServersLabel })}
            removeLabel={(v) => tc("removeValue", { value: v })}
          />

          {features.listen_interface?.supported === true && (
            <div className="space-y-2">
              <Label htmlFor="dhcpv6-global-listen">{t("labels.listenInterfaces")}</Label>
              <InterfaceMultiSelect
                id="dhcpv6-global-listen"
                values={draft.listenInterfaces}
                onChange={(listenInterfaces) => update({ listenInterfaces })}
              />
            </div>
          )}

          {features.log_level?.supported === true && (
            <div className="space-y-2">
              <Label htmlFor="dhcpv6-global-log-level">{t("labels.logLevel")}</Label>
              <NamedListSelect
                id="dhcpv6-global-log-level"
                value={draft.logLevel}
                names={capabilities.values.log_level}
                onValueChange={(logLevel) => update({ logLevel })}
              />
            </div>
          )}

          {features.disable_route_autoinstall?.supported === true && (
            <div className="flex items-center gap-2">
              <Checkbox
                id="dhcpv6-global-route-autoinstall"
                checked={draft.disableRouteAutoinstall}
                onCheckedChange={(checked) => update({ disableRouteAutoinstall: checked === true })}
              />
              <Label htmlFor="dhcpv6-global-route-autoinstall">{t("labels.disableRouteAutoinstall")}</Label>
            </div>
          )}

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
