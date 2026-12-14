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
import { Separator } from "@/components/ui/separator";
import { Loader2, ArrowUpFromLine, ArrowDownToLine } from "lucide-react";
import type { IgmpProxyInterface } from "@/lib/api/igmp-proxy";
import { InterfaceSelect } from "@/components/ui/interface-select";
import { MultiValueInput } from "@/components/ui/multi-value-input";
import { FormErrorLine } from "@/components/ui/form-error-line";
import type { ApiError } from "@/lib/types/api";
import { isIPv4Prefix } from "@/lib/validators/ipv4-prefix";
import { IGMP_THRESHOLD, igmpThreshold } from "@/lib/api/igmp-proxy-save-ops";
import { withPendingValue } from "@/lib/multi-value-pending";

interface IgmpProxySetupModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (interfaces: IgmpProxyInterface[]) => Promise<void>;
}

/** The parent remounts this modal (new `key`) on every open, so the fields start empty. */
export function IgmpProxySetupModal({
  open,
  onOpenChange,
  onSubmit,
}: IgmpProxySetupModalProps) {
  const t = useTranslations("igmpProxy");
  const tc = useTranslations("common");

  // Upstream state
  const [upstreamName, setUpstreamName] = useState("");
  const [upstreamThreshold, setUpstreamThreshold] = useState("");
  const [upstreamAltSubnets, setUpstreamAltSubnets] = useState<string[]>([]);
  const [pendingUpstreamAltSubnet, setPendingUpstreamAltSubnet] = useState("");
  const [upstreamWhitelists, setUpstreamWhitelists] = useState<string[]>([]);
  const [pendingUpstreamWhitelist, setPendingUpstreamWhitelist] = useState("");

  // Downstream state
  const [downstreamName, setDownstreamName] = useState("");
  const [downstreamThreshold, setDownstreamThreshold] = useState("");
  const [downstreamWhitelists, setDownstreamWhitelists] = useState<string[]>([]);
  const [pendingDownstreamWhitelist, setPendingDownstreamWhitelist] = useState("");

  // UI state
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleClose = () => {
    onOpenChange(false);
  };

  const handleOpenChange = (next: boolean) => {
    if (next) {
      onOpenChange(true);
      return;
    }
    if (loading) return;
    handleClose();
  };

  /** A list edit (chip added or removed, add-box text typed) clears the last save-check error. */
  const editList = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setError(null);
  };

  const validateForm = (upAlt: string[], upWl: string[], downWl: string[]): string | null => {
    if (!upstreamName) {
      return t("setupModal.upstreamRequired");
    }
    if (!downstreamName) {
      return t("setupModal.downstreamRequired");
    }

    if (upstreamThreshold.trim() && igmpThreshold(upstreamThreshold) === null) {
      return t("setupModal.upstreamThresholdRange", IGMP_THRESHOLD);
    }

    if (downstreamThreshold.trim() && igmpThreshold(downstreamThreshold) === null) {
      return t("setupModal.downstreamThresholdRange", IGMP_THRESHOLD);
    }

    for (const subnet of upAlt) {
      if (!isIPv4Prefix(subnet)) {
        return t("setupModal.invalidUpstreamAltSubnet", { value: subnet });
      }
    }

    for (const wl of [...upWl, ...downWl]) {
      if (!isIPv4Prefix(wl)) {
        return t("setupModal.invalidWhitelist", { value: wl });
      }
    }

    return null;
  };

  const handleSubmit = async () => {
    // An entry typed but not added with + is saved too, not dropped.
    const upAlt = withPendingValue(upstreamAltSubnets, pendingUpstreamAltSubnet);
    const upWl = withPendingValue(upstreamWhitelists, pendingUpstreamWhitelist);
    const downWl = withPendingValue(downstreamWhitelists, pendingDownstreamWhitelist);
    const validationError = validateForm(upAlt, upWl, downWl);
    if (validationError) {
      setError(validationError);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const interfaces: IgmpProxyInterface[] = [
        {
          name: upstreamName,
          role: "upstream",
          threshold: upstreamThreshold.trim() ? igmpThreshold(upstreamThreshold) : null,
          alt_subnets: upAlt,
          whitelists: upWl,
        },
        {
          name: downstreamName,
          role: "downstream",
          threshold: downstreamThreshold.trim() ? igmpThreshold(downstreamThreshold) : null,
          alt_subnets: [],
          whitelists: downWl,
        },
      ];

      await onSubmit(interfaces);
      handleClose();
    } catch (err: unknown) {
      setError((err as ApiError).message || tc("operationFailed"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("setupProxy")}</DialogTitle>
          <DialogDescription>
            {t("setupModal.description")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6 pb-2">
          {/* ============================================================ */}
          {/* Upstream Interface */}
          {/* ============================================================ */}
          <div className="space-y-4" role="group" aria-labelledby="setup-upstream-heading">
            <div className="flex items-center gap-2">
              <ArrowUpFromLine className="h-4 w-4 text-blue-500" />
              <h4 id="setup-upstream-heading" className="text-sm font-semibold">{t("setupModal.upstreamInterface")}</h4>
            </div>

            <div className="space-y-2">
              <Label htmlFor="setup-upstream-interface">{t("interface")}</Label>
              <InterfaceSelect
                id="setup-upstream-interface"
                value={upstreamName}
                onValueChange={setUpstreamName}
                filter={(iface) => iface.name !== downstreamName}
                placeholder={tc("selectInterface")}
                disabled={loading}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="setup-upstream-threshold">{t("ttlThreshold")}</Label>
              <Input
                id="setup-upstream-threshold"
                type="number"
                value={upstreamThreshold}
                onChange={(e) => setUpstreamThreshold(e.target.value)}
                placeholder={t("thresholdPlaceholder")}
                min={IGMP_THRESHOLD.min}
                max={IGMP_THRESHOLD.max}
                disabled={loading}
              />
            </div>

            <MultiValueInput
              label={t("alternateSubnets")}
              values={upstreamAltSubnets}
              onChange={editList(setUpstreamAltSubnets)}
              draft={pendingUpstreamAltSubnet}
              onDraftChange={editList(setPendingUpstreamAltSubnet)}
              placeholder={t("altSubnetPlaceholder")}
              disabled={loading}
            />

            <MultiValueInput
              label={t("whitelist")}
              values={upstreamWhitelists}
              onChange={editList(setUpstreamWhitelists)}
              draft={pendingUpstreamWhitelist}
              onDraftChange={editList(setPendingUpstreamWhitelist)}
              placeholder={t("whitelistPlaceholder")}
              disabled={loading}
            />
          </div>

          <Separator />

          {/* ============================================================ */}
          {/* Downstream Interface */}
          {/* ============================================================ */}
          <div className="space-y-4" role="group" aria-labelledby="setup-downstream-heading">
            <div className="flex items-center gap-2">
              <ArrowDownToLine className="h-4 w-4 text-green-500" />
              <h4 id="setup-downstream-heading" className="text-sm font-semibold">{t("setupModal.downstreamInterface")}</h4>
            </div>

            <div className="space-y-2">
              <Label htmlFor="setup-downstream-interface">{t("interface")}</Label>
              <InterfaceSelect
                id="setup-downstream-interface"
                value={downstreamName}
                onValueChange={setDownstreamName}
                filter={(iface) => iface.name !== upstreamName}
                placeholder={tc("selectInterface")}
                disabled={loading}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="setup-downstream-threshold">{t("ttlThreshold")}</Label>
              <Input
                id="setup-downstream-threshold"
                type="number"
                value={downstreamThreshold}
                onChange={(e) => setDownstreamThreshold(e.target.value)}
                placeholder={t("thresholdPlaceholder")}
                min={IGMP_THRESHOLD.min}
                max={IGMP_THRESHOLD.max}
                disabled={loading}
              />
            </div>

            <MultiValueInput
              label={t("whitelist")}
              values={downstreamWhitelists}
              onChange={editList(setDownstreamWhitelists)}
              draft={pendingDownstreamWhitelist}
              onDraftChange={editList(setPendingDownstreamWhitelist)}
              placeholder={t("whitelistPlaceholder")}
              disabled={loading}
            />
          </div>
        </div>

        <FormErrorLine message={error} />

        <DialogFooter>
          <Button variant="outline" onClick={handleClose} disabled={loading}>
            {tc("cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {t("setupModal.settingUp")}
              </>
            ) : (
              t("setupProxy")
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
