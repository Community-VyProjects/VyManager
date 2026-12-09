"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { FormErrorLine } from "@/components/ui/form-error-line";
import { NamedListSelect } from "@/components/ui/named-list-select";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowRight } from "lucide-react";
import { firewallZonesService } from "@/lib/api/firewall-zones";
import {
  fromPolicyDraft,
  intraZoneDraft,
  intraZoneProblem,
  type IntraZoneDraft,
  type ZoneFromDraft,
} from "@/lib/api/firewall-zones-save-ops";
import { NONE_SENTINEL, listedNames } from "@/lib/named-list-select-options";
import type { FirewallZone, ZonesCapabilities } from "@/lib/api/types/firewall-zones";
import type { ApiError } from "@/lib/types/api";

/** Intra-zone mode item for the ruleset pickers (never a CLI action value). */
const RULESETS_MODE = "__rulesets__";

interface ZonePolicyModalProps {
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  sourceZone: string;
  destZone: string;
  zones: FirewallZone[];
  capabilities: ZonesCapabilities | null;
  /** Custom `firewall ipv4 name` / `ipv6 name` rulesets. */
  ipv4Rulesets: string[];
  ipv6Rulesets: string[];
  canEdit: boolean;
}

/**
 * The rulesets of one zone pair: `zone <dest> from <source>`, or the zone's
 * intra-zone filtering when source and destination are the same zone.
 * Mount with a key per pair: the form is seeded from props once.
 */
export function ZonePolicyModal({
  onOpenChange,
  onSuccess,
  sourceZone,
  destZone,
  zones,
  capabilities,
  ipv4Rulesets,
  ipv6Rulesets,
  canEdit,
}: ZonePolicyModalProps) {
  const t = useTranslations("firewallZones");
  const tc = useTranslations("common");
  const isIntraZone = sourceZone === destZone;
  const dest = zones.find((z) => z.name === destZone);
  const fromOriginal = dest?.from_zones.find((f) => f.from_zone === sourceZone) ?? null;
  const intraOriginal = dest?.intra_zone_filtering ?? null;
  const hasExisting = isIntraZone ? intraOriginal !== null : fromOriginal !== null;

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fromDraft, setFromDraft] = useState<ZoneFromDraft>(() => fromPolicyDraft(sourceZone, fromOriginal));
  const [intra, setIntra] = useState<IntraZoneDraft>(() => intraZoneDraft(intraOriginal));

  // Both pair kinds edit an IPv4 and an IPv6 ruleset.
  const v4 = isIntraZone ? intra.firewallName : fromDraft.firewallName;
  const v6 = isIntraZone ? intra.firewallIpv6Name : fromDraft.firewallIpv6Name;
  const setV4 = (value: string) =>
    isIntraZone
      ? setIntra((prev) => ({ ...prev, firewallName: value }))
      : setFromDraft((prev) => ({ ...prev, firewallName: value }));
  const setV6 = (value: string) =>
    isIntraZone
      ? setIntra((prev) => ({ ...prev, firewallIpv6Name: value }))
      : setFromDraft((prev) => ({ ...prev, firewallIpv6Name: value }));
  const showRulesets = !isIntraZone || intra.mode === "rulesets";

  const intraActions = listedNames(
    capabilities?.values.intra_zone_action || [],
    intra.mode === "action" ? intra.action : ""
  );
  const actionLabels: Record<string, string> = { accept: t("policy.accept"), drop: t("policy.drop") };
  const modeValue =
    intra.mode === "none" ? NONE_SENTINEL : intra.mode === "rulesets" ? RULESETS_MODE : intra.action || NONE_SENTINEL;
  const setMode = (value: string) =>
    setIntra((prev) =>
      value === NONE_SENTINEL
        ? { ...prev, mode: "none" }
        : value === RULESETS_MODE
          ? { ...prev, mode: "rulesets" }
          : { ...prev, mode: "action", action: value }
    );

  const close = (open: boolean) => {
    if (!loading) onOpenChange(open);
  };

  const run = async (save: () => Promise<unknown>, fallback: string) => {
    setLoading(true);
    setError(null);
    try {
      await save();
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError((err as ApiError).message || fallback);
    } finally {
      setLoading(false);
    }
  };

  const handleSave = () => {
    if (isIntraZone) {
      const problem = intraZoneProblem(intra);
      if (problem) {
        setError(t(`policy.${problem}`));
        return;
      }
      void run(() => firewallZonesService.saveIntraZone(destZone, intraOriginal, intra), t("policy.saveFailed"));
    } else {
      void run(() => firewallZonesService.saveFromPolicy(destZone, fromOriginal, fromDraft), t("policy.saveFailed"));
    }
  };

  const handleRemove = () => {
    if (isIntraZone) {
      void run(
        () => firewallZonesService.saveIntraZone(destZone, intraOriginal, { ...intra, mode: "none" }),
        t("policy.removeFailed")
      );
    } else {
      void run(
        () =>
          firewallZonesService.saveFromPolicy(destZone, fromOriginal, {
            ...fromDraft,
            firewallName: "",
            firewallIpv6Name: "",
          }),
        t("policy.removeFailed")
      );
    }
  };

  const disabled = !canEdit || loading;

  return (
    <Dialog open onOpenChange={close}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {isIntraZone ? t("policy.intraTitle") : t("policy.title")}
            <Badge variant="outline" className="font-mono text-sm">{sourceZone}</Badge>
            {!isIntraZone && (
              <>
                <ArrowRight className="h-4 w-4 text-muted-foreground" />
                <Badge variant="outline" className="font-mono text-sm">{destZone}</Badge>
              </>
            )}
          </DialogTitle>
          <DialogDescription>
            {isIntraZone ? t("policy.intraDescription") : t("policy.description")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <FormErrorLine message={error} />

          {isIntraZone && (
            <div className="space-y-2">
              <Label htmlFor="policy-mode">{t("policy.mode")}</Label>
              <Select value={modeValue} onValueChange={setMode} disabled={disabled}>
                <SelectTrigger id="policy-mode">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE_SENTINEL}>{tc("default")}</SelectItem>
                  {intraActions.map((action) => (
                    <SelectItem key={action} value={action}>
                      {actionLabels[action] ?? action}
                    </SelectItem>
                  ))}
                  <SelectItem value={RULESETS_MODE}>{t("policy.modeRulesets")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}

          {showRulesets && (
            <>
              <div className="space-y-2">
                <Label htmlFor="policy-ipv4">{t("policy.ipv4Ruleset")}</Label>
                <NamedListSelect
                  id="policy-ipv4"
                  value={v4}
                  names={ipv4Rulesets}
                  onValueChange={setV4}
                  disabled={disabled}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="policy-ipv6">{t("policy.ipv6Ruleset")}</Label>
                <NamedListSelect
                  id="policy-ipv6"
                  value={v6}
                  names={ipv6Rulesets}
                  onValueChange={setV6}
                  disabled={disabled}
                />
              </div>
            </>
          )}
        </div>

        <DialogFooter className="flex justify-between">
          {canEdit && hasExisting && (
            <Button
              variant="outline"
              onClick={handleRemove}
              disabled={loading}
              className="mr-auto text-destructive border-destructive/30 hover:bg-destructive/10"
            >
              {t("policy.remove")}
            </Button>
          )}
          <div className="flex gap-2 ml-auto">
            <Button variant="outline" onClick={() => close(false)} disabled={loading}>
              {canEdit ? tc("cancel") : tc("close")}
            </Button>
            {canEdit && (
              <Button onClick={handleSave} disabled={loading}>
                {loading ? tc("saving") : t("policy.save")}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
