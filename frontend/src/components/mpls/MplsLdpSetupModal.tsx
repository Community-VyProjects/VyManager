"use client";

import { useState } from "react";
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
import { Label } from "@/components/ui/label";
import { Loader2 } from "lucide-react";
import { InterfaceMultiSelect } from "@/components/ui/interface-multi-select";
import { mplsService } from "@/lib/api/mpls";
import {
  mplsLdpSetupDraft,
  mplsLdpSetupOps,
  mplsLdpSetupProblem,
  normalizeLdpSetupDraft,
  type MplsLdpSetupDraft,
} from "@/lib/api/mpls-save-ops";
import type { InterfaceName } from "@/lib/api/show";
import { caughtMessage } from "@/lib/api-error";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { InterfaceListStatus } from "./MplsFields";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The router's interfaces, loaded by the page. */
  interfaces: InterfaceName[];
  /** The page is still loading the interface list. */
  interfacesLoading: boolean;
  /** Why the interface list failed to load, or null. */
  interfacesError: string | null;
  onSuccess: () => void;
}

/**
 * Creates `protocols mpls ldp`. LDP verify needs a router id, an interface and
 * a transport address, so all of them go in one batch.
 */
export function MplsLdpSetupModal({ open, onOpenChange, interfaces, interfacesLoading, interfacesError, onSuccess }: Props) {
  const t = useTranslations("mpls");
  const tc = useTranslations("common");
  const [draft, setDraft] = useState<MplsLdpSetupDraft>(() => mplsLdpSetupDraft());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const problem = mplsLdpSetupProblem(draft);
  const hasChanges = mplsLdpSetupOps(normalizeLdpSetupDraft(draft)).length > 0;

  const update = (patch: Partial<MplsLdpSetupDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && saving) return;
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    if (problem || !hasChanges) return;
    setSaving(true);
    setError(null);
    try {
      await mplsService.setupLdp(normalizeLdpSetupDraft(draft));
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(caughtMessage(err, t("errors.setupLdp")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("header.setupLdp")}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label htmlFor="ldp-setup-router-id">{t("general.routerId")}</Label>
            <Input
              id="ldp-setup-router-id"
              value={draft.router_id}
              onChange={(e) => update({ router_id: e.target.value })}
              placeholder={t("general.ipv4Placeholder")}
              className="font-mono"
              disabled={saving}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ldp-setup-interfaces">{t("stats.ldpInterfaces")}</Label>
            <InterfaceMultiSelect
              id="ldp-setup-interfaces"
              values={draft.interfaces}
              onChange={(values) => update({ interfaces: values })}
              interfaces={interfaces}
              disabled={saving || interfacesLoading}
            />
            <InterfaceListStatus loading={interfacesLoading} error={interfacesError} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ldp-setup-transport-ipv4">{t("general.transportIpv4Address")}</Label>
            <Input
              id="ldp-setup-transport-ipv4"
              value={draft.transport_ipv4_address}
              onChange={(e) => update({ transport_ipv4_address: e.target.value })}
              placeholder={t("general.ipv4Placeholder")}
              className="font-mono"
              disabled={saving}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ldp-setup-transport-ipv6">{t("general.transportIpv6Address")}</Label>
            <Input
              id="ldp-setup-transport-ipv6"
              value={draft.transport_ipv6_address}
              onChange={(e) => update({ transport_ipv6_address: e.target.value })}
              placeholder={t("general.ipv6Placeholder")}
              className="font-mono"
              disabled={saving}
            />
          </div>
        </div>

        <FormErrorLine message={problem ? t(`problems.${problem.key}`, problem.values) : error} />

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={saving || !!problem || !hasChanges}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t("header.setupLdp")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
